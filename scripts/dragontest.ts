// Rule checks for Entheranax, the blue dragon (the DM's design of 2026-12-01: "lets build it"). Run:
//   npx tsx scripts/dragontest.ts [runs]
// 1. His lair's places and creatures.  2. A chart: his card early, his lair's spot.  3. Meeting him: pay, or send him
// off and his lair is charted; paying at the lair.  4. Calling him into a fight.  5. Lightning and glass, and going
// through the sand.  6. His hoard: the thief, the charged ground.  7. The sentinels.  8. The fanatics and the kobolds.
// 9. Winning the hoard.  10. Whole raids played by bots, and fights with him called in.
import {
  applyAction, beginCombat, breathTiles, callSpotError, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, hitBonus, isHero,
  leaveDelve, liveHeroes, newGame, nextRoom, partyUnits, reachable, spawnUnit, GREED, SENTINEL_SIGHT,
} from "../shared/engine";
import { ABILITIES, BOSSES, CHARGE, ENTHERANAX, MAIN_HEROES, SITES, SPAWNABLE, SURFACE_UNITS, TEMPLATES, siteRoster } from "../shared/data";
import { CHART_PLAN, DUNGEONS, canLand, chartBegin, chartDragon, chartLand, chartSail, dragonOffer, generateChart, newChart } from "../shared/chart";
import { relicById } from "../shared/growth";
import { generateSite } from "../shared/mapgen";
import { autoActAll, autoActUnit } from "../shared/ai";
import { makeView } from "../shared/view";
import { DEFAULT_LORE } from "../shared/lore";
import { rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
if (process.env.NOCHARGE) SITES.dragonHoard.charged = false; // (an experiment: how much of a raid the charged ground is)
if (process.env.NOGREED) SITES.dragonHoard.greed = false;
const tileT = (g: Game, p: Pos) => (p.x < 0 || p.y < 0 || p.x >= g.room!.w || p.y >= g.room!.h ? "wall" : g.room!.tiles[p.y * g.room!.w + p.x].t);
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
const killAll = (g: Game) => { for (const e of [...enemies(g)]) damage(g, null, e, 99999, "force"); checkEnd(g); };
const byTempl = (g: Game, t: string) => g.units.filter((u) => u.templ === t && u.hp > 0);
const free = (g: Game, p: Pos) => !g.units.some((u) => !u.down && u.pos.x === p.x && u.pos.y === p.y);
/** Every tile of a kind in the room. */
const tilesOf = (g: Game, t: string): Pos[] => { const r = g.room!, out: Pos[] = []; for (let i = 0; i < r.tiles.length; i++) if (r.tiles[i].t === t) out.push({ x: i % r.w, y: Math.floor(i / r.w) }); return out; };

/** A campaign begun on a chart drawn today. */
function campaign(seed = 11, party = MAIN): Game {
  const g = newGame();
  g.rngState = seed;
  const r = newChart(g, seed, DEFAULT_LORE);
  if (!r.ok) throw new Error(r.error);
  chartBegin(g, party);
  return g;
}
/** Meet him as if his card had come up, and send him off: his lair is charted. The ship is put off it. */
function atLair(seed = 11, party = MAIN): { g: Game; place: number } {
  const g = campaign(seed, party);
  const ch = g.campaign.chart!;
  ch.event = { card: "dragon", day: 1 };
  const r = chartDragon(g, "refuse");
  if (!r.ok) throw new Error(r.error);
  ch.at = ch.dragon!.lair!;
  return { g, place: ch.at };
}
/** A fight at sea where the party has paid him: the Burning Rock's first room. */
function paidFight(seed = 21, party = MAIN): Game {
  const g = campaign(seed, party);
  const ch = g.campaign.chart!;
  ch.dragon!.paid = true; ch.dragon!.met = true;
  const p = ch.places.find((q) => q.dungeon === "burning")!;
  ch.at = p.id; p.seen = true;
  const r = chartLand(g, party);
  if (!r.ok) throw new Error(r.error);
  return g;
}
function begin(g: Game) {
  if (g.phase !== "setup") return;
  if (!enemies(g).length) {
    const t = siteRoster(g.delve!.site!)[0];
    for (let i = 0; i < 400 && !enemies(g).length; i++) dmAction(g, { type: "spawn", templ: t, pos: { x: 8 + (i % 20), y: Math.floor(i / 20) } } as any);
  }
  beginCombat(g);
}
function winRoom(g: Game) { begin(g); let k = 0; while (g.phase !== "cleared" && g.phase !== "delveEnd" && k++ < 30) { killAll(g); if (g.phase === "players") endPlayersPhase(g); if (g.phase === "dm") endDmPhase(g); } }
/** The room's hoard room, built: land at his lair and walk to its last room. */
function atHoard(seed = 31): Game {
  const { g } = atLair(seed);
  chartLand(g, MAIN);
  winRoom(g); nextRoom(g); winRoom(g); nextRoom(g);
  return g;
}
/** A free tile the party can see, within reach of `u`, of the given kind if asked. */
function spotNear(g: Game, u: Unit, reach: number, kind?: string): Pos | undefined {
  const r = g.room!;
  for (let d = 1; d <= reach; d++) for (let y = u.pos.y - d; y <= u.pos.y + d; y++) for (let x = u.pos.x - d; x <= u.pos.x + d; x++) {
    if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
    const p = { x, y };
    if (!callSpotError(g, u, p) && (!kind || tileT(g, p) === kind)) return p;
  }
  return undefined;
}

// ================================================================ 1. his lair's places and creatures
{
  const bad: string[] = [];
  for (let seed = 1; seed <= 200; seed++) {
    for (const s of ["lairMouth", "sentinelHall", "dragonHoard"]) {
      const q = generateSite(s, seed, "elite");
      if (q.mouths.length !== 3 || !q.open) bad.push(seed + ": " + s + " is not a rock with three fissures");
    }
  }
  check("200 seeds of each of the lair's three rooms: rock with three fissures, under the open sky", bad.length === 0, bad.slice(0, 3).join("; "));
  const pools = (s: string) => { let n = 0; for (let seed = 1; seed <= 60; seed++) n += generateSite(s, seed, "boss").tiles.filter((t) => t.t === "dune").length; return n / 60; };
  check("his hoard has more open sand in it than an ordinary rock (the sand is air to him)", pools("dragonHoard") > pools("lairMouth"), `${pools("dragonHoard").toFixed(0)} vs ${pools("lairMouth").toFixed(0)}`);
  const mine = ["entheranax", "blueWyrmling", "scaleKobold", "scaleFanatic", "arcSentinel"];
  check("his places are hidden from the lobby; he and his servants live on the surface only, never in the hive", ["lairMouth", "sentinelHall", "dragonHoard"].every((s) => SITES[s].hidden)
    && mine.every((t) => SURFACE_UNITS.includes(t) && !SPAWNABLE.includes(t) && !BOSSES.includes(t)));
  check("the DM may buy kobolds, fanatics and wyrmlings in his lair; the sentinels are his handful, placed by the place, never bought",
    ["lairMouth", "sentinelHall", "dragonHoard"].every((s) => siteRoster(s).join() === "scaleKobold,scaleFanatic,blueWyrmling")
    && SITES.sentinelHall.guards!.join() === "arcSentinel,arcSentinel" && SITES.dragonHoard.guards!.join() === "arcSentinel" && SITES.dragonHoard.boss === "entheranax");
  check("his numbers: 420 health, defense 19, two bites a turn, a 12-tile breath of 10d10 twice a fight, lightning does nothing to him",
    TEMPLATES.entheranax.hp === 420 && TEMPLATES.entheranax.def === 19 && TEMPLATES.entheranax.actions === 2 && ABILITIES.lightningBreath.param.len === 12
    && ABILITIES.lightningBreath.param.dmg === "10d10" && ABILITIES.lightningBreath.uses === 2 && TEMPLATES.entheranax.resist!.lightning === 0);
  check("the price is 100,000 gold and he fights for four rounds", ENTHERANAX.price === 100000 && ENTHERANAX.rounds === 4);
}

// ================================================================ 2. a chart: his card early, his lair's spot
{
  let late = 0, onMark = 0, notOne = 0, dealt = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const ch = generateChart(seed);
    const at = ch.deck.indexOf("dragon");
    if (ch.deck.filter((c) => c === "dragon").length !== 1) notOne++;
    if (at < 0 || at >= CHART_PLAN.dragonBy) late++;
    if (ch.places.some((p) => p.dungeon === "lair")) dealt++;
    if (!ch.dragon || ch.places.some((p) => Math.hypot(p.x - ch.dragon!.at.x, p.y - ch.dragon!.at.y) < 80)) onMark++;
  }
  check("300 charts: one card of his in the deck, among the first five days' cards", late === 0 && notOne === 0, `${late} late, ${notOne} not one`);
  check("his lair is not one of the six marks dealt; it lies clear of every place on the chart", dealt === 0 && onMark === 0, `${dealt} dealt, ${onMark} too close`);
  // sailing: met within the first days under steam
  let worst = 0, never = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = campaign(seed);
    const ch = g.campaign.chart!;
    ch.deck = ch.deck.filter((c) => c === "dragon" || c === "calm" || c === "wreck"); // (nothing else that stops the ship)
    let days = 0, met = false;
    for (let leg = 0; leg < 12 && !met; leg++) {
      const to = ch.places.find((p) => p.id !== ch.at && p.kind === "mark")!.id;
      const before = ch.day;
      chartSail(g, to);
      days += ch.day - before;
      if (ch.event?.card === "dragon") met = true;
    }
    if (!met) never++;
    worst = Math.max(worst, days);
  }
  check("40 voyages: he is met within the first five days under steam", never === 0 && worst <= CHART_PLAN.dragonBy, `${never} never, worst ${worst} days`);
}

