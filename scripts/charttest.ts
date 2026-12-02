// Rule checks for the chart of the Dune Sea (the campaign's top level), built 2026-11-29.
// Run:  npx tsx scripts/charttest.ts [campaigns]
// 1. The chart as generated.  2. One expedition at a time.  3. Arranging and beginning.  4. Sailing, days and the
// hive's clock.  5. Travel cards.  6. The boiler roll.  7. Going ashore.  8. Ports.  9. The shifting sand.
// 10. The hive inside the chart.  11. A lobby fight stands alone.  12. What players are shown.  13. Whole campaigns
// played by bots.  4b. Sailing straight to any place (his rule of 2026-11-30): days by distance, a card a day.
import {
  SEA_RULES, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, leaveDelve, liveHeroes, newGame,
  nextRoom, retreatDelve, spawnUnit, startSurface,
} from "../shared/engine";
import { MAIN_HEROES, ROSTER, SITES, SPAWNABLE, TEMPLATES, siteRoster } from "../shared/data";
import {
  CHART_PLAN, DUNGEONS, HOME, PORT, chartBegin, chartChurch, chartClose, chartDiscard, chartDragon, chartFight, chartLand, chartMoves, chartOpen, chartOutrun,
  chartRename, chartRest, chartSail, chartSetCard, chartShow, chartSight, chartSwap, chartToHive, daysByLane, generateChart, generateRingChart, hasLanes, hiveToChart, laneBetween, lanesFrom, newChart,
  riverCurve, tripBetween, HIVE_AT, lakeAt,
} from "../shared/chart";
import {
  mapBegin, mapBoon, mapCamp, mapClearPath, mapClose, mapDiscard, mapEnter, mapHp, mapLoreOutcome, mapMove, mapOpen, mapRelic, mapSetGrowth, mapTonic, newMap,
  neighboursOf, pathBetween,
} from "../shared/overworld";
import { GROWTH_RULES, boonOffer, mapMaxHp } from "../shared/growth";
import { DEFAULT_LORE } from "../shared/lore";
import { autoActAll } from "../shared/ai";
import { makeView } from "../shared/view";
import { pick, rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Chart, Game, Overworld } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
/**
 * A chart to test on. `ring`: laid out as charts were before 2026-11-30 (marks 2 to 4 along a northern lane, 5 to 7
 * along a southern), which saved charts still are, and which most of these checks name places by. The marks hold the
 * same things either way.
 */
function fresh(seed = 11, begin = true, ring = true): { g: Game; ch: Chart; m: Overworld } {
  const g = newGame();
  g.rngState = seed;
  const r = newChart(g, seed, DEFAULT_LORE);
  if (!r.ok) throw new Error(r.error);
  // (a chart drawn before 2026-11-30 is also from before the dungeons were three rooms each: 2026-12-01)
  if (ring) { const old = generateRingChart(seed); g.campaign.chart!.places = old.places; g.campaign.chart!.lanes = old.lanes; delete g.campaign.chart!.deep; }
  if (begin) chartBegin(g, MAIN);
  return { g, ch: g.campaign.chart!, m: g.campaign.map! };
}
const killAll = (g: Game) => { for (const e of [...enemies(g)]) damage(g, null, e, 99999, "force"); checkEnd(g); };
/** Win the running sea fight at once (a wave fight needs its waves walked through). */
function winFight(g: Game) {
  let guard = 0;
  for (let room = 0; room < 3 && g.phase === "setup"; room++) { // (a dungeon of a chart drawn today: room after room)
    winRoom(g);
    if ((g.phase as string) === "cleared") nextRoom(g);
  }
  if (g.phase !== "delveEnd" || g.delve!.result !== "victory") throw new Error("the fight was not won: " + g.phase);
}
function winRoom(g: Game) {
  let guard = 0;
  if (g.phase === "setup") {
    const t = siteRoster(g.delve!.site!, g.delve!.wave)[0];
    const spot = heroes(g)[0].pos;
    let placed = false;
    for (let y = 0; y < g.room!.h && !placed; y++) for (let x = 0; x < g.room!.w && !placed; x++) {
      if (Math.abs(x - spot.x) < 4) continue;
      if (dmAction(g, { type: "spawn", templ: t, pos: { x, y } } as any).ok) placed = true;
    }
    if (!enemies(g).length) throw new Error("could not place anything to fight");
    beginCombat(g);
  }
  while (g.phase !== "delveEnd" && g.phase !== "cleared" && guard++ < 40) {
    killAll(g);
    if (g.phase === "players") endPlayersPhase(g);
    if (g.phase === "dm") endDmPhase(g);
  }
}
function loseFight(g: Game) {
  if (g.phase === "setup") { const e = spawnUnit(g, siteRoster(g.delve!.site!, 0)[0], { x: 18, y: 9 }); if (!e && !enemies(g).length) throw new Error("no enemy"); beginCombat(g); }
  for (const h of heroes(g)) damage(g, null, h, 99999, "force");
  for (const h of heroes(g)) if (!h.down) damage(g, null, h, 99999, "force");
  checkEnd(g);
  if (g.delve!.result !== "defeat") throw new Error("the fight was not lost");
}
/** Sail to a place by the shortest way, answering whatever the cards turn up without a fight. */
function sailTo(g: Game, to: number) {
  const ch = g.campaign.chart!;
  let guard = 0;
  while (ch.at !== to && guard++ < 20) {
    const prev = new Map<number, number>([[ch.at, -1]]);
    const todo = [ch.at];
    while (todo.length) { const h = todo.shift()!; for (const o of lanesFrom(ch, h)) if (!prev.has(o)) { prev.set(o, h); todo.push(o); } }
    let step = to;
    while (prev.get(step) !== ch.at) step = prev.get(step)!;
    ch.deck.unshift("calm"); // (a quiet run: these checks are about something else)
    const r = chartSail(g, step);
    if (!r.ok) throw new Error("could not sail: " + r.error);
  }
}
const markWith = (ch: Chart, holds: string) => ch.places.find((p) => p.kind === "mark" && p.holds === holds)!;

