// What gold buys. The two ports of the chart each sell a short, fixed list (agreed with the DM on 2026-11-30, from a
// draft he marked up): ship's work and sailors' goods at Midhaven, Thri-Kreen work at Sanspire's trade ring. Royal
// jelly is not sold: Primordia gives a dose for reagents. Midhaven has gambling tables.
//
// Nothing here is a move of the DM's: the stock is the same on every chart and the table does the buying.
//
// Worn goods are relics in all but where they come from (growth.ts, tier "shop"): they take one of a hero's three
// slots, are handed round like any relic and are listed for the tabletop. They are never dealt to a cache or a hoard,
// so the dungeons keep their own. Ship's fittings stay with the chart. Frost flasks and royal jelly go in the pack
// (the campaign's inventory, beside the reagents), so they outlive a chart that is thrown away.

import type { Chart, Game, GameEvent, Overworld } from "./types";
import { SEA_RULES, log, seaDays } from "./engine";
import type { Result } from "./engine";
import { atSea, chartDice, lookOut } from "./chart";
import { mapMaxHp, relicById } from "./growth";
import { mapHp, mapParty } from "./overworld";
import { JELLY, addicted, dosesToday, jellyDosed, jellyNights, withdrawalLeft } from "./jelly";
import { rand } from "./rng";

export interface Good {
  id: string;
  port: "home" | "port"; // Sanspire, or Midhaven
  price: number;
  /** ship: a fitting for the Felis Margarita, bought once. worn: a relic, bought once. flask: a few each port call. */
  kind: "ship" | "worn" | "flask";
  name: string;
  text: string;
  relic?: string; // worn: the relic it puts in the pack
  fit?: "glass" | "gun"; // ship: which fitting
}

/** Numbers in one place, to tune after a real game night. Prices follow the 2024 DMG's values by rarity. */
export const SHOP_RULES = {
  flaskStock: 3, // frost flasks for sale each time the ship makes Midhaven
  jellyReagents: 100, // what Primordia asks for one dose of royal jelly (the DM's number)
  stakes: [100, 500, 2000], // what can be put down at Midhaven's tables, once a port call
  die: 20, // ...on a roll of this die against the house's; the higher wins, a tie is the house's
};

export const GOODS: Good[] = [
  // ---- Midhaven: a sandship port
  { id: "glass", port: "port", price: 1000, kind: "ship", fit: "glass", name: "Lookout's Long Glass", text: "From wherever she lies, the party sights what every mark within two days' sail holds (one day without it)." },
  { id: "gun", port: "port", price: 4000, kind: "ship", fit: "gun", name: "Swivel Gun", text: "Mounted at her rail. In every fight on her deck, once a fight, a hero standing at it fires: 6d6 to every enemy in a straight line." },
  { id: "flask", port: "port", price: 200, kind: "flask", name: "Frost Flask", text: "Any hero throws one in a fight, 6 tiles: 3d6 cold to everything within 1 tile of where it breaks. Cold stops a hydra's heads growing back." },
  { id: "lifeline", port: "port", price: 400, kind: "worn", relic: "s_lifeline", name: "Sailor's Lifeline", text: "" },
  { id: "firecoat", port: "port", price: 4000, kind: "worn", relic: "s_firecoat", name: "Salamander-Hide Coat", text: "" },
  // ---- Sanspire: the trade ring
  { id: "respirator", port: "home", price: 4000, kind: "worn", relic: "s_respirator", name: "Resin Respirator", text: "" },
  { id: "prism", port: "home", price: 5000, kind: "worn", relic: "s_prism", name: "Prism of Changing", text: "" }, // (the DM's ask of 2026-12-22: change what element your spells and abilities deal)
  { id: "grapple", port: "home", price: 40000, kind: "worn", relic: "s_grapple", name: "Arcanomechanic Grappling Hook", text: "" }, // (the DM's item and price)
];
export const goodById = (id: string) => GOODS.find((x) => x.id === id);
/** What a good is called and does: a worn one reads from its relic, so the two can never disagree. */
export function goodText(gd: Good): { name: string; text: string } {
  const r = gd.relic ? relicById(gd.relic) : undefined;
  return r ? { name: r.name, text: r.text } : { name: gd.name, text: gd.text };
}

let EV: GameEvent[] = [];
const done = (): Result => ({ ok: true, events: EV });
const fail = (error: string): Result => ({ ok: false, error, events: [] });
const ev = (what: string, more: Record<string, unknown> = {}) => EV.push({ t: "chart", what, ...more } as any);
const gp = (n: number) => n.toLocaleString("en-US");

/** The chart, when the table is on it with the expedition under way and nothing waiting to be answered. */
function inPort(g: Game): { ch: Chart; m: Overworld } | string {
  const ch = g.campaign.chart, m = g.campaign.map;
  if (g.phase !== "chart" || !ch || !m) return "No chart is open.";
  if (!ch.started) return "The expedition has not begun.";
  if (m.won || atSea(ch) || ch.showing) return "Not now.";
  return { ch, m };
}
export const flasksLeft = (ch: Chart) => Math.max(0, SHOP_RULES.flaskStock - (ch.shop?.flasksSold ?? 0));