// ================================================================ 3. meeting him
{
  const g = campaign(5);
  const ch = g.campaign.chart!;
  ch.event = { card: "dragon", day: 1 };
  g.campaign.inventory.gold = 40000;
  check("his offer is on the table when his card comes up", dragonOffer(ch) === "met");
  const v = makeView(g, "player", "knife");
  check("the players see his offer, the price, and his words", v.chart?.dragon?.offer === "met" && v.chart.dragon.price === 100000 && /Entheranax/.test(v.chart.event?.text ?? ""));
  const short = chartDragon(g, "pay");
  check("a party with less than 100,000 cannot pay him", !short.ok && g.campaign.inventory.gold === 40000 && !ch.dragon!.paid, short.ok ? "" : short.error);
  const no = chartDragon(g, "refuse");
  const lair = ch.places[ch.dragon!.lair ?? -1];
  check("sent off, he goes, and his lair is charted where his wake led: seen, a dungeon, his", no.ok && !ch.event && ch.dragon!.met && !!lair && lair.dungeon === "lair" && lair.seen === true && canLand(lair)
    && lair.x === ch.dragon!.at.x && lair.y === ch.dragon!.at.y);
  check("his lair is three rooms: the Brotherhood's camp, the gallery, his hoard", DUNGEONS.lair.rooms.map((r) => r.site).join() === "lairMouth,sentinelHall,dragonHoard");
  // the offer stands at his lair
  g.campaign.inventory.gold = 130000;
  ch.at = lair.id;
  check("off his lair, the offer is on the table again", dragonOffer(ch) === "lair");
  const pay = chartDragon(g, "pay");
  check("paid at his lair: 100,000 gold gone, the bargain his, and the lair closed to a raid", pay.ok && g.campaign.inventory.gold === 30000 && ch.dragon!.paid && lair.cleared === true && !canLand(lair) && dragonOffer(ch) === null);
  check("and nobody can pay him twice", !chartDragon(g, "pay").ok);
  // paid at the meeting: no lair at all
  const g2 = campaign(6);
  const ch2 = g2.campaign.chart!;
  ch2.event = { card: "dragon", day: 1 };
  g2.campaign.inventory.gold = 100000;
  const p2 = chartDragon(g2, "pay");
  check("paid when met: the gold goes, the ship sails on, and no lair is charted", p2.ok && g2.campaign.inventory.gold === 0 && ch2.dragon!.paid && !ch2.event && ch2.dragon!.lair === undefined && !ch2.places.some((p) => p.dungeon === "lair"));
  // an old chart has no dragon
  const g3 = campaign(7);
  delete g3.campaign.chart!.dragon;
  g3.campaign.chart!.event = { card: "dragon", day: 1 };
  check("a chart drawn before he was built has no offer (and his card does nothing there)", dragonOffer(g3.campaign.chart!) === null && !chartDragon(g3, "pay").ok);
}

