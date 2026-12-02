// The chart of the Dune Sea: the campaign's top level. The party sails the Felis Margarita from Sanspire across the
// sand, to marks that hold a dungeon, a small outcropping or nothing, to Midhaven and back. The hive
// (the hex map in overworld.ts) is a short walk from Sanspire and is the campaign's end. This file makes the chart and
// applies what the party does on it; the fights themselves are the surface fights in engine.ts (SITES in data.ts).
//
// The party's own state (who is in it, wounds, boons, relics, the hive's generations) lives on the hive map, which a
// chart always has, with boons and relics switched on. The chart only adds where the ship is and what day it is.
//
// The DM makes no moves here once the expedition has begun: the travel cards, the shifting sand and the days are all
// dealt by the game from a seed that is saved with the chart.

import type { Chart, ChartPlace, Game, GameEvent, GemType, LoreCard, Overworld, RoomKind, SeaCard } from "./types";
import { GEM_TYPES } from "./types";
import { ENTHERANAX, MERCENARIES, PARTY_MAX, ROSTER, SITES, TEMPLATES, treasureGold } from "./data";
import { SEA_RULES, log, returnToLobby, seaDays, seaHooks, startSurface } from "./engine";
import type { Result } from "./engine";
import { dealCacheRelics, mapMaxHp } from "./growth";
import { CANNOT_REST, generateMap, seaGrowthBudget, mapHp, mapParty } from "./overworld";
import { addicted, jellyDosed } from "./jelly";

// ---------------------------------------------------------------- the plan (tune here)
export const CHART_PLAN = {
  /** Generations the hive already has when a campaign begins: it has been at this a long time. A stand-alone hive
   *  map starts at 0 and is unchanged. */
  hiveHead: 6,
  /** The travel deck: one card is drawn for each day under steam, and the deck is reshuffled when it runs out. */
  deck: { calm: 5, pirates: 2, brood: 1, wreck: 2, sight: 2 } as Record<string, number>,
  /**
   * The ship can make for any place on the chart (the DM's rule of 2026-11-30). A charted lane takes its own days; a
   * course across open sand takes a day for every this much of the chart, two at least, and never longer than going
   * round by the lanes.
   */
  dayReach: 240,
  openSandDays: 2,
  riverCards: 1, // the two-day run along the Widebloom is the quiet road: one card for both days
  sightDays: 1, // the party knows what a mark holds once the ship lies within this many days' sail of it
  glassDays: 2, // ...and this many with the lookout's long glass (bought at Midhaven, shop.ts)
  boilerDie: 20, // outrunning rolls this die
  boilerBreaks: 1, // ...and the boiler breaks on this or lower
  wreckGem: 0.35, // chance a wreck holds a gemstone too
  dragonBy: 5, // Entheranax is met on one of the first this many days under steam (his card is shuffled into them)
};
export { SEA_RULES };

/**
 * The three dungeons on a chart. Each is three rooms, fought one after another like a node of the hive (a skirmish,
 * an elite room, the boss), with the party catching its breath between them (the DM said "Build it" to this draft on
 * 2026-12-01). `budget` is the DM's whole budget in that room before the party's sea boons are added: the numbers of
 * the draft. `site` is the one fight a chart drawn before then still has. Names are placeholders.
 */
export interface DungeonRoom { site: string; kind: RoomKind; budget: number }
/** `own`: not one of the six marks dealt on a chart, but charted by something that happens (Entheranax's lair). */
export const DUNGEONS: Record<string, { name: string; site: string; blurb: string; rooms: DungeonRoom[]; boss: string; own?: boolean }> = {
  anchorage: {
    name: "The Pirates' Anchorage", site: "deck", boss: "commodore",
    blurb: "Sand pirates lie up here between raids, and their ship comes out to meet whoever comes close.",
    rooms: [{ site: "deck", kind: "skirmish", budget: 22 }, { site: "anchorRock", kind: "elite", budget: 28 }, { site: "flagship", kind: "boss", budget: 16 }],
  },
  hydra: {
    name: "The Hydra's Ground", site: "hydra", boss: "hydra",
    blurb: "Wrecks lie thick here, and none of them was sunk by weather. Something large hunts this stretch of sand.",
    rooms: [{ site: "brood", kind: "skirmish", budget: 18 }, { site: "wrecks", kind: "elite", budget: 20 }, { site: "hydra", kind: "boss", budget: 12 }],
  },
  burning: {
    name: "The Burning Rock", site: "outcrop", boss: "efreet",
    blurb: "Stable rock that glows at night. Things of earth and fire come up out of it, and there are gems in the stone.",
    rooms: [{ site: "shore", kind: "skirmish", budget: 26 }, { site: "fissures", kind: "elite", budget: 32 }, { site: "burningHeart", kind: "boss", budget: 16 }],
  },
  // Entheranax's lair (the DM's design of 2026-12-01): charted only when the party meets him and does not pay him.
  // The gallery's two sentinels and the hoard's one stand there free, on top of these budgets.
  lair: {
    name: "Entheranax's Lair", site: "lairMouth", boss: "entheranax", own: true,
    blurb: "Where the blue dragon went down into the sand: stable rock, the Brotherhood of the Scale camped at its mouth, iron sentinels inside, and his hoard at the heart of it. Paying him here is still a choice.",
    rooms: [{ site: "lairMouth", kind: "skirmish", budget: 26 }, { site: "sentinelHall", kind: "elite", budget: 24 }, { site: "dragonHoard", kind: "boss", budget: 14 }],
  },
};