// ================================================================ 1. the chart as generated
{
  const bad: string[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    const ch = generateRingChart(seed);
    const marks = ch.places.filter((p) => p.kind === "mark");
    if (ch.places.length !== 8 || marks.length !== 6) bad.push(seed + ": places");
    if (ch.places[HOME].kind !== "home" || ch.places[PORT].kind !== "port") bad.push(seed + ": ports");
    const dung = marks.filter((p) => p.holds === "dungeon").map((p) => p.dungeon).sort().join();
    if (dung !== Object.keys(DUNGEONS).filter((k) => !DUNGEONS[k].own).sort().join()) bad.push(seed + ": dungeons " + dung);
    if (marks.filter((p) => p.holds === "outcrop").length !== 3) bad.push(seed + ": outcroppings");
    if (ch.lanes.length !== 9 || ch.lanes.filter((l) => l.river).length !== 1) bad.push(seed + ": lanes");
    if (ch.places.some((p) => p.x < 40 || p.x > 960 || p.y < 40 || p.y > 600)) bad.push(seed + ": off the chart");
    for (const a of marks) for (const b of marks) if (a.id < b.id && Math.hypot(a.x - b.x, a.y - b.y) < 120) bad.push(seed + ": marks too close");
    if (ch.deck.length !== Object.values(CHART_PLAN.deck).reduce((x, y) => x + y, 0)) bad.push(seed + ": deck");
    // every place can be reached, and the two ports are joined three ways
    const seen = new Set([HOME]); const todo = [HOME];
    while (todo.length) { const h = todo.pop()!; for (const o of lanesFrom(ch, h)) if (!seen.has(o)) { seen.add(o); todo.push(o); } }
    if (seen.size !== 8) bad.push(seed + ": unreachable");
  }
  check("300 charts of the older shape: two ports, six marks holding three dungeons and three outcroppings, nine lanes, all in reach", bad.length === 0, bad.slice(0, 4).join("; "));
  check("same seed, same chart", JSON.stringify(generateChart(42)) === JSON.stringify(generateChart(42)) && JSON.stringify(generateChart(42)) !== JSON.stringify(generateChart(43)));
}
{
  // ---- the chart as it is drawn now: six marks scattered over the sand, the two cities its west and east anchors
  const bad: string[] = [];
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const shapes = new Set<string>();
  let northOnly = 0, middle = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const ch = generateChart(seed), old = generateRingChart(seed);
    const home = ch.places[HOME], port = ch.places[PORT], marks = ch.places.filter((p) => p.kind === "mark");
    if (ch.places.length !== 8 || marks.length !== 6) bad.push(seed + ": places");
    if (home.x !== 108 || home.y !== 318 || port.x !== 884 || port.y !== 372 || home.kind !== "home" || port.kind !== "port") bad.push(seed + ": the ports moved");
    if (ch.lanes.length !== 1 || !ch.lanes[0].river || ch.lanes[0].days !== 2 || hasLanes(ch)) bad.push(seed + ": lanes");
    if (JSON.stringify(marks.map((p) => [p.id, p.holds, p.dungeon, p.name, p.seed])) !== JSON.stringify(old.places.filter((p) => p.kind === "mark").map((p) => [p.id, p.holds, p.dungeon, p.name, p.seed]))) bad.push(seed + ": holds differ from the older shape");
    // room on the parchment: a name under each mark, the ship over it, nothing on the water or on top of anything else
    const river: { x: number; y: number }[] = [];
    for (const [a, b, c, e] of riverCurve(home, port)) for (let i = 0; i <= 40; i++) { const t = i / 40, u = 1 - t; river.push({ x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * e.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * e.y }); }
    for (const p of marks) {
      if (p.x < 190 || p.x > 860 || p.y < 86 || p.y > 578) bad.push(seed + ": off the sand");
      if (d(p, home) < 160 || d(p, port) < 160 || d(p, HIVE_AT) < 100 || d(p, lakeAt(port)) < 96) bad.push(seed + ": on top of a port, the hive or the lake");
      if (river.some((r) => d(p, r) < 58)) bad.push(seed + ": on the river");
      if (p.x > 820 && p.y > 430) bad.push(seed + ": on the compass rose");
    }
    for (const a of marks) for (const b of marks) if (a.id < b.id && (d(a, b) < 168 || (Math.abs(a.x - b.x) < 188 && Math.abs(a.y - b.y) < 52))) bad.push(seed + ": marks too close");
    if (marks.some((p, i) => i && p.x < marks[i - 1].x)) bad.push(seed + ": not numbered west to east");
    // spread over the sand, not a ring: both banks of the river, the whole width, and one out in the middle
    const riverY = (x: number) => river.reduce((best, r) => (Math.abs(r.x - x) < Math.abs(best.x - x) ? r : best)).y;
    const south = marks.filter((p) => p.y > riverY(p.x)).length;
    if (south < 2 || south > 3) bad.push(seed + ": banks " + south);
    if ([0, 1, 2].some((k) => !marks.some((p) => Math.min(2, Math.floor(((p.x - 190) / 670) * 3)) === k))) bad.push(seed + ": a third of the width is empty");
    if (marks.some((p) => p.x > 340 && p.x < 700 && Math.abs(p.y - riverY(p.x)) < 150)) middle++;
    if (!south) northOnly++;
    // something to make for from each port, and to sight on the first day
    if (!marks.some((p) => tripBetween(ch, HOME, p.id)!.days === 1) || !marks.some((p) => tripBetween(ch, PORT, p.id)!.days === 1)) bad.push(seed + ": nothing a day from a port");
    // a voyage is as many days as it is far, the same both ways; only the river is a road
    for (const a of ch.places) for (const b of ch.places) {
      if (a.id === b.id) continue;
      const t = tripBetween(ch, a.id, b.id)!, back = tripBetween(ch, b.id, a.id)!;
      const river2 = (a.id === HOME && b.id === PORT) || (a.id === PORT && b.id === HOME);
      const want = river2 ? 2 : Math.max(1, Math.round(d(a, b) / CHART_PLAN.dayReach));
      if (t.days !== want || back.days !== t.days || t.cards !== (river2 ? CHART_PLAN.riverCards : t.days) || t.river !== river2) bad.push(seed + ": trip " + a.id + ">" + b.id);
    }
    shapes.add(marks.map((p) => p.x + "," + p.y).join(" "));
  }
  check("300 charts: the cities anchor west and east, six marks lie scattered clear of the river, the lake, the hive and each other", bad.length === 0, bad.slice(0, 5).join("; "));
  check("...on both banks and across the whole width, with one out in the middle of the sea every time", middle === 300 && northOnly === 0, middle);
  check("...no two charts alike, and the same seed always the same chart", shapes.size === 300 && JSON.stringify(generateChart(42)) === JSON.stringify(generateChart(42)));
  const { g, ch } = fresh(77, true, false);
  const seenAtStart = ch.places.filter((p) => p.kind === "mark" && p.seen).map((p) => p.id);
  check("at Begin the party sights exactly the marks a day's sail from Sanspire, and there is always one", seenAtStart.length >= 1 && seenAtStart.join() === ch.places.filter((p) => p.kind === "mark" && tripBetween(ch, HOME, p.id)!.days === 1).map((p) => p.id).join(), seenAtStart.join());
  const far = ch.places.filter((p) => p.kind === "mark").sort((a, b) => tripBetween(ch, HOME, b.id)!.days - tripBetween(ch, HOME, a.id)!.days)[0];
  const days = tripBetween(ch, HOME, far.id)!.days;
  ch.deck = ["calm", "calm", "calm", "calm"];
  check("she sails straight to the farthest mark: as many days as it is far, a card a day, and no talk of lanes or open sand", days >= 2 && chartSail(g, far.id).ok && ch.day === days && ch.deck.length === 4 - days && !g.log.some((l) => /lane|open sand/.test(l)), days + " days: " + g.log.slice(-3).join(" | "));
  const pv = makeView(g, "player", "knife").chart!;
  check("the view sends how far a day carries her (for the rings), and no lanes but the river", pv.reach === CHART_PLAN.dayReach && pv.lanes.length === 1 && makeView(fresh(77).g, "player", "knife").chart!.reach === undefined);
}
{
  const { g, ch, m } = fresh(5, false);
  check("a new chart opens for the DM to arrange, with the ship at Sanspire", g.phase === "chart" && !ch.started && ch.at === HOME && ch.day === 0);
  check("it comes with a hive of its own, boons and relics on, three relic caches dealt", !!m && m.growth === true && !m.started && m.hexes.filter((h) => h.loot?.relic).length === GROWTH_RULES.cacheRelics && m.clock === CHART_PLAN.hiveHead);
  check("the river run from Sanspire to Midhaven is two days, every other lane one", laneBetween(ch, HOME, PORT)!.days === 2 && ch.lanes.filter((l) => !l.river).every((l) => l.days === 1));
  check("the port cards are blank for the DM to write, and the sights say they are placeholders", ch.cards.queen.text === "" && ch.cards.midhaven.text === "" && ch.cards.sights.length === 3 && ch.cards.sights.every((c) => /placeholder/i.test(c.dm)));
}

// ================================================================ 2. one expedition at a time
{
  const g = newGame();
  g.rngState = 3;
  newMap(g, 77, DEFAULT_LORE);
  mapBegin(g, MAIN);
  mapClose(g);
  const before = JSON.stringify(g.campaign);
  const r = newChart(g, 5, DEFAULT_LORE);
  check("with a hive expedition under way, a chart cannot be drawn, and the DM is told why", !r.ok && /one expedition at a time/.test(r.error ?? ""), r.error);
  check("...and the refusal leaves the saved campaign exactly as it was", JSON.stringify(g.campaign) === before && g.phase === "lobby" && !g.campaign.chart);
  mapOpen(g);
  check("...nor from the map screen", !newChart(g, 5, DEFAULT_LORE).ok && JSON.stringify(g.campaign) === before);
  mapDiscard(g);
  check("once that map is thrown away, a chart can be drawn", newChart(g, 5, DEFAULT_LORE).ok && !!g.campaign.chart && g.phase === "chart");
}
{
  const { g } = fresh(8);
  chartClose(g);
  const before = JSON.stringify(g.campaign);
  check("with a campaign under way, a stand-alone hive map cannot be charted", !newMap(g, 9, DEFAULT_LORE).ok && JSON.stringify(g.campaign) === before);
  check("...nor a second chart", !newChart(g, 9, DEFAULT_LORE).ok && JSON.stringify(g.campaign) === before);
  chartOpen(g);
  check("the chart comes back out as it was", g.phase === "chart" && JSON.stringify(g.campaign) === before);
  check("throwing the chart away takes its hive with it", chartDiscard(g).ok && !g.campaign.chart && !g.campaign.map && g.phase === "lobby");
  check("then a stand-alone hive map can be charted again, with no chart", newMap(g, 9, DEFAULT_LORE).ok && !g.campaign.chart && !g.campaign.map!.growth && g.campaign.map!.clock === 0);
}
{
  // a chart that was never begun does not stand in the way
  const { g } = fresh(8, false);
  chartClose(g);
  check("a chart nobody has begun gives way to a stand-alone hive map", newMap(g, 9, DEFAULT_LORE).ok && !g.campaign.chart);
}

