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
import { log } from "./engine";
import type { Result } from "./engine";
import { chartDice, lookOut } from "./chart";
import { mapMaxHp, relicById } from "./growth";
import { mapHp, mapParty } from "./overworld";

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
  if (m.won || ch.event || ch.showing) return "Not now.";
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
 * A dose of royal jelly is shared out, on the chart or in the hive (not in a fight). What it does in the game is the
 * game author's call until the DM says otherwise: the whole party is made whole and whatever is once between camps
 * comes back, as after a full rest, and no time passes.
 */
export function shareJelly(g: Game): Result {
  EV = [];
  const m = g.campaign.map, ch = g.campaign.chart;
  if (!m || !m.started || (g.phase !== "map" && !(g.phase === "chart" && ch))) return fail("The party is not on an expedition.");
  if (g.phase === "chart" && (ch!.event || ch!.showing)) return fail("Not now.");
  if (g.phase === "map" && m.lore !== null) return fail("Not now.");
  const inv = g.campaign.inventory;
  if (!inv.jelly) return fail("The party has no royal jelly.");
  const hurt = mapParty(m).some((id) => mapHp(m, id) < mapMaxHp(m, id));
  if (!hurt && !m.resurrectUsed && !m.spent?.length) return fail("Nobody needs it. Keep it for when they do.");
  inv.jelly--;
  m.heroes = {};
  m.resurrectUsed = false;
  if (m.spent) m.spent = [];
  log(g, "The dose of royal jelly goes round the party. Every wound closes, and everyone feels as they did the morning they set out.");
  EV.push(g.phase === "chart" ? ({ t: "chart", what: "mend" } as any) : ({ t: "map", what: "tonic", hero: mapParty(m)[0] } as any));
  return done();
}