/** What each kind of stop is called and what the players are told about it. */
export const PLACE_INFO: Record<string, { name: string; blurb: string }> = {
  home: { name: "Sanspire", blurb: "Home port: the trade ring at the edge of the Thri-Kreen city. Rest here, and walk from here to the hive." },
  port: { name: "Midhaven", blurb: "The far port, on Lake Desire. The church of Celenthia mends anyone who asks, and asks nothing for it." },
  dungeon: { name: "A dungeon", blurb: "Stable rock. Three rooms, one after another, and its boss at the end. Winning here teaches every hero a boon." },
  outcrop: { name: "An outcropping", blurb: "Bare rock the sand has uncovered, for now. One fight, and gems in the stone for whoever is left." },
  sand: { name: "Open sand", blurb: "Nothing here but a mark on the chart. If there was rock, the sand has it now." },
  unknown: { name: "Uncharted", blurb: "A mark on the chart. Nobody aboard knows what is there until it is sighted from the next stop." },
};
export const TRAVEL_INFO: Record<string, { name: string; text: string }> = {
  calm: { name: "A quiet run", text: "Nothing but dunes, sky and the beat of the paddlewheels." },
  wreck: { name: "A wreck", text: "A dead sandship lies half under, her panels still holding her up." },
  pirates: { name: "Sails astern", text: "A sailing sandship has turned to follow, and she is flying no colours. Fight her on the deck, or use the Felis Margarita's speed and outrun her." },
  brood: { name: "The sand boils", text: "Small heads break the surface all round the hull: a brood of hydra young. Fight them off the deck, or open the throttle and outrun them." },
  sight: { name: "A strange sight", text: "" },
  stranded: { name: "The boiler's blown", text: "The boiler was pushed too hard. The Felis Margarita lies stranded while it is mended, and every sail in sight is turning toward her." },
  dragon: {
    name: "Something under the sand",
    text: "Off the bow the dunes heave, and a blue dragon comes up out of the sand as if out of water and keeps pace with the paddlewheels. \"Entheranax,\" he says. \"You are going into the hive, and you will need me. I smell gold on this ship. A hundred thousand, and I will come once, wherever you call me, and fight for you.\"",
  },
};

/** Strange sights met at sea. Placeholders: they say nothing that is true of the DM's world until he rewrites them. */
export const DEFAULT_SIGHTS: LoreCard[] = [
  { id: "glass", title: "Glass in the sand", text: "Off the bow the dunes glitter. A wide sheet of fused glass lies on the surface, where nothing that heavy should stay up, and the paddlewheels ring on it as the ship crosses.", dm: "A placeholder from the game's author. Rewrite it, or tell your own." },
  { id: "stillsail", title: "A sail that does not move", text: "A sandship lies on the horizon with every sail set, making no way at all. Nobody answers a hail.", dm: "A placeholder from the game's author. Rewrite it, or tell your own." },
  { id: "lights", title: "Lights at night", text: "After dark there are lights out on the sand, low and steady, keeping pace with the ship. By morning they are gone.", dm: "A placeholder from the game's author. Rewrite it, or tell your own." },
];
const BLANK_QUEEN: LoreCard = { id: "queen", title: "The Queen's audience", text: "", dm: "Yours to write: what Primordia says when the party comes before her." };
const BLANK_MIDHAVEN: LoreCard = { id: "midhaven", title: "Midhaven", text: "", dm: "Yours to write: what the party finds ashore." };