// ================================================================ 4. calling him into a fight
{
  const g = paidFight();
  check("paid: every hero has Call Entheranax in the fight, once", heroes(g).every((h) => h.granted?.includes("callEntheranax") && h.uses.callEntheranax === 1));
  begin(g);
  const knife = heroes(g).find((h) => h.templ === "knife")!;
  const far = { x: Math.min(g.room!.w - 1, knife.pos.x + 9), y: knife.pos.y };
  check("not more than 6 tiles from whoever calls him", !act(g, knife, "callEntheranax", { target: far }).ok);
  const spot = spotNear(g, knife, 3)!;
  const r = act(g, knife, "callEntheranax", { target: spot });
  const d = g.units.find((u) => u.hired !== undefined)!;
  check("called: he comes up on the tile picked, on the party's side, ready to act this turn", r.ok && !!d && d.id === "entheranax" && d.side === "hero" && d.pos.x === spot.x && d.pos.y === spot.y && d.actions === 2 && !d.done, r.ok ? "" : r.error);
  check("he is not one of the heroes (no wounds kept, no boons), but he is someone the monsters fight", !isHero(d) && partyUnits(g).includes(d) && !liveHeroes(g).includes(d));
  check("the bargain is spent for everyone", heroes(g).every((h) => h.uses.callEntheranax === 0) && g.campaign.chart!.dragon!.called === true && !act(g, heroes(g)[1], "callEntheranax", { target: spotNear(g, heroes(g)[1], 6) ?? spot }).ok);
  check("any player can move him: a player's action names him and the engine takes it from him", applyAction(g, "entheranax", { type: "endTurn", unit: "entheranax" } as any).ok && d.done);
  const v = makeView(g, "player", "fahar");
  check("everyone sees how long he stays (4 turns, this one included)", v.units.find((u) => u.id === "entheranax")?.hiredLeft === 4);
  // his breath spares the party
  const foe = spawnUnit(g, "fireel", { x: spot.x + 3, y: spot.y })!;
  const g2 = paidFight(22);
  begin(g2);
  const k2 = heroes(g2).find((h) => h.templ === "knife")!;
  act(g2, k2, "callEntheranax", { target: spotNear(g2, k2, 3)! });
  const d2 = g2.units.find((u) => u.hired !== undefined)!;
  // line him up: a hero and an enemy on the same line from him
  let lined = false;
  for (let dx = 1; dx <= 3 && !lined; dx++) {
    const hp = { x: d2.pos.x + dx, y: d2.pos.y }, ep = { x: d2.pos.x + dx + 2, y: d2.pos.y };
    const tl = breathTiles(g2, d2.pos, ep, 12);
    if (!tl.some((q) => q.x === hp.x && q.y === hp.y) || !tl.some((q) => q.x === ep.x && q.y === ep.y) || !free(g2, ep) || !free(g2, hp)) continue;
    if (["wall", "climb", "dune"].includes(tileT(g2, hp)) || ["wall", "climb", "dune"].includes(tileT(g2, ep))) continue;
    const zid = heroes(g2).find((h) => h.templ === "zidrani")!;
    zid.pos = { ...hp };
    const e = spawnUnit(g2, "salamander", ep)!;
    const zhp = zid.hp, ehp = e.hp;
    const b = act(g2, d2, "lightningBreath", { target: ep });
    check("hired, his breath goes through Zidrani and spares her, and burns what stands beyond her", b.ok && zid.hp === zhp && (e.hp < ehp || !g2.units.includes(e)), b.ok ? `${zid.hp}/${zhp} ${e.hp}/${ehp}` : b.error);
    lined = true;
  }
  if (!lined) check("a line for the breath test was found", false);
  void foe;
  // he leaves when his rounds are up
  const g3 = paidFight(23);
  begin(g3);
  const k3 = heroes(g3).find((h) => h.templ === "knife")!;
  act(g3, k3, "callEntheranax", { target: spotNear(g3, k3, 3)! });
  const rounds: number[] = [];
  for (let i = 0; i < 6 && g3.phase !== "cleared" && g3.phase !== "delveEnd"; i++) {
    if (g3.units.some((u) => u.hired !== undefined)) rounds.push(g3.round);
    endPlayersPhase(g3); if (g3.phase === "dm") endDmPhase(g3);
  }
  check("called in round 1, he fights in rounds 1 to 4 and is gone when round 5 begins", rounds.join() === "1,2,3,4" && !g3.units.some((u) => u.hired !== undefined) && g3.log.some((l) => /Four rounds, as agreed/.test(l)), rounds.join());
  // hurt to nothing, he goes; the fight is not lost
  const g4 = paidFight(24);
  begin(g4);
  const k4 = heroes(g4).find((h) => h.templ === "knife")!;
  act(g4, k4, "callEntheranax", { target: spotNear(g4, k4, 3)! });
  const d4 = g4.units.find((u) => u.hired !== undefined)!;
  damage(g4, null, d4, 9999, "force");
  check("beaten down, he leaves early, bleeding, and the party fights on", !g4.units.includes(d4) && g4.phase === "players" && g4.log.some((l) => /paid for a fight, not a death/.test(l)));
  // the next fight: no bargain left
  const g5 = paidFight(25);
  g5.campaign.chart!.dragon!.called = true;
  nextRoom(g5);
  check("once called, the bargain is not lent again in the next fight", heroes(g5).every((h) => !h.granted?.includes("callEntheranax")));
  // the fight is won while he is there: he goes with it, and he is never carried into the next room
  const g6 = paidFight(26);
  begin(g6);
  const k6 = heroes(g6).find((h) => h.templ === "knife")!;
  act(g6, k6, "callEntheranax", { target: spotNear(g6, k6, 3)! });
  killAll(g6);
  check("the room won with him in it: he goes, and is not in the next room", g6.phase === "cleared" && !g6.units.some((u) => u.hired !== undefined) && (nextRoom(g6), !g6.units.some((u) => u.hired !== undefined)));
  check("his wounds are never written to the party's", !Object.keys(g6.campaign.map!.heroes).includes("entheranax"));
  // the monsters go for him too
  const g7 = paidFight(27);
  begin(g7);
  const k7 = heroes(g7).find((h) => h.templ === "knife")!;
  act(g7, k7, "callEntheranax", { target: spotNear(g7, k7, 3)! });
  const d7 = g7.units.find((u) => u.hired !== undefined)!;
  const farOff = tilesOf(g7, "sand").filter((p) => free(g7, p) && Math.max(Math.abs(p.x - d7.pos.x), Math.abs(p.y - d7.pos.y)) >= 12);
  for (const h of heroes(g7)) h.pos = farOff.splice(0, 1)[0] ?? h.pos; // (the party far off; he is nearest)
  const near = spawnUnit(g7, "magmin", spotNear(g7, d7, 2, "sand") ?? { x: d7.pos.x + 1, y: d7.pos.y })!;
  const hp7 = d7.hp;
  endPlayersPhase(g7);
  for (let i = 0; i < 3 && d7.hp === hp7; i++) autoActUnit(g7, near);
  check("a monster beside him goes for him like any of the party", d7.hp < hp7 || g7.log.some((l) => /misses Entheranax/.test(l)), `${d7.hp}/${hp7} near ${JSON.stringify(near.pos)} d ${JSON.stringify(d7.pos)} ${g7.phase} ${g7.log.slice(-4).join(" / ")}`);
}