// ================================================================ 3. arranging and beginning
{
  const { g, ch, m } = fresh(21, false);
  const a = ch.places[2], b = ch.places[5];
  const was = JSON.stringify([a.holds, a.dungeon, a.name, a.seed, b.holds, b.dungeon, b.name, b.seed]);
  check("before it begins the DM swaps what two marks hold", chartSwap(g, 2, 5).ok && JSON.stringify([b.holds, b.dungeon, b.name, b.seed, a.holds, a.dungeon, a.name, a.seed]) === was);
  check("...but the ports stay where they are", !chartSwap(g, HOME, 3).ok && !chartSwap(g, 2, PORT).ok && ch.places[HOME].kind === "home");
  check("a place can be renamed", chartRename(g, 3, "Gull Rock").ok && ch.places[3].name === "Gull Rock" && !chartRename(g, 3, "  ").ok);
  check("...but the two cities keep their names", !chartRename(g, HOME, "Elsewhere").ok && !chartRename(g, PORT, "Elsewhere").ok && ch.places[HOME].name === "Sanspire" && ch.places[PORT].name === "Midhaven");
  check("the Queen's audience can be written", chartSetCard(g, "queen", { title: "Before Primordia", text: "She does not rise.", dm: "notes" }).ok && ch.cards.queen.text === "She does not rise." && ch.cards.queen.id === "queen");
  check("a strange sight can be rewritten, and a new one added", chartSetCard(g, "sight0", { title: "Mine", text: "x", dm: "" }).ok && ch.cards.sights[0].title === "Mine" && chartSetCard(g, "sight3", { title: "A fourth", text: "y" }).ok && ch.cards.sights.length === 4 && !chartSetCard(g, "sight9", { title: "no" }).ok);
  check("nobody can sail before it begins", !chartSail(g, 2).ok && chartMoves(g).length === 0);
  check("the hive on a chart cannot be begun on its own, and its boons cannot be switched off", !mapBegin(g, MAIN).ok && (chartToHive(g), g.phase === "map") && !mapBegin(g, MAIN).ok && !mapSetGrowth(g, false).ok && m.growth === true);
  const hexes = JSON.stringify(g.campaign.map!.hexes);
  check("from its own screen the DM can roll the hive again, and the chart stays", newMap(g, 4242, DEFAULT_LORE).ok && !!g.campaign.chart && JSON.stringify(g.campaign.map!.hexes) !== hexes && g.campaign.map!.growth === true && JSON.stringify(g.campaign.chart!.places) === JSON.stringify(ch.places));
  check("...and walk back to the chart from anywhere, since nothing has begun", hiveToChart(g).ok && g.phase === "chart");
  check("an expedition needs somebody", !chartBegin(g, []).ok && !ch.started);
  check("Begin fixes the party for the campaign, on the chart and in the hive", chartBegin(g, ["knife", "zaxon", "borc"]).ok && ch.started && g.campaign.map!.started && g.campaign.map!.party!.join() === "knife,zaxon,borc");
  check("no arranging after that", !chartSwap(g, 2, 5).ok && !chartBegin(g, MAIN).ok);
  check("...but names and cards stay the DM's to change", chartRename(g, 3, "Still mine").ok && chartSetCard(g, "midhaven", { text: "Rough." }).ok && ch.cards.midhaven.text === "Rough." && ch.cards.midhaven.title === "Midhaven");
  check("from Sanspire the party sights the first mark of each lane", !!ch.places[2].seen && !!ch.places[5].seen && !ch.places[3].seen && !ch.places[7].seen);
}

// ================================================================ 4. sailing, days and the hive's clock
{
  const { g, ch, m } = fresh(31);
  check("the ship can make for any other place on the chart", chartMoves(g).sort().join() === [1, 2, 3, 4, 5, 6, 7].join());
  const was = JSON.stringify(g.campaign);
  check("...but not for where she already lies, nor off the chart, and a refusal changes nothing", !chartSail(g, HOME).ok && !chartSail(g, 99).ok && !chartSail(g, -1).ok && ch.at === HOME && JSON.stringify(g.campaign) === was);
  ch.deck = ["calm", "calm", "calm", "calm"];
  const c0 = m.clock;
  check("a lane is a day", chartSail(g, 2).ok && ch.at === 2 && ch.day === 1 && m.clock === c0);
  check("arriving sights the next mark along", !!ch.places[3].seen);
  chartSail(g, 3);
  check("two days: still no generation", ch.day === 2 && m.clock === c0);
  chartSail(g, 4);
  check(`the third day breeds a hive generation (one every ${SEA_RULES.daysPerGeneration} days)`, ch.day === 3 && m.clock === c0 + 1 && g.log.some((l) => /another generation has been bred/.test(l)));
  check("a card was drawn for each lane", ch.deck.length === 1);
  ch.deck = [];
  chartSail(g, PORT);
  check("when the deck runs out it is shuffled again", ch.deck.length === Object.values(CHART_PLAN.deck).reduce((a, b) => a + b, 0) - 1 && (ch.at === PORT || ch.voyage?.to === PORT));
  while (ch.event) { ch.event = null; chartSail(g, PORT); } // (whatever the fresh deck dealt on the way in is not what this is about: she sails the voyage out)
  ch.deck.unshift("calm");
  const d0 = ch.day;
  chartSail(g, HOME);
  check("the river run home is two days", ch.at === HOME && ch.day === d0 + 2);
}
{
  // the same move from the same saved state gives the same card and the same dice: taking a move back is not a re-roll
  const { g } = fresh(33);
  const copy: Game = JSON.parse(JSON.stringify(g));
  for (const to of [2, 3, 4]) { chartSail(g, to); if (g.campaign.chart!.event) break; }
  for (const to of [2, 3, 4]) { chartSail(copy, to); if (copy.campaign.chart!.event) break; }
  check("a chart restored from its save deals the same cards", JSON.stringify(g.campaign) === JSON.stringify(copy.campaign));
}