// ---------------------------------------------------------------- generation
function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The chart's own dice: one step of its saved state. */
export const chartDice = (ch: Chart) => draw(ch);
function draw(ch: Chart): number {
  let t = (ch.rng = (ch.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function freshDeck(ch: Chart): string[] {
  const cards = Object.entries(CHART_PLAN.deck).flatMap(([k, n]) => Array.from({ length: n }, () => k));
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(draw(ch) * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export const HOME = 0, PORT = 1;
/** The chart is drawn 1000 by 640. The two ports are its west and east anchors and never move. */
const HOME_AT = { x: 108, y: 318 }, PORT_AT = { x: 884, y: 372 };
/** Where the hive is drawn, a short walk from Sanspire. */
export const HIVE_AT = { x: 212, y: 262 };
/** Where the six marks lay on a chart drawn before 2026-11-30: three along a northern lane, three along a southern. */
const RING_MARKS = [[300, 165], [520, 122], [722, 198], [282, 500], [508, 540], [736, 498]];

type XY = { x: number; y: number };
/** The Widebloom, from Sanspire to Lake Desire: two curves, as control points. The screen draws it from these too. */
export function riverCurve(home: XY, port: XY): [XY, XY, XY, XY][] {
  const mid = { x: 420, y: home.y + 118 }, c2 = { x: home.x + 210, y: home.y + 132 };
  return [
    [{ x: home.x + 14, y: home.y + 18 }, { x: home.x + 70, y: home.y + 92 }, c2, mid],
    [mid, { x: 2 * mid.x - c2.x, y: 2 * mid.y - c2.y }, { x: 700, y: port.y - 26 }, { x: port.x - 84, y: port.y + 6 }],
  ];
}
/** Lake Desire, where the river ends, just west of Midhaven. */
export const lakeAt = (port: XY) => ({ x: port.x - 66, y: port.y + 8, rx: 34, ry: 17 });
function riverPoints(home: XY, port: XY): XY[] {
  const out: XY[] = [];
  for (const [a, b, c, d] of riverCurve(home, port))
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, u = 1 - t;
      out.push({ x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y });
    }
  return out;
}

/** How a scatter of marks is judged (all in the chart's own units). */
const SCATTER = {
  box: { x0: 190, x1: 860, y0: 86, y1: 578 }, // room for a name under each mark and the ship over it
  apart: 168, // between any two marks
  nameWide: 188, nameHigh: 52, // ...and two side by side need this much, so their names do not run together
  fromPort: 160, fromHive: 100, fromRiver: 62, fromLake: 96,
};
/**
 * Six marks scattered over the sand (the DM's request of 2026-11-30: destinations distributed across the sand, not a
 * ring, with the two cities as the west and east anchors). Dealt from the seed: spread out but irregular, clear of the
 * river, the lake, the ports and the hive, with something a day's sail from each port and marks on both banks.
 */
function scatterMarks(seed: number): XY[] {
  const river = riverPoints(HOME_AT, PORT_AT), lake = lakeAt(PORT_AT);
  const d = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
  const riverY = (x: number) => river.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best)).y;
  const clear = (c: XY, pts: XY[]) =>
    d(c, HOME_AT) >= SCATTER.fromPort && d(c, PORT_AT) >= SCATTER.fromPort && d(c, HIVE_AT) >= SCATTER.fromHive && d(c, lake) >= SCATTER.fromLake
    && !(c.x > 820 && c.y > 430) // the compass rose painted on the parchment
    && river.every((p) => d(c, p) >= SCATTER.fromRiver && d({ x: c.x, y: c.y + 42 }, p) >= 30) // (its name must not sit on the water either)
    && pts.every((p) => d(c, p) >= SCATTER.apart && !(Math.abs(c.x - p.x) < SCATTER.nameWide && Math.abs(c.y - p.y) < SCATTER.nameHigh));
  const day = CHART_PLAN.dayReach * 1.5; // (under this, a voyage rounds to one day)
  for (let attempt = 0; attempt < 400; attempt++) {
    const rnd = mulberry(((seed ^ 0x51ca77e5) >>> 0) + attempt * 7919);
    const pts: XY[] = [];
    for (let tries = 0; pts.length < 6 && tries < 500; tries++) {
      const c = { x: Math.round(SCATTER.box.x0 + rnd() * (SCATTER.box.x1 - SCATTER.box.x0)), y: Math.round(SCATTER.box.y0 + rnd() * (SCATTER.box.y1 - SCATTER.box.y0)) };
      if (clear(c, pts)) pts.push(c);
    }
    if (pts.length < 6) continue;
    const south = pts.filter((p) => p.y > riverY(p.x)).length;
    const thirds = [0, 0, 0];
    for (const p of pts) thirds[Math.min(2, Math.floor(((p.x - SCATTER.box.x0) / (SCATTER.box.x1 - SCATTER.box.x0)) * 3))]++;
    if (south < 2 || south > 3 || thirds.some((n) => n === 0)) continue; // on both banks, and across the whole width
    if (!pts.some((p) => p.x > 340 && p.x < 700 && Math.abs(p.y - riverY(p.x)) < 150)) continue; // ...and one out in the middle, so the marks never stand in a ring round an empty sea
    if (!pts.some((p) => d(p, HOME_AT) < day - 8) || !pts.some((p) => d(p, PORT_AT) < day - 8)) continue; // something in sight of each port
    return pts.sort((a, b) => a.x - b.x || a.y - b.y); // (numbered west to east)
  }
  return [[262, 132], [330, 520], [470, 250], [585, 548], [640, 120], [760, 520]].map(([x, y]) => ({ x, y })); // (never needed in 100,000 seeds; here so a chart is always drawn)
}

/**
 * Make a chart: the two ports, the river run between them, and six marks scattered over the sand. Where the marks
 * lie and what each holds are dealt from the seed. There are no lanes: the ship sails straight to wherever she is
 * pointed, and a voyage is as many days as it is far.
 */
export function generateChart(seed: number): Chart {
  const marks = scatterMarks(seed);
  const ch: Chart = { ...dealChart(seed, marks, false), deep: true }; // (its dungeons are three rooms each)
  // Entheranax: his card among the first days' cards, and where his lair lies if the party does not pay him
  ch.dragon = { at: lairSpot(seed, marks) };
  const rnd = mulberry((seed ^ 0xd4a90e1) >>> 0);
  ch.deck.splice(Math.floor(rnd() * Math.min(CHART_PLAN.dragonBy, ch.deck.length)), 0, "dragon");
  return ch;
}
/** Somewhere clear on the chart for Entheranax's lair: away from the six marks, the ports, the river, the lake and the hive. */
export function lairSpot(seed: number, marks: XY[]): XY {
  const river = riverPoints(HOME_AT, PORT_AT), lake = lakeAt(PORT_AT);
  const d = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
  const rnd = mulberry((seed ^ 0x1a1e5) >>> 0);
  for (const apart of [SCATTER.apart, 140, 110, 80]) {
    for (let tries = 0; tries < 600; tries++) {
      const c = { x: Math.round(SCATTER.box.x0 + rnd() * (SCATTER.box.x1 - SCATTER.box.x0)), y: Math.round(SCATTER.box.y0 + rnd() * (SCATTER.box.y1 - SCATTER.box.y0)) };
      if (d(c, HOME_AT) < SCATTER.fromPort || d(c, PORT_AT) < SCATTER.fromPort || d(c, HIVE_AT) < SCATTER.fromHive || d(c, lake) < SCATTER.fromLake) continue;
      if (c.x > 820 && c.y > 430) continue; // (the compass rose)
      if (river.some((p) => d(c, p) < SCATTER.fromRiver || d({ x: c.x, y: c.y + 42 }, p) < 30)) continue;
      if (marks.some((p) => d(c, p) < apart || (Math.abs(c.x - p.x) < SCATTER.nameWide && Math.abs(c.y - p.y) < SCATTER.nameHigh))) continue;
      return c;
    }
  }
  return { x: 520, y: 400 };
}
/**
 * A chart as it was drawn before 2026-11-30: the marks on two lanes, north and south, a day apart. Charts saved then
 * (the DM's own running one) keep this shape and its rules; nothing draws a new one like it.
 */
export function generateRingChart(seed: number): Chart {
  return dealChart(seed, null, true);
}
function dealChart(seed: number, at: XY[] | null, ring: boolean): Chart {
  const rnd = mulberry(seed);
  const places: ChartPlace[] = [
    { id: HOME, kind: "home", name: PLACE_INFO.home.name, ...HOME_AT, seed: 0, seen: true },
    { id: PORT, kind: "port", name: PLACE_INFO.port.name, ...PORT_AT, seed: 0, seen: true },
  ];
  // three dungeons and three small outcroppings, in a dealt order
  const holds: { holds: "dungeon" | "outcrop"; dungeon?: string }[] = [
    ...Object.keys(DUNGEONS).filter((k) => !DUNGEONS[k].own).map((k) => ({ holds: "dungeon" as const, dungeon: k })),
    { holds: "outcrop" }, { holds: "outcrop" }, { holds: "outcrop" },
  ];
  for (let i = holds.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [holds[i], holds[j]] = [holds[j], holds[i]]; }
  RING_MARKS.forEach(([x, y], i) => {
    const h = holds[i];
    const rx = Math.round(x + (rnd() - 0.5) * 44), ry = Math.round(y + (rnd() - 0.5) * 36); // (drawn either way, so both shapes deal the same seeds)
    places.push({
      id: 2 + i, kind: "mark", name: h.dungeon ? DUNGEONS[h.dungeon].name : PLACE_INFO.outcrop.name,
      x: at ? at[i].x : rx, y: at ? at[i].y : ry,
      holds: h.holds, ...(h.dungeon ? { dungeon: h.dungeon } : {}), seed: Math.floor(rnd() * 1e9),
    });
  });
  const lane = (a: number, b: number, days = 1, river = false) => ({ a, b, days, ...(river ? { river: true } : {}) });
  const ch: Chart = {
    seed, places,
    // the one charted road is the river; an older chart also has its two lanes of marks
    lanes: [...(ring ? [lane(HOME, 2), lane(2, 3), lane(3, 4), lane(4, PORT), lane(HOME, 5), lane(5, 6), lane(6, 7), lane(7, PORT)] : []), lane(HOME, PORT, 2, true)],
    at: HOME, started: false, day: 0, rng: (seed ^ 0x5ea5eed) >>> 0, deck: [], event: null, showing: null, inHive: false,
    cards: { queen: { ...BLANK_QUEEN }, midhaven: { ...BLANK_MIDHAVEN }, sights: DEFAULT_SIGHTS.map((c) => ({ ...c })) },
    shifts: 0,
  };
  ch.deck = freshDeck(ch);
  return ch;
}

// ---------------------------------------------------------------- reading the chart
export const laneBetween = (ch: { lanes: Chart["lanes"] }, a: number, b: number) => ch.lanes.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
export const lanesFrom = (ch: { lanes: Chart["lanes"] }, id: number) => ch.lanes.filter((l) => l.a === id || l.b === id).map((l) => (l.a === id ? l.b : l.a));
/** What a place is to look at: a port's own kind, or what a mark holds. */
export const placeLook = (p: ChartPlace): string => (p.kind === "mark" ? p.holds ?? "sand" : p.kind);
/** Is there a fight to be had by landing here? */
export const canLand = (p: ChartPlace) => p.kind === "mark" && (p.holds === "dungeon" || p.holds === "outcrop") && !p.cleared;
/** Days until the hive's next generation, as the chart counts them. */
export const daysToGeneration = (ch: Chart) => SEA_RULES.daysPerGeneration - (ch.day % SEA_RULES.daysPerGeneration);

/** Was this chart drawn with lanes of marks (before 2026-11-30)? Then it keeps them, and the rules that went with them. */
export const hasLanes = (ch: { lanes: Chart["lanes"] }) => ch.lanes.some((l) => !l.river);
/** Days from `a` to `b` going round by the charted lanes alone, the cheapest way. */
export function daysByLane(ch: { lanes: Chart["lanes"] }, a: number, b: number): number {
  const best = new Map<number, number>([[a, 0]]);
  const todo = [a];
  while (todo.length) {
    const h = todo.shift()!;
    for (const l of ch.lanes) {
      if (l.a !== h && l.b !== h) continue;
      const o = l.a === h ? l.b : l.a, d = best.get(h)! + l.days;
      if (d < (best.get(o) ?? Infinity)) { best.set(o, d); todo.push(o); }
    }
  }
  return best.get(b) ?? Infinity;
}
export interface Trip { days: number; cards: number; lane: boolean; river: boolean }
/**
 * What it takes to sail from one place straight to another: the days, and how many travel cards are drawn on the way.
 * A longer voyage costs more days and meets more.
 */
export function tripBetween(ch: { lanes: Chart["lanes"]; places: { x: number; y: number }[] }, a: number, b: number): Trip | null {
  const A = ch.places[a], B = ch.places[b];
  if (!A || !B || a === b) return null;
  const lane = laneBetween(ch, a, b);
  if (lane) return { days: lane.days, cards: lane.river ? CHART_PLAN.riverCards : lane.days, lane: true, river: !!lane.river };
  const far = Math.round(Math.hypot(A.x - B.x, A.y - B.y) / CHART_PLAN.dayReach);
  // A chart with no lanes but the river (every chart drawn since 2026-11-30): a voyage is as many days as it is far.
  // An older chart keeps its rule: open sand is two days at least, and never slower than going round by its lanes.
  const days = hasLanes(ch) ? Math.min(Math.max(CHART_PLAN.openSandDays, far), daysByLane(ch, a, b)) : Math.max(1, far);
  return { days, cards: days, lane: false, river: false };
}

/** Why the ship cannot sail from where she lies to `to` right now, or null if she can. */
export function sailBlocked(g: Game, to: number): string | null {
  const ch = g.campaign.chart, m = g.campaign.map;
  if (!ch || !m) return "No chart is open.";
  if (!ch.started) return "The DM is still arranging the chart.";
  if (m.won) return "The hive is dead. There is nothing left to sail for.";
  if (ch.event) return "Something is happening out here. Deal with it first.";
  if (ch.showing) return "Listen first.";
  if (!ch.places[to]) return "There is no such place on the chart.";
  if (to === ch.at) return "The Felis Margarita already lies there.";
  return null;
}
/** Everywhere the ship can make for now: any other place on the chart. */
export const chartMoves = (g: Game) => (g.campaign.chart ? g.campaign.chart.places.map((p) => p.id).filter((id) => !sailBlocked(g, id)) : []);

// ---------------------------------------------------------------- actions
let EV: GameEvent[] = [];
export type ChartResult = Result & { fight?: boolean };
const done = (extra: Partial<ChartResult> = {}): ChartResult => ({ ok: true, events: EV, ...extra });
const fail = (error: string): ChartResult => ({ ok: false, error, events: [] });
const ev = (what: string, more: Record<string, unknown> = {}) => EV.push({ t: "chart", what, ...more } as any);

function open(g: Game): { ch: Chart; m: Overworld } | null {
  const ch = g.campaign.chart, m = g.campaign.map;
  return g.phase === "chart" && ch && m ? { ch, m } : null;
}
/** Is she part-way through a voyage sailed a day at a time (every voyage begun since 2026-11-30)? */
const underWay = (ch: Chart) => !!ch.voyage && ch.voyage.days !== undefined;
/** Is something out on the sand unfinished: a card on the table, or a voyage not yet sailed out? Nothing ashore can be done until it is. */
export const atSea = (ch: Chart) => !!ch.event || underWay(ch);
const NTH = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** Something stops the ship: it goes on the table, and the journal says on which day of the voyage. */
function meet(g: Game, ch: Chart, card: SeaCard, when = "") {
  ch.event = card;
  if (card.card === "sight") log(g, `${when}On the way: ${ch.cards.sights[card.sight ?? 0]?.title ?? TRAVEL_INFO.sight.name}.`);
  else log(g, `${when}${TRAVEL_INFO[card.card].name}. ${TRAVEL_INFO[card.card].text}`);
  ev("card", { card: card.card });
}

/**
 * Sail on: the voyage under way goes a day at a time, until something stops the ship or she arrives. Each day passes
 * (the hive breeds on it, a withdrawal runs down on it), and then that day's travel card is drawn: a wreck is looted in
 * passing, pirates, a brood or a strange sight stop her until the table has answered. So a fight on the first day of
 * three is fought on the first day, and what the later days hold has not happened yet. Every way out of an encounter
 * comes back through here: a sight closed, a chase outrun, and (by seaHooks.back) every fight at sea however it ended.
 */
function sailOn(g: Game) {
  const ch = g.campaign.chart;
  if (!ch || ch.event) return;
  if (ch.pending) {
    // a save from before 2026-11-30: its cards were drawn and its days paid as she set out, and she lies at her place
    const next = ch.pending.shift();
    if (!ch.pending.length) delete ch.pending;
    if (next) return meet(g, ch, next);
  }
  const vy = ch.voyage;
  if (!vy) return;
  if (vy.days === undefined || !ch.places[vy.to]) { delete ch.voyage; return; }
  while ((vy.gone ?? 0) < vy.days) {
    const day = (vy.gone = (vy.gone ?? 0) + 1);
    seaDays(g, 1);
    if (day > vy.n) continue; // (the river run: two days, one card)
    if (!ch.deck.length) ch.deck = freshDeck(ch);
    const card = ch.deck.shift()!;
    const when = vy.days > 1 ? `The ${NTH[day - 1] ?? day + "th"} day out. ` : "";
    if (card === "wreck") {
      const info = TRAVEL_INFO.wreck;
      const gold = treasureGold("hoard", 4, (sides) => 1 + Math.floor(draw(ch) * sides));
      const gem: GemType | undefined = draw(ch) < CHART_PLAN.wreckGem ? GEM_TYPES[Math.floor(draw(ch) * GEM_TYPES.length)] : undefined;
      const inv = g.campaign.inventory;
      inv.gold += gold;
      if (gem) inv.gems[gem]++;
      log(g, `${when}${info.name}. ${info.text} The party takes off her ${gold.toLocaleString("en-US")} gold${gem ? ` and a ${gem}` : ""}.`);
      ev("card", { card, gold, gem });
      vy.met = true;
    } else if (card === "pirates" || card === "brood") {
      vy.met = true;
      return meet(g, ch, { card, day }, when);
    } else if (card === "dragon" && ch.dragon && !ch.dragon.met) {
      vy.met = true;
      return meet(g, ch, { card: "dragon", day }, when);
    } else if (card === "sight" && ch.cards.sights.length) {
      vy.met = true;
      return meet(g, ch, { card: "sight", sight: Math.floor(draw(ch) * ch.cards.sights.length), day }, when);
    }
  }
  // the last day is done: she arrives
  const dest = ch.places[vy.to];
  delete ch.voyage;
  if (!vy.met) {
    log(g, `${TRAVEL_INFO.calm.name}. ${TRAVEL_INFO.calm.text}`);
    ev("card", { card: "calm" });
  }
  ch.at = vy.to;
  if (dest.kind !== "mark") {
    shiftSands(g, ch);
    if (ch.shop) { delete ch.shop.flasksSold; delete ch.shop.gambled; } // a new port call: fresh stock, and the tables take the party again
  }
  sight(ch);
  if (dest.kind === "mark") log(g, dest.holds === "sand" ? "The mark is open sand. If there was rock here, it is covered." : dest.cleared ? `${dest.name}: the party has been here already.` : `${dest.name} lies off the bow.`);
  else if (vy.met) log(g, `The Felis Margarita makes port at ${dest.name}.`);
  ev("arrive", { to: vy.to });
}
seaHooks.back = (g) => { EV = []; sailOn(g); return EV; };

/**
 * The party sights whatever lies near the ship: a day's sail away, or two days' with the
 * lookout's long glass aboard.
 */
function sight(ch: Chart) {
  ch.places[ch.at].seen = true;
  const reach = ch.ship?.glass ? CHART_PLAN.glassDays : CHART_PLAN.sightDays;
  for (const p of ch.places) { const t = tripBetween(ch, ch.at, p.id); if (t && t.days <= reach) p.seen = true; }
}
export const lookOut = (ch: Chart) => sight(ch);

/** Chart a new campaign and open it for the DM to arrange. One expedition at a time: a hive map under way stays. */
export function newChart(g: Game, seed: number, cards: LoreCard[]): ChartResult {
  EV = [];
  if (g.phase !== "lobby" && g.phase !== "chart") return fail("Finish the delve first.");
  const m = g.campaign.map, ch = g.campaign.chart;
  if (ch?.started && !m?.won) return fail("A campaign on the Dune Sea is already under way. Open the chart, or throw it away first.");
  if (!ch && m?.started && !m.won) return fail("An expedition into the hive is under way. There is one expedition at a time: finish it, or throw that map away first.");
  const hive = generateMap((seed ^ 0x9e3779b9) >>> 0, cards);
  hive.growth = true;
  dealCacheRelics(hive);
  hive.clock = CHART_PLAN.hiveHead;
  g.campaign.map = hive;
  g.campaign.chart = generateChart(seed);
  g.phase = "chart";
  g.room = null; g.delve = null; g.units = [];
  log(g, "A chart of the Dune Sea is drawn, from Sanspire to Midhaven.");
  return done();
}

/** Before the expedition starts the DM may trade what two marks hold. The ports stay where they are. */
export function chartSwap(g: Game, a: number, b: number): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  if (o.ch.started) return fail("The expedition has begun. The chart is fixed now.");
  const A = o.ch.places[a], B = o.ch.places[b];
  if (!A || !B || a === b) return fail("Pick two different marks.");
  if (A.kind !== "mark" || B.kind !== "mark") return fail("The ports stay where they are.");
  for (const key of ["holds", "dungeon", "name", "seed"] as const) {
    const t = (A as any)[key];
    if ((B as any)[key] === undefined) delete (A as any)[key]; else (A as any)[key] = (B as any)[key];
    if (t === undefined) delete (B as any)[key]; else (B as any)[key] = t;
  }
  return done();
}

/** The DM may rename any mark, and rewrite the port cards and the strange sights, at any time. The two cities keep their names: they are his setting's, not placeholders. */
export function chartRename(g: Game, place: number, name: string): ChartResult {
  EV = [];
  const ch = g.campaign.chart;
  if (!ch) return fail("No chart is open.");
  const p = ch.places[place];
  const n = String(name ?? "").trim().slice(0, 60);
  if (!p || !n) return fail("Give it a name.");
  if (p.kind !== "mark") return fail("The cities keep their names.");
  p.name = n;
  return done();
}
export function chartSetCard(g: Game, key: string, card: Partial<LoreCard>): ChartResult {
  EV = [];
  const ch = g.campaign.chart;
  if (!ch) return fail("No chart is open.");
  const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
  const made = (old: LoreCard): LoreCard => ({ id: old.id, title: clip(card.title, 80).trim() || old.title, text: clip(card.text, 2000), dm: clip(card.dm, 2000) });
  if (key === "queen") ch.cards.queen = made(ch.cards.queen);
  else if (key === "midhaven") ch.cards.midhaven = made(ch.cards.midhaven);
  else {
    const i = /^sight(\d+)$/.exec(key);
    const n = i ? parseInt(i[1], 10) : -1;
    if (n < 0 || n > ch.cards.sights.length || n >= 12) return fail("No such card.");
    if (n === ch.cards.sights.length) ch.cards.sights.push(made({ id: "sight" + n, title: "A strange sight", text: "", dm: "" }));
    else ch.cards.sights[n] = made(ch.cards.sights[n]);
  }
  return done();
}

/** Begin: whoever is seated now is the party, for the whole campaign. */
export function chartBegin(g: Game, seated: string[]): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch, m } = o;
  if (ch.started) return fail("The expedition has already begun.");
  const party = ROSTER.filter((id) => seated.includes(id));
  if (!party.length) return fail("Nobody has picked a hero. The party is whoever is seated when the expedition begins, and it stays that way for the whole campaign.");
  if (party.length > PARTY_MAX) return fail(`A party is ${PARTY_MAX} at most.`);
  m.party = party;
  m.started = true;
  ch.started = true;
  sight(ch);
  const names = party.map((id) => TEMPLATES[id].name);
  log(g, `The Felis Margarita lies at Sanspire with steam up. Aboard: ${names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0]}.`);
  const hired = party.filter((id) => MERCENARIES.includes(id)).map((id) => TEMPLATES[id].name);
  if (hired.length) log(g, `${hired.join(" and ")} ${hired.length > 1 ? "have" : "has"} signed on for a share of the gold.`);
  log(g, `The hive is a short walk east and open from the first day. Out on the sand are boons, relics and gems; but every ${SEA_RULES.daysPerGeneration} days away is another generation of Vir.`);
  ev("begin");
  return done();
}

