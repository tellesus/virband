// The overworld: a small map of hexes joined by paths. The party starts on the rim and works its way in to the
// Primordium Heart at the centre. Each hex is a cache, a one-room fight, a lore encounter the DM tells, or a delve.
// This file makes the map and applies what the party does on it. Fights themselves run through the normal delve code.

import { rand } from "./rng";
import type { Game, GameEvent, GemType, HexKind, LoreCard, MapHex, MapPath, Overworld, PathKind, RoomKind } from "./types";
import { GEM_TYPES } from "./types";
import { MAIN_HEROES, MERCENARIES, PARTY_MAX, ROSTER, TEMPLATES, TREASURE, treasureGold } from "./data";
import { MAP_RULES, log, returnToLobby, startDelve } from "./engine";
import type { Result } from "./engine";
import { addicted, jellyDosed, jellyNights } from "./jelly";
import { GROWTH_RULES, boonOffer, dealCacheRelics, growthOn, mapMaxHp, relicById, stripCacheRelics } from "./growth";

// ---------------------------------------------------------------- the plan (tune here)
/** How big a map is and what it holds. Sized for two or three game nights: about 12 rooms on the shortest road to
 *  the Heart, about 18 if the party clears everything. */
export const MAP_PLAN = {
  radius: 2, // 19 hexes: the Heart, an inner ring of 6, a rim of 12
  nodesNeeded: 2, // primordium nodes that unseal the Heart (the map holds three)
  inner: { delve: 2, fight: 2, lore: 1, cache: 1 } as Record<string, number>,
  rim: { delve: 1, fight: 3, lore: 3, cache: 4 } as Record<string, number>, // plus the entrance
  heartPaths: 2, // ways in to the Heart
  extraPaths: 7, // paths beyond the bare minimum, so there are loops and choices of road
  loopObstacles: 4, // barred shortcuts, one for each hero's talent
  pocketObstacles: 2, // barred dead ends with a cache behind them
  rooms: {
    fightRim: ["skirmish"], fightRimAlt: ["ambush"], fightInner: ["elite"],
    delveRim: ["skirmish", "elite", "boss"], delveInner: ["ambush", "elite", "boss"],
    heart: ["ambush", "elite", "elite", "boss"],
  } as Record<string, RoomKind[]>,
  heartBoss: "matriarch",
  tonicHeal: 35,
};

export { HEX_INFO, PATH_INFO, LORE_OUTCOMES } from "./mapinfo";
import { PATH_INFO, pathOpeners } from "./mapinfo";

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
function shuffled<T>(rnd: () => number, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const ringOf = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));

export const pathBetween = (m: { paths: MapPath[] }, a: number, b: number) =>
  m.paths.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
export const neighboursOf = (m: { paths: MapPath[] }, id: number) =>
  m.paths.filter((p) => p.a === id || p.b === id).map((p) => (p.a === id ? p.b : p.a));

/** Hexes reachable from `from`, walking only paths that pass `ok`. */
export function reachableHexes(m: { paths: MapPath[] }, from: number, ok: (p: MapPath) => boolean = () => true): Set<number> {
  const seen = new Set([from]);
  const todo = [from];
  while (todo.length) {
    const h = todo.pop()!;
    for (const p of m.paths) {
      if (!ok(p) || (p.a !== h && p.b !== h)) continue;
      const o = p.a === h ? p.b : p.a;
      if (!seen.has(o)) { seen.add(o); todo.push(o); }
    }
  }
  return seen;
}
function stepsBetween(m: { paths: MapPath[] }, from: number, to: number): number {
  const d = new Map([[from, 0]]);
  const todo = [from];
  while (todo.length) {
    const h = todo.shift()!;
    if (h === to) return d.get(h)!;
    for (const o of neighboursOf(m, h)) if (!d.has(o)) { d.set(o, d.get(h)! + 1); todo.push(o); }
  }
  return Infinity;
}

/** A cache is a small hoard from the Dungeon Master's Guide table, richer the deeper it lies (TREASURE.cacheCr in data.ts). */
const cacheGold = (rnd: () => number, ring: number) =>
  treasureGold("hoard", TREASURE.cacheCr[ring] ?? TREASURE.cacheCr[TREASURE.cacheCr.length - 1], (sides) => 1 + Math.floor(rnd() * sides));