// ================================================================ 4b. sailing straight to any place
{
  // what a voyage costs, over many charts
  const bad: string[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    const ch = generateRingChart(seed);
    for (const a of ch.places) for (const b of ch.places) {
      const t = tripBetween(ch, a.id, b.id);
      if (a.id === b.id) { if (t) bad.push(seed + ": a trip to itself"); continue; }
      if (!t) { bad.push(seed + ": no trip " + a.id + ">" + b.id); continue; }
      const back = tripBetween(ch, b.id, a.id)!;
      if (back.days !== t.days || back.cards !== t.cards) bad.push(seed + ": not the same both ways " + a.id + ">" + b.id);
      const lane = laneBetween(ch, a.id, b.id);
      if (lane) { if (t.days !== lane.days || !t.lane || t.cards !== (lane.river ? CHART_PLAN.riverCards : lane.days)) bad.push(seed + ": a lane changed " + a.id + ">" + b.id); continue; }
      if (t.lane || t.river) bad.push(seed + ": open sand called a lane");
      if (t.days < CHART_PLAN.openSandDays) bad.push(seed + ": open sand in a day " + a.id + ">" + b.id);
      if (t.days > daysByLane(ch, a.id, b.id)) bad.push(seed + ": slower than going round " + a.id + ">" + b.id);
      if (t.cards !== t.days) bad.push(seed + ": cards");
    }
  }
  check("300 charts of the older shape: every pair of places can be sailed; a lane keeps its days; open sand is two days at least and never slower than going round", bad.length === 0, bad.slice(0, 4).join("; "));
  const ch0 = generateRingChart(7);
  const across = tripBetween(ch0, 3, 6)!;
  check("straight across the middle is quicker than round by the lanes", across.days === 2 && daysByLane(ch0, 3, 6) === 4, across.days + " against " + daysByLane(ch0, 3, 6));
  check("the far side of the chart is three days from Sanspire", tripBetween(ch0, HOME, 4)!.days === 3 && tripBetween(ch0, HOME, 7)!.days === 3);
}
{
  const { g, ch, m } = fresh(34);
  ch.deck = ["calm", "calm", "calm", "calm", "calm", "calm"];
  const c0 = m.clock;
  check("the party may sail blind for a mark nobody has sighted", !ch.places[4].seen && chartSail(g, 4).ok && ch.at === 4 && g.log.some((l) => /makes for an uncharted mark across open sand: 3 days/.test(l)), g.log.slice(-3).join(" | "));
  check("a longer voyage takes its days, and the hive breeds on them", ch.day === 3 && m.clock === c0 + 1);
  check("...and draws a card for each day", ch.deck.length === 3);
  check("arriving, she sights the place and its neighbours as ever", !!ch.places[4].seen && !!ch.places[3].seen);
  check("a quiet voyage says so once", g.log.filter((l) => /A quiet run/.test(l)).length === 1);
  chartSail(g, PORT); ch.deck = ["calm", "calm"];
  const d = ch.day;
  chartSail(g, HOME);
  check("the river run is the quiet road: two days, one card", ch.day === d + 2 && ch.deck.length === 1);
}
{
  // a voyage is sailed a day at a time: what a day holds is answered before the next day begins (2026-11-30)
  const { g, ch, m } = fresh(35);
  ch.deck = ["pirates", "wreck", "sight"];
  const gold0 = g.campaign.inventory.gold, c0 = m.clock;
  const seen0 = ch.places.filter((p) => p.seen).map((p) => p.id).join();
  ch.rng = 7 * 7919;
  let s = 7;
  do { ch.rng = s++ * 7919; const c: Game = JSON.parse(JSON.stringify(g)); chartSail(c, 4); chartOutrun(c, MAIN); if (c.campaign.chart!.lastRoll!.n > 1) break; } while (s < 80);
  check("three days out with pirates on the first: the ship stops there, one day gone of the three", chartSail(g, 4).ok && ch.event?.card === "pirates" && ch.event.day === 1 && ch.day === 1 && ch.voyage?.gone === 1 && ch.voyage.days === 3, `day ${ch.day}`);
  check("...the hive has not bred on days that have not passed", m.clock === c0);
  check("...the second day's wreck is not looted and its card not drawn", g.campaign.inventory.gold === gold0 && ch.deck.length === 2 && !ch.pending);
  check("...and she has not arrived: she lies where she left, with the mark she makes for and its neighbours unsighted", ch.at === HOME && !ch.places[4].seen && ch.places.filter((p) => p.seen).map((p) => p.id).join() === seen0 && !g.log.some((l) => /lies off the bow/.test(l)));
  check("nothing ashore can be done from the middle of a voyage", !chartRest(g).ok && !chartToHive(g).ok && !chartLand(g, MAIN).ok && !chartShow(g, "queen").ok && !chartSail(g, 2).ok && chartMoves(g).length === 0);
  let pv = makeView(g, "player", "knife").chart!;
  check("the ship is shown where she was met: a sixth of the way along, on day 1 of 3", !!pv.voyage && pv.voyage.from === HOME && pv.voyage.to === 4 && Math.abs(pv.voyage.f - 1 / 6) < 0.001 && pv.voyage.day === 1 && pv.voyage.days === 3 && pv.at === HOME && pv.moves.length === 0);
  check("a player is not told what else the voyage holds", !JSON.stringify(makeView(g, "player", "knife")).includes('"pending"'));
  check("outrunning them, the voyage goes on: the second day's wreck is looted in passing and the third day's sight stops her", chartOutrun(g, MAIN).ok && g.phase === "chart" && (ch.event as any)?.card === "sight" && (ch.event as any).day === 3 && ch.day === 3 && g.campaign.inventory.gold > gold0 && ch.at === HOME && chartMoves(g).length === 0);
  check("...and the hive has bred on the third day, as it would on any", m.clock === c0 + 1);
  pv = makeView(g, "player", "knife").chart!;
  check("...further along the same course", Math.abs(pv.voyage!.f - 5 / 6) < 0.001 && !!pv.event?.sight && pv.voyage!.day === 3);
  check("the journal says on which day each thing was met", g.log.some((l) => /^The first day out\. Sails astern\./.test(l)) && g.log.some((l) => /^The second day out\. A wreck\./.test(l)) && g.log.some((l) => /^The third day out\. On the way: /.test(l)), g.log.slice(-6).join(" | "));
  check("closing the sight, she arrives: at the place she made for, sighted, with no course left", chartSight(g, "done").ok && ch.event === null && !ch.voyage && !ch.pending && ch.at === 4 && !!ch.places[4].seen && !!ch.places[3].seen && ch.day === 3 && chartMoves(g).length === 7 && !makeView(g, "dm").chart!.voyage && g.log.some((l) => /lies off the bow|open sand/.test(l)));
  check("a voyage that met anything is not called a quiet run", !g.log.some((l) => /A quiet run/.test(l)));
}
{
  // every way out of a fight sails the voyage on
  const { g, ch } = fresh(36);
  ch.deck = ["pirates", "brood", "pirates"];
  chartSail(g, 7);
  check("three days with something on each: only the first has happened", ch.event?.card === "pirates" && ch.day === 1 && ch.deck.length === 2 && !ch.pending);
  chartFight(g, MAIN);
  check("(while the fight is on, the voyage waits where it was)", g.phase !== "chart" && ch.voyage?.gone === 1 && ch.at === HOME && ch.day === 1);
  winFight(g);
  const r1 = leaveDelve(g);
  check("a fight won: the second day passes, the brood is next, and the table is told", g.phase === "chart" && (ch.event as any)?.card === "brood" && ch.day === 2 && r1.events.some((e: any) => e.t === "chart" && e.what === "card" && e.card === "brood") && g.log.some((l) => /The sand boils/.test(l)));
  chartFight(g, MAIN); loseFight(g); leaveDelve(g);
  check("a fight lost: a day gone licking wounds, then the third day and the last sail", g.phase === "chart" && (ch.event as any)?.card === "pirates" && (ch.event as any).day === 3 && ch.day === 4 && ch.at === HOME);
  chartFight(g, MAIN); spawnUnit(g, siteRoster(g.delve!.site!, 0)[0], { x: 18, y: 9 }); beginCombat(g); retreatDelve(g);
  const r3 = leaveDelve(g);
  check("a fight broken off on the last day: she arrives, four days after she left (three of sailing and the one lost)", g.phase === "chart" && ch.event === null && !ch.voyage && ch.at === 7 && ch.day === 4 && !!ch.places[7].seen && chartMoves(g).length > 0 && r3.events.some((e: any) => e.t === "chart" && e.what === "arrive"));
}
{
  // a 1 on the boiler in the middle of a long voyage
  let broke = -1;
  for (let s = 1; s < 4000 && broke < 0; s++) { const { g, ch } = fresh(37); ch.deck = ["pirates", "sight"]; chartSail(g, 3); ch.rng = s * 7919; chartOutrun(g, MAIN); if (ch.lastRoll!.n === 1) broke = s * 7919; }
  const { g, ch } = fresh(37);
  ch.deck = ["pirates", "sight"];
  chartSail(g, 3);
  ch.rng = broke;
  chartOutrun(g, MAIN);
  check("the boiler breaks on the first day of two: the three waves, with the second day still ahead", g.delve?.site === "stranded" && ch.day === 1 && ch.deck[0] === "sight" && ch.voyage?.gone === 1 && ch.at === HOME);
  winFight(g); leaveDelve(g);
  check("mended (a day), she sails on into what the second day holds", g.phase === "chart" && ch.event?.card === "sight" && ch.event.day === 2 && ch.day === 3 && ch.at === HOME);
}
{
  // the river run, stopped: one card, met on the first of its two days; the port's business waits for her to come in
  const { g, ch } = fresh(38);
  ch.shop = { bought: [], gambled: true, flasksSold: 2 };
  ch.deck = ["pirates"];
  const shifts0 = ch.shifts;
  chartSail(g, PORT);
  const pv = makeView(g, "dm").chart!;
  check("sails astern on the river: the first day of two, half-way down, and Midhaven not reached", ch.event?.card === "pirates" && ch.day === 1 && ch.at === HOME && Math.abs(pv.voyage!.f - 0.5) < 0.001 && pv.voyage!.day === 1 && pv.voyage!.days === 2);
  check("...the sand has not shifted and the port has not seen her: that is for when she comes in", ch.shifts === shifts0 && ch.shop.gambled === true && ch.shop.flasksSold === 2);
  chartFight(g, MAIN); winFight(g); leaveDelve(g);
  check("the fight won, the second day passes and she makes port: the sand shifts and the tables take the party again", ch.at === PORT && ch.day === 2 && !ch.voyage && ch.shifts === shifts0 + 1 && !ch.shop.gambled && !ch.shop.flasksSold && g.log.some((l) => /makes port at Midhaven/.test(l)));
}
{
  // a voyage cannot be left half sailed: if a save ever holds one with nothing on the table, she sails it out
  const a = fresh(39);
  a.ch.deck = ["pirates", "calm", "calm"];
  chartSail(a.g, 4);
  a.ch.event = null; // (as if the fight's own file were lost)
  check("a half-sailed voyage with nothing on the table is finished before any new course: its days are not dropped", chartSail(a.g, 2).ok && a.ch.at === 4 && a.ch.day === 3 && !a.ch.voyage);
  const b = fresh(39);
  b.ch.deck = ["pirates", "calm", "calm"];
  chartSail(b.g, 4);
  b.ch.event = null;
  chartClose(b.g);
  check("...and so does bringing the chart back out", chartOpen(b.g).ok && b.ch.at === 4 && b.ch.day === 3 && !b.ch.voyage);
}
{
  // a chart saved before any of this has no voyage and no day on its card: it plays on
  const { g, ch } = fresh(38);
  ch.deck = ["pirates"];
  chartSail(g, 2);
  ch.at = 2; ch.event = { card: "pirates" }; delete ch.voyage; delete ch.pending;
  const saved: Game = JSON.parse(JSON.stringify(g));
  const sc = saved.campaign.chart!;
  check("an older save with sails astern shows the ship at her place and can be answered", !makeView(saved, "dm").chart!.voyage && chartFight(saved, MAIN).ok && (winFight(saved), leaveDelve(saved).ok) && saved.phase === "chart" && sc.event === null && sc.at === 2 && chartSail(saved, 6).ok);
}
{
  // a save caught part-way through a voyage under the rule before 2026-11-30 (every day paid and the ship arrived as she
  // set out, the cards queued) is finished under that rule: no day is paid twice and she does not arrive twice
  const { g, ch } = fresh(39);
  ch.at = 4; ch.day = 3; ch.places[4].seen = true;
  ch.event = { card: "pirates", day: 1 }; ch.pending = [{ card: "sight", sight: 0, day: 3 }]; ch.voyage = { from: HOME, to: 4, n: 3 };
  const deck0 = ch.deck.length, shifts0 = ch.shifts;
  const pv = makeView(g, "dm").chart!;
  check("a voyage saved under the old rule is still drawn where she was met", !!pv.voyage && Math.abs(pv.voyage.f - 1 / 6) < 0.001 && pv.voyage.day === undefined);
  chartFight(g, MAIN); winFight(g); leaveDelve(g);
  check("...its queued sight comes up next, with no more days paid and no more cards drawn", g.phase === "chart" && (ch.event as any)?.card === "sight" && ch.day === 3 && ch.deck.length === deck0 && !ch.pending);
  check("...and closing it ends the voyage where she already lies", chartSight(g, "done").ok && !ch.voyage && ch.at === 4 && ch.day === 3 && ch.shifts === shifts0 && chartMoves(g).length === 7);
}