/** While the ship lay in port the sand moved: one small outcropping is covered and, where there is room, another uncovered. */
function shiftSands(g: Game, ch: Chart) {
  const marks = ch.places.filter((p) => p.kind === "mark");
  const rock = marks.filter((p) => p.holds === "outcrop");
  const bare = marks.filter((p) => p.holds === "sand");
  const unlanded = rock.filter((p) => !p.cleared);
  const from = unlanded.length ? unlanded : rock;
  const sink = from.length ? from[Math.floor(draw(ch) * from.length)] : undefined;
  const rise = bare.length ? bare[Math.floor(draw(ch) * bare.length)] : undefined;
  if (!sink && !rise) return;
  if (sink) { sink.holds = "sand"; sink.name = PLACE_INFO.sand.name; delete sink.cleared; sink.seen = false; }
  if (rise) { rise.holds = "outcrop"; rise.name = PLACE_INFO.outcrop.name; rise.seed = Math.floor(draw(ch) * 1e9); delete rise.cleared; rise.seen = false; }
  ch.shifts++;
  log(g, "While the Felis Margarita lay in port the sands moved. What the chart shows of the small outcroppings cannot be trusted until they are sighted again.");
  ev("shift");
}

/**
 * Sail straight to any place on the chart. A travel card is drawn for each day on the way (one for the river run), so
 * a longer voyage costs more days and meets more. The days pass one at a time (sailOn): what stops the ship on a day is
 * answered before the next day begins, and she lies at the place she left until she arrives. Arriving in port lets the
 * sand shift.
 */