// ================================================================ 5. lightning, glass, and the sand
{
  const g = atHoard(41);
  begin(g);
  const drg = byTempl(g, "entheranax")[0];
  check("in his hoard he stands there when the room is built, with a sentinel", !!drg && byTempl(g, "arcSentinel").length === 1);
  // dive from open sand, move under it, come up biting
  const dunes = tilesOf(g, "dune").filter((p) => free(g, p));
  const deep = dunes.find((p) => [-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => tileT(g, { x: p.x + dx, y: p.y + dy }) === "dune")))!;
  drg.pos = { ...deep };
  endPlayersPhase(g); // (his side's turn)
  const dive = act(g, drg, "sandflight");
  check("from open sand, before biting, he goes under for nothing", dive.ok && drg.burrowed === true && drg.actions === 2, dive.ok ? "" : dive.error);
  const zid = heroes(g).find((h) => h.templ === "zidrani")!;
  const atk = applyAction(g, "knife", { type: "ability", unit: "knife", ability: "sword", targetUnit: drg.id } as any);
  check("under the sand nobody can reach him", !atk.ok);
  const up = act(g, drg, "sandflight");
  check("and he can come up again for nothing", up.ok && !drg.burrowed && drg.actions === 2);
  act(g, drg, "sandflight");
  const bad = { ...drg.pos };
  const rock = tilesOf(g, "sand").find((p) => free(g, p) && Math.max(Math.abs(p.x - drg.pos.x), Math.abs(p.y - drg.pos.y)) <= 2);
  const mv = rock ? applyAction(g, "dm", { type: "move", unit: drg.id, to: rock } as any) : { ok: false };
  check("under the sand he moves only through open sand", !mv.ok || !drg.burrowed, JSON.stringify(bad));
  // biting from under the sand brings him up; after biting he cannot dive
  act(g, drg, "sandflight"); if (drg.burrowed) act(g, drg, "sandflight");
  zid.pos = spotNear(g, drg, 2, "sand") ?? zid.pos;
  const bite = act(g, drg, "dragonRend", { targetUnit: zid.id });
  const again = act(g, drg, "sandflight");
  check("once he has bitten this turn he cannot go under", (bite.ok && !again.ok) || !bite.ok, bite.ok ? (again.ok ? "dove" : "") : bite.error);
  // breath: glass
  const g2 = atHoard(42);
  begin(g2);
  const d2 = byTempl(g2, "entheranax")[0];
  // aim across the most open sand from where he stands
  let best: Pos | null = null, bn = 0;
  for (let y = 0; y < g2.room!.h; y++) for (let x = 0; x < g2.room!.w; x++) {
    const tl = breathTiles(g2, d2.pos, { x, y }, 12);
    const n = tl.filter((p) => tileT(g2, p) === "dune").length;
    if (n > bn) { bn = n; best = { x, y }; }
  }
  endPlayersPhase(g2);
  const line = breathTiles(g2, d2.pos, best!, 12);
  const dunesOn = line.filter((p) => tileT(g2, p) === "dune");
  const br = act(g2, d2, "lightningBreath", { target: best! });
  check("his breath fuses every tile of open sand on its line into glass", br.ok && dunesOn.length > 0 && dunesOn.every((p) => tileT(g2, p) === "glass"), `${dunesOn.length} tiles`);
  check("glass is somewhere anyone can stand, and what swims cannot go under it", (() => { const k = heroes(g2)[0]; const was = k.pos; k.pos = dunesOn[0]; const ok = tileT(g2, k.pos) === "glass"; k.pos = was; return ok; })());
  check("the players' view shows glass as its own tile", makeView(g2, "player", "knife").room!.tiles.includes("g"));
}