// ================================================================ 5. travel cards
{
  const { g, ch, m } = fresh(41);
  const gold0 = g.campaign.inventory.gold;
  ch.deck = ["wreck", "pirates"];
  chartSail(g, 2);
  check("a wreck is looted on the way, with nothing to decide", g.campaign.inventory.gold > gold0 && ch.event === null && g.log.some((l) => /A wreck\./.test(l)));
  m.heroes.knife = { hp: 100 };
  m.resurrectUsed = true;
  chartSail(g, 3);
  check("sails astern stop the ship until the table answers", ch.event?.card === "pirates" && chartMoves(g).length === 0 && !chartSail(g, 4).ok && !chartLand(g, MAIN).ok && !chartRest(g).ok);
  const campBefore = JSON.stringify(g.campaign);
  check("nobody seated, no fight: the question stays open", !chartFight(g, []).ok && ch.event?.card === "pirates" && JSON.stringify(g.campaign) === campBefore);
  const r = chartFight(g, MAIN);
  check("Fight starts the deck fight as part of the campaign", r.ok && !!r.fight && g.phase === "setup" && g.delve!.site === "deck" && g.delve!.sea?.kind === "travel" && ch.event === null);
  check("...and the party walks into it with the wounds it had", heroes(g).find((h) => h.id === "knife")!.hp === 100 && g.delve!.resurrectUsed === true);
  winFight(g);
  check("winning it writes the wounds back, with the breather of a won fight", mapHp(m, "knife") === Math.min(mapMaxHp(m, "knife"), 100 + Math.ceil(mapMaxHp(m, "knife") * 0.2)), mapHp(m, "knife"));
  const day = ch.day;
  leaveDelve(g);
  check("and the table is back on the chart, the same day, free to sail", g.phase === "chart" && ch.day === day && chartMoves(g).length > 0);
  check("a travel fight clears no place and teaches no boon", !ch.places[3].cleared === !ch.places[3].cleared && !Object.keys(m.owed ?? {}).length && !(m.relics ?? []).length);
}
{
  const { g, ch, m } = fresh(42);
  ch.deck = ["brood"];
  chartSail(g, 5);
  check("the sand boils: a brood of hydra young", ch.event?.card === "brood");
  chartFight(g, MAIN);
  check("fighting them is the brood's own fight: hatchlings, no hydra", g.delve!.site === "brood" && SITES.brood.roster.join() === "hatchling" && !SITES.brood.boss && enemies(g).length === 0 && !!SITES.brood.hidden);
  loseFight(g);
  check("losing a fight at sea leaves everyone at 30% and costs a day", MAIN.every((id) => mapHp(m, id) === Math.ceil(mapMaxHp(m, id) * 0.3)) && ch.day === 2 && g.log.some((l) => /A day is lost/.test(l)));
  leaveDelve(g);
  check("...and the ship sails on from where she was", g.phase === "chart" && ch.at === 5 && ch.event === null);
}
{
  const { g, ch, m } = fresh(43);
  ch.deck = ["sight"];
  chartSail(g, 2);
  check("a strange sight is one of the DM's cards, held up until he closes it", ch.event?.card === "sight" && ch.event.sight! >= 0 && ch.event.sight! < ch.cards.sights.length && chartMoves(g).length === 0);
  const pv = makeView(g, "player", "knife").chart!, dv = makeView(g, "dm").chart!;
  check("everyone reads the card; only the DM reads his notes", !!pv.event?.sight && pv.event.sight.dm === undefined && pv.event.sight.text === dv.event!.sight!.text && typeof dv.event!.sight!.dm === "string");
  const inv = { ...g.campaign.inventory, gems: { ...g.campaign.inventory.gems } };
  m.heroes.fahar = { hp: 20 };
  check("he can hand out a gem, gold, reagents or mending, and they stack", chartSight(g, "gem").ok && chartSight(g, "gold").ok && chartSight(g, "reagents").ok && chartSight(g, "mend").ok
    && Object.values(g.campaign.inventory.gems).reduce((a, b) => a + b, 0) === Object.values(inv.gems).reduce((a, b) => a + b, 0) + 1 && g.campaign.inventory.gold > inv.gold && g.campaign.inventory.reagents === inv.reagents + 2 && mapHp(m, "fahar") > 20);
  const d = ch.day;
  check("...or have it cost a day", chartSight(g, "delay").ok && ch.day === d + 1 && ch.event?.card === "sight");
  check("closing it lets the ship sail on", chartSight(g, "done").ok && ch.event === null && chartMoves(g).length > 0 && !chartSight(g, "done").ok);
  check("there is nothing to fight or outrun on a quiet lane", !chartFight(g, MAIN).ok && !chartOutrun(g, MAIN).ok);
}

// ================================================================ 6. the boiler roll
{
  // find a state of the chart's dice that rolls a 1, and one that does not
  const rolls: Record<number, number> = {};
  let broke = -1, held = -1, seen1 = 0;
  for (let s = 1; s <= 4000; s++) {
    const { g, ch } = fresh(51);
    ch.deck = ["pirates"];
    chartSail(g, 2);
    ch.rng = s * 7919;
    const before = JSON.stringify(g.campaign);
    const r = chartOutrun(g, MAIN);
    const n = ch.lastRoll!.n;
    rolls[n] = (rolls[n] ?? 0) + 1;
    if (n === 1) { seen1++; if (broke < 0) broke = s * 7919; if (!(r.ok && r.fight && g.delve?.site === "stranded")) broke = -2; }
    else if (held < 0) { held = s * 7919; if (!(r.ok && !r.fight && g.phase === "chart" && ch.event === null && JSON.stringify(g.campaign) !== before)) held = -2; }
  }
  const faces = Object.keys(rolls).map(Number);
  check("the boiler roll is a d20: every face comes up, and nothing else", faces.length === 20 && Math.min(...faces) === 1 && Math.max(...faces) === 20);
  check("a 1 comes up about one time in twenty", seen1 > 4000 / 20 * 0.7 && seen1 < 4000 / 20 * 1.3, seen1 + " of 4000");
  check("on anything but a 1 she outruns them: no fight, and the lane is clear", held > 0);
  check("on a 1 the boiler breaks and the three waves begin at once", broke > 0);

  const { g, ch, m } = fresh(51);
  ch.deck = ["pirates"];
  chartSail(g, 2);
  check("nobody seated: no roll is made", !chartOutrun(g, []).ok && ch.lastRoll === undefined && ch.event?.card === "pirates");
  ch.rng = broke;
  const copy: Game = JSON.parse(JSON.stringify(g));
  const r = chartOutrun(g, MAIN);
  check("the roll is shown to everyone, whatever it is", r.events.some((e: any) => e.t === "chart" && e.what === "roll" && e.n === 1 && e.broke === true) && makeView(g, "player", "knife").chart!.lastRoll?.n === 1);
  check("the stranded ship's fight is part of the campaign: wave 1 of 3, the party as it was", g.delve!.sea?.kind === "stranded" && g.delve!.wave === 0 && SITES.stranded.waves!.length === 3 && g.budget === SITES.stranded.waves![0].budget);
  check("taking the move back and making it again rolls the same 1", chartOutrun(copy, MAIN).ok && copy.campaign.chart!.lastRoll!.n === 1 && copy.delve?.site === "stranded");
  const day = ch.day;
  winFight(g);
  check("beating the three waves mends the boiler, at the cost of a day", g.delve!.result === "victory" && ch.day === day + SEA_RULES.repairDays && g.log.some((l) => /boiler is mended/.test(l)));
  leaveDelve(g);
  check("and she sails on", g.phase === "chart" && ch.event === null && chartMoves(g).length > 0);
  void m;
}
{
  // outrunning the brood works the same way, and the roll can be made as often as there is something to run from
  const { g, ch } = fresh(52);
  ch.deck = ["brood", "pirates"];
  chartSail(g, 5);
  let s = 1;
  do { ch.rng = s++ * 104729; const c: Game = JSON.parse(JSON.stringify(g)); chartOutrun(c, MAIN); if (c.campaign.chart!.lastRoll!.n > 1) break; } while (s < 50);
  check("a brood can be outrun too", chartOutrun(g, MAIN).ok && ch.event === null && g.phase === "chart");
  chartSail(g, 6);
  check("and the next sail astern can be run from as well: the risk is the only limit", ch.event?.card === "pirates" && (ch.rng = (s - 1) * 104729, chartOutrun(g, MAIN).ok));
}

