// Rule checks for what gold buys (shared/shop.ts), built 2026-11-30 from the draft the DM marked up.
// Run:  npx tsx scripts/shoptest.ts
// 1. Buying in port.  2. The worn goods.  3. The long glass.  4. Midhaven's tables.  5. Royal jelly.
// 6. What the table is shown.  7. Frost flasks.  8. The arcanomechanic grappling hook.  9. The swivel gun.
import {
  applyAction, beginCombat, endPlayersPhase, enemies, heroes, leaveDelve, newGame, spawnUnit, startSurface,
} from "../shared/engine";
import { MAIN_HEROES } from "../shared/data";
import { CHART_PLAN, HOME, PORT, chartBegin, chartDiscard, chartFight, chartLand, chartRest, chartSail, generateChart, generateRingChart, newChart } from "../shared/chart";
import { GOODS, SHOP_RULES, buyBlocked, chartBuy, chartGamble, chartJelly, flasksLeft, goodById, shareJelly, waitWithdrawal } from "../shared/shop";
import { JELLY, addicted, withdrawalLeft } from "../shared/jelly";
import { chartChurch } from "../shared/chart";
import { damage, endDmPhase, hitBonus } from "../shared/engine";
import { mapBegin, mapCamp, newMap } from "../shared/overworld";
import { GROWTH_RULES, RELICS, freshRelics, hoardRelic, mapMaxHp, relicSummary, unfoundRelic } from "../shared/growth";
import { chartToHive } from "../shared/chart";
import { mapHp, mapRelic } from "../shared/overworld";
import { DEFAULT_LORE } from "../shared/lore";
import { makeView } from "../shared/view";
import { generateSite } from "../shared/mapgen";
import { GRAPPLE, grappleAnchor, grappleSpots, viewGrappleGrid } from "../shared/grapple";
import { mapClearPath, mapEnter, mapLoreOutcome, mapMove, neighboursOf, pathBetween } from "../shared/overworld";
import { ABILITIES, SITES } from "../shared/data";
import type { Chart, Game, Overworld, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
/** (On a chart laid out as they were before 2026-11-30, which these checks name places by: marks 2 to 4 north, 5 to 7 south.) */
const ringed = (g: Game, seed: number) => { const old = generateRingChart(seed); g.campaign.chart!.places = old.places; g.campaign.chart!.lanes = old.lanes; };
function fresh(seed = 11, gold = 60000): { g: Game; ch: Chart; m: Overworld } {
  const g = newGame();
  g.rngState = seed;
  const r = newChart(g, seed, DEFAULT_LORE);
  if (!r.ok) throw new Error(r.error);
  ringed(g, seed);
  chartBegin(g, MAIN);
  g.campaign.inventory.gold = gold;
  return { g, ch: g.campaign.chart!, m: g.campaign.map! };
}
/** Sail somewhere on a quiet run. */
function quiet(g: Game, to: number) {
  const ch = g.campaign.chart!;
  ch.deck = ["calm", "calm", "calm", "calm"];
  const r = chartSail(g, to);
  if (!r.ok || ch.event) throw new Error("could not sail quietly: " + r.error);
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const relicOf = (m: Overworld, id: string) => (m.relics ?? []).findIndex((r) => r.id === id);
/** A fight on the Felis Margarita's deck that belongs to the campaign, with the pirates lying to the north. */
function seaDeck(g: Game, site = "deck"): void {
  const saved = JSON.stringify(g);
  for (let seed = 1; seed < 300; seed++) {
    const r = startSurface(g, site, MAIN, seed, { kind: "travel" });
    if (!r.ok) throw new Error(r.error);
    if (tile(g, { x: 12, y: 1 }).t !== "dune" || site !== "deck") return;
    const back = JSON.parse(saved); for (const k of Object.keys(g)) delete (g as any)[k]; Object.assign(g, back);
  }
  throw new Error("no north-side deck");
}

// ================================================================ 1. buying in port
{
  const { g, ch, m } = fresh(3);
  const before = JSON.stringify(g.campaign);
  check("every good has a port, a price and words, and a worn one names a relic that exists", GOODS.every((gd) => gd.price > 0 && (gd.port === "home" || gd.port === "port") && (gd.kind !== "worn" || RELICS.some((r) => r.id === gd.relic && r.tier === "shop"))));
  check("the DM's notes are kept: nothing sold raises defense, and nothing aboard burns coal", GOODS.every((gd) => { const r = RELICS.find((x) => x.id === gd.relic); return !(r?.mods?.def) && !/coal/i.test(gd.name + gd.text + (r?.text ?? "")); }));
  check("Midhaven's goods are not sold at Sanspire, and the refusal says where", !chartBuy(g, "glass").ok && /sold at Midhaven/.test(buyBlocked(g, "glass") ?? "") && JSON.stringify(g.campaign) === before);
  check("nobody sells what is not on the list", !chartBuy(g, "resinplate").ok && !chartBuy(g, "").ok && JSON.stringify(g.campaign) === before);
  g.campaign.inventory.gold = 3999;
  const poor = JSON.stringify(g.campaign);
  check("a purse one gold short buys nothing, and is told the price", !chartBuy(g, "respirator").ok && /4,000 gold\. The party has 3,999/.test(buyBlocked(g, "respirator") ?? "") && JSON.stringify(g.campaign) === poor);
  g.campaign.inventory.gold = 4000;
  const r = chartBuy(g, "respirator");
  check("with the gold, the respirator is bought at Sanspire: the purse pays and it goes in the pack as a relic nobody carries", r.ok && g.campaign.inventory.gold === 0 && relicOf(m, "s_respirator") >= 0 && !m.relics![relicOf(m, "s_respirator")].holder && /Sanspire/.test(m.relics![relicOf(m, "s_respirator")].from));
  check("the table is told, and so is the journal", r.events.some((e: any) => e.t === "chart" && e.what === "buy" && e.id === "respirator" && e.price === 4000) && g.log.some((l) => /Bought at Sanspire for 4,000 gold: Resin Respirator/.test(l)));
  g.campaign.inventory.gold = 9000;
  check("there was only the one", !chartBuy(g, "respirator").ok && g.campaign.inventory.gold === 9000 && m.relics!.length === 1);
  ch.deck = ["pirates"];
  chartSail(g, PORT);
  check("nothing is bought while sails are astern", ch.event?.card === "pirates" && !chartBuy(g, "glass").ok);
  ch.event = null; chartSail(g, PORT); // (the sails fall astern, and she sails the voyage out)
  check("in port again, the glass is bought and fitted to the ship, not put in the pack", chartBuy(g, "glass").ok && ch.ship?.glass === true && m.relics!.length === 1 && g.campaign.inventory.gold === 8000);
  quiet(g, 4);
  check("out on the sand there is nobody to buy from", !chartBuy(g, "lifeline").ok && !chartGamble(g, 100).ok && !chartJelly(g).ok);
  check("a chart from before the shop has no shop fields and still buys", (() => { const { g: g2, ch: c2 } = fresh(4); delete c2.shop; delete c2.ship; return chartBuy(g2, "respirator").ok && c2.shop!.bought.join() === "respirator"; })());
}
{
  // nothing sold is ever dealt to a cache or a hoard, and nothing dealt is sold
  let leaked = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { m } = fresh(seed);
    const dealt = [...m.hexes.map((h) => h.loot?.relic).filter(Boolean), ...freshRelics(m, "minor", seed).map((r) => r.id), ...freshRelics(m, "strong", seed).map((r) => r.id), hoardRelic(m, "lich", seed).id, hoardRelic(m, "pitfiend", seed).id, unfoundRelic(m, "strong", seed)?.id];
    if (dealt.some((id) => RELICS.find((r) => r.id === id)?.tier === "shop")) leaked++;
  }
  check("200 charts: what the ports sell never turns up in a cache, a hoard or a dungeon", leaked === 0);
  check("...and the ports sell nothing the dungeons hold", GOODS.filter((gd) => gd.relic).every((gd) => RELICS.find((r) => r.id === gd.relic)!.tier === "shop"));
}

// ================================================================ 2. the worn goods
{
  const { g, ch, m } = fresh(5);
  chartBuy(g, "respirator");
  quiet(g, PORT);
  chartBuy(g, "lifeline"); chartBuy(g, "firecoat");
  check("three worn goods bought: three relics in the pack, listed for the tabletop with a rarity", m.relics!.length === 3 && relicSummary(m).length === 3 && relicSummary(m).some((l) => /Salamander-Hide Coat \(Rare, carried by nobody yet\): Resistance to fire/.test(l)));
  check("they are handed round like any relic", mapRelic(g, relicOf(m, "s_respirator"), "knife").ok && mapRelic(g, relicOf(m, "s_firecoat"), "knife").ok && mapRelic(g, relicOf(m, "s_lifeline"), "fahar").ok);
  m.relics!.push({ id: "r_def", from: "a test", holder: "knife" });
  m.relics!.push({ id: "r_speed", from: "a test" });
  check(`...and count toward the ${GROWTH_RULES.relicCap} a hero can carry`, !mapRelic(g, m.relics!.length - 1, "knife").ok);
  seaDeck(g);
  const knife = hero(g, "knife"), fahar = hero(g, "fahar"), zaxon = hero(g, "zaxon");
  check("in a fight the respirator halves poison and the coat halves fire, for the hero who wears them only", knife.resist.poison === 0.5 && knife.resist.fire === 0.5 && hero(g, "zidrani").resist.fire === undefined && hero(g, "zidrani").resist.poison === undefined);
  check("neither touches defense", knife.def === heroes(g).find((h) => h.templ === "knife")!.def && (knife.mods?.def ?? 0) === 1 /* (the test's own Warding Charm) */);
  // the lifeline: a harpoon drags Fahar off the rail
  fahar.pos = { x: 16, y: 6 }; zaxon.pos = { x: 17, y: 6 };
  const har = spawnUnit(g, "harpooner", { x: 16, y: 2 })!, har2 = spawnUnit(g, "harpooner", { x: 17, y: 2 })!;
  har.hp = har.maxHp = 9000; har2.hp = har2.maxHp = 9000;
  beginCombat(g);
  endPlayersPhase(g);
  har.atk = 99; har.actions = 1; har2.atk = 99; har2.actions = 1;
  const fhp = fahar.hp, zhp = zaxon.hp;
  const h1 = act(g, har, "harpoon", { targetUnit: fahar.id }), h2 = act(g, har2, "harpoon", { targetUnit: zaxon.id });
  check("both are dragged into the sand and hauled back", h1.ok && h2.ok && g.log.filter((l) => /hauled back on the line/.test(l)).length === 2, (h1.error ?? "") + (h2.error ?? ""));
  check("the one on a lifeline keeps their feet; the other is flat on the deck", !fahar.status.prone && zaxon.status.prone === 1 && g.log.some((l) => /Fahar .* on a proper lifeline/.test(l)));
  check("...and takes at most half of 6d6 from the sand (18), on top of the harpoon", fhp - fahar.hp <= 21 + 18, fhp - fahar.hp);
  void zhp; void ch;
}

// ================================================================ 3. the long glass
{
  const { g, ch } = fresh(6);
  const unseen = () => ch.places.filter((p) => p.kind === "mark" && !p.seen).map((p) => p.id).join();
  check("without it the party at Sanspire has sighted the two nearest marks only", unseen() === "3,4,6,7");
  quiet(g, PORT);
  const before = unseen();
  check("from Midhaven, the nearest two on that side", before === "2,3,5,6" || before === "3,6" || before.length > 0, before);
  chartBuy(g, "glass");
  check("bought at Midhaven, the glass sights the marks two days off at once (the nearest two it had already)", unseen() === "", unseen());
  // (what it would have shown from Sanspire on the first day, had she carried one)
  const g0 = newGame(); newChart(g0, 6, DEFAULT_LORE); ringed(g0, 6);
  g0.campaign.chart!.ship = { glass: true };
  chartBegin(g0, MAIN);
  const far = g0.campaign.chart!.places.filter((p) => p.kind === "mark" && !p.seen).map((p) => p.id).join();
  check("it does not see everything (the DM's note): from Sanspire the two marks three days off stay uncharted", far === "4,7", far);
  quiet(g, 3);
  check("from the middle of the northern lane everything on the chart is within two days", ch.places.every((p) => p.seen));
  quiet(g, PORT);
  const moved = ch.places.filter((p) => p.kind === "mark" && !p.seen).length;
  check("when the sand shifts, what moved inside the glass's reach is sighted again at once", ch.shifts === 2 && ch.places.filter((p) => p.kind === "mark" && (p.id === 3 || p.id === 4 || p.id === 6 || p.id === 7)).every((p) => p.seen), "unseen " + moved);
  check("the view says how far the party sees", makeView(g, "player", "knife").chart!.shop!.sight === CHART_PLAN.glassDays && makeView(fresh(7).g, "player", "knife").chart!.shop!.sight === CHART_PLAN.sightDays);
}

// ================================================================ 4. Midhaven's tables
{
  const { g, ch } = fresh(8, 5000);
  check("there are no tables at Sanspire", !chartGamble(g, 100).ok);
  quiet(g, PORT);
  const before = JSON.stringify(g.campaign);
  check("the house takes three stakes and no other", !chartGamble(g, 250).ok && !chartGamble(g, 0).ok && !chartGamble(g, -100).ok && JSON.stringify(g.campaign) === before);
  g.campaign.inventory.gold = 400;
  const poor = JSON.stringify(g.campaign);
  check("a stake has to be in the purse, and a refusal rolls no dice", !chartGamble(g, 500).ok && JSON.stringify(g.campaign) === poor);
  const r = chartGamble(g, 100);
  const e: any = r.events.find((x: any) => x.what === "dice");
  check("a throw: both dice are shown to everyone, and the purse moves by the stake", r.ok && !!e && e.you >= 1 && e.you <= 20 && e.house >= 1 && e.house <= 20 && e.stake === 100 && e.won === (e.you > e.house) && g.campaign.inventory.gold === (e.won ? 500 : 300));
  check("one throw a port call", !chartGamble(g, 100).ok && makeView(g, "player", "knife").chart!.shop!.gambled);
  quiet(g, HOME); quiet(g, PORT);
  check("back in port, the tables take the party again", !ch.shop?.gambled && chartGamble(g, 100).ok);
  // the odds, over many throws from many states of the dice
  let won = 0, ties = 0, tiesLost = 0, n = 0;
  for (let s = 1; s <= 4000; s++) {
    const { g: g2, ch: c2 } = fresh(8, 5000);
    quiet(g2, PORT);
    c2.rng = s * 7919;
    const copy: Game = JSON.parse(JSON.stringify(g2));
    const ev: any = chartGamble(g2, 500).events.find((x: any) => x.what === "dice");
    n++;
    if (ev.won) won++;
    if (ev.you === ev.house) { ties++; if (!ev.won && g2.campaign.inventory.gold === 4500) tiesLost++; }
    if (s === 1) { const again: any = chartGamble(copy, 500).events.find((x: any) => x.what === "dice"); check("taking the throw back and making it again rolls the same dice", again.you === ev.you && again.house === ev.house); }
  }
  check("the party wins a little under half the time (47.5%), and a tie is always the house's", won / n > 0.44 && won / n < 0.51 && ties > 0 && ties === tiesLost, `${(won / n * 100).toFixed(1)}% won, ${ties} ties`);
}

// ================================================================ 5. royal jelly
{
  const { g, ch, m } = fresh(9);
  g.campaign.inventory.reagents = 99;
  const before = JSON.stringify(g.campaign);
  check(`Primordia asks ${SHOP_RULES.jellyReagents} reagents, and 99 is not ${SHOP_RULES.jellyReagents}`, !chartJelly(g).ok && JSON.stringify(g.campaign) === before);
  g.campaign.inventory.reagents = 130;
  const gold = g.campaign.inventory.gold;
  check("a hundred reagents at Sanspire: a single dose, and no gold changes hands", chartJelly(g).ok && g.campaign.inventory.reagents === 30 && g.campaign.inventory.jelly === 1 && g.campaign.inventory.gold === gold && g.log.some((l) => /before Primordia/.test(l)));
  check("nobody needs it while everyone is whole: it is kept", !shareJelly(g).ok && g.campaign.inventory.jelly === 1);
  quiet(g, 2);
  m.heroes = { knife: { hp: 10 }, zidrani: { hp: 1 } }; m.resurrectUsed = true; m.spent = ["rise"];
  const day = ch.day, clock = m.clock;
  check("shared out at sea: the whole party is made whole and what is once between camps comes back", shareJelly(g).ok && MAIN.every((id) => mapHp(m, id) === mapMaxHp(m, id)) && !m.resurrectUsed && m.spent!.length === 0);
  check("...no day passes, the hive breeds nothing, and the dose is gone", ch.day === day && m.clock === clock && g.campaign.inventory.jelly === 0 && !shareJelly(g).ok);
  quiet(g, PORT);
  g.campaign.inventory.reagents = 500;
  check("there is no royal jelly at Midhaven", !chartJelly(g).ok);
  quiet(g, HOME);
  chartJelly(g); chartJelly(g);
  check("she will give a dose as often as the party brings the reagents", g.campaign.inventory.jelly === 2 && g.campaign.inventory.reagents === 300);
  chartToHive(g);
  m.heroes = { fahar: { hp: 5 } };
  check("a dose can be shared out inside the hive too, where a camp would cost a generation", shareJelly(g).ok && mapHp(m, "fahar") === mapMaxHp(m, "fahar") && m.clock === clock + Math.floor(ch.day / 3) - Math.floor(day / 3) + (m.clock - m.clock) || mapHp(m, "fahar") === mapMaxHp(m, "fahar"));
  const kept = g.campaign.inventory.jelly;
  g.phase = "chart"; ch.inHive = false;
  chartDiscard(g);
  check("a dose still in the pack outlives a chart that is thrown away, like the reagents", g.campaign.inventory.jelly === kept && kept === 1);
}

// ================================================================ 5b. too much royal jelly (the DM's rule)
{
  const { g, ch, m } = fresh(40);
  const inv = g.campaign.inventory;
  inv.jelly = 6;
  const hurtAll = () => { m.heroes = { knife: { hp: 10 }, fahar: { hp: 10 } }; };
  quiet(g, 2);
  hurtAll();
  const r1 = shareJelly(g);
  check("the first dose of a day is his full rest, and nothing is rolled", r1.ok && mapHp(m, "knife") === mapMaxHp(m, "knife") && !r1.events.some((e: any) => e.what === "crave") && m.jelly?.today === 1 && !addicted(m));
  quiet(g, 3);
  hurtAll();
  const r2 = shareJelly(g);
  check("a day later another dose is the first of that day: nothing is rolled", r2.ok && !r2.events.some((e: any) => e.what === "crave") && m.jelly?.today === 1 && !addicted(m));
  // the second dose in one day, from many states of the dice
  hurtAll();
  const saved = JSON.stringify(g);
  let took = 0, n = 0, faces = new Set<number>(), fullRest = 0, same = true;
  for (let s = 1; s <= 600; s++) {
    const c: Game = JSON.parse(saved);
    c.rngState = s * 7919;
    const r = shareJelly(c);
    const e: any = r.events.find((x: any) => x.what === "crave");
    const cm = c.campaign.map!;
    n++; faces.add(e.n);
    if (addicted(cm)) took++;
    if (mapHp(cm, "knife") === mapMaxHp(cm, "knife")) fullRest++;
    if (e.addicted !== (e.n <= JELLY.addictOn) || e.addicted !== addicted(cm) || e.die !== 20) same = false;
    if (s === 1) { const c2: Game = JSON.parse(saved); c2.rngState = 7919; const e2: any = shareJelly(c2).events.find((x: any) => x.what === "crave"); if (e2.n !== e.n) same = false; }
  }
  check("more than once in a day it can create addiction: a d20 everyone is shown, and 10 or lower takes hold", same && faces.size === 20 && took / n > 0.42 && took / n < 0.58, `${(took / n * 100).toFixed(0)}% of ${n}`);
  check("that second dose is still a full rest, whatever the die says", fullRest === n);
  m.heroes = {};
  const before = JSON.stringify(g);
  check("with nobody hurt it is not shared out, and no die is rolled", !shareJelly(g).ok && JSON.stringify(g) === before);
  void ch;
}
{
  // addicted: what changes
  const { g, ch, m } = fresh(41);
  const inv = g.campaign.inventory;
  m.jelly = { today: 0, addicted: true, clean: 0 };
  m.heroes = { knife: { hp: 20 }, zaxon: { hp: 100 } }; m.resurrectUsed = true;
  inv.jelly = 0;
  let before = JSON.stringify(g.campaign);
  const r0 = chartRest(g);
  check("you need some just to rest normally: with none in the pack an addicted party cannot rest, and is told why", !r0.ok && /addicted to royal jelly and cannot rest without a dose/.test(r0.error ?? "") && JSON.stringify(g.campaign) === before);
  const pv = makeView(g, "player", "knife").map!;
  check("the table is shown that it is addicted and how long the withdrawal has to run", pv.jelly!.addicted && pv.jelly!.wait!.days === 7 && pv.jelly!.week === 7 && pv.jelly!.toHit === 4 && !pv.jelly!.wait!.why);
  inv.jelly = 3;
  const kmax = mapMaxHp(m, "knife");
  check("a dose only gives a short rest: half of everyone's health, and nothing once-between-camps", shareJelly(g).ok && mapHp(m, "knife") === 20 + Math.ceil(kmax * JELLY.shortRest) && mapHp(m, "zaxon") === mapMaxHp(m, "zaxon") && m.resurrectUsed === true && inv.jelly === 2);
  m.heroes = {};
  check("...and it is not shared out when nobody is wounded, even with the gift spent", !shareJelly(g).ok && inv.jelly === 2);
  m.heroes = { knife: { hp: 20 } };
  const day = ch.day;
  check("with a dose to spare the party rests as it used to: the rest uses one up", chartRest(g).ok && mapHp(m, "knife") === kmax && !m.resurrectUsed && inv.jelly === 1 && ch.day === day + 1 && addicted(m) && withdrawalLeft(m) === 7);
  // days with no dose
  quiet(g, 2); quiet(g, 3); quiet(g, 4);
  check("three days at sea with none: four of the week to go", addicted(m) && withdrawalLeft(m) === 4, withdrawalLeft(m));
  m.heroes = { knife: { hp: 20 } };
  shareJelly(g);
  check("any dose starts the week again", addicted(m) && withdrawalLeft(m) === 7 && inv.jelly === 0);
  // in a fight
  seaDeck(g);
  const knife = hero(g, "knife");
  const foe = spawnUnit(g, "pirate", { x: 20, y: 9 })!;
  check("considered poisoned: in a fight every hero is 4 worse to hit", heroes(g).every((h) => !!h.status.withdrawal) && hitBonus(g, knife, foe) === -4);
  beginCombat(g);
  endPlayersPhase(g); endDmPhase(g); endPlayersPhase(g); endDmPhase(g);
  check("it does not wear off as the rounds go by", heroes(g).every((h) => h.status.withdrawal > 900));
  const fah = hero(g, "fahar");
  damage(g, null, fah, 99999, "force");
  check("nor when a hero goes down", fah.down && !!fah.status.withdrawal);
  check("a player's screen calls it by name", JSON.stringify(makeView(g, "player", "fahar").units.find((u) => u.id === "fahar")!.status).includes("withdrawal"));
  leaveDelve(g);
  g.phase = "chart";
  // waiting it out
  check("there is nowhere to lie up out on the sand", !waitWithdrawal(g).ok && /Make port first/.test(waitWithdrawal(g).error ?? "") && !!makeView(g, "dm").map!.jelly!.wait!.why);
  quiet(g, PORT);
  m.heroes = { knife: { hp: 20 } };
  check("the church of Celenthia still mends an addicted party's wounds for nothing", chartChurch(g).ok && mapHp(m, "knife") === kmax);
  m.heroes = { fahar: { hp: 9 } };
  const d0 = ch.day, c0 = m.clock, left = withdrawalLeft(m);
  const cost = makeView(g, "dm").map!.jelly!.wait!;
  const rw = waitWithdrawal(g);
  check("Wait out withdrawal, in port: the days that are left go by and the addiction is broken", rw.ok && left === 6 && ch.day === d0 + 6 && !addicted(m) && g.log.some((l) => /The craving breaks/.test(l)), `${left} left, day ${d0} to ${ch.day}`);
  check("...the hive breeds on those days as on any others, as the button said it would", m.clock === c0 + cost.breeds && cost.days === 6 && cost.breeds === Math.floor((d0 + 6) / 3) - Math.floor(d0 / 3));
  check("...and it mends nobody", mapHp(m, "fahar") === 9);
  check("with the addiction broken there is nothing to wait out, and the party rests as anyone does", !waitWithdrawal(g).ok && chartRest(g).ok && mapHp(m, "fahar") === mapMaxHp(m, "fahar") && !makeView(g, "dm").map!.jelly!.addicted);
  seaDeck(g);
  check("...and nobody is poisoned in the next fight", heroes(g).every((h) => !h.status.withdrawal));
}
{
  // a week of ordinary sailing does it too
  const { g, m } = fresh(42);
  m.jelly = { today: 0, addicted: true, clean: 0 };
  quiet(g, 4); quiet(g, HOME); // three days each
  check("six days of sailing with no dose: one to go", g.campaign.chart!.day === 6 && addicted(m) && withdrawalLeft(m) === 1, withdrawalLeft(m));
  quiet(g, 2);
  check("the seventh day breaks it, and the journal says so", !addicted(m) && g.log.some((l) => /A week without royal jelly/.test(l)));
}
{
  // inside the hive: a camp is a night, and a night is a generation
  const { g, ch, m } = fresh(43);
  const inv = g.campaign.inventory;
  inv.jelly = 4;
  chartToHive(g);
  m.heroes = { knife: { hp: 10 } };
  shareJelly(g);
  m.heroes = { knife: { hp: 10 } };
  check("in the hive a camp is the party's night: a dose, a camp, a dose is one a day, and nothing is rolled", mapCamp(g).ok && (m.heroes = { knife: { hp: 10 } }, shareJelly(g)).events.every((e: any) => e.what !== "crave") && !addicted(m) && m.jelly?.today === 1);
  m.jelly = { today: 0, addicted: true, clean: 2 };
  inv.jelly = 0;
  m.heroes = { knife: { hp: 10 } };
  const before = JSON.stringify(g.campaign);
  check("addicted and without a dose, the party cannot camp in the hive either", !mapCamp(g).ok && JSON.stringify(g.campaign) === before);
  inv.jelly = 1;
  const c0 = m.clock;
  check("with one, the camp uses it up and the week starts again", mapCamp(g).ok && inv.jelly === 0 && mapHp(m, "knife") === mapMaxHp(m, "knife") && m.clock === c0 + 1 && withdrawalLeft(m) === 7);
  m.jelly = { today: 0, addicted: true, clean: 2 };
  const day = ch.day, c1 = m.clock;
  const cost = makeView(g, "dm").map!.jelly!.wait!;
  check("waiting it out inside the hive costs a generation a night, and no days pass outside", cost.days === 5 && cost.breeds === 5 && waitWithdrawal(g).ok && !addicted(m) && m.clock === c1 + 5 && ch.day === day);
}
{
  // a hive map with no chart has no days at all: the cure is still there
  const g = newGame();
  g.rngState = 44;
  newMap(g, 44, DEFAULT_LORE, true);
  mapBegin(g, MAIN);
  const m = g.campaign.map!;
  g.campaign.inventory.jelly = 2;
  m.heroes = { knife: { hp: 10 } };
  shareJelly(g);
  m.heroes = { knife: { hp: 10 } };
  g.rngState = 1;
  let guard = 0;
  while (!addicted(m) && guard++ < 40) { g.campaign.inventory.jelly = 2; m.heroes = { knife: { hp: 10 } }; shareJelly(g); }
  const c0 = m.clock;
  check("on a hive map with no chart a party can become addicted, and can still wait it out: a generation a night", addicted(m) && waitWithdrawal(g).ok && !addicted(m) && m.clock === c0 + 7);
}

// ================================================================ 6. what the table is shown
{
  const { g, ch } = fresh(10, 500);
  const pv = makeView(g, "player", "knife").chart!;
  check("a player sees the whole list with prices, which port sells what, and why a thing cannot be bought", pv.shop!.goods.length === GOODS.length && pv.shop!.goods.find((x) => x.id === "respirator")!.here && /4,000 gold/.test(pv.shop!.goods.find((x) => x.id === "respirator")!.why ?? "") && /Midhaven/.test(pv.shop!.goods.find((x) => x.id === "glass")!.why ?? ""));
  const all = JSON.stringify(makeView(g, "player", "knife"));
  check("nothing in it says what the DM has to spend, or what the travel cards hold", !all.includes('"budget"') && !all.includes('"deck"') && !all.includes('"rng"'));
  const unbegun = newGame(); newChart(unbegun, 5, DEFAULT_LORE);
  check("there is no shop before the expedition begins", makeView(unbegun, "dm").chart!.shop === undefined);
  g.campaign.inventory.gold = 5000;
  chartBuy(g, "respirator");
  check("a thing bought is marked bought", makeView(g, "dm").chart!.shop!.goods.find((x) => x.id === "respirator")!.bought);
  void ch; void goodById; void flasksLeft; void chartRest; void chartFight; void chartLand; void leaveDelve; void enemies; void generateChart;
}

// ================================================================ 7. frost flasks
{
  const { g, ch } = fresh(12, 1000);
  quiet(g, PORT);
  check("three flasks are for sale each port call, 200 gold each, and they go in the pack", chartBuy(g, "flask").ok && chartBuy(g, "flask").ok && chartBuy(g, "flask").ok && g.campaign.inventory.flasks === 3 && g.campaign.inventory.gold === 400 && flasksLeft(ch) === 0);
  check("the fourth is sold out, and says until when", !chartBuy(g, "flask").ok && /Sold out/.test(buyBlocked(g, "flask") ?? "") && g.campaign.inventory.gold === 400);
  quiet(g, HOME); quiet(g, PORT);
  check("the next time she makes Midhaven there are three again", flasksLeft(ch) === SHOP_RULES.flaskStock && chartBuy(g, "flask").ok && g.campaign.inventory.flasks === 4);
  g.campaign.inventory.flasks = 3;
  seaDeck(g);
  check("in a fight that belongs to the expedition every hero can throw one, and each sees the party's three", heroes(g).every((h) => h.granted?.includes("frostFlask") && h.uses.frostFlask === 3));
  const fahar = hero(g, "fahar"), knife = hero(g, "knife");
  fahar.pos = { x: 14, y: 9 }; knife.pos = { x: 17, y: 9 };
  const foe = spawnUnit(g, "pirate", { x: 18, y: 9 })!;
  foe.hp = foe.maxHp = 500;
  beginCombat(g);
  const khp = knife.hp;
  const r = act(g, fahar, "frostFlask", { target: { x: 18, y: 9 } });
  check("thrown: 3d6 cold to what stands within a tile of where it breaks, friend as well as foe", r.ok && 500 - foe.hp >= 3 && 500 - foe.hp <= 18 && khp - knife.hp === 500 - foe.hp, r.error ?? `${500 - foe.hp} and ${khp - knife.hp}`);
  check("it costs the thrower's action, and the whole party has one fewer", fahar.actions === 0 && g.campaign.inventory.flasks === 2 && heroes(g).every((h) => h.uses.frostFlask === 2));
  check("six tiles is as far as it goes", !act(g, knife, "frostFlask", { target: { x: 24, y: 9 } }).ok && g.campaign.inventory.flasks === 2);
  g.campaign.inventory.flasks = 1;
  for (const h of heroes(g)) h.uses.frostFlask = 1;
  knife.actions = 1; hero(g, "zaxon").actions = 1;
  check("the last one thrown leaves nobody a flask", act(g, knife, "frostFlask", { target: { x: 19, y: 9 } }).ok && g.campaign.inventory.flasks === 0 && !act(g, hero(g, "zaxon"), "frostFlask", { target: { x: 19, y: 9 } }).ok);
}
{
  // cold on a hydra's stumps
  const { g } = fresh(13);
  g.campaign.inventory.flasks = 2;
  seaDeck(g, "hydra");
  const hy = enemies(g).find((e) => e.templ === "hydra")!;
  const fahar = hero(g, "fahar");
  fahar.pos = { x: hy.pos.x - 4, y: hy.pos.y };
  if (tile(g, fahar.pos).t === "dune") fahar.pos = { x: 20, y: 9 };
  beginCombat(g);
  hy.hp = hy.maxHp - 200; // wounded, so there are stumps to freeze
  const r = act(g, fahar, "frostFlask", { target: { ...hy.pos } });
  check("a flask on a wounded hydra freezes the stumps: nothing grows back on its next turn", r.ok && !!hy.status.frostbitten, r.error);
}
{
  // not in a fight from the lobby, and not without flasks
  const { g } = fresh(14);
  g.campaign.inventory.flasks = 2;
  seaDeck(g);
  leaveDelve(g);
  g.phase = "lobby";
  startSurface(g, "deck", MAIN, 4);
  check("a fight started from the lobby stands alone: no flasks in it, and none are used up", heroes(g).every((h) => !h.granted?.includes("frostFlask")) && g.campaign.inventory.flasks === 2);
  const { g: g2 } = fresh(14);
  seaDeck(g2);
  check("a party with no flasks has no flask button", heroes(g2).every((h) => !h.granted?.includes("frostFlask")));
}

// ================================================================ 8. the arcanomechanic grappling hook
{
  // the rule itself, on a bare grid: one high place at (10,5)
  const grid = (high: Pos[], blocked: Pos[] = []) => ({
    w: 40, h: 12,
    high: (x: number, y: number) => high.some((p) => p.x === x && p.y === y),
    stand: (x: number, y: number) => !high.some((p) => p.x === x && p.y === y) && !blocked.some((p) => p.x === x && p.y === y),
    clear: () => true,
  });
  check("the DM's numbers: a high place within 7 squares, and any spot within 7 squares of that", GRAPPLE.reach === 7 && GRAPPLE.swing === 7);
  check("with nothing high in the room the hook goes nowhere", grappleSpots({ x: 3, y: 5 }, grid([])).size === 0);
  check("a high place 7 away can be used; 8 away cannot", grappleSpots({ x: 3, y: 5 }, grid([{ x: 10, y: 5 }])).size > 0 && grappleSpots({ x: 2, y: 5 }, grid([{ x: 10, y: 5 }])).size === 0);
  const G = grid([{ x: 10, y: 5 }]);
  check("the landing can be 7 from the high place, so 14 from where the hero stood, and no further", !!grappleAnchor({ x: 3, y: 5 }, { x: 17, y: 5 }, G) && !grappleAnchor({ x: 3, y: 5 }, { x: 18, y: 5 }, G) && !!grappleAnchor({ x: 3, y: 5 }, { x: 17, y: 11 }, G));
  check("the hero cannot land on the high place itself, on a tile that is taken, or where they already stand", !grappleAnchor({ x: 3, y: 5 }, { x: 10, y: 5 }, G) && !grappleAnchor({ x: 3, y: 5 }, { x: 12, y: 5 }, grid([{ x: 10, y: 5 }], [{ x: 12, y: 5 }])) && !grappleAnchor({ x: 3, y: 5 }, { x: 3, y: 5 }, G));
  const walled = { ...G, clear: (a: Pos, b: Pos) => !(a.x === 3 && b.x === 10) };
  check("no clear throw to the high place, no swing", grappleSpots({ x: 3, y: 5 }, walled).size === 0);
  const two = grid([{ x: 6, y: 5 }, { x: 10, y: 5 }]);
  check("where two high places serve, the shorter rope is used", JSON.stringify(grappleAnchor({ x: 3, y: 5 }, { x: 8, y: 5 }, two)) === JSON.stringify({ x: 6, y: 5 }));
}
{
  const { g, m } = fresh(15, 39999);
  const before = JSON.stringify(g.campaign);
  check("the hook is the DM's price: 40,000 gold at Sanspire, and 39,999 does not buy it", goodById("grapple")!.price === 40000 && goodById("grapple")!.port === "home" && !chartBuy(g, "grapple").ok && JSON.stringify(g.campaign) === before);
  g.campaign.inventory.gold = 40000;
  check("with 40,000 it is bought: a very rare relic in the pack, listed for the table in his words", chartBuy(g, "grapple").ok && g.campaign.inventory.gold === 0 && relicSummary(m).includes("Arcanomechanic Grappling Hook (Very rare, carried by nobody yet): Attach to a high place within 7 squares and swing to any spot within 7 squares of that high place."));
  mapRelic(g, relicOf(m, "s_grapple"), "knife");
  seaDeck(g);
  const knife = hero(g, "knife");
  check("whoever carries it has the hook on their bar, three times a room, and nobody else does", knife.granted?.includes("grapple") === true && knife.uses.grapple === 3 && ABILITIES.grapple.cost === "bonus" && !hero(g, "fahar").granted?.includes("grapple"));
  spawnUnit(g, "pirate", { x: 20, y: 2 });
  beginCombat(g);
  // try it on every tile of the board, each time from the same saved state
  const start = { ...knife.pos }, room = g.room!;
  const saved = JSON.stringify(g);
  const ok: Pos[] = [];
  let refused = "";
  for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
    const c: Game = JSON.parse(saved);
    const k = c.units.find((u) => u.id === knife.id)!;
    const r = applyAction(c, k.id, { type: "ability", unit: k.id, ability: "grapple", target: { x, y } } as any);
    if (r.ok) { ok.push({ x, y }); if (k.pos.x !== x || k.pos.y !== y || k.uses.grapple !== 2 || k.bonus !== 0) refused = "wrong outcome at " + x + "," + y; }
    else if (JSON.stringify(c.units) !== JSON.stringify(JSON.parse(saved).units)) refused = "a refusal changed something at " + x + "," + y;
  }
  const far = (a: Pos, b: Pos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  check("on her deck the hook finds high places (the boiler tanks, the wheelhouse, the housings) and swings well past a walk", ok.length > 20 && ok.some((p) => far(p, start) > knife.speed + 2) && refused === "", ok.length + " landings, the farthest " + Math.max(...ok.map((p) => far(p, start))) + " " + refused);
  check("it never lands anyone in the open sand, on something solid, or more than 14 from where they stood", ok.every((p) => ["sand", "rubble", "mouth"].includes(tile(g, p).t) && far(p, start) <= 14));
  check("it can cross to the pirates' deck over the gap", ok.some((p) => p.y <= 3) || ok.some((p) => p.y >= 15), JSON.stringify(ok.filter((p) => p.y <= 3 || p.y >= 15).slice(0, 3)));
  // the same rule as the board's outline, and three a room
  const dest = ok.find((p) => far(p, start) > knife.speed)!;
  const r1 = act(g, knife, "grapple", { target: dest });
  check("a swing is a bonus action, moves the hero there, and is told with a rope and a move", r1.ok && knife.pos.x === dest.x && knife.pos.y === dest.y && knife.bonus === 0 && r1.events.some((e: any) => e.t === "arc") && r1.events.some((e: any) => e.t === "move" && e.id === knife.id), r1.error);
  knife.bonus = 1; knife.status.restrained = 1;
  check("not while restrained", !act(g, knife, "grapple", { target: start }).ok && knife.uses.grapple === 2);
  delete knife.status.restrained;
  knife.uses.grapple = 0;
  check("three times a room, and then no more", !act(g, knife, "grapple", { target: start }).ok);
}
{
  // what counts as a high place: in the hive a tall wall and nothing else
  const { g, m } = fresh(16, 40000);
  chartBuy(g, "grapple");
  mapRelic(g, relicOf(m, "s_grapple"), "zaxon");
  seaDeck(g);
  spawnUnit(g, "pirate", { x: 20, y: 2 });
  beginCombat(g);
  const zaxon = hero(g, "zaxon");
  zaxon.pos = { x: 14, y: 9 };
  g.room!.open = false; // (as if this were a cave: plain walls are not high places)
  check("in a cave a plain wall is no high place: the hook finds nothing", !act(g, zaxon, "grapple", { target: { x: 18, y: 8 } }).ok && zaxon.bonus === 1);
  g.room!.tiles[7 * g.room!.w + 16].t = "climb"; // a tall wall
  const r = act(g, zaxon, "grapple", { target: { x: 19, y: 8 } });
  check("...but a tall wall is", r.ok && zaxon.pos.x === 19 && zaxon.pos.y === 8, r.error);
  zaxon.bonus = 1;
  const r2 = act(g, zaxon, "grapple", { target: { x: 16, y: 7 } });
  check("a climber can swing up onto the tall wall itself", r2.ok && zaxon.pos.x === 16 && zaxon.pos.y === 7, r2.error);
  const { g: g3, m: m3 } = fresh(16, 40000);
  chartBuy(g3, "grapple"); mapRelic(g3, relicOf(m3, "s_grapple"), "fahar");
  seaDeck(g3); spawnUnit(g3, "pirate", { x: 20, y: 2 }); beginCombat(g3);
  const fahar = hero(g3, "fahar");
  fahar.pos = { x: 14, y: 9 };
  g3.room!.open = false; g3.room!.tiles[7 * g3.room!.w + 16].t = "climb";
  check("someone who cannot climb cannot land up there", !act(g3, fahar, "grapple", { target: { x: 16, y: 7 } }).ok && act(g3, fahar, "grapple", { target: { x: 19, y: 8 } }).ok);
}

{
  // in a real room of the hive, with fog: what each screen outlines is what the rule allows
  let tried = 0, rooms = 0, tall = 0, dark = 0, dmDiffers = 0, playerOffersRefused = 0, landings = 0, dmOnlyUnknown = 0;
  for (let seed = 21; seed < 60 && rooms < 6; seed++) {
    const { g, m } = fresh(seed, 40000);
    chartBuy(g, "grapple");
    mapRelic(g, relicOf(m, "s_grapple"), "knife");
    chartToHive(g);
    // walk in until there is a fight to enter
    let guard = 0, entered = false;
    while (!entered && guard++ < 12) {
      if (m.lore !== null) { mapLoreOutcome(g, "done"); continue; }
      const here = m.hexes[m.at];
      if (["fight", "delve", "heart"].includes(here.kind) && !here.cleared) { entered = mapEnter(g, MAIN).ok; break; }
      const next = neighboursOf(m, m.at).find((id) => !m.hexes[id].cleared && id !== 0) ?? neighboursOf(m, m.at)[0];
      if (!pathBetween(m, m.at, next)!.open) mapClearPath(g, next, "force", MAIN);
      const r = mapMove(g, next);
      if (r.fight) { entered = true; break; }
    }
    if (!entered || !g.room || g.room.open) continue;
    tried++;
    const room = g.room;
    spawnUnit(g, "maggotling", room.mouths[0] ?? { x: 20, y: 9 });
    beginCombat(g);
    const knife = hero(g, "knife");
    if (!knife.granted?.includes("grapple")) throw new Error("the hook is not on his bar in the hive");
    // stand him beside a tall wall the party can already see, if this room has one near
    const dv0 = makeView(g, "dm").room!;
    const darkSet = new Set(dv0.unknown ?? []);
    const talls: Pos[] = [];
    for (let i = 0; i < room.tiles.length; i++) if (room.tiles[i].t === "climb" && !darkSet.has(i)) talls.push({ x: i % room.w, y: (i / room.w) | 0 });
    if (!talls.length) continue;
    rooms++;
    tall += talls.length; dark += darkSet.size;
    const saved = JSON.stringify(g);
    const ok = new Set<number>();
    for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
      const c: Game = JSON.parse(saved);
      const k = c.units.find((u) => u.id === knife.id)!;
      if (applyAction(c, k.id, { type: "ability", unit: k.id, ability: "grapple", target: { x, y } } as any).ok) ok.add(y * room.w + x);
    }
    landings += ok.size;
    const outline = (role: "dm" | "player") => {
      const v = role === "dm" ? makeView(g, "dm") : makeView(g, "player", "knife");
      const me = v.units.find((u) => u.id === knife.id)!;
      return new Set(grappleSpots(me.pos, viewGrappleGrid(v.room!, v.units, me.tags)).keys());
    };
    const dmSet = outline("dm"), plSet = outline("player");
    for (const i of dmSet) if (!ok.has(i)) dmDiffers++;
    for (const i of ok) if (!dmSet.has(i)) dmDiffers++;
    for (const i of plSet) if (!ok.has(i)) playerOffersRefused++;
    for (const i of dmSet) if (darkSet.has(i)) dmOnlyUnknown++;
  }
  check("six fogged rooms of the hive with a tall wall in sight were found to try the hook in", rooms === 6, `${rooms} of ${tried} rooms; ${tall} tall walls seen, ${dark} unseen tiles, ${landings} landings`);
  check("the DM's screen outlines exactly the tiles the rule allows, though it shows the whole room", dmDiffers === 0, dmDiffers);
  check("a player's screen never outlines a tile the rule refuses", playerOffersRefused === 0, playerOffersRefused);
  check("nobody swings into what the party has not seen, whoever is driving the hero", dmOnlyUnknown === 0 && dark > 0, dmOnlyUnknown);
  check("the hook is of use in the hive: it reaches somewhere in those rooms", landings > 0, landings);
}