function rollLoot(rnd: () => number, ring: number): MapHex["loot"] {
  const rich = ring <= 1;
  const loot: NonNullable<MapHex["loot"]> = {
    gold: cacheGold(rnd, ring),
    reagents: rich ? 1 + Math.floor(rnd() * 2) : rnd() < 0.4 ? 1 : 0,
  };
  if (rnd() < (rich ? 0.6 : 0.15)) loot.gem = GEM_TYPES[Math.floor(rnd() * GEM_TYPES.length)];
  return loot;
}

const BLANK_CARD: LoreCard = { title: "A strange place", text: "Something here is not like the rest of the hive.", dm: "Write this one yourself." };

/** Give a hex the contents that go with its kind (fresh loot for a cache, a card for a lore hex). */
function fillHex(h: MapHex, rnd: () => number, card?: LoreCard) {
  delete h.loot;
  delete h.lore;
  if (h.kind === "cache") h.loot = rollLoot(rnd, h.ring);
  if (h.kind === "lore") h.lore = { ...(card ?? BLANK_CARD) };
}

/**
 * Make a map. Every hex can always be reached: the paths are built as a tree first (one road to everywhere), loops are
 * added on top, and obstacles only ever sit on the loops or in front of a dead-end cache. Even those can be forced by
 * any party, at the cost of time.
 */
export function generateMap(seed: number, cards: LoreCard[] = []): Overworld {
  const rnd = mulberry(seed);
  const R = MAP_PLAN.radius;
  const hexes: MapHex[] = [];
  for (let ring = 0; ring <= R; ring++)
    for (let q = -R; q <= R; q++)
      for (let r = -R; r <= R; r++)
        if (ringOf(q, r) === ring)
          hexes.push({ id: hexes.length, q, r, ring, kind: "cache", seed: Math.floor(rnd() * 1e9), revealed: false, cleared: false });
  const idAt = new Map(hexes.map((h) => [h.q + "," + h.r, h.id]));
  const adj: [number, number][] = [];
  for (const h of hexes) for (const [dq, dr] of DIRS) {
    const o = idAt.get(h.q + dq + "," + (h.r + dr));
    if (o !== undefined && o > h.id) adj.push([h.id, o]);
  }
  const heart = hexes[0];
  heart.kind = "heart";
  heart.revealed = true; // everyone knows where the goal is
  const rim = hexes.filter((h) => h.ring === R);
  const entrance = rim[Math.floor(rnd() * rim.length)];

  // 1. A tree over every hex but the Heart: one road to everywhere, so nothing can be cut off.
  const paths: MapPath[] = [];
  const inTree = new Set([entrance.id]);
  const outer = adj.filter(([a, b]) => a !== heart.id && b !== heart.id);
  while (inTree.size < hexes.length - 1) {
    const frontier = outer.filter(([a, b]) => inTree.has(a) !== inTree.has(b));
    const [a, b] = frontier[Math.floor(rnd() * frontier.length)];
    paths.push({ a, b, kind: "open", open: true });
    inTree.add(a); inTree.add(b);
  }
  const treeCount = paths.length;
  // 2. Few ways in to the Heart, on different sides of it.
  const inner = hexes.filter((h) => h.ring === 1);
  const touching = (a: number, b: number) => adj.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const doors = [inner[Math.floor(rnd() * inner.length)]];
  for (const h of shuffled(rnd, inner)) {
    if (doors.length >= MAP_PLAN.heartPaths) break;
    if (doors.every((d) => d !== h && !touching(d.id, h.id))) doors.push(h);
  }
  for (const d of doors) paths.push({ a: heart.id, b: d.id, kind: "open", open: true });
  // 3. Loops: extra paths between neighbours, without making any one hex a spider.
  const degree = (id: number) => paths.filter((p) => p.a === id || p.b === id).length;
  const loops: MapPath[] = [];
  for (const [a, b] of shuffled(rnd, outer)) {
    if (loops.length >= MAP_PLAN.extraPaths) break;
    if (pathBetween({ paths }, a, b) || degree(a) >= 4 || degree(b) >= 4) continue;
    const p: MapPath = { a, b, kind: "open", open: true };
    paths.push(p); loops.push(p);
  }

  // 4. What each hex holds. A few tries to get a fair opening: the far node is far, and the first step is not all fights.
  entrance.kind = "entrance";
  entrance.revealed = entrance.cleared = true;
  const bag = (counts: Record<string, number>) => Object.entries(counts).flatMap(([k, n]) => Array(n).fill(k) as HexKind[]);
  const rimRest = rim.filter((h) => h !== entrance);
  for (let attempt = 0; attempt < 60; attempt++) {
    const rk = shuffled(rnd, bag(MAP_PLAN.rim));
    const ik = shuffled(rnd, bag(MAP_PLAN.inner));
    rimRest.forEach((h, i) => (h.kind = rk[i] ?? "cache"));
    inner.forEach((h, i) => (h.kind = ik[i] ?? "cache"));
    const first = neighboursOf({ paths }, entrance.id).map((id) => hexes[id].kind);
    const farNode = rimRest.filter((h) => h.kind === "delve").every((h) => stepsBetween({ paths }, entrance.id, h.id) >= 3);
    if (farNode && first.some((k) => k === "cache" || k === "lore") && !first.includes("delve")) break;
  }
  const deck = shuffled(rnd, cards);
  let dealt = 0;
  for (const h of hexes) fillHex(h, rnd, h.kind === "lore" && deck.length ? deck[dealt++ % deck.length] : undefined);

  // 5. Obstacles. Loops get one of each kind (a shortcut for the hero who can open it); a dead-end cache may get one too.
  const kinds = shuffled(rnd, ["gate", "rubble", "dark", "climb"] as PathKind[]);
  let k = 0;
  const bar = (p: MapPath) => { p.kind = kinds[k++ % kinds.length]; p.open = false; };
  for (const p of shuffled(rnd, loops).slice(0, MAP_PLAN.loopObstacles)) bar(p);
  const pockets = shuffled(rnd, paths.slice(0, treeCount).filter((p) => {
    const leaf = [p.a, p.b].find((id) => degree(id) === 1);
    return leaf !== undefined && hexes[leaf].kind === "cache";
  }));
  for (const p of pockets.slice(0, MAP_PLAN.pocketObstacles)) bar(p);

  return {
    seed, hexes, paths, at: entrance.id, prev: entrance.id, started: false,
    nodes: 0, nodesNeeded: MAP_PLAN.nodesNeeded, clock: 0, heroes: {}, resurrectUsed: false, lore: null, won: false,
  };
}