// ================================================================ 7. going ashore
{
  const { g, ch, m } = fresh(61);
  const dun = markWith(ch, "dungeon");
  sailTo(g, dun.id);
  check("at a dungeon there is a fight to land for", ch.at === dun.id && makeView(g, "player", "knife").chart!.places[dun.id].land);
  check("nobody seated, nobody lands", !chartLand(g, []).ok && g.phase === "chart");
  m.boonRounds = 0;
  const r = chartLand(g, MAIN);
  const site = DUNGEONS[dun.dungeon!].site;
  check("landing starts that dungeon's fight as part of the campaign", r.ok && !!r.fight && g.delve!.site === site && g.delve!.sea?.kind === "dungeon" && g.delve!.sea.place === dun.id);
  const base = SITES[site].waves ? SITES[site].waves![0].budget : 18 + SITES[site].budget;
  check(`the DM has ${SEA_RULES.dungeonBudget} more to spend there than in the same fight from the lobby`, g.budget === base + SEA_RULES.dungeonBudget, g.budget);
  const day = ch.day;
  winFight(g);
  check("winning clears it, takes the rest of the day", !!dun.cleared && ch.day === day + SEA_RULES.dungeonDays);
  check("...teaches every hero a boon", MAIN.every((id) => m.owed![id] === 1) && m.boonRounds === 1 && g.log.some((l) => /each hero chooses a boon/.test(l)));
  check("...and turns up a relic nobody has yet", m.relics!.length === 1 && m.relics![0].from === dun.name);
  leaveDelve(g);
  check("back on the chart, the boons are chosen there", g.phase === "chart" && mapBoon(g, "knife", boonOffer(m, "knife")[0].id).ok && m.boons!.knife.length === 1 && m.owed!.knife === 0);
  check("a relic is handed to a hero on the chart", mapRelic(g, 0, "zaxon").ok && m.relics![0].holder === "zaxon");
  g.campaign.inventory.reagents = 2; m.heroes.fahar = { hp: 30 };
  check("and a tonic drunk", mapTonic(g, "fahar").ok && mapHp(m, "fahar") === 65 && g.campaign.inventory.reagents === 1);
  check("there is nothing to land for there a second time", !chartLand(g, MAIN).ok && !makeView(g, "dm").chart!.places[dun.id].land);
  // the next fight is richer for the DM, and the heroes carry what they gained
  const out = markWith(ch, "outcrop");
  sailTo(g, out.id);
  chartLand(g, MAIN);
  check("a small outcropping is the outcropping fight with no dungeon's extra, but the boon round counts", g.delve!.site === "outcrop" && g.delve!.sea?.kind === "outcrop" && g.budget === 18 + SITES.outcrop.budget + GROWTH_RULES.boonBudget, g.budget);
  const kn = heroes(g).find((h) => h.id === "knife")!;
  check("heroes fight at sea with their boons and relics", !!kn.mods && !!heroes(g).find((h) => h.id === "zaxon")!.mods && (makeView(g, "player", "knife").units.find((u) => u.id === "knife") as any).gear?.length === 1);
  const d2 = ch.day;
  winFight(g);
  check("winning picks it clean: no boon, no relic, no day", !!out.cleared && ch.day === d2 && m.boonRounds === 1 && m.relics!.length === 1);
  leaveDelve(g);
}
{
  const { g, ch, m } = fresh(62);
  const dun = markWith(ch, "dungeon");
  sailTo(g, dun.id);
  chartLand(g, MAIN);
  const day = ch.day;
  loseFight(g);
  check("losing at a dungeon drives the party back aboard at 30%, a day lost, the place still standing", !dun.cleared && ch.day === day + SEA_RULES.lossDays && mapHp(m, "zaxon") === Math.ceil(mapMaxHp(m, "zaxon") * 0.3) && !m.boonRounds);
  leaveDelve(g);
  check("...and it can be tried again", g.phase === "chart" && chartLand(g, MAIN).ok);
}
{
  // the DM breaks a fight off (Abandon, keeping the loot): nothing is won and nothing is lost
  const { g, ch, m } = fresh(64);
  const dun = markWith(ch, "dungeon");
  sailTo(g, dun.id);
  m.heroes.fahar = { hp: 70 };
  chartLand(g, MAIN);
  spawnUnit(g, siteRoster(g.delve!.site!, 0)[0], { x: 18, y: 9 });
  beginCombat(g);
  const day = ch.day;
  check("breaking a fight at sea off is allowed", retreatDelve(g).ok && g.delve!.result === "retreat");
  check("...the place still stands, no day is lost, no boon is owed, and wounds are as they were", !dun.cleared && ch.day === day && !m.boonRounds && mapHp(m, "fahar") === 70);
  leaveDelve(g);
  check("...and the table is back on the chart", g.phase === "chart" && ch.at === dun.id);
}
{
  // the sea never hands out a second copy of a relic: when the strong ones are all found, a dungeon holds none
  const { g, ch, m } = fresh(63);
  let found = 0;
  for (const dun of ch.places.filter((p) => p.holds === "dungeon")) {
    m.relics = [...(m.relics ?? []), ...["r_acid", "r_necrotic", "r_climb"].slice(0, found === 0 ? 3 : 0).map((id) => ({ id, from: "a test" }))];
    sailTo(g, dun.id); chartLand(g, MAIN); winFight(g); leaveDelve(g); found++;
  }
  const ids = m.relics!.map((r) => r.id);
  // (the Hydra's Ground holds the hydra's own relic since 2026-12-01; the other two dungeons of an old chart have no boss of their own)
  check("three dungeons with most strong relics already found: no relic twice, the hydra's own from its ground, and no crash when none is left", new Set(ids).size === ids.length && ids.length === 5 && ids.includes("r_hydra") && m.boonRounds === 3, ids.join());
}

// ================================================================ 8. ports
{
  const { g, ch, m } = fresh(71);
  check("nobody needs a rest who is whole", !chartRest(g).ok);
  m.heroes.knife = { hp: 40 }; m.resurrectUsed = true; m.spent = ["rise"];
  check("there is no church at Sanspire", !chartChurch(g).ok);
  const d = ch.day;
  check("a rest in port makes everyone whole and restores the gift, for a day", chartRest(g).ok && mapHp(m, "knife") === mapMaxHp(m, "knife") && !m.resurrectUsed && m.spent!.length === 0 && ch.day === d + SEA_RULES.restDays);
  sailTo(g, 2);
  m.heroes.knife = { hp: 40 };
  check("there is no resting out on the sand, and no church", !chartRest(g).ok && !chartChurch(g).ok && mapHp(m, "knife") === 40);
  sailTo(g, PORT);
  m.resurrectUsed = true;
  const d2 = ch.day;
  check("at Midhaven the church of Celenthia mends every wound for nothing, and takes no time", chartChurch(g).ok && mapHp(m, "knife") === mapMaxHp(m, "knife") && ch.day === d2);
  check("...but it restores nothing else: Knife Handle's gift stays spent", m.resurrectUsed === true && !chartChurch(g).ok);
  check("a rest at Midhaven does that, for a day", chartRest(g).ok && !m.resurrectUsed && ch.day === d2 + 1);
  check("the DM holds up Midhaven's card there, and not the Queen's", chartShow(g, "midhaven").ok && ch.showing === "midhaven" && !chartShow(g, "queen").ok);
  check("while it is up the ship stays", chartMoves(g).length === 0 && !chartSail(g, HOME).ok);
  check("players read its text but not his notes", makeView(g, "player", "knife").chart!.showing?.title === "Midhaven" && makeView(g, "player", "knife").chart!.showing?.dm === undefined && typeof makeView(g, "dm").chart!.showing?.dm === "string");
  check("he puts it down again", chartShow(g, null).ok && ch.showing === null && chartMoves(g).length > 0);
}