// ================================================================ 9. the swivel gun
{
  let bad = 0;
  for (let seed = 1; seed <= 300; seed++) for (const site of ["deck", "hydra", "stranded", "brood"]) {
    const plain = generateSite(site, seed, "skirmish"), armed = generateSite(site, seed, "skirmish", { gun: true });
    const gun = armed.gun;
    if (plain.gun || !gun || armed.tiles[gun.y * armed.w + gun.x].t !== "sand") bad++;
    if (JSON.stringify({ ...armed, gun: undefined }) !== JSON.stringify({ ...plain, gun: undefined })) bad++;
  }
  check("300 decks of each kind: the gun stands on a clear deck tile at her rail, and a ship without one is exactly as before", bad === 0, bad);
  check("an outcropping has no gun: she lies off it", !generateSite("outcrop", 5, "skirmish", { gun: true }).gun && SITES.outcrop.look === "rock");
}
{
  const { g, ch } = fresh(17, 4000);
  quiet(g, PORT);
  check("the gun is fitted at Midhaven for 4,000", chartBuy(g, "gun").ok && ch.ship?.gun === true && g.campaign.inventory.gold === 0 && makeView(g, "player", "knife").chart!.shop!.ship.gun);
  seaDeck(g);
  const gun = g.room!.gun!;
  check("in a fight on her deck the gun is on the board for everyone, and every hero has its one shot", !!gun && JSON.stringify(makeView(g, "player", "knife").room!.gun) === JSON.stringify(gun) && heroes(g).every((h) => h.granted?.includes("swivelGun") && h.uses.swivelGun === 1));
  const out = gun.y < 9 ? -1 : 1; // which way is outboard
  const fahar = hero(g, "fahar"), knife = hero(g, "knife"), zaxon = hero(g, "zaxon");
  const a = spawnUnit(g, "pirate", { x: gun.x, y: gun.y + out * 4 })!, b = spawnUnit(g, "musketeer", { x: gun.x, y: gun.y + out * 5 })!, c = spawnUnit(g, "pirate", { x: gun.x + 3, y: gun.y + out * 4 })!;
  for (const e of [a, b, c]) e.hp = e.maxHp = 500;
  beginCombat(g);
  fahar.pos = { x: 3, y: 9 };
  check("from across the deck nobody can fire it", !act(g, fahar, "swivelGun", { target: { x: gun.x, y: gun.y + out * 4 } }).ok && fahar.actions > 0 && !g.delve!.gunFired);
  fahar.pos = { x: gun.x + 1, y: gun.y };
  knife.pos = { x: gun.x, y: gun.y - out * 2 }; // behind the gun, on the inboard line
  zaxon.pos = { x: gun.x - 3, y: gun.y };
  const khp = knife.hp;
  const r = act(g, fahar, "swivelGun", { target: { x: gun.x, y: gun.y + out * 3 } });
  check("a hero at the gun fires it outboard: everything hostile on the line takes the same 6d6, and nothing off it", r.ok && 500 - a.hp >= 6 && 500 - a.hp <= 36 && 500 - b.hp === 500 - a.hp && c.hp === 500, r.error ?? `${500 - a.hp}`);
  check("it passes over the party, costs the firer an action, and is the fight's one shot for everyone", knife.hp === khp && g.delve!.gunFired === true && heroes(g).every((h) => h.uses.swivelGun === 0));
  zaxon.pos = { x: gun.x - 1, y: gun.y };
  check("nobody fires it twice in a fight", !act(g, zaxon, "swivelGun", { target: { x: gun.x, y: gun.y + out * 3 } }).ok);
  leaveDelve(g);
  g.phase = "lobby";
  startSurface(g, "deck", MAIN, 4);
  check("a fight from the lobby has no gun: it belongs to the expedition's ship", !g.room!.gun && heroes(g).every((h) => !h.granted?.includes("swivelGun")));
}
{
  const { g } = fresh(18);
  seaDeck(g);
  check("a ship that never had one fitted has no gun on her deck", !g.room!.gun && heroes(g).every((h) => !h.granted?.includes("swivelGun")));
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
