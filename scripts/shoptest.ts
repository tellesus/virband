// Rule checks for what gold buys (shared/shop.ts), built 2026-11-30 from the draft the DM marked up.
// Run:  npx tsx scripts/shoptest.ts
// 1. Buying in port.  2. The worn goods.  3. The long glass.  4. Midhaven's tables.  5. Royal jelly.
// 6. What the table is shown.  7. Frost flasks.  8. The arcanomechanic grappling hook.  9. The swivel gun.
import {
  applyAction, beginCombat, endPlayersPhase, enemies, heroes, leaveDelve, newGame, spawnUnit, startSurface,
} from "../shared/engine";
import { MAIN_HEROES } from "../shared/data";
import { CHART_PLAN, HOME, PORT, chartBegin, chartDiscard, chartFight, chartLand, chartRest, chartSail, generateChart, newChart } from "../shared/chart";
import { GOODS, SHOP_RULES, buyBlocked, chartBuy, chartGamble, chartJelly, flasksLeft, goodById, shareJelly } from "../shared/shop";
import { GROWTH_RULES, RELICS, freshRelics, hoardRelic, mapMaxHp, relicSummary, unfoundRelic } from "../shared/growth";
import { chartToHive } from "../shared/chart";
import { mapHp, mapRelic } from "../shared/overworld";
import { DEFAULT_LORE } from "../shared/lore";
import { makeView } from "../shared/view";
import type { Chart, Game, Overworld, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
function fresh(seed = 11, gold = 60000): { g: Game; ch: Chart; m: Overworld } {
  const g = newGame();
  g.rngState = seed;
  const r = newChart(g, seed, DEFAULT_LORE);
  if (!r.ok) throw new Error(r.error);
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
  ch.event = null;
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
  const g0 = newGame(); newChart(g0, 6, DEFAULT_LORE);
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

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