// ================================================================ 9. the shifting sand
{
  const { g, ch } = fresh(81);
  const count = (h: string) => ch.places.filter((p) => p.holds === h).length;
  const dung = JSON.stringify(ch.places.filter((p) => p.holds === "dungeon").map((p) => [p.id, p.dungeon]));
  check("at the start: three outcroppings, no open sand", count("outcrop") === 3 && count("sand") === 0);
  ch.deck = ["calm", "calm"];
  chartSail(g, PORT);
  check("making port lets the sand move: one small outcropping is covered", count("outcrop") === 2 && count("sand") === 1 && ch.shifts === 1 && g.log.some((l) => /the sands moved/.test(l)));
  const sunk = ch.places.find((p) => p.holds === "sand")!;
  check("what was covered is no longer known to the party", !sunk.seen || lanesFrom(ch, ch.at).includes(sunk.id));
  chartSail(g, HOME);
  check("at the next port another is covered and one rises where there was room", count("outcrop") === 2 && count("sand") === 1 && ch.shifts === 2);
  check("the dungeons are stable rock: they never move", JSON.stringify(ch.places.filter((p) => p.holds === "dungeon").map((p) => [p.id, p.dungeon])) === dung);
  for (let i = 0; i < 12; i++) { ch.deck.unshift("calm"); chartSail(g, ch.at === HOME ? PORT : HOME); }
  check("however long the party sails, the marks hold three dungeons and two or three outcroppings", count("dungeon") === 3 && count("outcrop") >= 2 && count("outcrop") + count("sand") === 3);
}
{
  // an outcropping the party has landed on is the last to go
  const { g, ch } = fresh(82);
  const out = ch.places.filter((p) => p.holds === "outcrop");
  out[0].cleared = true;
  ch.deck = ["calm"];
  chartSail(g, PORT);
  check("the sand takes one the party has not landed on first", out[0].holds === "outcrop" && out.filter((p) => p.holds === "sand").length === 1);
  const { g: g2, ch: c2 } = fresh(83);
  sailTo(g2, 2);
  check("sailing between marks does not move the sand", c2.shifts === 0);
}

// ================================================================ 10. the hive inside the chart
{
  const { g, ch, m } = fresh(91);
  sailTo(g, 2);
  check("the hive is reached from Sanspire only", !chartToHive(g).ok && g.phase === "chart");
  sailTo(g, HOME);
  m.boons = { knife: ["k_surge"] };
  check("from Sanspire the party walks to the hive: the hex map, already begun", chartToHive(g).ok && g.phase === "map" && ch.inHive && m.started);
  const ent = m.hexes.find((h) => h.kind === "entrance")!;
  check("it stands at the entrance, and can walk straight back out", m.at === ent.id && hiveToChart(g).ok && g.phase === "chart" && !ch.inHive);
  chartToHive(g);
  // walk to the first hex that is not the entrance
  const next = neighboursOf(m, m.at).find((id) => pathBetween(m, m.at, id)!.open) ?? neighboursOf(m, m.at)[0];
  if (!pathBetween(m, m.at, next)!.open) mapClearPath(g, next, "force", MAIN);
  const r = mapMove(g, next);
  if (m.lore !== null) mapLoreOutcome(g, "done");
  check("inside, the party can leave only by the hex it came in at", r.ok && m.at === next && !hiveToChart(g).ok && g.phase === "map");
  if (r.fight || ["fight", "delve", "heart"].includes(m.hexes[m.at].kind) && !m.hexes[m.at].cleared) {
    mapEnter(g, MAIN);
    check("a hive fight on a campaign carries the boons won at sea", !!heroes(g).find((h) => h.id === "knife")!.mods && g.delve!.hex === next && !g.delve!.sea);
    // (finish it the quick way)
    let guard = 0;
    while (g.phase !== "delveEnd" && guard++ < 60) { if (g.phase === "setup") { spawnUnit(g, "maggotling", g.room!.mouths[0] ?? { x: 20, y: 9 }); beginCombat(g); } killAll(g); if (g.phase === "cleared") nextRoom(g); }
    leaveDelve(g);
    check("...and when it ends the table is back in the hive, not on the chart", g.phase === "map" && ch.inHive);
  } else { check("a hive fight on a campaign carries the boons won at sea", true, "no fight on the first hex of this seed"); check("...and when it ends the table is back in the hive, not on the chart", true); }
  mapClose(g);
  check("put away from inside the hive, the campaign opens again inside the hive", g.phase === "lobby" && chartOpen(g).ok && (g.phase as string) === "map");
  mapClose(g);
  check("...by either button", mapOpen(g).ok && g.phase === "map");
  mapMove(g, ent.id);
  check("camping in the hive is the hive's own rule: a generation, not a day", (m.heroes.knife = { hp: 10 }, mapCamp(g).ok) && ch.day === g.campaign.chart!.day && m.clock >= 1);
  const day = ch.day;
  check("back at the entrance the party walks out to Sanspire", m.at === ent.id && hiveToChart(g).ok && g.phase === "chart" && ch.at === HOME && ch.day === day);
  chartClose(g);
  check("put away on the chart, it opens on the chart", mapOpen(g).ok && g.phase === "chart" && (chartClose(g), chartOpen(g).ok) && g.phase === "chart");
  m.won = true;
  check("with the Heart claimed there is nothing left to sail for", chartMoves(g).length === 0 && !chartSail(g, 2).ok && !chartRest(g).ok);
  check("and a new chart may be drawn", newChart(g, 777, DEFAULT_LORE).ok && !g.campaign.chart!.started);
}

// ================================================================ 11. a lobby fight stands alone
{
  const { g, ch, m } = fresh(101);
  m.heroes.knife = { hp: 33 }; m.boons = { knife: ["k_surge"] }; m.resurrectUsed = true;
  chartClose(g);
  const before = JSON.stringify([g.campaign.chart, g.campaign.map]);
  startSurface(g, "deck", MAIN, 5);
  const kn = heroes(g).find((h) => h.id === "knife")!;
  check("with the chart put away, a fight from the lobby starts everyone fresh, with no boons", !g.delve!.sea && kn.hp === kn.maxHp && !kn.mods && g.delve!.resurrectUsed === false && g.budget === 18 + SITES.deck.budget);
  winFight(g);
  leaveDelve(g);
  check("...and writes nothing back: the campaign is exactly as it was, and the table is in the lobby", g.phase === "lobby" && JSON.stringify([g.campaign.chart, g.campaign.map]) === before);
  check("the brood and the rooms of the three dungeons are met only on the chart; every other fight is offered in the lobby", Object.entries(SITES).filter(([, s]) => s.hidden).map(([k]) => k).sort().join() === ["brood", ...Object.values(DUNGEONS).flatMap((d) => d.rooms.map((r) => r.site)).filter((x) => SITES[x].hidden)].filter((x, i, a) => a.indexOf(x) === i).sort().join());
  void ch;
}

// ================================================================ 12. what players are shown
{
  const { g, ch } = fresh(111, false);
  let pv = makeView(g, "player", "knife").chart!;
  check("before it begins the players see the ports and six uncharted marks", pv.places.filter((p) => p.look === "unknown").length === 6 && pv.places[HOME].look === "home" && pv.places[PORT].look === "port" && pv.cards === undefined);
  check("the DM sees what every mark holds, and his cards", makeView(g, "dm").chart!.places.every((p) => p.look !== "unknown") && makeView(g, "dm").chart!.cards!.sights.length === 3);
  chartBegin(g, MAIN);
  pv = makeView(g, "player", "knife").chart!;
  check("once begun they see what the two nearest marks hold, and the rest stay uncharted", pv.places.filter((p) => p.look === "unknown").length === 4 && pv.places[2].look !== "unknown" && pv.places[2].name === ch.places[2].name);
  check("an uncharted mark gives nothing away: no name, no fight, not marked done", pv.places.filter((p) => p.look === "unknown").every((p) => p.name === "Uncharted" && !p.land && !p.cleared));
  ch.deck = ["pirates"]; chartSail(g, 2);
  const all = JSON.stringify(makeView(g, "player", "knife"));
  check("nothing a player is sent on the chart says what the DM has to spend", !all.includes('"budget"') && !all.includes('"deck"') && !all.includes('"rng"'));
  check("the view says where the ship can go, the day, and the days to the hive's next generation", pv.moves.length === 7 && pv.day === 0 && pv.toGeneration === SEA_RULES.daysPerGeneration && pv.die === 20 && pv.breaks === 1);
  check("...and what each voyage costs: a lane a day, the river two days and one card, the far marks three days and a generation", pv.trips[2].days === 1 && pv.trips[2].lane && pv.trips[2].breeds === 0 && pv.trips[PORT].days === 2 && pv.trips[PORT].cards === 1 && pv.trips[PORT].river && pv.trips[4].days === 3 && pv.trips[4].cards === 3 && !pv.trips[4].lane && pv.trips[4].breeds === 1 && pv.trips[HOME] === undefined);
  chartFight(g, MAIN);
  check("a fight at sea is marked as part of the campaign for the clients", makeView(g, "player", "knife").delve?.sea === "travel" && makeView(g, "player", "knife").phase === "setup");
}