// ---------------------------------------------------------------- reading the map
/**
 * Who is on this expedition. It is fixed when the expedition begins and stays that way for the whole campaign. Before
 * that nobody is fixed, so this is everyone. A map begun before mercenaries existed has no list: that is the main four.
 */
export const mapParty = (m: Overworld): string[] => m.party ?? (m.started ? MAIN_HEROES : ROSTER);
/** The fixed party of a map that has begun, or null while the table is still choosing. */
export const lockedParty = (m: Overworld | null | undefined): string[] | null => (m && m.started ? mapParty(m) : null);
export const mapHp = (m: Overworld, hero: string) => Math.min(mapMaxHp(m, hero), Math.max(1, Math.round(m.heroes[hero]?.hp ?? mapMaxHp(m, hero))));
/** Extra DM budget in every room from the boons handed out so far: the hive answers a party that grows. */
export const growthBudget = (m: Overworld) => (growthOn(m) ? Math.max(0, (m.boonRounds ?? 0) - (m.seaRounds ?? 0)) * GROWTH_RULES.boonBudget : 0);
/** The same for a fight out on the Dune Sea: there every round of boons counts, wherever it was won. */
export const seaGrowthBudget = (m: Overworld) => (growthOn(m) ? (m.boonRounds ?? 0) * GROWTH_RULES.boonBudget : 0);
const isCombat = (h: MapHex) => h.kind === "fight" || h.kind === "delve" || h.kind === "heart";
export const heartSealed = (m: Overworld) => m.nodes < m.nodesNeeded;