export function chartSail(g: Game, to: number): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch } = o;
  // (a voyage left half sailed with nothing on the table cannot happen in play; if a save ever holds one, she finishes
  // it rather than dropping its days for a new course)
  if (underWay(ch) && !ch.event) { sailOn(g); return done(); }
  const why = sailBlocked(g, to);
  if (why) return fail(why);
  const from = ch.at;
  const trip = tripBetween(ch, from, to)!;
  const dest = ch.places[to];
  ev("sail", { from, to, days: trip.days });
  log(g, `The Felis Margarita makes for ${dest.kind === "mark" && !dest.seen ? "an uncharted mark" : dest.name}${trip.river ? " along the Widebloom" : trip.lane || !hasLanes(ch) ? "" : " across open sand"}: ${trip.days} day${trip.days > 1 ? "s" : ""} under steam.`);
  delete ch.pending;
  ch.voyage = { from, to, n: trip.cards, days: trip.days, gone: 0 };
  sailOn(g);
  return done();
}

/** Is Entheranax's offer on the table right now: met on the way, or the party standing off his lair? */
export function dragonOffer(ch: Chart): "met" | "lair" | null {
  const dr = ch.dragon;
  if (!dr || dr.paid || dr.dead) return null;
  if (ch.event?.card === "dragon") return "met";
  if (!ch.event && !ch.voyage && dr.lair !== undefined && ch.at === dr.lair) return "lair";
  return null;
}