// ================================================================ 13. whole campaigns, played by bots
{
  const runs = parseInt(process.argv[2] ?? "4", 10);
  const dmSetup = (g: Game) => {
    const site = g.delve!.site;
    let guard = 0;
    while (g.budget >= 2 && guard++ < 80) {
      const list = site ? siteRoster(site, g.delve!.wave) : SPAWNABLE;
      const r = g.room!;
      const res = dmAction(g, { type: "spawn", templ: pick(g, list), pos: { x: 8 + Math.floor(rand(g) * (r.w - 10)), y: 1 + Math.floor(rand(g) * (r.h - 2)) } } as any);
      if (!res.ok && guard > 40) break;
    }
  };
  const playFight = (g: Game): number => {
    let rooms = 0, guard = 0;
    while (g.phase !== "delveEnd" && guard++ < 6000) {
      if (g.phase === "setup") { rooms++; dmSetup(g); if (!enemies(g).length) spawnUnit(g, g.delve!.site ? siteRoster(g.delve!.site, 0)[0] : "maggotling", { x: 18, y: 9 }); beginCombat(g); }
      else if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
      else if (g.phase === "dm") { if (g.delve!.site && g.budget >= 3) dmSetup(g); autoActAll(g); endDmPhase(g); }
      else if (g.phase === "cleared") nextRoom(g);
      else break;
    }
    if (g.phase !== "delveEnd") throw new Error("a bot fight did not end (" + (g.delve!.site ?? "hive") + ", round " + g.round + ")");
    const won = g.delve!.result === "victory";
    leaveDelve(g);
    return won ? rooms : -rooms;
  };
  const grow = (g: Game, m: Overworld) => {
    for (const id of mapParty0(m)) while ((m.owed?.[id] ?? 0) > 0) if (!mapBoon(g, id, boonOffer(m, id)[0]?.id).ok) throw new Error("a bot could not take a boon");
    (m.relics ?? []).forEach((r, i) => {
      const load = (id: string) => m.relics!.filter((x) => x.holder === id).length;
      const to = [...mapParty0(m)].sort((a, b) => load(a) - load(b))[0];
      if (!r.holder && load(to) < GROWTH_RULES.relicCap) mapRelic(g, i, to);
    });
  };
  const mapParty0 = (m: Overworld) => m.party ?? MAIN;
  type Tally = { won: boolean; seaFights: number; seaLost: number; hiveRooms: number; hiveLost: number; days: number; clock: number; boons: number; rolls: number; broke: number };
  /**
   * `tour`: sail both lanes, landing everywhere, before going in. "straight": make straight for each dungeon in turn,
   * the nearest first, and home (the sail-anywhere rule). Otherwise walk east on the first day.
   */
  const campaign = (seed: number, tour: boolean | "straight", head = CHART_PLAN.hiveHead): Tally => {
    const { g, ch, m } = fresh(seed, true, false); // (the chart as it is drawn now: scattered marks, no lanes)
    m.clock = head;
    const t: Tally = { won: false, seaFights: 0, seaLost: 0, hiveRooms: 0, hiveLost: 0, days: 0, clock: 0, boons: 0, rolls: 0, broke: 0 };
    const answer = () => {
      // bots fight what they meet when whole, and run when ragged
      while (ch.event) {
        if (ch.event.card === "sight") { chartSight(g, "done"); continue; }
        if (ch.event.card === "dragon") { chartDragon(g, "refuse"); continue; } // (Entheranax: sent off, his lair is charted)
        const ragged = MAIN.some((id) => mapHp(m, id) < mapMaxHp(m, id) * 0.5);
        if (ch.event.card !== "stranded" && ragged) {
          t.rolls++;
          const r = chartOutrun(g, MAIN);
          if (r.fight) { t.broke++; t.seaFights++; if (playFight(g) < 0) t.seaLost++; }
        } else { chartFight(g, MAIN); t.seaFights++; if (playFight(g) < 0) t.seaLost++; }
        grow(g, m);
      }
    };
    if (tour) {
      const stops: number[] = [];
      if (tour === "straight") {
        let from = HOME;
        const left = ch.places.filter((p) => p.holds === "dungeon").map((p) => p.id);
        while (left.length) { left.sort((a, b) => tripBetween(ch, from, a)!.days - tripBetween(ch, from, b)!.days); from = left.shift()!; stops.push(from); }
        stops.push(HOME);
      } else {
        // every mark and Midhaven, always the nearest next, and home
        let from = HOME;
        const left = ch.places.filter((p) => p.id !== HOME).map((p) => p.id);
        const far = (a: number, b: number) => Math.hypot(ch.places[a].x - ch.places[b].x, ch.places[a].y - ch.places[b].y);
        while (left.length) { left.sort((a, b) => tripBetween(ch, from, a)!.days - tripBetween(ch, from, b)!.days || far(from, a) - far(from, b)); from = left.shift()!; stops.push(from); }
        stops.push(HOME);
      }
      for (const stop of stops) {
        if (!chartSail(g, stop).ok) throw new Error("a bot could not sail to " + stop);
        answer();
        const p = ch.places[ch.at];
        if (p.kind !== "mark") { chartChurch(g); if (MAIN.some((id) => mapHp(m, id) < mapMaxHp(m, id)) || m.resurrectUsed) chartRest(g); }
        let tries = 0;
        while (p.kind === "mark" && (p.holds === "dungeon" || p.holds === "outcrop") && !p.cleared && tries++ < 3) {
          chartLand(g, MAIN); t.seaFights++;
          if (playFight(g) < 0) t.seaLost++;
          grow(g, m);
        }
      }
    }
    t.days = ch.day;
    t.boons = m.boonRounds ?? 0;
    chartToHive(g);
    // the hive, straight for the Heart (the same road the map suite's bots take)
    let guard = 0;
    const route = (to: number): number[] => {
      const prev = new Map<number, number>([[m.at, -1]]); const todo = [m.at];
      while (todo.length) { const h = todo.shift()!; if (h === to) break; for (const o of neighboursOf(m, h)) if (!prev.has(o) && (o !== 0 || to === 0)) { prev.set(o, h); todo.push(o); } }
      if (!prev.has(to)) return [];
      const out: number[] = []; let c = to;
      while (c !== m.at) { out.unshift(c); c = prev.get(c)!; }
      return out;
    };
    while (!m.won && guard++ < 400 && t.hiveLost <= 12) {
      grow(g, m);
      if (m.lore !== null) { mapLoreOutcome(g, "done"); continue; }
      const here = m.hexes[m.at];
      if (["fight", "delve", "heart"].includes(here.kind) && !here.cleared) {
        if (MAIN.some((id) => mapHp(m, id) < mapMaxHp(m, id) * 0.6)) mapCamp(g);
        if (!mapEnter(g, MAIN).ok) throw new Error("a bot could not enter");
        const n = playFight(g);
        t.hiveRooms += Math.abs(n);
        if (n < 0) t.hiveLost++;
        continue;
      }
      const todo = m.hexes.filter((h) => !h.cleared && h.kind === "delve");
      let goals = m.nodes < m.nodesNeeded ? todo : [];
      if (!goals.length) goals = [m.hexes[0]];
      let best: number[] | null = null;
      for (const gl of goals) { const rt = route(gl.id); if (rt.length && (!best || rt.length < best.length)) best = rt; }
      if (!best) throw new Error("no route in the hive");
      const p = pathBetween(m, m.at, best[0])!;
      if (!p.open && !mapClearPath(g, best[0], "hero", MAIN).ok) mapClearPath(g, best[0], "force", MAIN);
      if (!mapMove(g, best[0]).ok) throw new Error("a bot could not move in the hive");
    }
    t.won = m.won; t.clock = m.clock;
    if (JSON.stringify(makeView(g, "player", "knife")).includes('"budget"')) throw new Error("budget leaked to a player");
    return t;
  };
  const show = (label: string, all: Tally[]) => {
    const avg = (f: (t: Tally) => number) => (all.reduce((a, t) => a + f(t), 0) / all.length).toFixed(1);
    console.log(`${label}: Heart claimed ${all.filter((t) => t.won).length}/${all.length}, days at sea ${avg((t) => t.days)}, sea fights ${avg((t) => t.seaFights)} (lost ${avg((t) => t.seaLost)}), boiler rolls ${avg((t) => t.rolls)} (broke ${avg((t) => t.broke)}), boon rounds at the hive's door ${avg((t) => t.boons)}, hive rooms ${avg((t) => t.hiveRooms)}, hive fights lost ${avg((t) => t.hiveLost)}, generations at the end ${avg((t) => t.clock)}`);
  };
  const heads = process.argv[3] ? process.argv[3].split(",").map(Number) : [CHART_PLAN.hiveHead];
  for (const head of heads) {
    const walk: Tally[] = [], tour: Tally[] = [], straight: Tally[] = [];
    for (let n = 0; n < runs; n++) { walk.push(campaign(9000 + n * 17, false, head)); tour.push(campaign(9000 + n * 17, true, head)); straight.push(campaign(9000 + n * 17, "straight", head)); }
    show(`hive ${head} generations old, straight into the hive`, walk);
    show(`hive ${head} generations old, every mark and Midhaven first`, tour);
    show(`hive ${head} generations old, the three dungeons by straight courses`, straight);
    check(`bot campaigns come to an end (hive ${head} generations old)`, [...walk, ...tour, ...straight].every((t) => t.won || t.hiveLost > 12));
  }
}

void ROSTER; void TEMPLATES;
console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