/** Why the party can't walk from where it stands to `to` right now, or null if it can. */
export function moveBlocked(m: Overworld, to: number): string | null {
  if (!m.started) return "The DM is still charting the map.";
  if (m.won) return "The hive is dead. There is nothing left to find.";
  if (m.lore !== null) return "Finish what is happening here first.";
  const cur = m.hexes[m.at], dest = m.hexes[to];
  if (!dest || to === m.at) return "Pick a hex joined to this one by a path.";
  const p = pathBetween(m, m.at, to);
  if (!p) return "No path leads there from here.";
  if (isCombat(cur) && !cur.cleared && to !== m.prev) return "The way on is held against you. Win here, or go back the way you came.";
  if (!p.open) return `${PATH_INFO[p.kind].name}: it has to be opened first.`;
  if (dest.kind === "heart" && heartSealed(m)) {
    const n = m.nodesNeeded - m.nodes;
    return `The Heart is sealed. Claim ${n} more primordium node${n > 1 ? "s" : ""}.`;
  }
  return null;
}
export const mapMoves = (m: Overworld) => neighboursOf(m, m.at).filter((id) => !moveBlocked(m, id));

/** The rooms an encounter on this hex is made of, and the extra budget the DM gets in each. */
export function encounterFor(m: Overworld, h: MapHex): { kinds: RoomKind[]; bonus: number; boss?: string } | null {
  const R = MAP_PLAN.rooms;
  const bonus = (MAP_RULES.ringBudget[h.ring] ?? 0) + m.clock * MAP_RULES.clockBudget + growthBudget(m);
  if (h.kind === "fight") return { kinds: h.ring <= 1 ? R.fightInner : h.seed % 10 < 7 ? R.fightRim : R.fightRimAlt, bonus };
  if (h.kind === "delve") return { kinds: h.ring <= 1 ? R.delveInner : R.delveRim, bonus };
  if (h.kind === "heart") return { kinds: R.heart, bonus, boss: MAP_PLAN.heartBoss };
  return null;
}

// ---------------------------------------------------------------- actions
let EV: GameEvent[] = [];
const done = (extra: Partial<MapResult> = {}): MapResult => ({ ok: true, events: EV, ...extra });
const fail = (error: string): MapResult => ({ ok: false, error, events: [] });
export type MapResult = Result & { fight?: boolean };

function theMap(g: Game): Overworld | null {
  return g.phase === "map" ? g.campaign.map ?? null : null;
}
/** What an addicted party is told when it tries to rest with no royal jelly in the pack. */
export const CANNOT_REST = "The party is addicted to royal jelly and cannot rest without a dose. Wait out the withdrawal, or bring Primordia the reagents for one.";
/** The party's own business (a tonic, a boon, a relic) can be done on the hive map or out on the chart of the Dune Sea. */
function partyMap(g: Game): Overworld | null {
  return g.phase === "map" || (g.phase === "chart" && g.campaign.chart) ? g.campaign.map ?? null : null;
}

/** Chart a new map and open it for the DM to arrange. */
export function newMap(g: Game, seed: number, cards: LoreCard[], growth = false): MapResult {
  EV = [];
  if (g.phase !== "lobby" && g.phase !== "map") return fail("Finish the delve first.");
  if (g.campaign.map?.started && !g.campaign.map.won && g.phase !== "map") return fail("A map is already under way.");
  const ch = g.campaign.chart;
  if (ch) {
    // The hive of a campaign on the Dune Sea. Once that has begun it cannot be charted anew; before that, the DM may
    // roll the hive again from its own screen, and the chart stays as it is.
    if (ch.started && !g.campaign.map?.won) return fail("A campaign on the Dune Sea is under way. Its hive cannot be charted anew.");
    if (g.phase === "map" && !ch.started) {
      const head = g.campaign.map?.clock ?? 0;
      const hive = generateMap(seed, cards);
      hive.growth = true;
      dealCacheRelics(hive);
      hive.clock = head;
      g.campaign.map = hive;
      log(g, "The hive is charted anew.");
      return done();
    }
    g.campaign.chart = null; // (never begun, or finished: a stand-alone hive map takes its place)
  }
  g.campaign.map = generateMap(seed, cards);
  if (growth) { g.campaign.map.growth = true; dealCacheRelics(g.campaign.map); }
  g.phase = "map";
  g.room = null; g.delve = null; g.units = [];
  log(g, "A new map of the hive is charted.");
  return done();
}