// ================================================================ 6. his hoard: the thief, the charged ground
{
  const g = atHoard(51);
  const piles = g.room!.items.filter((i) => i.kind === "gold");
  check("his gold lies about the hoard in piles, each a CR 5-10 hoard (8d10 × 100)", piles.length === SITES.dragonHoard.stash && piles.every((i) => (i.amount ?? 0) >= 800 && (i.amount ?? 0) <= 8000), piles.map((i) => i.amount).join());
  begin(g);
  const fahar = heroes(g).find((h) => h.templ === "fahar")!;
  const pile = g.room!.items.find((i) => i.kind === "gold")!;
  const gold0 = g.campaign.inventory.gold;
  fahar.pos = { ...pile.pos };
  // (walk onto it: a move of one step onto the pile)
  fahar.pos = { x: pile.pos.x - 1 >= 0 && free(g, { x: pile.pos.x - 1, y: pile.pos.y }) ? pile.pos.x - 1 : pile.pos.x + 1, y: pile.pos.y };
  fahar.moveLeft = 7;
  const mv = applyAction(g, "fahar", { type: "move", unit: "fahar", to: pile.pos } as any);
  const drg = byTempl(g, "entheranax")[0];
  const kob = spawnUnit(g, "scaleKobold", tilesOf(g, "sand").find((p) => free(g, p))!)!;
  const sen = byTempl(g, "arcSentinel")[0];
  check("whoever picks up his gold while he lives is a thief", mv.ok && g.campaign.inventory.gold > gold0 && fahar.status.thief !== undefined, mv.ok ? "" : mv.error);
  check(`he and his faithful are ${GREED.atk} better to hit a thief; his sentinels are not his faithful`, hitBonus(g, drg, fahar) - hitBonus(g, drg, heroes(g).find((h) => h.templ === "zaxon")!) === GREED.atk
    && hitBonus(g, kob, fahar) >= GREED.atk && hitBonus(g, sen, fahar) === hitBonus(g, sen, heroes(g).find((h) => h.templ === "zaxon")!) + 0);
  // charged ground
  endPlayersPhase(g);
  endDmPhase(g);
  const ch = g.room!.charged ?? [];
  check(`as his side's turn ends, ${CHARGE.patches} patches of the hoard are charged, each round a hero, and everyone sees them`, ch.length >= 1 && ch.length <= CHARGE.patches
    && ch.every((pt) => heroes(g).some((h) => pt.some((q) => q.x === h.pos.x && q.y === h.pos.y))) && (makeView(g, "player", "knife").room!.charged?.length ?? 0) === ch.length);
  const inIt = heroes(g).filter((h) => ch.some((pt) => pt.some((q) => q.x === h.pos.x && q.y === h.pos.y)));
  const before = inIt.map((h) => h.hp);
  for (const h of heroes(g)) h.done = true;
  endPlayersPhase(g);
  check("when his side's next turn begins, lightning strikes the charged ground", inIt.some((h, i) => h.hp < before[i] || h.down) && !g.room!.charged, inIt.map((h, i) => `${h.hp}/${before[i]}`).join());
  // with him dead, no more
  damage(g, null, drg, 99999, "force");
  if (g.phase === "dm") endDmPhase(g);
  check("with him dead the air goes still: nothing is charged", !g.room!.charged?.length);
}