/** Why the party cannot buy this where the ship lies, or null if it can. */
export function buyBlocked(g: Game, id: string): string | null {
  const o = inPort(g);
  if (typeof o === "string") return o;
  const { ch } = o;
  const gd = goodById(id);
  if (!gd) return "Nobody sells that.";
  const here = ch.places[ch.at];
  if (here.kind !== gd.port) return `That is sold at ${ch.places.find((p) => p.kind === gd.port)?.name ?? "the other port"}.`;
  if (gd.kind === "flask") { if (flasksLeft(ch) <= 0) return "Sold out, until the ship next makes port here."; }
  else if (ch.shop?.bought.includes(id)) return "The party already has it. There was only the one.";
  const gold = g.campaign.inventory.gold;
  if (gold < gd.price) return `It costs ${gp(gd.price)} gold. The party has ${gp(gold)}.`;
  return null;
}

/** Buy something from the port the ship lies in, out of the party's one purse. */
export function chartBuy(g: Game, id: string): Result {
  EV = [];
  const why = buyBlocked(g, id);
  if (why) return fail(why);
  const ch = g.campaign.chart!, m = g.campaign.map!;
  const gd = goodById(id)!, inv = g.campaign.inventory;
  const here = ch.places[ch.at];
  const { name } = goodText(gd);
  inv.gold -= gd.price;
  const shop = ch.shop ?? (ch.shop = { bought: [] });
  if (gd.kind === "flask") {
    shop.flasksSold = (shop.flasksSold ?? 0) + 1;
    inv.flasks = (inv.flasks ?? 0) + 1;
    log(g, `Bought at ${here.name} for ${gp(gd.price)} gold: a ${name.toLowerCase()}. It goes in the pack.`);
  } else {
    shop.bought.push(id);
    if (gd.kind === "worn") {
      m.relics = [...(m.relics ?? []), { id: gd.relic!, from: `the traders at ${here.name}` }];
      log(g, `Bought at ${here.name} for ${gp(gd.price)} gold: ${name}. It is in the pack until somebody takes it.`);
    } else {
      ch.ship = { ...(ch.ship ?? {}), [gd.fit!]: true };
      log(g, `Bought at ${here.name} for ${gp(gd.price)} gold: ${name}, fitted to the Felis Margarita.`);
      if (gd.fit === "glass") lookOut(ch); // (she sees further at once)
    }
  }
  ev("buy", { id, price: gd.price });
  return done();
}

/** Midhaven's tables: one throw a port call. The game rolls for the party and for the house, where everyone can see. */
export function chartGamble(g: Game, stake: number): Result {
  EV = [];
  const o = inPort(g);
  if (typeof o === "string") return fail(o);
  const { ch } = o;
  if (ch.places[ch.at].kind !== "port") return fail("The tables are at Midhaven.");
  if (!SHOP_RULES.stakes.includes(stake)) return fail("The house does not take that stake.");
  if (ch.shop?.gambled) return fail("The party has had its throw. The tables will take it again the next time the ship makes port here.");
  const inv = g.campaign.inventory;
  if (inv.gold < stake) return fail(`The party has ${gp(inv.gold)} gold. That stake is ${gp(stake)}.`);
  const you = 1 + Math.floor(chartDice(ch) * SHOP_RULES.die), house = 1 + Math.floor(chartDice(ch) * SHOP_RULES.die);
  const won = you > house;
  inv.gold += won ? stake : -stake;
  (ch.shop ?? (ch.shop = { bought: [] })).gambled = true;
  log(g, `At the tables of ${ch.places[ch.at].name} the party puts down ${gp(stake)} gold and throws ${you} against the house's ${house}: ${won ? `it walks away ${gp(stake)} richer` : you === house ? "a tie is the house's, and the stake is gone" : "the stake is gone"}.`);
  ev("dice", { you, house, stake, won, die: SHOP_RULES.die });
  return done();
}

/** Sanspire: Primordia gives a single dose of royal jelly for a hundred reagents (the DM's rule of 2026-11-30). */
export function chartJelly(g: Game): Result {
  EV = [];
  const o = inPort(g);
  if (typeof o === "string") return fail(o);
  const { ch } = o;
  if (ch.places[ch.at].kind !== "home") return fail("Royal jelly comes from Primordia herself, at Sanspire.");
  const inv = g.campaign.inventory;
  if (inv.reagents < SHOP_RULES.jellyReagents) return fail(`Primordia asks ${SHOP_RULES.jellyReagents} reagents for a dose. The party has ${inv.reagents}.`);
  inv.reagents -= SHOP_RULES.jellyReagents;
  inv.jelly = (inv.jelly ?? 0) + 1;
  log(g, `The party lays ${SHOP_RULES.jellyReagents} reagents before Primordia, and she has a single dose of royal jelly brought out.`);
  ev("jelly");
  return done();
}