/** Before the expedition starts the DM may trade the contents of two hexes. The Heart stays where it is. */
export function mapSwap(g: Game, a: number, b: number): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (m.started) return fail("The expedition has begun. The map is fixed now.");
  const A = m.hexes[a], B = m.hexes[b];
  if (!A || !B || a === b) return fail("Pick two different hexes.");
  if (A.kind === "heart" || B.kind === "heart") return fail("The Heart stays at the centre.");
  for (const key of ["kind", "seed", "lore", "loot", "revealed", "cleared"] as const) {
    const t = (A as any)[key];
    if ((B as any)[key] === undefined) delete (A as any)[key]; else (A as any)[key] = (B as any)[key];
    if (t === undefined) delete (B as any)[key]; else (B as any)[key] = t;
  }
  const ent = m.hexes.find((h) => h.kind === "entrance");
  if (ent) m.at = m.prev = ent.id;
  return done();
}

/** Before the expedition starts the DM may switch boons and relics on or off for this map. */
export function mapSetGrowth(g: Game, on: boolean): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (m.started) return fail("The expedition has begun. That was settled when it started.");
  if (g.campaign.chart) return fail("Boons and relics are part of a campaign on the Dune Sea.");
  if (on) { m.growth = true; dealCacheRelics(m); }
  else { delete m.growth; stripCacheRelics(m); }
  return done();
}

/** Before the expedition starts the DM may also change what a hex is. */
export function mapSetKind(g: Game, hex: number, kind: HexKind, cards: LoreCard[]): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (m.started) return fail("The expedition has begun. The map is fixed now.");
  const h = m.hexes[hex];
  if (!h || h.kind === "heart" || h.kind === "entrance") return fail("That hex can't be changed. Swap it with another to move it.");
  if (!["cache", "fight", "lore", "delve"].includes(kind)) return fail("Unknown kind of hex.");
  // (a map left with fewer nodes than the Heart needs could never be won, and nothing said so: found 2026-11-30)
  if (h.kind === "delve" && kind !== "delve" && m.hexes.filter((x) => x.kind === "delve").length <= m.nodesNeeded) return fail(`The Heart opens on ${m.nodesNeeded} Primordium Nodes: the map has to keep at least that many.`);
  h.kind = kind;
  const rnd = mulberry(h.seed + m.hexes.filter((x) => x.kind === kind).length);
  const used = new Set(m.hexes.map((x) => x.lore?.id).filter(Boolean));
  fillHex(h, rnd, cards.find((c) => !used.has(c.id)) ?? cards[0]);
  if (growthOn(m)) dealCacheRelics(m); // (a cache that held a relic may just have become something else)
  return done();
}

/** The DM may rewrite a lore hex at any time until the party has played it out. */
export function mapSetLore(g: Game, hex: number, card: LoreCard): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  const h = m.hexes[hex];
  if (!h || h.kind !== "lore") return fail("That is not a lore hex.");
  if (h.cleared) return fail("The party has already been through that one.");
  const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
  h.lore = { id: card.id ? clip(card.id, 60) : undefined, title: clip(card.title, 80) || "A strange place", text: clip(card.text, 2000), dm: clip(card.dm, 2000) };
  return done();
}

/** Begin: whoever is seated now is the party, for the whole campaign. */
export function mapBegin(g: Game, seated: string[]): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (m.started) return fail("The expedition has already begun.");
  if (g.campaign.chart) return fail("This hive lies on a chart of the Dune Sea. The expedition begins from the chart.");
  const party = ROSTER.filter((id) => seated.includes(id));
  if (!party.length) return fail("Nobody has picked a hero. The party is whoever is seated when the expedition begins, and it stays that way for the whole campaign.");
  if (party.length > PARTY_MAX) return fail(`A party is ${PARTY_MAX} at most.`);
  m.party = party;
  m.started = true;
  const names = party.map((id) => TEMPLATES[id].name);
  log(g, `The expedition into the hive begins: ${names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0]}.`);
  const hired = party.filter((id) => MERCENARIES.includes(id)).map((id) => TEMPLATES[id].name);
  if (hired.length) log(g, `${hired.join(" and ")} ${hired.length > 1 ? "have" : "has"} signed on for a share of the gold.`);
  if (growthOn(m)) {
    dealCacheRelics(m);
    log(g, "Boons and relics are in play: a claimed primordium node teaches every hero something, and the hive's hoards hold things worth carrying.");
  }
  EV.push({ t: "map", what: "begin" });
  return done();
}