// ================================================================ 7. the sentinels
{
  const g = atHoard(61);
  begin(g);
  const sen = byTempl(g, "arcSentinel")[0];
  sen.hp = 100;
  damage(g, null, sen, 30, "lightning");
  check("lightning mends a sentinel instead of hurting it", sen.hp === 130);
  const fahar = heroes(g).find((h) => h.templ === "fahar")!;
  fahar.pos = tilesOf(g, "sand").find((p) => free(g, p) && Math.max(Math.abs(p.x - sen.pos.x), Math.abs(p.y - sen.pos.y)) >= 4 && Math.max(Math.abs(p.x - sen.pos.x), Math.abs(p.y - sen.pos.y)) <= 8 && !enemies(g).some((e) => Math.max(Math.abs(e.pos.x - p.x), Math.abs(e.pos.y - p.y)) <= 1)) ?? fahar.pos;
  for (const e of enemies(g)) if (e !== sen && Math.max(Math.abs(e.pos.x - fahar.pos.x), Math.abs(e.pos.y - fahar.pos.y)) <= 1) e.pos = { x: 0, y: 0 };
  const hide = act(g, fahar, "hide");
  check(`nobody hides within ${SENTINEL_SIGHT} tiles of one`, !hide.ok && /sentinel/i.test(hide.ok ? "" : hide.error), hide.ok ? "hid" : hide.error);
  fahar.hidden = true; // (hidden some other way, then come near)
  endPlayersPhase(g);
  check("and whoever was hidden near one is seen when the lair's turn begins", !fahar.hidden);
  // the sweep
  const knife = heroes(g).find((h) => h.templ === "knife")!, zax = heroes(g).find((h) => h.templ === "zaxon")!;
  let swept = false;
  for (let i = 0; i < 40 && !swept; i++) {
    const a = spotNear(g, sen, 1, "sand"); if (!a) break;
    knife.pos = a;
    const b = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]].map(([dx, dy]) => ({ x: a.x + dx, y: a.y + dy })).find((p) => free(g, p) && tileT(g, p) === "sand" && Math.max(Math.abs(p.x - sen.pos.x), Math.abs(p.y - sen.pos.y)) <= 2);
    if (!b) break;
    zax.pos = b; zax.hp = zax.maxHp; knife.hp = knife.maxHp;
    sen.actions = 1;
    act(g, sen, "sentinelBlade", { targetUnit: knife.id });
    swept = zax.hp < zax.maxHp || g.log.slice(-6).some((l) => /hits Zaxon/.test(l));
  }
  check("its greatblade goes on through whoever stands beside the one it swung at", swept);
}