/**
 * The table answers Entheranax: pay him (ENTHERANAX.price) and he can be called into one fight; or send him off, and
 * his lair is charted where his wake leads (the party can still pay him there, or raid it). Once paid, there is no
 * raiding his lair (the DM's answer of 2026-12-01).
 */
export function chartDragon(g: Game, what: string): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch } = o;
  const dr = ch.dragon;
  const offer = dragonOffer(ch);
  if (!dr || !offer) return fail("Entheranax is not here.");
  const inv = g.campaign.inventory;
  if (what === "pay") {
    if (inv.gold < ENTHERANAX.price) return fail(`He wants ${ENTHERANAX.price.toLocaleString("en-US")} gold, and the party has ${inv.gold.toLocaleString("en-US")}.`);
    inv.gold -= ENTHERANAX.price;
    dr.met = true;
    dr.paid = true;
    if (offer === "lair") ch.places[dr.lair!].cleared = true;
    log(g, `The party pays Entheranax ${ENTHERANAX.price.toLocaleString("en-US")} gold. He counts it twice. "Call me," he says, "once, wherever you are, and I will come." Any hero can call him into one fight, for four rounds.`);
    ev("dragon", { paid: true });
    if (offer === "met") { ch.event = null; sailOn(g); }
    return done();
  }
  if (what === "refuse") {
    if (offer === "lair") return fail("The party is already at his lair: land to raid it, or pay him.");
    dr.met = true;
    ch.event = null;
    if (dr.lair === undefined) {
      const id = ch.places.length;
      ch.places.push({ id, kind: "mark", name: DUNGEONS.lair.name, x: dr.at.x, y: dr.at.y, holds: "dungeon", dungeon: "lair", seed: Math.floor(draw(ch) * 1e9), seen: true });
      dr.lair = id;
    }
    log(g, "\"Then find me when you are richer,\" Entheranax says, and goes down into the sand. His wake runs a long way across the dunes before it fades, and the lookout marks on the chart where it was heading: Entheranax's Lair.");
    ev("dragon", { paid: false });
    sailOn(g);
    return done();
  }
  return fail("Pay him, or send him off.");
}