function reveal(g: Game, m: Overworld, h: MapHex) {
  if (h.revealed) return;
  h.revealed = true;
  EV.push({ t: "map", what: "reveal", hex: h.id, kind: h.kind });
}

/** Walk the party to a joined hex and deal with what is there. `fight: true` means a fight starts at once. */
export function mapMove(g: Game, to: number): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  const why = moveBlocked(m, to);
  if (why) return fail(why);
  const dest = m.hexes[to];
  EV.push({ t: "map", what: "move", from: m.at, to });
  m.prev = m.at;
  m.at = to;
  reveal(g, m, dest);
  if (dest.cleared) return done();
  if (dest.kind === "cache") {
    const l = dest.loot ?? { gold: 500, reagents: 0 };
    const inv = g.campaign.inventory;
    inv.gold += l.gold; inv.reagents += l.reagents;
    if (l.gem) inv.gems[l.gem]++;
    dest.cleared = true;
    const bits = [`${l.gold.toLocaleString("en-US")} gold`];
    if (l.reagents) bits.push(`${l.reagents} reagent${l.reagents > 1 ? "s" : ""}`);
    if (l.gem) bits.push(`a ${l.gem}`);
    log(g, `The party finds a cache: ${bits.join(", ")}.`);
    EV.push({ t: "map", what: "loot", hex: to, gold: l.gold, reagents: l.reagents, gem: l.gem });
    const rel = growthOn(m) && l.relic ? relicById(l.relic) : undefined;
    if (rel) {
      m.relics = [...(m.relics ?? []), { id: rel.id, from: "a cache" }];
      delete l.relic;
      log(g, `Among it lies a relic: ${rel.name}. ${rel.text}`);
      EV.push({ t: "map", what: "relic", hex: to, name: rel.name });
    }
  } else if (dest.kind === "lore") {
    m.lore = to;
    log(g, `The party comes upon ${dest.lore?.title ?? "a strange place"}.`);
    EV.push({ t: "map", what: "lore", hex: to });
  } else if (dest.kind === "fight") {
    log(g, "The tunnel opens into a nest, and the nest is awake.");
    return done({ fight: true });
  } else if (dest.kind === "delve") log(g, "The party stands at the mouth of a guarded primordium node.");
  else if (dest.kind === "heart") log(g, "The party stands before the Primordium Heart.");
  return done();
}

/** Open a barred path from where the party stands. The right hero does it for free; forcing it costs time. */
export function mapClearPath(g: Game, to: number, how: "hero" | "force", party: string[]): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (!m.started || m.won || m.lore !== null) return fail("Not now.");
  const p = pathBetween(m, m.at, to);
  if (!p || p.open) return fail("Nothing bars that path.");
  const cur = m.hexes[m.at];
  if (isCombat(cur) && !cur.cleared) return fail("Not with the hive at your throat. Win here first.");
  const info = PATH_INFO[p.kind];
  if (how === "hero") {
    // whoever in the party (and at the table) has the knack for this kind of obstacle
    const who = pathOpeners(p.kind, party.filter((id) => mapParty(m).includes(id)))[0];
    if (!who) return fail("Nobody with the party has the knack for that. It can still be forced, slowly.");
    log(g, TEMPLATES[who].talents![p.kind]!);
    if (p.kind === "dark") reveal(g, m, m.hexes[to]);
  } else {
    m.clock++;
    log(g, `The party spends long hours getting past the ${info.name.toLowerCase()}. The hive breeds another generation.`);
  }
  p.open = true;
  EV.push({ t: "map", what: "path", a: p.a, b: p.b, kind: p.kind, how });
  return done();
}

/** Go in: start the fight or delve on the hex the party stands on. */
export function mapEnter(g: Game, party: string[]): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (!m.started || m.won || m.lore !== null) return fail("Not now.");
  const h = m.hexes[m.at];
  const enc = encounterFor(m, h);
  if (!enc || h.cleared) return fail("There is nothing to fight here.");
  if (h.kind === "heart" && heartSealed(m)) return fail("The Heart is sealed.");
  const heroes = mapParty(m).filter((id) => party.includes(id));
  if (!heroes.length) return fail("Nobody is seated. At least one hero has to go in.");
  const r = startDelve(g, enc.kinds.length, heroes, h.seed, { hex: h.id, ...enc });
  return { ...r, events: [...EV, ...r.events] };
}