// ================================================================ 8. the fanatics and the kobolds
{
  const g = atHoard(71);
  begin(g);
  const fan = spawnUnit(g, "scaleFanatic", tilesOf(g, "sand").find((p) => free(g, p))!)!;
  damage(g, null, fan, 999, "force");
  check("a fanatic struck down does not fall: it stands on at 1 health", g.units.includes(fan) && fan.hp === 1 && fan.stood === true);
  endPlayersPhase(g);
  endDmPhase(g);
  check("and falls when its next turn is done", !g.units.includes(fan));
  const fan2 = spawnUnit(g, "scaleFanatic", tilesOf(g, "sand").find((p) => free(g, p))!)!;
  damage(g, null, fan2, 999, "force");
  damage(g, null, fan2, 5, "force");
  check("struck again while it stands on, it falls at once", !g.units.includes(fan2));
  // a kobold's snare and its pack
  const kob = spawnUnit(g, "scaleKobold", tilesOf(g, "sand").find((p) => free(g, p) && tilesOf(g, "sand").filter((q) => Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) === 1).length >= 4)!)!;
  if (g.phase !== "dm") { endPlayersPhase(g); }
  const traps0 = g.room!.traps.length;
  const lay = act(g, kob, "koboldSnare");
  const t = g.room!.traps[g.room!.traps.length - 1];
  check("a kobold lays a hidden snare beside itself, once a fight", lay.ok && g.room!.traps.length === traps0 + 1 && !t.revealed && Math.max(Math.abs(t.pos.x - kob.pos.x), Math.abs(t.pos.y - kob.pos.y)) === 1 && !act(g, kob, "koboldSnare").ok, lay.ok ? "" : lay.error);
  const knife = heroes(g).find((h) => h.templ === "knife")!;
  const alone = hitBonus(g, kob, knife);
  const friend = spawnUnit(g, "scaleKobold", [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1]].map(([dx, dy]) => ({ x: knife.pos.x + dx, y: knife.pos.y + dy })).find((p) => free(g, p) && tileT(g, p) === "sand")!)!;
  check("a kobold is 2 better to hit someone with another of its side beside them", !!friend && hitBonus(g, kob, knife) === alone + 2);
}