/**
 * A dose of royal jelly is shared out, on the chart or in the hive (not in a fight). The DM's rule (2026-11-30): the
 * whole party gets a full rest and no time passes. A second dose in one day can create addiction (a d20 everyone
 * sees). An addicted party gets only a short rest from a dose, cannot rest without one, and is poisoned until it has
 * gone a week with none (jelly.ts has the count and the numbers).
 */
export function shareJelly(g: Game): Result {
  EV = [];
  const m = g.campaign.map, ch = g.campaign.chart;
  if (!m || !m.started || (g.phase !== "map" && !(g.phase === "chart" && ch))) return fail("The party is not on an expedition.");
  if (g.phase === "chart" && (atSea(ch!) || ch!.showing)) return fail("Not now.");
  if (g.phase === "map" && m.lore !== null) return fail("Not now.");
  const inv = g.campaign.inventory;
  if (!inv.jelly) return fail("The party has no royal jelly.");
  const hurt = mapParty(m).some((id) => mapHp(m, id) < mapMaxHp(m, id));
  const hooked = addicted(m);
  if (hooked && !hurt) return fail("Nobody is wounded, and wounds are all a dose mends while the party is addicted.");
  if (!hooked && !hurt && !m.resurrectUsed && !m.spent?.length) return fail("Nobody needs it. Keep it for when they do.");
  const second = !hooked && dosesToday(m) >= 1; // more than once in a day
  inv.jelly--;
  jellyDosed(m);
  if (hooked) {
    // "it only gives a short rest for the party"
    for (const id of mapParty(m)) m.heroes[id] = { hp: Math.min(mapMaxHp(m, id), mapHp(m, id) + Math.ceil(mapMaxHp(m, id) * JELLY.shortRest)) };
    log(g, "A dose of royal jelly goes round the party. It takes the edge off and little more: a short rest, and the week of withdrawal starts again.");
  } else {
    m.heroes = {};
    m.resurrectUsed = false;
    if (m.spent) m.spent = [];
    log(g, "The dose of royal jelly goes round the party. Every wound closes, and everyone feels as they did the morning they set out.");
  }
  EV.push(g.phase === "chart" ? ({ t: "chart", what: "mend" } as any) : ({ t: "map", what: "tonic", hero: mapParty(m)[0] } as any));
  if (second) {
    const n = 1 + Math.floor(rand(g) * JELLY.die), took = n <= JELLY.addictOn;
    ev("crave", { n, die: JELLY.die, on: JELLY.addictOn, addicted: took });
    if (took) {
      m.jelly!.addicted = true; m.jelly!.clean = 0;
      log(g, `A second dose in one day (the roll: ${n} on a d${JELLY.die}, and ${JELLY.addictOn} or lower takes hold). The party is addicted to royal jelly: it cannot rest without a dose, a dose is only a short rest, and everyone is poisoned until a week has gone by with none.`);
    } else log(g, `A second dose in one day (the roll: ${n} on a d${JELLY.die}, and ${JELLY.addictOn} or lower would have taken hold). No harm done, this time.`);
  }
  return done();
}

/** Why the party cannot wait out its withdrawal here and now, or null if it can. */
export function waitBlocked(g: Game): string | null {
  const m = g.campaign.map, ch = g.campaign.chart;
  if (!m || !m.started || m.won) return "The party is not on an expedition.";
  if (!addicted(m)) return "The party is not addicted to anything.";
  if (g.phase === "chart" && ch) {
    if (atSea(ch) || ch.showing) return "Not now.";
    if (ch.places[ch.at].kind === "mark") return "There is nowhere to lie up out on the sand. Make port first.";
    return null;
  }
  if (g.phase === "map") return m.lore !== null ? "Not now." : null;
  return "Not now.";
}
/** What waiting it out costs the hive's clock from here: days on the chart, a generation a night inside the hive. */
export function waitCost(g: Game): { days: number; breeds: number } {
  const m = g.campaign.map, ch = g.campaign.chart, days = withdrawalLeft(m);
  if (g.phase === "chart" && ch) { const per = SEA_RULES.daysPerGeneration; return { days, breeds: Math.floor((ch.day + days) / per) - Math.floor(ch.day / per) }; }
  return { days, breeds: days };
}
/**
 * "Wait out withdrawal" (the DM's words): the party lies up until the week is over, and the addiction is broken. It
 * mends nothing. In port the days pass as days; inside the hive every night is a generation, as a camp is.
 */
export function waitWithdrawal(g: Game): Result {
  EV = [];
  const why = waitBlocked(g);
  if (why) return fail(why);
  const m = g.campaign.map!, { days } = waitCost(g);
  if (g.phase === "chart") {
    log(g, `The party lies up at ${g.campaign.chart!.places[g.campaign.chart!.at].name} and sweats it out: ${days} day${days === 1 ? "" : "s"}.`);
    seaDays(g, days); // (which ends the withdrawal, and says so)
    ev("rest");
  } else {
    m.clock += days;
    jellyNights(m, days);
    log(g, `The party lies up in the hive and sweats it out: ${days} night${days === 1 ? "" : "s"}, and a generation of Vir for each. The craving breaks, and the party is itself again.`);
    EV.push({ t: "map", what: "camp" } as any);
  }
  return done();
}