/** Rest: everyone back to full and Knife Handle's gift restored, but the hive gets another generation. */
export function mapCamp(g: Game): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m) return fail("No map is open.");
  if (!m.started || m.won || m.lore !== null) return fail("Not now.");
  const hurt = mapParty(m).some((id) => mapHp(m, id) < mapMaxHp(m, id));
  if (!hurt && !m.resurrectUsed && !m.spent?.length) return fail("Nobody needs the rest.");
  // an addicted party cannot rest without royal jelly (the DM's rule: "you need some just to rest normally")
  const hooked = addicted(m), inv = g.campaign.inventory;
  if (hooked && !inv.jelly) return fail(CANNOT_REST);
  m.heroes = {};
  m.resurrectUsed = false;
  if (m.spent) m.spent = [];
  m.clock++;
  if (hooked) { inv.jelly!--; jellyDosed(m); m.jelly!.today = 0; log(g, "The party cannot sleep without it: a dose of royal jelly goes round, and the week of withdrawal starts again."); }
  else jellyNights(m, 1); // (a night has passed for the party: a new day for royal jelly)
  log(g, "The party makes camp and wakes whole. Outside, a generation of Vir has been born, grown and armed.");
  EV.push({ t: "map", what: "camp" });
  return done();
}

/** Spend a reagent on the map to patch a hero up a little. */
export function mapTonic(g: Game, hero: string): MapResult {
  EV = [];
  const m = partyMap(g);
  if (!m) return fail("No map is open.");
  if (!mapParty(m).includes(hero)) return fail("That hero is not with the party.");
  if (g.campaign.inventory.reagents <= 0) return fail("No reagents.");
  const max = mapMaxHp(m, hero);
  if (mapHp(m, hero) >= max) return fail(`${TEMPLATES[hero].name} is not hurt.`);
  g.campaign.inventory.reagents--;
  m.heroes[hero] = { hp: Math.min(max, mapHp(m, hero) + MAP_PLAN.tonicHeal) };
  log(g, `${TEMPLATES[hero].name} drinks a tonic.`);
  EV.push({ t: "map", what: "tonic", hero });
  return done();
}

/** A hero takes one of the boons they are being offered. */
export function mapBoon(g: Game, hero: string, boon: string): MapResult {
  EV = [];
  const m = partyMap(g);
  if (!m || !growthOn(m)) return fail("No boons on this map.");
  if (!mapParty(m).includes(hero)) return fail("That hero is not with the party.");
  if (!(m.owed?.[hero] ?? 0)) return fail(`${TEMPLATES[hero].name} has no boon to choose right now.`);
  const b = boonOffer(m, hero).find((x) => x.id === boon);
  if (!b) return fail("That boon is not on offer.");
  const before = mapMaxHp(m, hero), hp = mapHp(m, hero);
  m.boons = { ...(m.boons ?? {}), [hero]: [...(m.boons?.[hero] ?? []), b.id] };
  m.owed![hero]--;
  if (!boonOffer(m, hero).length) m.owed![hero] = 0; // nothing left to learn
  const grew = mapMaxHp(m, hero) - before;
  if (grew > 0) m.heroes[hero] = { hp: hp + grew }; // more health is felt at once, hurt or not
  log(g, `${TEMPLATES[hero].name} takes a boon: ${b.name}. ${b.text}`);
  EV.push({ t: "map", what: "boon", hero, name: b.name });
  return done();
}