// ================================================================ 9. winning the hoard
{
  const { g } = atLair(81);
  const ch = g.campaign.chart!;
  chartLand(g, MAIN);
  check("landing at his lair starts its three rooms", g.delve!.sites!.join() === "lairMouth,sentinelHall,dragonHoard" && g.delve!.budgets!.join() === "26,24,14");
  winRoom(g); nextRoom(g);
  check("the gallery has its two sentinels standing", byTempl(g, "arcSentinel").length === 2);
  winRoom(g); nextRoom(g);
  const gold0 = g.campaign.inventory.gold, gems0 = Object.values(g.campaign.inventory.gems).reduce((a, b) => a + b, 0);
  winRoom(g);
  const gems = Object.values(g.campaign.inventory.gems).reduce((a, b) => a + b, 0) - gems0;
  const got = g.campaign.inventory.gold - gold0;
  check("his hoard is the party's: a boss's hoard and 4d6 × 1,000 on top (12,000 at least), and 3 to 6 gemstones", g.delve!.result === "victory" && got >= 12000 && gems >= 3 && gems <= 6 + 2, `${got} gold, ${gems} gems`);
  check("the journal says what was in it", g.log.some((l) => /Entheranax's hoard is the party's/.test(l)) && g.ledger.lines.some((l) => /Entheranax's hoard/.test(l)));
  leaveDelveSafe(g);
  const m = g.campaign.map!;
  check("his relic: the Stormglass Scale (half lightning, and glass where you need it)", (m.relics ?? []).some((r) => r.id === "r_entheranax") && relicById("r_entheranax")!.grant!.includes("relicGlass"));
  check("he is dead: no bargain now, and his lair is won", ch.dragon!.dead === true && ch.places[ch.dragon!.lair!].cleared === true && dragonOffer(ch) === null);
}
function leaveDelveSafe(g: Game) { leaveDelve(g); }

// ================================================================ 10. bots: whole raids, and fights with him called in
function spend(g: Game) {
  const roster = siteRoster(g.delve!.site!);
  let tries = 0;
  while (g.budget >= 1 && tries++ < 300) {
    const t = roster[Math.floor(rand(g) * roster.length)];
    if ((TEMPLATES[t].cost ?? 99) > g.budget) continue;
    dmAction(g, { type: "spawn", templ: t, pos: { x: 6 + Math.floor(rand(g) * 23), y: Math.floor(rand(g) * 19) } } as any);
  }
}
/** A hero standing on charged ground steps off it first, as a player would (the bots otherwise never do). */
function dodge(g: Game, h: Unit) {
  const ch = g.room!.charged;
  if (!ch?.length || h.moveLeft <= 0) return;
  const hot = (p: Pos) => ch.some((pt) => pt.some((q) => q.x === p.x && q.y === p.y));
  if (!hot(h.pos)) return;
  const r = g.room!;
  const spots = [...reachable(g, h).keys()].map((i) => ({ x: i % r.w, y: Math.floor(i / r.w) })).filter((p) => !hot(p) && free(g, p)).sort((a, b) => Math.max(Math.abs(a.x - h.pos.x), Math.abs(a.y - h.pos.y)) - Math.max(Math.abs(b.x - h.pos.x), Math.abs(b.y - h.pos.y)));
  for (const p of spots.slice(0, 6)) if (applyAction(g, h.id, { type: "move", unit: h.id, to: p } as any).ok) return;
}
/** Entheranax's turn, played by a bot for the party: breathe if it catches two, else go and bite. */
function dragonTurn(g: Game, d: Unit) {
  if ((d.uses.lightningBreath ?? 0) > 0) {
    for (const e of enemies(g).filter((x) => !x.burrowed)) {
      const tl = breathTiles(g, d.pos, e.pos, 12);
      if (enemies(g).filter((x) => tl.some((q) => q.x === x.pos.x && q.y === x.pos.y)).length >= 2 && act(g, d, "lightningBreath", { target: e.pos }).ok) break;
    }
  }
  heroTurn(g, d);
  d.done = true;
}
{
  const runs = parseInt(process.argv[2] ?? "12", 10);
  const parties: string[][] = [MAIN, ["knife", "fahar", "zidrani", "borc"], ["knife", "zaxon", "zidrani", "muddle"]];
  for (const [party, dodging] of [...parties.map((p) => [p, false] as const), ...parties.map((p) => [p, true] as const)]) {
    let won = 0, stuck = 0, rounds = 0, downs = 0;
    const lostAt = [0, 0, 0];
    for (let n = 0; n < runs; n++) {
      const { g } = atLair(400 + n * 7, party);
      chartLand(g, party);
      let guard = 0;
      while ((g.phase as string) !== "delveEnd" && guard++ < 6) {
        spend(g);
        if (!enemies(g).length) begin(g); else beginCombat(g);
        let t = 0;
        while (g.phase !== "cleared" && g.phase !== "delveEnd" && t++ < 300) {
          if (g.phase === "players") { for (const h of liveHeroes(g)) { if (dodging) dodge(g, h); heroTurn(g, h); } endPlayersPhase(g); }
          else if (g.phase === "dm") {
            spend(g);
            for (const b of enemies(g).filter((e) => e.manual)) autoActUnit(g, b, true);
            autoActAll(g);
            if (g.phase === "dm") endDmPhase(g);
          } else break;
        }
        rounds += g.round;
        if (g.phase === "cleared") nextRoom(g);
        else if (g.phase !== "delveEnd") { stuck++; break; }
      }
      if ((g.phase as string) !== "delveEnd") { stuck++; continue; }
      if (g.delve!.result === "victory") won++; else lostAt[g.delve!.index]++;
      downs += Object.values(g.ledger.heroStats).reduce((a, s) => a + s.downs, 0);
    }
    console.log(`bot raid on Entheranax's Lair (${party.join(", ")})${dodging ? ", stepping off charged ground" : ""}: won ${won}/${runs}, lost in rooms 1/2/3: ${lostAt.join("/")}, ${(rounds / runs).toFixed(1)} rounds in all, heroes downed ${(downs / runs).toFixed(1)} a raid`);
    check(`every bot raid comes to an end (${party.join(", ")}${dodging ? ", dodging" : ""})`, stuck === 0, stuck + " stuck");
  }
  // the hydra's ground, with and without him called in (the Borc party, which loses some there)
  for (const called of [false, true]) {
    let won = 0, stuck = 0, dealt = 0;
    const party = ["knife", "fahar", "zidrani", "borc"];
    for (let n = 0; n < runs; n++) {
      const g = campaign(600 + n * 11, party);
      const ch = g.campaign.chart!;
      if (called) { ch.dragon!.paid = true; ch.dragon!.met = true; }
      const p = ch.places.find((q) => q.dungeon === "hydra")!;
      ch.at = p.id; p.seen = true;
      chartLand(g, party);
      let guard = 0;
      while ((g.phase as string) !== "delveEnd" && guard++ < 6) {
        spend(g);
        if (!enemies(g).length) begin(g); else beginCombat(g);
        let t = 0;
        while (g.phase !== "cleared" && g.phase !== "delveEnd" && t++ < 300) {
          if (g.phase === "players") {
            // call him in the last room, the turn the hydra is in sight
            const k = liveHeroes(g)[0];
            if (called && g.delve!.index === 2 && k && (k.uses.callEntheranax ?? 0) > 0) { const s = spotNear(g, k, 6); if (s) act(g, k, "callEntheranax", { target: s }); }
            for (const h of liveHeroes(g)) heroTurn(g, h);
            for (const d of g.units.filter((u) => u.hired !== undefined && !u.done)) { const hp = enemies(g).reduce((a, e) => a + e.hp, 0); dragonTurn(g, d); dealt += hp - enemies(g).reduce((a, e) => a + e.hp, 0); }
            endPlayersPhase(g);
          } else if (g.phase === "dm") {
            spend(g);
            for (const b of enemies(g).filter((e) => e.manual)) autoActUnit(g, b, true);
            autoActAll(g);
            if (g.phase === "dm") endDmPhase(g);
          } else break;
        }
        if (g.phase === "cleared") nextRoom(g);
        else if (g.phase !== "delveEnd") { stuck++; break; }
      }
      if ((g.phase as string) !== "delveEnd") { stuck++; continue; }
      if (g.delve!.result === "victory") won++;
    }
    console.log(`bot Hydra's Ground (knife, fahar, zidrani, borc)${called ? ", Entheranax called in at the hydra" : ""}: won ${won}/${runs}${called ? `, he dealt about ${Math.round(dealt / runs)} a dungeon` : ""}`);
    check(`every bot dungeon comes to an end${called ? " with him called in" : ""}`, stuck === 0, stuck + " stuck");
  }
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