/** The DM settles a strange sight. Gifts and setbacks can be stacked; "done" sails on. */
export function chartSight(g: Game, what: string): ChartResult {
  EV = [];
  const o = open(g);
  if (!o || o.ch.event?.card !== "sight") return fail("Nothing is being told.");
  const { ch, m } = o;
  const inv = g.campaign.inventory;
  switch (what) {
    case "gold": {
      const n = treasureGold("hoard", 4, (sides) => 1 + Math.floor(draw(ch) * sides));
      inv.gold += n; log(g, `The party comes away ${n.toLocaleString("en-US")} gold richer.`);
      ev("loot", { gold: n });
      break;
    }
    case "gem": {
      const gem: GemType = GEM_TYPES[Math.floor(draw(ch) * GEM_TYPES.length)];
      inv.gems[gem]++; log(g, `The party comes away with a ${gem}.`);
      ev("loot", { gem });
      break;
    }
    case "reagents":
      inv.reagents += 2; log(g, "The party comes away with 2 reagents.");
      ev("loot", { reagents: 2 });
      break;
    case "mend":
      for (const id of mapParty(m)) m.heroes[id] = { hp: Math.min(mapMaxHp(m, id), mapHp(m, id) + Math.ceil(mapMaxHp(m, id) * 0.5)) };
      log(g, "The party sails on stronger than it came.");
      ev("mend");
      break;
    case "delay":
      log(g, "It costs the party a day.");
      seaDays(g, 1);
      ev("day");
      break;
    case "done":
      ch.event = null;
      sailOn(g); // (the voyage goes on: its next day, or her arrival)
      break;
    default:
      return fail("Unknown outcome.");
  }
  return done();
}

/** Start a fight at sea with the party of the expedition. The result goes back to the chart when it ends. */
function fight(g: Game, m: Overworld, party: string[], site: string, seed: number, sea: { kind: "dungeon" | "outcrop" | "travel" | "stranded"; place?: number; rooms?: DungeonRoom[] }, extra = 0): ChartResult {
  const heroes = mapParty(m).filter((id) => party.includes(id));
  if (!heroes.length) return fail("Nobody is seated. At least one hero has to be aboard.");
  const r = startSurface(g, site, heroes, seed, { ...sea, bonus: seaGrowthBudget(m) + extra });
  return { ...r, events: [...EV, ...r.events], fight: r.ok };
}

/** Answer what was met on the lane with steel: the pirates, the brood, or (after a 1 on the boiler) the three waves. */
export function chartFight(g: Game, party: string[]): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch, m } = o;
  const card = ch.event?.card;
  if (card !== "pirates" && card !== "brood" && card !== "stranded") return fail("There is nothing to fight out here.");
  const site = card === "pirates" ? "deck" : card === "brood" ? "brood" : "stranded";
  if (!mapParty(m).some((id) => party.includes(id))) return fail("Nobody is seated. At least one hero has to be aboard.");
  const seed = Math.floor(draw(ch) * 1e9);
  const kind = site === "stranded" ? "stranded" : "travel";
  const was = ch.event!;
  ch.event = null;
  const r = fight(g, m, party, site, seed, { kind });
  if (!r.ok) ch.event = was;
  return r;
}

/**
 * Use the Felis Margarita's speed to outrun what is following. She is experimental: on a 1 the boiler was pushed too
 * hard, and while it is mended the party holds the deck against three waves (the DM's rule of 2026-11-29).
 */
export function chartOutrun(g: Game, party: string[]): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch, m } = o;
  const card = ch.event?.card;
  if (card !== "pirates" && card !== "brood") return fail("There is nothing to outrun.");
  if (!mapParty(m).some((id) => party.includes(id))) return fail("Nobody is seated. At least one hero has to be aboard.");
  const n = 1 + Math.floor(draw(ch) * CHART_PLAN.boilerDie);
  ch.lastRoll = { n, day: ch.day };
  ev("roll", { n, die: CHART_PLAN.boilerDie, broke: n <= CHART_PLAN.boilerBreaks });
  const day = ch.event!.day;
  if (n > CHART_PLAN.boilerBreaks) {
    ch.event = null;
    log(g, `The throttle goes wide open (the boiler roll: ${n} on a d${CHART_PLAN.boilerDie}). The paddlewheels bite, and ${card === "pirates" ? "the sail astern falls away until it is gone" : "the boiling sand falls astern"}.`);
    sailOn(g); // (the voyage goes on: its next day, or her arrival)
    return done();
  }
  log(g, `The throttle goes wide open (the boiler roll: ${n} on a d${CHART_PLAN.boilerDie}). ${TRAVEL_INFO.stranded.text}`);
  const seed = Math.floor(draw(ch) * 1e9);
  ch.event = null;
  const r = fight(g, m, party, "stranded", seed, { kind: "stranded" });
  if (!r.ok) ch.event = { card: "stranded", ...(day ? { day } : {}) }; // (it still has to be fought: the ship cannot move)
  return r;
}