/** Hand a found relic to a hero, or (with no hero) put it back in the pack. Three to a hero. */
export function mapRelic(g: Game, index: number, hero: string | null): MapResult {
  EV = [];
  const m = partyMap(g);
  if (!m || !growthOn(m)) return fail("No relics on this map.");
  if (!m.started) return fail("The expedition has not begun.");
  const r = m.relics?.[index], def = r ? relicById(r.id) : undefined;
  if (!r || !def) return fail("No such relic.");
  if ((r.holder ?? null) === hero) return fail("That is where it already is.");
  if (hero !== null) {
    if (!mapParty(m).includes(hero)) return fail("That hero is not with the party.");
    const carried = m.relics!.filter((x) => x.holder === hero).length;
    if (carried >= GROWTH_RULES.relicCap) return fail(`${TEMPLATES[hero].name} already carries ${GROWTH_RULES.relicCap} relics. Put one back in the pack first.`);
  }
  const was = r.holder;
  if (hero) r.holder = hero; else delete r.holder;
  // (no relic changes maximum health today; if one ever does, mapHp clamps to the new maximum by itself)
  log(g, hero ? `${TEMPLATES[hero].name} takes the ${def.name}${was ? ` from ${TEMPLATES[was].name}` : ""}.` : `The ${def.name} goes back in the pack.`);
  EV.push({ t: "map", what: "relicGive", hero, name: def.name });
  return done();
}

/** The DM settles a lore encounter. Gifts and setbacks can be stacked; "done" or "ambush" ends it. */
export function mapLoreOutcome(g: Game, what: string): MapResult {
  EV = [];
  const m = theMap(g);
  if (!m || m.lore === null) return fail("No encounter is being played.");
  const h = m.hexes[m.lore];
  // (drawn from the game's own dice: the journal's length, used before, stops changing once the journal is full)
  const rnd = mulberry((h.seed + Math.floor(rand(g) * 1e9)) >>> 0);
  const inv = g.campaign.inventory;
  switch (what) {
    case "gold": {
      const n = cacheGold(rnd, h.ring); // a gift of gold is worth a cache found at the same depth
      inv.gold += n; log(g, `The party comes away ${n.toLocaleString("en-US")} gold richer.`);
      EV.push({ t: "map", what: "loot", hex: h.id, gold: n, reagents: 0 });
      break;
    }
    case "gem": {
      const gem: GemType = GEM_TYPES[Math.floor(rnd() * GEM_TYPES.length)];
      inv.gems[gem]++; log(g, `The party comes away with a ${gem}.`);
      EV.push({ t: "map", what: "loot", hex: h.id, gold: 0, reagents: 0, gem });
      break;
    }
    case "reagents":
      inv.reagents += 2; log(g, "The party comes away with 2 reagents.");
      EV.push({ t: "map", what: "loot", hex: h.id, gold: 0, reagents: 2 });
      break;
    case "mend":
      for (const id of mapParty(m)) m.heroes[id] = { hp: Math.min(mapMaxHp(m, id), mapHp(m, id) + Math.ceil(mapMaxHp(m, id) * 0.5)) };
      log(g, "The party leaves this place stronger than it came.");
      EV.push({ t: "map", what: "mend" });
      break;
    case "scout":
      for (const id of neighboursOf(m, h.id)) reveal(g, m, m.hexes[id]);
      log(g, "The party learns what lies down each tunnel from here.");
      break;
    case "stir":
      m.clock++; log(g, "Something the party did here woke the hive. Another generation hatches.");
      EV.push({ t: "map", what: "stir" });
      break;
    case "ambush":
      h.kind = "fight"; delete h.lore; m.lore = null;
      log(g, "It was a trap. The walls come alive.");
      return done({ fight: true });
    case "done":
      h.cleared = true; m.lore = null;
      break;
    default:
      return fail("Unknown outcome.");
  }
  return done();
}

/** Put the map away for the night (it is kept), or bring it back out. */
export function mapClose(g: Game): MapResult {
  EV = [];
  if (g.phase !== "map") return fail("No map is open.");
  returnToLobby(g);
  return done();
}
export function mapOpen(g: Game): MapResult {
  EV = [];
  if (g.phase !== "lobby") return fail("Finish the delve first.");
  if (!g.campaign.map) return fail("There is no map yet.");
  // (a hive that lies on a chart of the Dune Sea opens to wherever the table was: the chart, or the hive)
  g.phase = g.campaign.chart && !g.campaign.chart.inHive ? "chart" : "map";
  return done();
}
export function mapDiscard(g: Game): MapResult {
  EV = [];
  if (g.phase !== "lobby" && g.phase !== "map") return fail("Finish the delve first.");
  g.campaign.map = null;
  const hadChart = !!g.campaign.chart;
  g.campaign.chart = null; // (a chart cannot outlive its hive)
  returnToLobby(g);
  log(g, hadChart ? "The chart and its hive are thrown away." : "The map is thrown away.");
  return done();
}