/** Go ashore where the ship lies: a dungeon's fight, or a small outcropping's. */
export function chartLand(g: Game, party: string[]): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch, m } = o;
  if (!ch.started || m.won || atSea(ch) || ch.showing) return fail("Not now.");
  const p = ch.places[ch.at];
  if (!canLand(p)) return fail("There is nothing to land for here.");
  const dungeon = p.holds === "dungeon";
  const dg = dungeon ? DUNGEONS[p.dungeon ?? ""] : undefined;
  // a chart drawn since 2026-12-01: three rooms, each with its own budget; an older one keeps its one fight
  const rooms = dg && ch.deep ? dg.rooms : undefined;
  const site = rooms ? rooms[0].site : dg?.site ?? "outcrop";
  if (!SITES[site] || rooms?.some((r) => !SITES[r.site])) return fail("No such place.");
  return fight(g, m, party, site, p.seed, { kind: dungeon ? "dungeon" : "outcrop", place: p.id, ...(rooms ? { rooms } : {}) }, dungeon && !rooms ? SEA_RULES.dungeonBudget : 0);
}

const inPort = (ch: Chart) => ch.places[ch.at].kind !== "mark";

/** A full rest in port: everyone whole and Knife Handle's gift restored. It costs a day. */
export function chartRest(g: Game): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch, m } = o;
  if (!ch.started || m.won || atSea(ch) || ch.showing) return fail("Not now.");
  if (!inPort(ch)) return fail("There is no resting out on the sand. Make port first.");
  const hurt = mapParty(m).some((id) => mapHp(m, id) < mapMaxHp(m, id));
  if (!hurt && !m.resurrectUsed && !m.spent?.length) return fail("Nobody needs the rest.");
  // an addicted party cannot rest without royal jelly (the DM's rule: "you need some just to rest normally")
  const hooked = addicted(m), inv = g.campaign.inventory;
  if (hooked && !inv.jelly) return fail(CANNOT_REST);
  m.heroes = {};
  m.resurrectUsed = false;
  if (m.spent) m.spent = [];
  if (hooked) { inv.jelly!--; jellyDosed(m); log(g, "The party cannot sleep without it: a dose of royal jelly goes round, and the week of withdrawal starts again."); }
  log(g, `The party takes a day ashore at ${ch.places[ch.at].name} and wakes whole.`);
  seaDays(g, SEA_RULES.restDays);
  if (hooked && m.jelly?.addicted) { m.jelly.clean = 0; m.jelly.today = 0; } // (the dose was part of that night: the week starts from it)
  ev("rest");
  return done();
}

/** Midhaven only: the church of Celenthia mends wounds for nothing, and it takes no time. It restores nothing else. */
export function chartChurch(g: Game): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch, m } = o;
  if (!ch.started || m.won || atSea(ch) || ch.showing) return fail("Not now.");
  if (ch.places[ch.at].kind !== "port") return fail("The church of Celenthia is at Midhaven.");
  if (!mapParty(m).some((id) => mapHp(m, id) < mapMaxHp(m, id))) return fail("Nobody is hurt.");
  m.heroes = {};
  log(g, "The church of Celenthia sees to every wound and asks nothing for it.");
  ev("church");
  return done();
}

/** The DM holds a port's card up for everyone to read, or puts it down again. */
export function chartShow(g: Game, which: string | null): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch } = o;
  if (which === null) { ch.showing = null; return done(); }
  if (!ch.started || atSea(ch)) return fail("Not now.");
  const kind = ch.places[ch.at].kind;
  if (which === "queen" && kind === "home") ch.showing = "queen";
  else if (which === "midhaven" && kind === "port") ch.showing = "midhaven";
  else return fail("The party is not there.");
  ev("show");
  return done();
}

/** Walk from Sanspire to the hive (the hex map). Before the expedition begins only the DM goes, to arrange it. */
export function chartToHive(g: Game): ChartResult {
  EV = [];
  const o = open(g);
  if (!o) return fail("No chart is open.");
  const { ch } = o;
  if (ch.started) {
    if (ch.at !== HOME) return fail("The hive is a short walk east of Sanspire. Make port there first.");
    if (atSea(ch) || ch.showing) return fail("Not now.");
    log(g, "The party walks east from Sanspire, onto stable ground, to the mouth of the hive.");
  }
  ch.inHive = true;
  g.phase = "map";
  ev("hive");
  return done();
}
/** Back out of the hive to Sanspire, by the hex the party came in at. */
export function hiveToChart(g: Game): ChartResult {
  EV = [];
  const ch = g.campaign.chart, m = g.campaign.map;
  if (g.phase !== "map" || !ch || !m) return fail("The party is not in a hive that lies on a chart.");
  if (m.started) {
    if (m.lore !== null) return fail("Finish what is happening here first.");
    if (m.hexes[m.at]?.kind !== "entrance") return fail("The way out is the way the party came in. Go back to the entrance.");
    log(g, "The party climbs out of the hive and walks back to Sanspire.");
  }
  ch.inHive = false;
  g.phase = "chart";
  ev("hive");
  return done();
}

/** Put the chart away for the night (it is kept), or bring it back out to wherever the table was. */
export function chartClose(g: Game): ChartResult {
  EV = [];
  if (g.phase !== "chart") return fail("No chart is open.");
  returnToLobby(g);
  return done();
}
export function chartOpen(g: Game): ChartResult {
  EV = [];
  if (g.phase !== "lobby") return fail("Finish the delve first.");
  const ch = g.campaign.chart;
  if (!ch || !g.campaign.map) return fail("There is no chart yet.");
  g.phase = ch.inHive ? "map" : "chart";
  // (a voyage with nothing on the table cannot be left behind in play; a save that holds one sails on from there)
  if (g.phase === "chart" && ch.voyage && !ch.event) sailOn(g);
  return done();
}
export function chartDiscard(g: Game): ChartResult {
  EV = [];
  if (g.phase !== "lobby" && g.phase !== "chart" && g.phase !== "map") return fail("Finish the delve first.");
  if (!g.campaign.chart) return fail("There is no chart.");
  g.campaign.chart = null;
  g.campaign.map = null;
  returnToLobby(g);
  log(g, "The chart is thrown away.");
  return done();
}

