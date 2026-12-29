import type {
  Action, Campaign, Delve, GameEvent, Game, GemType, HeroStats, Item, Ledger, MapHex, Overworld, Phase, Pos, Room, RoomKind, SeaKind,
  Tile, Unit, TrapKind, Fx, AbilityDef, Instr, Terrain,
} from "./types";
import { GEM_TYPES } from "./types";
import {
  ABILITIES, ADAPTATIONS, BOSSES, OUTCROP_BOSSES, SUMMONED, CHARGE, ENTHERANAX, GEM_INFO, HYDRA, headCount, headsOf, regrowOf, MAIN_HEROES, PARTY_MAX, ROSTER, SITES, siteRoster, SPAWNABLE, SURFACE_UNITS, TEMPLATES, TERRAIN_COSTS, TRAP_COSTS,
  TREASURE, TREASURE_COSTS, ZONES, allAbilities, isHeavy, kitOf, treasureGold, BEAR_THROW, canStandOn, shapeKey, isSpiritTempl, tagsInShape,
} from "./data";
import { clearTape, d20, pick, rand, randInt, rollDice, takeTape, tapeNote } from "./rng";
import { generateRoom, generateSite } from "./mapgen";
import { GROWTH_RULES, RELICS, gearOf, growthOn, hoardRelic, owePicks, unfoundRelic } from "./growth";
import { DIRS, DIR_NAMES, GLITCH_ACT, GLITCH_HIDE, PROGRAM_SLOTS, dirToward, laneTiles, programOrigin, programShape, type Grid } from "./program";
import { HIVE_RULES, hiveCharges, hiveMods } from "./hive";
import { between, grappleAnchor } from "./grapple";
import { JELLY, addicted, jellyNights } from "./jelly";
import { findReach, pathSteps } from "./path";

// ================================================================ helpers
export const VISION = 9;

export type Result = { ok: boolean; error?: string; events: GameEvent[] };

let EV: GameEvent[] = [];
const emit = (e: GameEvent) => EV.push(e);

export const dist = (a: Pos, b: Pos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
export const samePos = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;

/** The dice behind a line ride along after this mark (see LOG_DICE in view.ts, which splits them off again). */
export const DICE_MARK = "\u001f";
export function log(g: Game, msg: string) {
  const dice = takeTape();
  g.log.push(dice.length ? msg + DICE_MARK + dice.join("\n") : msg);
  if (g.log.length > 200) g.log.splice(0, g.log.length - 200);
}

export function newId(g: Game, prefix: string) {
  return prefix + g.nextId++;
}

export function emptyStats(): HeroStats {
  return { damage: 0, kills: 0, heals: 0, downs: 0, crits: 0, harvested: 0, damageTaken: 0 };
}

export function emptyGems(): Record<GemType, number> {
  return { ruby: 0, sapphire: 0, topaz: 0, emerald: 0, jet: 0 };
}

export function newCampaign(): Campaign {
  return {
    version: 1,
    delvesCompleted: 0,
    delvesAttempted: 0,
    adaptations: [],
    inventory: { gems: emptyGems(), reagents: 0, gold: 0 },
    lifetime: Object.fromEntries(ROSTER.map((h) => [h, emptyStats()])),
    history: [],
  };
}

export function emptyLedger(): Ledger {
  return {
    gems: emptyGems(), reagents: 0, gold: 0,
    heroStats: Object.fromEntries(ROSTER.map((h) => [h, emptyStats()])),
    dmgByType: {}, roomsCleared: 0, killsByTempl: {}, flags: {}, lines: [],
  };
}

export function newGame(campaign?: Campaign): Game {
  return {
    phase: "lobby", round: 0, units: [], room: null, delve: null,
    rngState: (Date.now() ^ 0x5eed1234) >>> 0, nextId: 1, budget: 0, income: 0,
    log: ["Welcome to the hive."], campaign: campaign ?? newCampaign(), ledger: emptyLedger(), heroOrder: [],
  };
}

export const tileAt = (g: Game, p: Pos): Tile | undefined => {
  const r = g.room;
  if (!r || p.x < 0 || p.y < 0 || p.x >= r.w || p.y >= r.h) return undefined;
  return r.tiles[p.y * r.w + p.x];
};

export const unitById = (g: Game, id: string) => g.units.find((u) => u.id === id);

export function unitAt(g: Game, p: Pos, withBurrowed = false): Unit | undefined {
  return g.units.find((u) => samePos(u.pos, p) && !u.down && (withBurrowed || !u.burrowed) && u.templ !== "echo");
}

export function bodyAt(g: Game, p: Pos): Unit | undefined {
  return g.units.find((u) => samePos(u.pos, p) && u.down);
}

/** A creature a hero called up that acts by itself and that nobody plays (the "spirit" tag: Muddle's pack and earth spirit). */
export const isSpirit = (u: Unit) => isSpiritTempl(u.templ);
export const isHero = (u: Unit) => u.side === "hero" && u.templ !== "echo" && u.hired === undefined && !isSpirit(u);
/** Everyone standing on the party's side who can be fought: the heroes, Entheranax while the party has him, and Muddle's spirits. */
export const partyUnits = (g: Game) => g.units.filter((u) => u.side === "hero" && u.templ !== "echo" && alive(u));
export const alive = (u: Unit) => !u.down && u.hp > 0;
export const heroes = (g: Game) => g.units.filter((u) => isHero(u));
export const liveHeroes = (g: Game) => g.units.filter((u) => isHero(u) && alive(u));
export const enemies = (g: Game) => g.units.filter((u) => u.side === "enemy" && u.hp > 0);
export const hasTag = (u: Unit, t: string) => u.tags.includes(t);
export const echoOf = (g: Game, u: Unit) => g.units.find((e) => e.templ === "echo" && e.owner === u.id);

export function los(g: Game, a: Pos, b: Pos): boolean {
  const r = g.room!;
  let x0 = a.x, y0 = a.y;
  const x1 = b.x, y1 = b.y;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (!(x0 === x1 && y0 === y1)) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    if (x0 === x1 && y0 === y1) break;
    const t = r.tiles[y0 * r.w + x0].t;
    if (t === "wall" || t === "climb") return false;
  }
  return true;
}

export function visibleSet(g: Game): Set<number> {
  const out = new Set<number>();
  const r = g.room;
  if (!r) return out;
  if (r.open) { // a place under the open sky: nothing is out of sight
    for (let i = 0; i < r.w * r.h; i++) out.add(i);
    return out;
  }
  // (a spirit shows the party nothing: it goes only for what a hero can see)
  const viewers = g.units.filter((u) => u.side === "hero" && alive(u) && u.templ !== "echo" && !isSpirit(u));
  const echo = g.units.filter((u) => u.templ === "echo");
  const sources: [Pos, number][] = [...viewers.map((v) => [v.pos, VISION] as [Pos, number]), ...echo.map((v) => [v.pos, 6] as [Pos, number])];
  for (const [p, rad] of sources) {
    for (let y = p.y - rad; y <= p.y + rad; y++)
      for (let x = p.x - rad; x <= p.x + rad; x++) {
        if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
        if ((x - p.x) ** 2 + (y - p.y) ** 2 > rad * rad + 1) continue;
        if (los(g, p, { x, y })) out.add(y * r.w + x);
      }
  }
  return out;
}

export function markExplored(g: Game) {
  if (!g.room) return;
  for (const i of visibleSet(g)) g.room.explored[i] = true;
}

// ================================================================ unit creation
export function adaptationBonus(g: Game) {
  const out = { resist: {} as Record<string, number>, def: 0, budget: 0, heal: 0, detect: 2 };
  for (const id of g.campaign.adaptations) {
    const a = ADAPTATIONS.find((x) => x.id === id);
    if (!a) continue;
    if (a.resist) for (const [k, v] of Object.entries(a.resist)) out.resist[k] = Math.min(out.resist[k] ?? 1, v);
    out.def += a.defBonus ?? 0;
    out.budget += a.budgetBonus ?? 0;
    out.heal += a.healBonus ?? 0;
    if (a.detect) out.detect = Math.max(out.detect, a.detect);
  }
  return out;
}

export function createUnit(g: Game, templ: string, pos: Pos, opts: { fresh?: boolean } = {}): Unit {
  const t = TEMPLATES[templ];
  const uses: Record<string, number> = {};
  for (const aid of allAbilities(templ)) { // every shape the unit can take, so a form's limited abilities are counted too
    const a = ABILITIES[aid];
    if (a?.uses) uses[a.param?.group ?? a.id] = a.uses;
  }
  const resist: Record<string, number> = { ...(t.resist ?? {}) };
  let def = t.def, hp = t.hp, speed = t.speed;
  if (t.side === "enemy" && t.tags.includes("vir")) {
    const ad = adaptationBonus(g);
    for (const [k, v] of Object.entries(ad.resist)) resist[k] = Math.min(resist[k] ?? 1, v);
    def += ad.def;
    // what the hive has taken as the party grew (hive.ts): a thicker shell, a bigger brood, quicker legs
    const hv = hiveMods(g);
    def += hv.def;
    if (hv.hp && !t.tags.includes("boss") && !t.isObject) hp = Math.round(hp * (1 + hv.hp));
    if (hv.speed && t.speed > 0) speed += hv.speed;
  }
  const u: Unit = {
    id: newId(g, t.side === "hero" ? templ === "echo" ? "echo" : templ + "-" : "e"),
    side: t.side, templ, name: t.name, pos: { ...pos },
    hp, maxHp: hp, def, speed, save: t.save, atk: t.atk,
    moveLeft: 0, actions: 0, bonus: 0, free: 0, done: false,
    status: {}, uses, resist, tags: [...t.tags],
    manual: t.manual, isObject: t.isObject,
  };
  // a hero's id is their template's (one of each). An echo and a spirit keep a counted one: there can be two packs.
  if (t.side === "hero" && !t.tags.includes("spirit")) u.id = templ === "echo" ? newId(g, "echo") : templ;
  return u;
}

export function resetTurn(u: Unit) {
  u.actions = u.tags.includes("heads") ? headsOf(u) : kitOf(u).actions; // (the hydra: one bite for each head it still has)
  u.bonus = 1;
  u.free = 1;
  u.done = false;
  u.sneaked = false;
  u.jumped = false;
  if (u.sentried) delete u.sentried;
  if (u.stuckIn) delete u.stuckIn;
  if (unstoppable(u)) for (const k of HOLDS) delete u.status[k]; // (anything put on her since the last action was settled)
  if (u.watched) delete u.watched;
  if (u.raysUsed) delete u.raysUsed;
  u.moveLeft = u.speed;
  if (u.status.haste) {
    u.actions += 1;
    u.moveLeft += 4;
  }
  if (u.status.raging) u.actions += 1; // (Sutha's rage: a third attack)
  if (u.status.slowed) u.moveLeft = Math.max(0, u.moveLeft - 2);
  if (u.status.sunk) u.moveLeft = Math.floor(u.moveLeft / 2);
  if (u.status.prone) {
    u.moveLeft = Math.floor(u.moveLeft / 2);
    delete u.status.prone;
  }
  if (u.status.restrained) u.moveLeft = 0;
  if (u.templ === "echo" || u.isObject) {
    u.actions = 0; u.bonus = 0; u.free = 0; u.moveLeft = 0;
  }
  // asleep (the Auditor's Torpor Ray): the turn is lost, unless something hurt them awake before it came
  if (u.status.asleep) { u.actions = 0; u.bonus = 0; u.free = 0; u.moveLeft = 0; u.done = true; }
}

/** Standing on a tall wall (only climbers get up there) is the high ground: easier to hit from, harder to hit. */
export const HIGH_GROUND = { atk: 2, def: 2 };
export function onHighGround(g: Game, u: Unit): boolean {
  return !u.burrowed && tileAt(g, u.pos)?.t === "climb";
}

/** How far a unit moves in one turn as things stand: what a turn starts with, and what a Dash adds. */
export function turnSpeed(u: Unit): number {
  let m = u.speed;
  if (u.status.haste) m += 4;
  if (u.status.slowed) m = Math.max(0, m - 2);
  if (u.status.sunk) m = Math.floor(m / 2);
  if (u.status.restrained) m = 0;
  return m;
}

export function effDef(g: Game, u: Unit): number {
  let d = u.def;
  if (onHighGround(g, u)) d += HIGH_GROUND.def;
  if (u.status.haste) d += 2;
  if (u.status.restrained) d -= 2;
  if (u.status.corroded) d -= 2;
  if (u.status.lifebloom) d += ABILITIES.lifebloom.param.def; // (Borc's flower, while it waits)
  if (auraProtected(g, u)) d += 2;
  return d;
}

/** Within 2 tiles of a living hero who carries a protective aura (the "aura" tag: Zaxon). */
export function auraProtected(g: Game, u: Unit) {
  return isHero(u) && g.units.some((x) => isHero(x) && hasTag(x, "aura") && alive(x) && dist(x.pos, u.pos) <= 2 + (x.mods?.aura ?? 0));
}

// ================================================================ shapes and mounts
/** Bring a unit's tags, speed and defense in line with the shape it is in and whether something carries it. */
function applyKit(u: Unit) {
  const k = kitOf(u); // (riding counts: Muddle on Bill has the kit of the form his monkey names as `ridden`)
  u.tags = [...k.tags];
  for (const t of u.gearTags ?? []) if (!u.tags.includes(t)) u.tags.push(t); // what a relic lends stays through every shape
  u.speed = k.speed + (u.mods?.speed ?? 0) + (u.form === "tree" ? u.mods?.treeSpeed ?? 0 : 0);
  u.def = k.def + (u.mods?.def ?? 0);
}

/**
 * Put what a hero has gained on this map (boons taken, relics carried) on their unit. Heroes are made afresh for
 * every room, so this runs each time. Only ever in a map encounter on a map with growth switched on.
 */
function applyGear(g: Game, u: Unit) {
  if (!expeditionMap(g)) return;
  wearGear(g, u);
  // what the pack and the ship lend every hero (shop.ts): the party's frost flasks, and the swivel gun's one shot
  const lend = (id: string, n: number) => { u.granted = [...(u.granted ?? []), id]; u.uses[id] = n; };
  const flasks = g.campaign.inventory.flasks ?? 0;
  if (flasks > 0) lend("frostFlask", flasks);
  if (g.room?.gun) lend("swivelGun", g.delve?.gunFired ? 0 : 1);
  // the bargain with Entheranax: paid for, and not yet called (one call in the whole campaign)
  const dr = g.campaign.chart?.dragon;
  if (dr?.paid && !dr.called && !dr.dead) lend("callEntheranax", 1);
}
function wearGear(g: Game, u: Unit) {
  const gear = gearOf(g.campaign.map, u.templ);
  if (!gear) return;
  u.mods = { ...gear.mods };
  u.gearTags = [...gear.tags];
  u.granted = [...gear.grant];
  u.maxHp += gear.mods.hp ?? 0;
  u.hp = u.maxHp;
  u.save += gear.mods.save ?? 0;
  for (const [k, v] of Object.entries(gear.uses)) u.uses[k] = (u.uses[k] ?? 0) + v;
  for (const id of gear.grant) {
    const a = ABILITIES[id];
    if (a?.uses) u.uses[a.param?.group ?? a.id] = a.uses;
  }
  for (const [k, v] of Object.entries(gear.resist)) u.resist[k] = Math.min(u.resist[k] ?? 1, v);
  // the Prism of Changing stays set to what its wearer last turned it to
  const el = gear.grant.includes("prismTune") ? g.campaign.map?.elements?.[u.templ] : undefined;
  if (el && ELEMENTS.includes(el)) u.element = el;
  applyKit(u);
}

/** "4d10" with one more die is "5d10". */
const moreDice = (dice: string, n = 0) => (n ? dice.replace(/^(\d+)d/, (_m, c) => `${Number(c) + n}d`) : dice);

/** After a change of shape or a dismount a unit may be somewhere it can no longer be (over a pit, up a tall wall): set it down nearby. */
function settle(g: Game, u: Unit) {
  const t = tileAt(g, u.pos);
  if (!t) return;
  const stuck = !overGapOk(u, t.t) || (t.t === "climb" && !isClimber(u));
  if (stuck) {
    const spot = freeAdjacent(g, u.pos, 8).sort((a, b) => dist(a, u.pos) - dist(b, u.pos))[0];
    if (spot) {
      emit({ t: "move", id: u.id, path: [{ ...u.pos }, { ...spot }], slide: true });
      u.pos = { ...spot };
    }
  }
  if (alive(u)) enterTile(g, u); // whatever is on the ground there now applies
}

/** Back to the unit's own shape, on foot. */
function dropForm(g: Game, u: Unit) {
  u.form = undefined;
  u.mounted = false;
  applyKit(u);
  settle(g, u);
}

// ================================================================ movement
type PathNode = import("./path").PathNode;

function isFlyer(u: Unit) {
  return hasTag(u, "flying");
}
/** Walks tall walls and is not caught by quicksand (the "climber" tag: Zaxon, and Muddle as a spider monkey). */
let sunk = false; // set while a unit that went into the open sand is being removed
/** A tile nothing on foot can stand on: a pit, or the open sand of the Dune Sea. */
const isGap = (t: Terrain | undefined) => t === "pit" || t === "dune";
/** The open sand holds nothing up. What flies over it or swims in it is safe. */
const sandSafe = (u: Unit) => isFlyer(u) || hasTag(u, "sandswim");
/** May this unit be on that kind of tile at all (leaving walls and tall walls aside)? */
const overGapOk = (u: Unit, t: Terrain | undefined) => (t === "pit" ? isFlyer(u) : t === "dune" ? sandSafe(u) : true);

/**
 * Something has gone into the open sand. A monster is simply gone, and whatever it carried with it. A hero is on a
 * line (everyone aboard a sandship is): hauled straight back to the solid tile they left, battered and flat on the
 * deck. `from` is that tile; `src` is whoever put them in, for the tally.
 */
/** What leaves a thing unable to help itself out of the sand: held fast, rooted, asleep (or stunned or paralysed, should anything ever do that). */
const HELPLESS = ["restrained", "rooted", "asleep", "stunned", "paralyzed"];
function overboard(g: Game, src: Unit | null, tgt: Unit, from: Pos) {
  emit({ t: "text", pos: tgt.pos, msg: "Into the sand!", color: "#e8c98a" });
  emit({ t: "sfx", name: "fall", pos: tgt.pos });
  // Sand pirates work their decks on safety lines, as the party does (the DM, 2026-12-27): a deckhand who goes in is
  // hauled back battered and flat on the deck. An officer (a captain, the Commodore) is back aboard unhurt, unless
  // something had them helpless when they went in: then the sand has them for as long as a deckhand.
  const pirate = !isHero(tgt) && hasTag(tgt, "pirate");
  if (pirate) {
    const officer = hasTag(tgt, "elite") || hasTag(tgt, "boss");
    const helpless = HELPLESS.some((k) => tgt.status[k]);
    const back = !unitAt(g, from, true) && !echoAt(g, from) ? from : freeAdjacent(g, from, 3).sort((a, b) => dist(a, from) - dist(b, from))[0] ?? from;
    emit({ t: "move", id: tgt.id, path: [{ ...tgt.pos }, { ...back }], slide: true });
    tgt.pos = { ...back };
    if (officer && !helpless) {
      emit({ t: "text", pos: back, msg: "Back aboard on the line", color: "#e8c98a" });
      log(g, `${tgt.name} goes into the open sand and is back on deck on the line, unhurt: it takes more than that to drown an officer who can still move.`);
      return;
    }
    emit({ t: "text", pos: back, msg: "Hauled back on the line", color: "#e8c98a" });
    log(g, `${tgt.name} goes into the open sand${officer ? ", helpless," : ""} and is hauled back on the line.`);
    damage(g, src, tgt, rollDice(g, "6d6"), "bludgeoning", { label: "The sand" });
    if (g.units.includes(tgt) && tgt.hp > 0) { tgt.status.prone = 1; tgt.moveLeft = 0; }
    return;
  }
  if (!isHero(tgt)) {
    if (tgt.templ !== "echo") log(g, `${tgt.name} goes into the open sand and is gone.`);
    tgt.purse = false; // what it carried went down with it
    tgt.hp = 0;
    sunk = true; // (so the death is not told twice)
    kill(g, src, tgt);
    sunk = false;
    return;
  }
  const back = !unitAt(g, from, true) && !echoAt(g, from) ? from : freeAdjacent(g, from, 3).sort((a, b) => dist(a, from) - dist(b, from))[0] ?? from;
  emit({ t: "move", id: tgt.id, path: [{ ...tgt.pos }, { ...back }], slide: true });
  tgt.pos = { ...back };
  emit({ t: "text", pos: back, msg: "Hauled back on the line", color: "#e8c98a" }); // (so nobody takes the quick return for a glitch)
  const roped = !!tgt.mods?.lifeline; // a sailor's lifeline (bought at Midhaven): half the battering, and on their feet
  log(g, `${tgt.name} goes into the open sand and is hauled back on the line${roped ? ", quick and clean on a proper lifeline" : ""}.`);
  const batter = rollDice(g, "6d6");
  damage(g, src, tgt, roped ? Math.floor(batter / 2) : batter, "bludgeoning", { label: "The sand" });
  if (tgt.hp > 0 && !tgt.down && !roped) { tgt.status.prone = 1; tgt.moveLeft = 0; }
}

function isClimber(u: Unit) {
  return hasTag(u, "climber");
}

/** What a hero's plant spells make of a tile for this unit: the movement it costs to enter (1 = nothing special). */
function zoneCost(g: Game, u: Unit, x: number, y: number): number {
  let c = 1;
  for (const f of g.room!.fx) {
    if (f.pos.x !== x || f.pos.y !== y) continue;
    const z = ZONES[f.kind];
    if (!z || (z.foesOnly && u.side === "hero")) continue;
    c = Math.max(c, z.cost);
  }
  return c;
}

export function stepCost(g: Game, u: Unit, x: number, y: number): number {
  const t = tileAt(g, { x, y });
  if (!t) return Infinity;
  if (u.burrowed) {
    if (t.t === "wall" || t.t === "climb") return Infinity;
    if (hasTag(u, "sandswim") && t.t !== "dune") return Infinity; // what dives in the open sand stays in it: there is a hull in the way
    if (t.t === "dune" && !sandSafe(u)) return Infinity; // and what goes through rock keeps to the rock
    return 1;
  }
  const fly = isFlyer(u);
  let base = 1;
  switch (t.t) {
    case "wall": return Infinity;
    case "climb": if (!isClimber(u)) return Infinity; break;
    case "pit": if (!fly) return Infinity; break;
    case "dune": if (!sandSafe(u)) return Infinity; break;
    case "rubble": base = fly ? 1 : 2; break;
    case "quicksand": base = fly || isClimber(u) ? 1 : 2; break;
  }
  // undergrowth is on the ground: whatever flies passes over it
  return fly || !g.room!.fx.length ? base : Math.max(base, zoneCost(g, u, x, y));
}

function blockedByUnit(g: Game, u: Unit, x: number, y: number): boolean {
  for (const o of g.units) {
    if (o === u || o.down || o.templ === "echo" || o.burrowed) continue;
    if (o.pos.x !== x || o.pos.y !== y) continue;
    if (o.isObject) return true;
    if (o.side !== u.side) return true;
  }
  return false;
}

/** Where this unit can walk with `budget` movement, each tile by the way it would take (shared/path.ts says which way). */
export function reachable(g: Game, u: Unit, budget = u.moveLeft): Map<number, PathNode> {
  const r = g.room!;
  // what hurts to step on: acid, magma (unless it is proof against it), and a trap the party has found (a hero only)
  const onFoot = !u.burrowed && !isFlyer(u);
  const sore = new Set<number>();
  if (onFoot) {
    for (const f of r.fx) if (f.kind === "acidpool") sore.add(f.pos.y * r.w + f.pos.x);
    if (isHero(u)) for (const t of r.traps) if (t.revealed) sore.add(t.pos.y * r.w + t.pos.x);
  }
  const hot = onFoot && !magmaProof(u);
  return findReach({
    w: r.w, h: r.h, start: u.pos.y * r.w + u.pos.x, budget,
    step: (x, y) => stepCost(g, u, x, y),
    blocked: (x, y) => blockedByUnit(g, u, x, y),
    hazard: (i) => onFoot && (sore.has(i) || r.tiles[i].t === "acid" || (hot && r.tiles[i].t === "magma")),
    stops: (i) => !u.burrowed && r.tiles[i].t === "quicksand" && !isFlyer(u) && !isClimber(u),
  });
}

function occupiedForEnd(g: Game, u: Unit, p: Pos): boolean {
  return g.units.some((o) => o !== u && !o.down && !o.burrowed && samePos(o.pos, p));
}

export function canEndAt(g: Game, u: Unit, p: Pos): boolean {
  return !occupiedForEnd(g, u, p);
}

export function pathFromMap(g: Game, map: Map<number, PathNode>, to: Pos): Pos[] {
  const r = g.room!;
  return pathSteps(map, to.y * r.w + to.x, r.w).map((s) => ({ x: s.x, y: s.y }));
}

function doMove(g: Game, u: Unit, to: Pos): string | null {
  const map = reachable(g, u);
  const r = g.room!;
  const key = to.y * r.w + to.x;
  const wasHigh = onHighGround(g, u);
  if (!map.has(key)) return "Can't reach that tile.";
  if (!canEndAt(g, u, to)) return "That tile is occupied.";
  const steps = pathSteps(map, key, r.w);
  const path: Pos[] = steps.map((s) => ({ x: s.x, y: s.y }));
  const costAt = new Map(steps.map((s) => [s.y * r.w + s.x, s.cost])); // (along this way: the map may hold a shorter one to a tile on it)
  const walked: Pos[] = [path[0]];
  const startCost = 0;
  let spent = startCost;
  spotTraps(g, u);
  for (let i = 1; i < path.length; i++) {
    const p = path[i];
    // A hero with an eye for traps (Fahar) stops short of one he has just noticed instead of walking onto it.
    if (hasTag(u, "trapsense") && r.traps.some((t) => samePos(t.pos, p))) {
      emit({ t: "text", pos: u.pos, msg: "Trap ahead!", color: "#ffd25a" });
      break;
    }
    spent = costAt.get(p.y * r.w + p.x)!;
    u.pos = { ...p };
    walked.push({ ...p });
    const stop = enterTile(g, u);
    if (u.hp <= 0 || u.down) break;
    spotTraps(g, u);
    if (stop) break;
  }
  // Stopping early (a trap ahead, quicksand) must not leave two units on one tile: paths may pass through a friend,
  // so step back to the last tile along the way that is free to stand on.
  while (walked.length > 1 && occupiedForEnd(g, u, u.pos)) {
    walked.pop();
    u.pos = { ...walked[walked.length - 1] };
    spent = costAt.get(u.pos.y * r.w + u.pos.x) ?? 0;
  }
  u.moveLeft = Math.max(0, u.moveLeft - spent);
  if (u.status.sunk && false) u.moveLeft = 0;
  emit({ t: "move", id: u.id, path: walked });
  if (!wasHigh && onHighGround(g, u) && alive(u)) emit({ t: "text", pos: u.pos, msg: `High ground: +${HIGH_GROUND.atk} hit, +${HIGH_GROUND.def} def`, color: "#cfe0ff" });
  if (isHero(u) && u.hidden && false) u.hidden = false;
  return null;
}

/** Fahar notices hidden traps within 2 tiles of wherever he stands. */
function spotTraps(g: Game, u: Unit) {
  if (!hasTag(u, "trapsense") || !g.room) return;
  for (const t of g.room.traps) {
    if (t.revealed || dist(t.pos, u.pos) > 2) continue;
    t.revealed = true;
    emit({ t: "text", pos: t.pos, msg: "Trap spotted", color: "#ffd25a" });
    log(g, `${u.name} spots a ${TRAP_COSTS[t.kind].name.toLowerCase()}.`);
  }
}

/** Returns true if movement must stop. */
function enterTile(g: Game, u: Unit): boolean {
  const r = g.room!;
  const tile = tileAt(g, u.pos)!;
  let stop = false;
  // Pick up items.
  if (isHero(u)) {
    for (const it of [...r.items]) {
      if (!samePos(it.pos, u.pos)) continue;
      if (it.kind === "remains") continue; // harvest via action
      pickUp(g, u, it);
    }
  }
  // Traps trigger on heroes (on foot: one carried through the air passes over them).
  if (isHero(u) && !isFlyer(u)) {
    const trap = r.traps.find((t) => samePos(t.pos, u.pos));
    if (trap) {
      r.traps = r.traps.filter((t) => t !== trap);
      triggerTrap(g, u, trap.kind, trap.pos);
      stop = true;
    }
  }
  if (!u.burrowed && !isFlyer(u)) {
    if (tile.t === "acid" || r.fx.some((f) => f.kind === "acidpool" && samePos(f.pos, u.pos))) {
      damage(g, null, u, rollDice(g, "2d6"), "acid", { label: "acid" });
    }
    if (tile.t === "magma" && !magmaProof(u)) damage(g, null, u, rollDice(g, MAGMA.dmg), "fire", { label: "magma" });
    if (tile.t === "quicksand" && !isClimber(u)) {
      if (!unstoppable(u)) u.moveLeft = 0; // (Sutha in her rage wades on: shrugOff takes the mire off her again)
      u.status.sunk = 2;
      emit({ t: "text", pos: u.pos, msg: "Sinking!", color: "#d8b070" });
      emit({ t: "sfx", name: "sink", pos: u.pos, id: u.id });
      stop = true;
    }
  }
  return stop;
}

function triggerTrap(g: Game, u: Unit, kind: TrapKind, at: Pos) {
  const r = g.room!;
  emit({ t: "burst", pos: at, color: "#c04040", radius: 1 });
  emit({ t: "sfx", name: kind === "barbs" ? "snare" : kind === "spores" ? "spores" : "collapse", pos: at }); // heard only with a recording (sounds/README.txt)
  if (kind === "barbs") {
    log(g, `${u.name} is caught in a barbed snare!`);
    damage(g, null, u, rollDice(g, "3d10"), "piercing", { label: "snare" });
    if (alive(u)) {
      u.status.restrained = 1;
      if (!unstoppable(u)) u.moveLeft = 0; // (Sutha in her rage: the snare bites and does not hold, see shrugOff)
    }
  } else if (kind === "spores") {
    log(g, `A spore pod bursts under ${u.name}!`);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const p = { x: at.x + dx, y: at.y + dy };
        const t = tileAt(g, p);
        if (!t || t.t === "wall" || t.t === "climb") continue;
        r.fx.push({ id: newId(g, "fx"), kind: "sporecloud", pos: p, turns: 3 });
      }
    damage(g, null, u, rollDice(g, "2d6"), "poison", { label: "spores" });
  } else if (kind === "collapse") {
    log(g, `The tunnel collapses around ${u.name}!`);
    const dmg = rollDice(g, "4d8");
    for (const o of [...g.units]) {
      if (dist(o.pos, at) <= 1 && o.hp > 0 && !o.burrowed && o.templ !== "echo") damage(g, null, o, dmg, "bludgeoning", { label: "collapse" });
    }
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const t = tileAt(g, { x: at.x + dx, y: at.y + dy });
        if (t && t.t === "sand") t.t = "rubble";
      }
    emit({ t: "shake", amount: 8 });
  }
}

function pickUp(g: Game, u: Unit, it: Item) {
  const r = g.room!;
  r.items = r.items.filter((i) => i !== it);
  if (g.delve?.sites && it.kind !== "remains") g.delve.lootTaken = true; // (a dungeon at sea remembers its stash and gems are gone)
  if (it.kind === "gem") {
    g.campaign.inventory.gems[it.gem!]++;
    g.ledger.gems[it.gem!]++;
    log(g, `${u.name} claims a ${GEM_INFO[it.gem!].name}.`);
    emit({ t: "loot", pos: it.pos, kind: "gem", gem: it.gem });
  } else if (it.kind === "reagent") {
    g.campaign.inventory.reagents += it.amount ?? 1;
    g.ledger.reagents += it.amount ?? 1;
    log(g, `${u.name} bags a Vir reagent.`);
    emit({ t: "loot", pos: it.pos, kind: "reagent" });
  } else if (it.kind === "gold") {
    const n = it.amount ?? 50;
    gainGold(g, n);
    log(g, `${u.name} scoops up ${n} gold.`);
    emit({ t: "loot", pos: it.pos, kind: "gold", amount: n });
    // in Entheranax's hoard, with him alive to see it: a thief, and he and his faithful go for them
    const greedy = r.site && SITES[r.site]?.greed && (g.phase === "players" || g.phase === "dm") ? g.units.find((e) => e.side === "enemy" && alive(e) && hasTag(e, "greedy")) : undefined;
    if (greedy && isHero(u) && !u.status.thief) {
      u.status.thief = 99;
      emit({ t: "text", pos: u.pos, msg: "Thief!", color: "#8fd8ff" });
      emit({ t: "sfx", name: "challenge", special: "greed", pos: greedy.pos });
      log(g, `${greedy.name} sees ${u.name} take his gold. ${u.name} is a thief now: he and his faithful are ${GREED.atk} better to hit them for the rest of the fight.`);
    }
  }
}

// ================================================================ gold
/** Roll gold from one of the Dungeon Master's Guide tables (see TREASURE in data.ts) with the game's own dice. */
export const rollGold = (g: Game, kind: "carried" | "hoard", cr: number) => treasureGold(kind, cr, (sides) => randInt(g, 1, sides));
function gainGold(g: Game, n: number) {
  g.campaign.inventory.gold += n;
  g.ledger.gold += n;
}

// ================================================================ the Dune Sea's dungeons: guns and magma
/** Magma (the efreet's Rising Heat): what it does, and how much rock it takes each time his turn begins. */
export const MAGMA = { dmg: "3d10", spread: 3 }; // (2d10 until 2026-12-22, when the DM asked for the fire to hurt more)
/** Things of fire walk magma freely; so does what flies over it. */
const magmaProof = (u: Unit) => hasTag(u, "fireborn") || isFlyer(u) || (u.resist.fire ?? 1) === 0;
/** Turn magma back to rock where `where` says; true if any did. */
function coolMagma(g: Game, where: (p: Pos) => boolean): boolean {
  const r = g.room;
  if (!r) return false;
  let any = false;
  for (let i = 0; i < r.tiles.length; i++) {
    const p = { x: i % r.w, y: Math.floor(i / r.w) };
    if (r.tiles[i].t === "magma" && where(p)) { r.tiles[i].t = "sand"; any = true; }
  }
  if (any) emit({ t: "terrain" });
  return any;
}
/** The efreet's turn begins: while he lives, a few more tiles of rock beside a fissure or the magma turn to magma. */
function risingHeat(g: Game) {
  const r = g.room!;
  if (!r.site || !SITES[r.site]?.heat || !g.units.some((u) => u.side === "enemy" && alive(u) && hasTag(u, "heatbringer"))) return;
  const hot = (p: Pos) => { const t = tileAt(g, p)?.t; return t === "mouth" || t === "magma"; };
  const cand: Pos[] = [];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const p = { x, y };
    if (tileAt(g, p)?.t !== "sand" || r.start.some((s) => samePos(s, p))) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && hot({ x: x + dx, y: y + dy })) { near = true; break; }
    if (near) cand.push(p);
  }
  const got: Pos[] = [];
  for (let i = 0; i < MAGMA.spread && cand.length; i++) {
    const p = cand.splice(Math.floor(rand(g) * cand.length), 1)[0];
    tileAt(g, p)!.t = "magma";
    got.push(p);
  }
  if (!got.length) return;
  emit({ t: "terrain" });
  for (const p of got) emit({ t: "burst", pos: p, color: "#ff6a1a", radius: 0 });
  emit({ t: "sfx", name: "erupt", special: "risingHeat", pos: got[0] });
  log(g, `The rock runs: ${got.length} more tile${got.length === 1 ? "" : "s"} of magma round the fissures (${MAGMA.dmg} fire to whoever steps in or is standing there as the round ends).`);
}
// ================================================================ Entheranax and his lair (the DM's design of 2026-12-01)
/** Whoever picks up the dragon's gold in his hoard: he and his faithful are this much better to hit them. */
export const GREED = { atk: 3 };
/** An Arcanomechanic Sentinel's senses: nobody of the party hides within this many tiles of one. */
export const SENTINEL_SIGHT = 10;
/**
 * A straight line `len` tiles long from `from` toward `to` (any angle, the way line of sight walks), stopped by rock
 * or a tall wall. A blue dragon's breath, and the Stormglass Scale.
 */
export function breathTiles(g: Game, from: Pos, to: Pos, len: number): Pos[] {
  const dx = to.x - from.x, dy = to.y - from.y, m = Math.max(Math.abs(dx), Math.abs(dy));
  if (!m) return [];
  const far = { x: from.x + Math.round((dx * len) / m), y: from.y + Math.round((dy * len) / m) };
  const out: Pos[] = [];
  for (const p of [...between(from, far), far]) {
    const t = tileAt(g, p)?.t;
    if (!t || t === "wall" || t === "climb") break;
    out.push(p);
  }
  return out;
}
/** Open sand on these tiles fuses into glass. Whatever was swimming under it is forced up. Returns how many tiles. */
function glassOver(g: Game, tiles: Pos[]): number {
  let n = 0;
  for (const p of tiles) {
    const t = tileAt(g, p);
    if (t?.t !== "dune") continue;
    t.t = "glass";
    n++;
    for (const v of g.units.filter((x) => x.burrowed && samePos(x.pos, p))) erupt(g, v);
  }
  if (n) emit({ t: "terrain" });
  return n;
}
/** A line of lightning: everyone on it (save for half), and the sand under it turned to glass. Hired, it spares the party. */
function breathe(g: Game, u: Unit, def: AbilityDef, tiles: Pos[]) {
  const p = def.param;
  const hired = u.side === "hero";
  emit({ t: "zap", id: u.id, tiles, from: { ...u.pos }, op: "breath", color: p.color ?? "#8fd8ff", big: true });
  emit({ t: "sfx", name: "eldritchblast", special: [def.id, "lightningBreath"], pos: u.pos, id: u.id }); // (a wyrmling's and a dragonborn's borrow his until they have their own)
  emit({ t: "shake", amount: hasTag(u, "boss") ? 6 : 3 });
  const roll = rollDice(g, p.dmg);
  const hit = g.units.filter((v) => v !== u && alive(v) && !v.burrowed && v.templ !== "echo" && tiles.some((q) => samePos(q, v.pos))
    && (!hired || v.side === "enemy") && ((v.resist[p.type] ?? 1) > 0 || hasTag(v, "lightningfed")));
  for (const v of hit) {
    if (!g.units.includes(v) || !alive(v)) continue;
    const saved = saveRoll(g, v, p.dc);
    damage(g, u, v, saved ? Math.floor(roll / 2) : roll, p.type);
  }
  const glass = glassOver(g, tiles);
  log(g, `${u.name} breathes lightning${hit.length ? `: ${hit.length} caught in it` : ", and it hits nothing"}${glass ? `, and ${glass} tile${glass === 1 ? "" : "s"} of open sand fuse into glass` : ""}.`);
}
/** Where the party may call Entheranax up: an open tile they can see, near whoever calls him. */
export function callSpotError(g: Game, u: Unit, p: Pos): string | null {
  const r = g.room!;
  const t = tileAt(g, p)?.t;
  if (!t || t === "wall" || t === "climb") return "He needs room to come up.";
  if (dist(u.pos, p) > ENTHERANAX.callRange) return `Within ${ENTHERANAX.callRange} tiles of you.`;
  if (!visibleSet(g).has(p.y * r.w + p.x)) return "Somewhere the party can see.";
  if (g.units.some((o) => !o.down && samePos(o.pos, p))) return "That tile is taken.";
  return null;
}
/** Entheranax goes: his rounds are up, the fight is over, or he was hurt worse than he was paid for. */
function dismissDragon(g: Game, u: Unit, why: "time" | "won" | "hurt") {
  g.units = g.units.filter((x) => x !== u);
  emit({ t: "burst", pos: u.pos, color: "#8fd8ff", radius: 1 });
  emit({ t: "text", pos: u.pos, msg: why === "hurt" ? "Gone, bleeding" : "Gone", color: "#8fd8ff" });
  emit({ t: "sfx", name: "burrow", special: "sandflight", pos: u.pos });
  log(g, why === "time" ? "Four rounds, as agreed. Entheranax dips his head to the party and goes down into the sand."
    : why === "won" ? "The fight is over, and so is the bargain. Entheranax is gone into the sand."
    : "Entheranax was paid for a fight, not a death. Bleeding, he goes down into the sand and is gone.");
}
/** His hoard, as his side's turn ends: two patches crackle where the party stands. Lightning strikes them next turn. */
function chargeLair(g: Game) {
  const r = g.room!;
  delete r.charged;
  if (!r.site || !SITES[r.site]?.charged || !g.units.some((u) => u.side === "enemy" && alive(u) && hasTag(u, "dragon") && hasTag(u, "boss"))) return;
  const marks = partyUnits(g).filter((u) => !u.burrowed);
  const out: Pos[][] = [];
  for (let i = 0; i < CHARGE.patches && marks.length; i++) {
    const c = marks.splice(Math.floor(rand(g) * marks.length), 1)[0].pos;
    const tiles: Pos[] = [];
    for (let y = c.y - CHARGE.radius; y <= c.y + CHARGE.radius; y++) for (let x = c.x - CHARGE.radius; x <= c.x + CHARGE.radius; x++) {
      const t = tileAt(g, { x, y })?.t;
      if (t && t !== "wall" && t !== "climb") tiles.push({ x, y });
    }
    out.push(tiles);
    for (const m of marks.filter((u) => tiles.some((q) => samePos(q, u.pos)))) marks.splice(marks.indexOf(m), 1); // (the second patch is somewhere else)
  }
  if (!out.length) return;
  r.charged = out;
  emit({ t: "sfx", name: "cast", special: "charge", pos: out[0][Math.floor(out[0].length / 2)] });
  log(g, `The air crackles over ${out.length === 1 ? "one patch" : out.length + " patches"} of the hoard. Lightning will strike there when his side's next turn begins (${CHARGE.dmg} lightning, DC ${CHARGE.dc} for half).`);
}
function strikeCharge(g: Game) {
  const r = g.room!;
  const patches = r.charged;
  delete r.charged;
  if (!patches?.length) return;
  for (const tiles of patches) {
    const roll = rollDice(g, CHARGE.dmg);
    emit({ t: "zap", id: "charge", tiles, from: tiles[Math.floor(tiles.length / 2)], op: "strike", color: "#bfe8ff", big: true });
    const hit = g.units.filter((v) => alive(v) && !v.burrowed && v.templ !== "echo" && tiles.some((q) => samePos(q, v.pos)) && ((v.resist.lightning ?? 1) > 0 || hasTag(v, "lightningfed")));
    for (const v of hit) {
      if (!g.units.includes(v) || !alive(v)) continue;
      const saved = saveRoll(g, v, CHARGE.dc);
      damage(g, null, v, saved ? Math.floor(roll / 2) : roll, "lightning", { label: "The lightning" });
    }
    glassOver(g, tiles);
  }
  emit({ t: "sfx", name: "hit-lightning", special: "lightningStrike", pos: patches[0][0] });
  emit({ t: "shake", amount: 5 });
  log(g, "Lightning strikes the charged ground.");
  checkEnd(g);
}

/** The tiles a gun laid on `at` will sweep: a line across the deck (north to south), centred where it was laid. */
export function gunLine(g: Game, at: Pos, len: number): Pos[] {
  const r = g.room!;
  const out: Pos[] = [];
  const y0 = Math.max(0, Math.min(r.h - len, at.y - Math.floor(len / 2)));
  for (let y = y0; y < y0 + len; y++) {
    const t = tileAt(g, { x: at.x, y })?.t;
    if (t && t !== "wall" && t !== "climb") out.push({ x: at.x, y });
  }
  return out;
}
/**
 * A gun crew fires along the line its gun is laid on. Everyone on it is hit, pirates too. `only`: that crew, now (it
 * has just laid its gun). Without it: every gun still laid when the pirates' turn begins, which is only a gun from a
 * fight saved before guns fired at once.
 */
function fireGuns(g: Game, only?: Unit) {
  for (const c of g.units.filter((u) => u.side === "enemy" && alive(u) && hasTag(u, "gunner") && u.program?.length && (!only || u === only))) {
    const ins = c.program![0];
    c.program = [];
    const def = ABILITIES[ins.id];
    if (!def) continue;
    const p = def.param;
    emit({ t: "zap", id: c.id, tiles: ins.tiles, from: { ...c.pos }, op: "gun", color: "#ffb040", big: true });
    const roll = rollDice(g, p.dmg);
    const hit = g.units.filter((v) => v !== c && alive(v) && !v.burrowed && v.templ !== "echo" && !v.isObject && ins.tiles.some((q) => samePos(q, v.pos)));
    log(g, `The ${c.name}'s gun fires along its line${hit.length ? "" : ", and hits nothing"}.`);
    for (const v of hit) {
      const saved = saveRoll(g, v, p.dc);
      damage(g, c, v, saved ? Math.floor(roll / 2) : roll, p.type, { via: "The broadside" });
    }
    checkEnd(g);
  }
}
/** Where a gun crew lays its gun by itself: the line across the deck with the most heroes on it and the fewest pirates. */
export function bestGunLine(g: Game, c: Unit): Pos | null {
  const def = ABILITIES.broadside;
  let best: { at: Pos; score: number } | null = null;
  for (const h of liveHeroes(g)) {
    if (dist(c.pos, h.pos) > def.range) continue;
    const tiles = gunLine(g, h.pos, def.param.len);
    let score = 0;
    for (const v of g.units) if (alive(v) && !v.isObject && tiles.some((q) => samePos(q, v.pos))) score += v.side === "hero" ? (v.down ? 0 : 3) : -2;
    if (!best || score > best.score) best = { at: { ...h.pos }, score };
  }
  return best && best.score > 0 ? best.at : null;
}
/** A gun the DM did not fire this turn fires by itself as the turn ends, if there is anyone to fire at. */
function autoLay(g: Game, c: Unit) {
  if (c.actions <= 0) return;
  const at = bestGunLine(g, c);
  if (!at) return;
  c.actions = 0;
  c.program = [{ id: "broadside", tiles: gunLine(g, at, ABILITIES.broadside.param.len) }];
  fireGuns(g, c);
}

// ================================================================ damage
/** The damage types the Prism of Changing can turn into one another. Blades, bullets, force and the mind are not elements. */
export const ELEMENTS = ["fire", "cold", "lightning", "acid", "poison", "radiant", "necrotic"];

export function damage(
  g: Game, src: Unit | null, tgt: Unit, amount: number, type: string, opts: { crit?: boolean; label?: string; noStats?: boolean; via?: string } = {},
): number {
  if (tgt.hp <= 0 && !tgt.down) return 0;
  if (tgt.down) return 0;
  // The Prism of Changing (bought in port): whatever elemental damage its wearer deals comes out as the element they set.
  if (src?.element && ELEMENTS.includes(type) && ELEMENTS.includes(src.element)) type = src.element;
  if (type === "lightning" && amount > 0 && hasTag(tgt, "lightningfed")) {
    // an Arcanomechanic Sentinel drinks lightning: it mends instead
    const got = heal(g, null, tgt, amount);
    emit({ t: "text", pos: tgt.pos, msg: `Drinks the lightning +${got}`, color: "#8fd8ff" });
    log(g, `The lightning runs into the ${tgt.name} and mends it (+${got}).`);
    return 0;
  }
  let mult = tgt.resist[type] ?? 1;
  if (tgt.status.raging && type !== "psychic") mult *= RAGE.resist; // (Sutha in her rage: half of everything but what is done to her mind)
  if (hasTag(tgt, "phylactery") && lichOf(g, tgt)) mult *= LICH.ward; // while he stands, his phylactery shrugs off half
  mult *= kitOf(tgt).form?.resist?.[type] ?? 1; // (a shape's own hide: Muddle the bear)
  let dealt = Math.max(0, Math.floor(amount * mult));
  if (amount > 0 && mult > 0 && dealt === 0) dealt = 1;
  const headsWere = headsOf(tgt);
  tgt.hp -= dealt;
  emit({ t: "hit", id: tgt.id, pos: tgt.pos, amount: dealt, type, crit: !!opts.crit, resisted: mult < 1, vuln: mult > 1 });
  if (tgt.templ !== "echo" && !tgt.isObject) {
    const who = opts.via ?? (src ? (src.ambush || src.hidden ? "Something" : src.name) : opts.label ? opts.label : "Something");
    log(g, `${who} hits ${tgt.name} for ${dealt} ${type}${opts.crit ? " (critical!)" : ""}${mult < 1 ? " (resisted)" : mult > 1 ? " (vulnerable)" : ""}.`);
  } else if (tgt.templ === "echo" && src && src.side !== tgt.side) {
    // (the small fry go for the echo now: the party should see it soaking up the blows)
    log(g, `${src.ambush || src.hidden ? "Something" : src.name} hits the echo for ${dealt} (${Math.max(0, tgt.hp)} left).`);
  }
  // stats
  if (src && isHero(src) && tgt.side === "enemy" && !opts.noStats) {
    const hs = g.ledger.heroStats[src.templ] ?? (g.ledger.heroStats[src.templ] = emptyStats());
    hs.damage += dealt;
    g.ledger.dmgByType[type] = (g.ledger.dmgByType[type] ?? 0) + dealt;
  }
  if (isHero(tgt)) {
    const hs = g.ledger.heroStats[tgt.templ] ?? (g.ledger.heroStats[tgt.templ] = emptyStats());
    hs.damageTaken += dealt;
  }
  if (dealt > 0 && tgt.status.asleep && tgt.hp > 0) { // (the Torpor Ray: pain wakes them)
    delete tgt.status.asleep;
    emit({ t: "text", pos: tgt.pos, msg: "Jolted awake", color: "#cfe8ff" });
    if (g.phase === "players" && tgt.done) { resetTurn(tgt); }
  }
  // Hydra's Blood (a relic): cold stops it mending its wearer when their next turn begins.
  if (type === "cold" && dealt > 0 && tgt.mods?.regen && tgt.hp > 0) tgt.status.frostbitten = 2;
  // The hydra: a head for every part of its health, and cold on the stumps stops them growing back this round.
  if (headsWere && tgt.hp > 0 && dealt > 0) {
    const now = headsOf(tgt);
    if (now < headsWere) {
      emit({ t: "text", pos: tgt.pos, msg: now === 1 ? "One head left!" : `A head falls! ${now} left`, color: "#ffb070" });
      log(g, `A head comes off the ${tgt.name}: ${now} of ${headCount(tgt.templ)} left, so ${now} bite${now === 1 ? "" : "s"} a turn.`);
      tgt.actions = Math.min(tgt.actions, now);
    }
    if (type === "cold") {
      if (!tgt.status.frostbitten) {
        emit({ t: "text", pos: tgt.pos, msg: "Stumps freeze", color: "#9bdcff" });
        log(g, `Cold bites the ${tgt.name}'s wounds: nothing grows back when its turn begins.`);
      }
      tgt.status.frostbitten = 2; // (it lasts until the next time it would have grown something back: see regrowHeads)
    }
  }
  // Brute bleeds maggots.
  if (tgt.templ === "brute" && dealt >= 15 && (tgt.spawned ?? 0) < 4 && tgt.hp > 0) {
    tgt.spawned = (tgt.spawned ?? 0) + 1;
    const spot = freeAdjacent(g, tgt.pos, 1)[0];
    if (spot) {
      const m = spawnUnit(g, "maggotling", spot, true);
      if (m) {
        log(g, "Maggots spill from the brute's wounds!");
        emit({ t: "text", pos: tgt.pos, msg: "Tunnelers pour out!", color: "#9be04a" });
      }
    }
  }
  // Egg sac burst on death handled in death.
  if (tgt.hp <= 0) kill(g, src, tgt);
  if (dealt > 0 && tgt.status.lifebloom) bloom(g, tgt); // (Borc's flower: it bursts if this left them standing, badly hurt)
  return dealt;
}

function kill(g: Game, src: Unit | null, u: Unit) {
  if (u.templ === "echo") {
    g.units = g.units.filter((x) => x !== u);
    emit({ t: "death", id: u.id, pos: u.pos, templ: u.templ });
    log(g, "The echo shatters.");
    return;
  }
  if (u.hired !== undefined) { dismissDragon(g, u, "hurt"); return; }
  if (isSpirit(u)) { dismissSpirit(g, u, sunk ? "quiet" : "killed"); return; } // gone: it is never down, and nothing revives it
  if (isHero(u)) {
    // Demigod resurrection.
    if (hasTag(u, "godgift") && g.delve && !g.delve.resurrectUsed) {
      g.delve.resurrectUsed = true;
      u.hp = Math.floor(u.maxHp / 2);
      u.down = false;
      log(g, `The god-child within ${u.name} blazes. He rises again!`);
      emit({ t: "revive", id: u.id, pos: u.pos, big: true });
      emit({ t: "shake", amount: 10 });
      for (const e of enemies(g)) {
        if (dist(e.pos, u.pos) <= 2 && !e.isObject) shoveAway(g, u, e, 3, false);
      }
      return;
    }
    // Relentless (Sutha): once a delve, the blow that should have dropped her leaves her on her feet.
    if (hasTag(u, "relentless") && g.delve && !(g.delve.spent ?? []).includes("relentless")) {
      g.delve.spent = [...(g.delve.spent ?? []), "relentless"];
      u.hp = 1;
      u.down = false;
      log(g, `${u.name} will not go down: still standing, at 1 health. (Relentless, once a delve.)`);
      emit({ t: "text", pos: u.pos, msg: "Relentless!", color: "#ff8a5a" });
      emit({ t: "shake", amount: 4 });
      return;
    }
    // A relic that will not let its wearer lie (the lich's shard): once between camps.
    if (u.mods?.rise && g.delve && !(g.delve.spent ?? []).includes("rise")) {
      g.delve.spent = [...(g.delve.spent ?? []), "rise"];
      u.hp = Math.max(1, Math.ceil(u.maxHp * GROWTH_RULES.riseHp));
      u.down = false;
      log(g, `The shard ${u.name} carries flares cold. ${u.name} gets back up!`);
      emit({ t: "revive", id: u.id, pos: u.pos });
      emit({ t: "text", pos: u.pos, msg: "The shard flares!", color: "#b8a0ff" });
      return;
    }
    u.hp = 0;
    u.down = true;
    u.downAt = g.round;
    if (u.form || u.mounted) dropForm(g, u); // a fallen shapeshifter is themselves again, and on the ground
    dismissSpirits(g, u); // the spirits answer to him alone
    u.hidden = false;
    const craving = u.status.withdrawal; // (falling down does not cure it)
    const thief = u.status.thief; // (nor does it make the dragon forget whose hand was in his gold)
    u.status = {};
    delete u.bloomBy;
    if (craving) u.status.withdrawal = craving;
    if (thief) u.status.thief = thief;
    u.hots = undefined; // a heal over time ends when its hero drops: it cannot stand anyone back up
    u.actions = u.bonus = u.free = u.moveLeft = 0;
    const hs = g.ledger.heroStats[u.templ] ?? (g.ledger.heroStats[u.templ] = emptyStats());
    hs.downs++;
    log(g, `${u.name} falls!`);
    emit({ t: "down", id: u.id, pos: u.pos });
    for (const e of g.units.filter((x) => x.templ === "echo" && x.owner === u.id)) g.units = g.units.filter((x) => x !== e);
    loosen(g); // (a bear that has fallen holds nothing)
    return;
  }
  // A lich whose phylactery still stands does not die: he collapses, and reforms beside it later.
  if (u.templ === "lich") {
    const ph = phylacteryOf(g, u);
    if (ph) { collapseLich(g, u, ph); return; }
  }
  // A fanatic of the Brotherhood of the Scale will not fall the first time: it stands on until its next turn is done.
  if (hasTag(u, "fanatic") && !u.stood && !sunk) {
    u.stood = true;
    u.hp = 1;
    u.status.lastStand = 9;
    emit({ t: "text", pos: u.pos, msg: "Will not fall!", color: "#8fd8ff" });
    log(g, `The ${u.name} will not fall. It stands on at 1 health until its next turn is done.`);
    return;
  }
  // Enemy death.
  g.units = g.units.filter((x) => x !== u);
  emit({ t: "death", id: u.id, pos: u.pos, templ: u.templ, big: hasTag(u, "boss") });
  // Stuck In (Sutha): once in each of her own turns while she rages, dropping something gives her her movement back
  // and one more attack, to spend as she likes. (The DM's ask was a move and a cut made for her; the player makes them.)
  if (src && src !== u && isHero(src) && hasTag(src, "stuckin") && src.status.raging && !src.stuckIn && g.phase === "players" && !src.done && alive(src) && !u.isObject) {
    src.stuckIn = true;
    src.moveLeft = Math.max(src.moveLeft, turnSpeed(src));
    src.actions += 1;
    emit({ t: "text", pos: src.pos, msg: "Stuck in!", color: "#ff5a3a" });
    emit({ t: "sfx", name: "stuckIn", pos: src.pos, id: src.id }); // heard only with a recording (sounds/README.txt)
    log(g, `${src.name} is stuck in: her movement back and one more attack. (Once a turn while she rages.)`);
  }
  if (hasTag(u, "heatbringer") && !g.units.some((x) => x !== u && alive(x) && hasTag(x, "heatbringer")) && coolMagma(g, () => true)) log(g, "The magma dulls and sets: the rock is cooling.");
  // Carried treasure: what the DM placed (and any boss) has coin on it, by its challenge rating. What the hive hatches,
  // bleeds or summons in the middle of a fight carries nothing, so gold cannot be farmed from the brood.
  const cr = TEMPLATES[u.templ].cr;
  const purse = u.purse && cr !== undefined ? rollGold(g, "carried", cr) : 0;
  if (purse) {
    gainGold(g, purse);
    emit({ t: "loot", pos: u.pos, kind: "gold", amount: purse, quiet: true });
  }
  const label = `${u.name} dies.${purse ? ` It was carrying ${purse.toLocaleString("en-US")} gold.` : ""}`;
  if (!hasTag(u, "device") && !hasTag(u, "phylactery") && !sunk) log(g, label); // a conduit or a phylactery gets its own line below
  if (src && isHero(src)) {
    const hs = g.ledger.heroStats[src.templ] ?? (g.ledger.heroStats[src.templ] = emptyStats());
    hs.kills++;
  }
  g.ledger.killsByTempl[u.templ] = (g.ledger.killsByTempl[u.templ] ?? 0) + 1;
  // A summoned boss (the Vir Auditor) guards no hoard, so what it leaves it leaves where it falls: its own relic, once a map.
  if (SUMMONED.includes(u.templ)) {
    const m = expeditionMap(g);
    const rel = m && growthOn(m) ? RELICS.find((x) => x.tier === "boss" && x.boss === u.templ && !(m.relics ?? []).some((y) => y.id === x.id)) : undefined;
    if (m && rel) {
      m.relics = [...(m.relics ?? []), { id: rel.id, from: u.name }];
      const line = `What is left of the ${u.name} holds a relic: ${rel.name}. ${rel.text}`;
      g.ledger.lines.push(line);
      log(g, line);
    }
  }
  const r = g.room!;
  if (hasTag(u, "phylactery")) { breakPhylactery(g, src, u); return; }
  if (u.templ === "eggsac") {
    log(g, "The egg sac ruptures!");
    spillSac(g, u);
    return;
  }
  if (hasTag(u, "device")) {
    // one of the Heart's conduits: whatever it did on a time surge is over
    emit({ t: "burst", pos: u.pos, color: "#ffcf7a", radius: 1 });
    emit({ t: "text", pos: u.pos, msg: "Shattered!", color: "#ffcf7a" });
    const left = conduits(g).length;
    log(g, `The ${u.name} shatters.${left ? ` ${left} conduit${left > 1 ? "s" : ""} still feed${left > 1 ? "" : "s"} the device.` : ""}`);
    if (!left) silenceDevice(g);
    return;
  }
  if (!sunk) {
    // A xorn the DM placed is full of what it ate: one gem, where it fell.
    if (hasTag(u, "gemgut") && u.purse && !r.items.some((i) => samePos(i.pos, u.pos)) && tileAt(g, u.pos)?.t !== "dune") {
      r.items.push({ id: newId(g, "it"), pos: { ...u.pos }, kind: "gem", gem: pick(g, GEM_TYPES) });
      log(g, `A gemstone rolls out of what is left of the ${u.name}.`);
    }
    // Some things go off when they die (a dust mephit, a magmin): whoever of the party is beside them takes it.
    const db = TEMPLATES[u.templ].deathBurst;
    if (db) {
      emit({ t: "burst", pos: u.pos, color: db.type === "fire" ? "#ff7a3a" : "#c9b38a", radius: db.radius, boom: db.type === "fire" });
      log(g, `The ${u.name} ${db.what}.`);
      const roll = db.dmg ? rollDice(g, db.dmg) : 0;
      for (const v of g.units.filter((x) => x.side === "hero" && x.templ !== "echo" && alive(x) && dist(x.pos, u.pos) <= db.radius)) {
        const saved = saveRoll(g, v, db.dc);
        if (roll) damage(g, null, v, saved ? Math.floor(roll / 2) : roll, db.type ?? "fire", { label: `The ${u.name}'s last burst` });
        if (db.blind && alive(v)) {
          if (saved) emit({ t: "text", pos: v.pos, msg: "Shields their eyes", color: "#ccc" });
          else { v.status.blinded = 2; emit({ t: "text", pos: v.pos, msg: "Blinded", color: "#c9b38a" }); log(g, `${v.name} is blinded by the grit through their next turn (4 worse to hit).`); }
        }
      }
    }
  }
  if (hasTag(u, "vir") || hasTag(u, "demon")) {
    // Vapor + remains.
    r.fx.push({ id: newId(g, "fx"), kind: "vapor", pos: { ...u.pos }, turns: 2 });
    const chance = hasTag(u, "boss") ? 1 : hasTag(u, "elite") || hasTag(u, "brute") ? 0.75 : u.templ === "maggotling" ? 0.2 : 0.45;
    if (rand(g) < chance) {
      const amount = hasTag(u, "boss") ? 4 : hasTag(u, "elite") || hasTag(u, "brute") ? 2 : 1;
      if (!r.items.some((i) => samePos(i.pos, u.pos) && i.kind === "remains")) {
        r.items.push({ id: newId(g, "it"), pos: { ...u.pos }, kind: "remains", amount, ttl: 3 });
      }
    }
  }
}

/** What comes out of an egg sac when it bursts, whoever burst it. */
function spillSac(g: Game, u: Unit) {
  let n = 0;
  for (const spot of freeAdjacent(g, u.pos, 2)) {
    if (n >= 2) break;
    if (spawnUnit(g, "maggotling", spot, true)) n++;
  }
  g.room!.fx.push({ id: newId(g, "fx"), kind: "vapor", pos: { ...u.pos }, turns: 2 });
  emit({ t: "burst", pos: u.pos, color: "#9be04a", radius: 1 });
}

// ================================================================ the device at the Heart
// The Vir hold a portal to Mechanus open and beam accelerated time out of it. In the last room of the Heart that is a
// fight in its own right: three conduits stand in the room, and every few rounds the device pulses. Each conduit
// still standing adds its own piece to that surge, so the party chooses between killing Vir and breaking the machine.
// With all three down the Matriarch is cut off. Nothing here is a DM decision: the device runs by itself.
export const DEVICE = {
  every: 3, // a surge at the start of the hive phase of rounds 3, 6, 9...
  kinds: ["conduitHaste", "conduitBrood", "conduitMend"],
  mendBoss: 40, mendOther: 10, // Mending Conduit
  broodSpawn: 2, broodBudget: 4, // Hatching Conduit
};
export const conduits = (g: Game) => g.units.filter((u) => u.side === "enemy" && u.hp > 0 && hasTag(u, "device"));

/** Rounds until the next time surge (0 = when the hive moves this round). Null when there is no device, or it is silent. */
export function surgeIn(g: Game): number | null {
  const d = g.room?.device;
  if (!d || d.silent || g.round < 1 || !conduits(g).length) return null;
  const r = g.round % d.every;
  if (r === 0 && d.last !== g.round) return 0;
  return d.every - r;
}

/** Stand the three conduits in the Heart's last room: well away from where the party comes in, and from each other. */
function placeDevice(g: Game) {
  const r = g.room!;
  const open: Pos[] = [];
  for (let y = 1; y < r.h - 1; y++)
    for (let x = 1; x < r.w - 1; x++) {
      const p = { x, y };
      if (tileAt(g, p)?.t !== "sand") continue;
      if (r.start.some((s) => dist(s, p) < 7) || r.mouths.some((m) => dist(m, p) < 2)) continue;
      if (unitAt(g, p, true) || r.items.some((i) => samePos(i.pos, p)) || r.traps.some((t) => samePos(t.pos, p))) continue;
      // a conduit blocks its tile, so it only stands where there is floor all round it: never corking a passage
      let clear = true;
      for (let dy = -1; dy <= 1 && clear; dy++)
        for (let dx = -1; dx <= 1 && clear; dx++) {
          const t = tileAt(g, { x: x + dx, y: y + dy })?.t;
          if (!t || t === "wall" || t === "climb" || t === "pit") clear = false;
        }
      if (clear) open.push(p);
    }
  const placed: Pos[] = [];
  for (const templ of DEVICE.kinds) {
    if (!open.length) break;
    const gap = (p: Pos) => Math.min(99, ...placed.map((q) => dist(p, q)));
    // any tile at least 6 from the conduits already standing; in a cramped room, the tile furthest from them
    const roomy = open.filter((p) => gap(p) >= 6);
    const pos = roomy.length ? roomy[Math.floor(rand(g) * roomy.length)] : open.reduce((a, b) => (gap(b) > gap(a) ? b : a));
    g.units.push(createUnit(g, templ, pos));
    placed.push(pos);
    open.splice(open.indexOf(pos), 1);
  }
  if (!placed.length) return;
  r.device = { every: DEVICE.every };
  log(g, `The device at the Heart is running: ${placed.length} brass conduits feed it stolen time. Every ${DEVICE.every} rounds it will surge. Smash the conduits to weaken it.`);
}

/** The device pulses as the hive begins to move: every conduit still standing adds its own effect. */
function timeSurge(g: Game) {
  const live = conduits(g);
  const d = g.room!.device!;
  d.last = g.round;
  const has = (templ: string) => live.find((c) => c.templ === templ);
  emit({ t: "surge", from: live.map((c) => ({ ...c.pos })) });
  log(g, "The device pulses. Stolen time floods the room!");
  if (has("conduitMend")) {
    for (const e of enemies(g)) {
      if (e.isObject || e.burrowed || e.hp >= e.maxHp) continue;
      heal(g, null, e, hasTag(e, "boss") ? DEVICE.mendBoss : DEVICE.mendOther);
    }
  }
  const brood = has("conduitBrood");
  if (brood) {
    for (const sac of enemies(g).filter((e) => e.templ === "eggsac")) {
      g.units = g.units.filter((x) => x !== sac);
      emit({ t: "death", id: sac.id, pos: sac.pos, templ: sac.templ });
      spillSac(g, sac);
    }
    let n = 0;
    for (const spot of freeAdjacent(g, brood.pos, 2)) {
      if (n >= DEVICE.broodSpawn || broodOut(g) >= BROOD_CAP) break;
      if (spawnUnit(g, "maggotling", spot, true)) n++;
    }
    g.budget += DEVICE.broodBudget;
    log(g, `Eggs hatch in an instant and ${n ? n + " maggotling" + (n > 1 ? "s crawl" : " crawls") + " out of time" : "the brood stirs"} (+${DEVICE.broodBudget} budget).`);
  }
  if (has("conduitHaste")) {
    for (const e of enemies(g)) {
      if (e.isObject || hasTag(e, "boss")) continue;
      e.status.haste = Math.max(e.status.haste ?? 0, 1); // this hive phase only: it ticks away when the round ends
    }
    log(g, "The lesser Vir blur with speed: one more attack and 4 more movement this round.");
  }
}

/** The last conduit is down: no more surges, and the boss loses what the stolen time was giving it. */
function silenceDevice(g: Game) {
  const d = g.room?.device;
  if (!d || d.silent) return;
  d.silent = true;
  emit({ t: "banner", text: "THE DEVICE FALLS SILENT" });
  emit({ t: "shake", amount: 8 });
  for (const e of enemies(g)) {
    if (!hasTag(e, "boss")) continue;
    e.status.slowed = 99;
    e.status.corroded = 99;
    emit({ t: "text", pos: e.pos, msg: "Cut off!", color: "#ffcf7a" });
  }
  log(g, "The device falls silent. Cut off from the stolen time, the Matriarch falters: she is slowed and her hide softens (-2 defense) for the rest of the fight.");
}

/**
 * A downed hero can be healed back up in the round they fell or the round after. Later than that they are
 * fallen, and only a revive (Zidrani's Last Page, Knife Handle's own gift, the DM, the end of the room) raises them.
 */
export function canHealUp(g: Game, u: Unit): boolean {
  return !u.down || u.downAt === undefined || g.round - u.downAt <= 1;
}

/**
 * Anyone may stop on the tile a fallen hero lies on (a monster standing over them, a friend come to help). So one who
 * gets back up with somebody on their tile rises on the nearest open tile beside it: no two ever stand on one.
 * The same goes for a burrower surfacing under somebody who walked onto its tile without knowing.
 * (Found by scripts/fuzz.ts, 2026-11-30: a healed hero and the friend standing over them shared a tile.)
 */
function standClear(g: Game, u: Unit) {
  if (!g.units.some((o) => o !== u && !o.down && samePos(o.pos, u.pos))) return;
  const was = { ...u.pos };
  let best: Pos | null = null, bd = Infinity;
  for (let r = 1; r <= 4 && !best; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const q = { x: was.x + dx, y: was.y + dy };
      const t = tileAt(g, q);
      if (!t || t.t === "wall" || t.t === "climb") continue;
      if (isGap(t.t) && !(t.t === "dune" ? hasTag(u, "sandswim") || isFlyer(u) : isFlyer(u))) continue;
      if (g.units.some((o) => o !== u && samePos(o.pos, q))) continue;
      const d = Math.hypot(dx, dy);
      if (d < bd) { bd = d; best = q; }
    }
  }
  if (!best) return;
  u.pos = best;
  emit({ t: "move", id: u.id, path: [was, { ...best }], slide: true });
}

export function heal(g: Game, src: Unit | null, tgt: Unit, amount: number, opts: { revive?: boolean } = {}): number {
  if (tgt.hp <= 0 && !tgt.down) return 0;
  if (tgt.templ === "echo") return 0; // a phantom has nothing to mend: whatever it has lost stays lost (the DM's rule, 2026-12-22)
  const wasDown = !!tgt.down;
  if (wasDown && !opts.revive && !canHealUp(g, tgt)) {
    emit({ t: "text", pos: tgt.pos, msg: "Too late to heal", color: "#c9917f" });
    return 0;
  }
  const before = tgt.hp;
  if (wasDown) {
    tgt.down = false;
    tgt.downAt = undefined;
    tgt.hp = 0;
    standClear(g, tgt);
    emit({ t: "revive", id: tgt.id, pos: tgt.pos });
    log(g, `${tgt.name} is back on their feet!`);
    tgt.actions = 0; tgt.bonus = 0; tgt.moveLeft = 0; tgt.done = false;
    resetTurn(tgt);
  }
  tgt.hp = Math.min(tgt.maxHp, tgt.hp + amount);
  const got = tgt.hp - before;
  emit({ t: "heal", id: tgt.id, pos: tgt.pos, amount: got });
  if (src && isHero(src)) {
    const hs = g.ledger.heroStats[src.templ] ?? (g.ledger.heroStats[src.templ] = emptyStats());
    hs.heals += got;
  }
  return got;
}

export function freeAdjacent(g: Game, p: Pos, radius = 1, forEnemy = true): Pos[] {
  const out: Pos[] = [];
  for (let r = 1; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const q = { x: p.x + dx, y: p.y + dy };
        const t = tileAt(g, q);
        if (!t || t.t === "wall" || t.t === "climb" || isGap(t.t)) continue;
        if (unitAt(g, q, true) || bodyAt(g, q) || echoAt(g, q)) continue;
        out.push(q);
      }
  }
  // shuffle a little
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand(g) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** An echo standing on this tile, if any. Nothing may stop or appear on an echo's tile, so it can always be clicked. */
export function echoAt(g: Game, p: Pos) {
  return g.units.find((u) => u.templ === "echo" && samePos(u.pos, p));
}

export function spawnUnit(g: Game, templ: string, pos: Pos, fresh = true): Unit | null {
  if (unitAt(g, pos, true) || (templ !== "echo" && echoAt(g, pos))) return null;
  const t = tileAt(g, pos);
  const tags = TEMPLATES[templ]?.tags ?? [];
  if (!t || t.t === "wall" || t.t === "climb" || (t.t === "pit" && !tags.includes("flying")) || (t.t === "dune" && !tags.includes("flying") && !tags.includes("sandswim"))) return null;
  const u = createUnit(g, templ, pos);
  u.moveLeft = 0; u.actions = 0; u.bonus = 0; u.free = 0;
  g.units.push(u);
  emit({ t: "spawn", id: u.id, pos: u.pos, templ });
  return u;
}

// ================================================================ combat core
export function hitBonus(g: Game, u: Unit, target: Unit): number {
  let b = 0;
  if (onHighGround(g, u)) b += HIGH_GROUND.atk;
  if (u.status.blessed) b += 3;
  if (u.status.rallied) b += 2;
  if (u.status.frenzied) b += HIVE_RULES.frenzyAtk; // (a hive boon spent on this fight)
  if (u.alpha) b += HIVE_RULES.alphaAtk;
  if (target.status.bounty && hasTag(u, "pirate")) b += ABILITIES.priceOnHead.param.atk; // (the Commodore has named them)
  if (target.status.thief && (hasTag(u, "greedy") || hasTag(u, "scale"))) b += GREED.atk; // (a hand in the dragon's gold)
  if (hasTag(u, "packtactics") && g.units.some((o) => o !== u && o.side === u.side && alive(o) && !o.isObject && o.templ !== "echo" && dist(o.pos, target.pos) <= 1)) b += 2;
  // Sutha fighting heedless: her own blows are surer, and so is every blow at her (the ability's numbers)
  if (u.status.heedless) b += ABILITIES.heedless.param.atk;
  if (target.status.heedless && target.side !== u.side) b += ABILITIES.heedless.param.open;
  if (u.status.frightened) b -= 4;
  if (u.status.blinded) b -= 4; // (grit in the eyes: a dust mephit's last breath)
  if (u.status.withdrawal) b -= JELLY.toHit; // (royal jelly withdrawal: "considered poisoned")
  if (u.taunt && u.status.challenged && target.id !== u.taunt) b -= 4;
  return b;
}

export function saveRoll(g: Game, t: Unit, dc: number): boolean {
  // (moonlit: Borc's Silver Beam has it, and its saves are worse until the round ends)
  const bonus = t.save + (t.status.blessed ? 3 : 0) - (t.status.moonlit ? ABILITIES.silverBeam.param.moon.save : 0);
  return d20(g) + bonus >= dc;
}

/** It has gone into a pit (it stands on the pit's tile): the fall, and if it lives it climbs out flat on its back. */
function pitFall(g: Game, src: Unit | null, tgt: Unit) {
  emit({ t: "text", pos: tgt.pos, msg: "Falls!", color: "#cfc" });
  emit({ t: "sfx", name: "fall", pos: tgt.pos });
  damage(g, src, tgt, rollDice(g, "6d6"), "bludgeoning", { label: "fall" });
  if (tgt.hp > 0) {
    const spot = freeAdjacent(g, tgt.pos, 3)[0];
    if (spot) { emit({ t: "move", id: tgt.id, path: [{ ...tgt.pos }, { ...spot }], slide: true }); tgt.pos = spot; }
    tgt.status.prone = 1; tgt.moveLeft = 0;
  }
}

/** `dir`: thrown this way (a wave rolling across the room) instead of straight away from whoever did it. */
function shoveAway(g: Game, from: Unit, tgt: Unit, tiles: number, hurt = true, dir?: Pos, heavyMax = 2) {
  const sx = dir ? dir.x : Math.sign(tgt.pos.x - from.pos.x);
  const sy = dir ? dir.y : Math.sign(tgt.pos.y - from.pos.y);
  if (!sx && !sy) return;
  let moved = 0;
  let cur = { ...tgt.pos };
  let blockedBy: "wall" | "unit" | "pit" | "sand" | null = null;
  let hitUnit: Unit | undefined;
  let solidAt = { ...tgt.pos }; // the last tile it stood on before any open sand
  const maxTiles = hasTag(tgt, "brute") || hasTag(tgt, "boss") || hasTag(tgt, "heavy") ? Math.min(heavyMax, tiles) : tiles; // (a bear throws the heavy 1 tile)
  for (let i = 0; i < maxTiles; i++) {
    const nx = { x: cur.x + sx, y: cur.y + sy };
    const t = tileAt(g, nx);
    if (!t || t.t === "wall" || t.t === "climb") { blockedBy = "wall"; break; }
    const o = unitAt(g, nx, true) ?? echoAt(g, nx); // (nothing stops on an echo's tile)
    if (o && o !== tgt) { blockedBy = "unit"; hitUnit = o; break; }
    if (t.t === "dune" && !sandSafe(tgt)) { cur = nx; moved++; blockedBy = "sand"; break; }
    cur = nx;
    solidAt = { ...nx };
    moved++;
    if (t.t === "pit" && !isFlyer(tgt)) { blockedBy = "pit"; break; }
  }
  const from0 = { ...tgt.pos };
  if (moved > 0) {
    tgt.pos = cur;
    emit({ t: "move", id: tgt.id, path: [from0, { ...cur }], slide: true });
  }
  if (blockedBy === "sand") { overboard(g, from, tgt, solidAt); return; }
  if (blockedBy === "pit") pitFall(g, from, tgt);
  else if (blockedBy && hurt) {
    emit({ t: "shake", amount: 5 });
    damage(g, from, tgt, rollDice(g, "3d8"), "bludgeoning", { label: "slam" });
    if (hitUnit && hitUnit.hp > 0) damage(g, from, hitUnit, rollDice(g, "2d8"), "bludgeoning", { label: "slam" });
  }
  if (tgt.hp > 0 && !tgt.down) {
    const tl = tileAt(g, tgt.pos);
    if (tl) enterTile(g, tgt);
  }
}

// ---- conjured spirits (Muddle's Conjure Animals and Conjure Elemental). Since 2026-12-29 they are creatures: units on
// the party's side that nobody plays. They walk and strike by themselves (spiritAct), the hive can attack and kill
// them, and `owner` says whose they are. They are never heroes (isSpirit), so a fallen party is not kept in the fight
// by one, and they give the party no sight of the room.
export const spiritsOf = (g: Game, u: Unit) => g.units.filter((s) => isSpirit(s) && s.owner === u.id && alive(s));
export const packsOf = (g: Game, u: Unit) => spiritsOf(g, u).filter((s) => s.templ === "spiritpack");
export const packOf = (g: Game, u: Unit): Unit | undefined => packsOf(g, u)[0];
export const elementalOf = (g: Game, u: Unit) => spiritsOf(g, u).find((s) => s.templ === "earthspirit");
/** The one thing a spirit does: its bite, or its fist. */
const strikeOf = (s: Unit) => ABILITIES[kitOf(s).abilities[0]];
/**
 * What a spirit may go for: a living enemy the party can see, above ground, that has shown itself, and not an egg sac
 * or a machine (popping a sac lets two maggotlings out). It is the test a player's page uses to show an enemy at all
 * (makeView), so a spirit never walks toward something the party does not know is there.
 */
function spiritPrey(g: Game, e: Unit, seen: Set<number>): boolean {
  return e.side === "enemy" && alive(e) && !e.isObject && !e.burrowed && !e.ambush && !e.hidden && seen.has(e.pos.y * g.room!.w + e.pos.x);
}

/** A spirit leaves the board. It is never "down", and nothing brings it back. */
function dismissSpirit(g: Game, s: Unit, why: "killed" | "time" | "replaced" | "quiet") {
  if (!g.units.includes(s)) return;
  g.units = g.units.filter((x) => x !== s);
  s.hp = 0;
  emit({ t: "death", id: s.id, pos: s.pos, templ: s.templ, silent: why !== "killed" });
  if (why === "quiet") return;
  const whose = (s.owner ? unitById(g, s.owner)?.name : undefined) ?? "";
  const its = `${whose ? whose + "'s" : "The"} ${s.name.toLowerCase()}`;
  emit({ t: "text", pos: s.pos, msg: why === "killed" ? "Fades" : why === "time" ? "Sinks back" : "Slips away", color: "#9ff0dc" });
  log(g, why === "killed" ? `${its} is torn apart and fades.` : why === "time" ? `${its} has had its time and sinks back into the floor.` : `${its} that has been out longest slips away to make room.`);
}
/** A hero has gone down, or the room is over: the spirits that answer to them (or all of them) go. */
function dismissSpirits(g: Game, owner?: Unit) {
  const mine = g.units.filter((s) => isSpirit(s) && (!owner || s.owner === owner.id));
  for (const s of mine) dismissSpirit(g, s, "quiet");
  if (owner && mine.length) log(g, `${owner.name}'s spirits fade.`);
}

/**
 * Slowed by a druid's spell it saved against: 2 tiles less on its next turn. `mid`: the hive is in the middle of its
 * turn (a guarding pack answering a blow), so the 2 tiles come off the rest of this one. Nothing on top of a slow it
 * already has, and the count runs out as the round ends, so the 2 tiles come off once and not twice.
 */
function hobble(g: Game, e: Unit, mid = false) {
  if (!alive(e) || !g.units.includes(e) || e.isObject || e.status.slowed) return;
  e.status.slowed = 1;
  if (mid) e.moveLeft = Math.max(0, e.moveLeft - 2);
  emit({ t: "text", pos: e.pos, msg: "Slowed", color: "#7fd0ff" });
}

/** The nearest tile to `p` (itself first) that a thing with these tags can stand on, with nobody on it. No dice, so a refused call changes nothing. */
function nearestFree(g: Game, p: Pos, tags: string[], radius = 3): Pos | undefined {
  let best: Pos | undefined, bd = Infinity;
  for (let y = p.y - radius; y <= p.y + radius; y++)
    for (let x = p.x - radius; x <= p.x + radius; x++) {
      const q = { x, y };
      if (!canStandOn(tags, tileAt(g, q)?.t) || unitAt(g, q, true) || bodyAt(g, q) || echoAt(g, q)) continue;
      if (!samePos(p, q) && !los(g, p, q)) continue; // (not round a corner from where it was called)
      const d = dist(p, q) * 100 + Math.hypot(x - p.x, y - p.y);
      if (d < bd) { bd = d; best = q; }
    }
  return best;
}

/**
 * What a spirit goes for now. A pack that Thorn Whip set on something goes for that while it lives and can be got at.
 * A guarding pack goes only for enemies within a few tiles of the hero it guards (param.near on Guard). Otherwise the
 * nearest enemy by the way it would walk; one that is asleep counts 2 tiles farther. `far` is everywhere it can walk.
 */
function spiritTarget(g: Game, s: Unit, far: Map<number, PathNode>): Unit | undefined {
  const r = g.room!, seen = visibleSet(g), reach = strikeOf(s).range;
  const prey = s.prey ? unitById(g, s.prey) : undefined;
  if (s.prey && !(prey && alive(prey))) delete s.prey; // dead or gone: back to its own business
  else if (prey && spiritPrey(g, prey, seen)) return prey;
  const ward = s.ward ? unitById(g, s.ward) : undefined;
  const near: number = ABILITIES.sendPack.param.near;
  const walk = (e: Unit) => {
    let best = dist(s.pos, e.pos) <= reach ? 0 : Infinity;
    for (const [i, n] of far) {
      if (n.cost >= best) continue;
      const q = { x: i % r.w, y: Math.floor(i / r.w) };
      if (dist(q, e.pos) <= reach && (samePos(q, s.pos) || canEndAt(g, s, q))) best = n.cost;
    }
    return (best === Infinity ? 500 + dist(e.pos, s.pos) : best) + (e.status.asleep ? 2 : 0);
  };
  return enemies(g).filter((e) => spiritPrey(g, e, seen) && (!(ward && alive(ward)) || dist(e.pos, ward.pos) <= near))
    .map((e) => ({ e, d: walk(e) })).sort((x, y) => x.d - y.d)[0]?.e; // (ties: the order they stand in the room's list)
}

/** As far as its movement goes toward a tile within `reach` of `to`, by the way a hero would walk there. */
function spiritWalk(g: Game, s: Unit, to: Pos, reach: number, far: Map<number, PathNode>) {
  if (s.moveLeft <= 0 || s.status.restrained || s.status.rooted) return;
  const r = g.room!;
  const at = (i: number) => ({ x: i % r.w, y: Math.floor(i / r.w) });
  let goal = -1, best = Infinity;
  for (const [i, n] of far) {
    if (n.cost >= best) continue;
    const q = at(i);
    if (dist(q, to) <= reach && (samePos(q, s.pos) || canEndAt(g, s, q))) { goal = i; best = n.cost; }
  }
  let stop: Pos | undefined;
  if (goal >= 0) {
    // as far along that way as this turn's movement reaches, to a tile it can stop on
    for (const st of pathSteps(far, goal, r.w)) {
      if (st.cost > s.moveLeft) break;
      const q = { x: st.x, y: st.y };
      if (!samePos(q, s.pos) && canEndAt(g, s, q)) stop = q;
    }
  } else {
    // no whole way there (quicksand ends a walk, something fills a doorway): as near as this turn's movement gets it
    const here = (q: Pos) => dist(q, to) * 100 + Math.hypot(q.x - to.x, q.y - to.y);
    let bd = here(s.pos);
    for (const [i] of reachable(g, s)) {
      const q = at(i);
      if (samePos(q, s.pos) || !canEndAt(g, s, q) || here(q) >= bd) continue;
      bd = here(q); stop = q;
    }
  }
  if (stop) doMove(g, s, stop);
}

/**
 * A spirit strikes: `first`, and for a pack up to `more` other enemies beside it, the nearest first. No roll to hit. A
 * save halves it and slows; the earth spirit's fist also holds whoever fails until the round ends. `alone`: only the
 * one, in the middle of the hive's turn (a guarding pack answering a blow). The damage is counted as its owner's.
 */
function spiritStrike(g: Game, s: Unit, first: Unit, alone = false) {
  const def = strikeOf(s), p = def.param;
  const owner = s.owner ? unitById(g, s.owner) ?? null : null;
  const seen = visibleSet(g);
  const gap = (e: Unit) => Math.hypot(e.pos.x - s.pos.x, e.pos.y - s.pos.y);
  const rest = alone || !p.more ? [] : enemies(g).filter((e) => e !== first && spiritPrey(g, e, seen) && dist(e.pos, s.pos) <= def.range)
    .sort((x, y) => gap(x) - gap(y)).slice(0, p.more);
  const dice = moreDice(p.dmg, s.templ === "spiritpack" ? owner?.mods?.packDice : 0);
  const via = `${owner ? owner.name + "'s" : "The"} ${s.name.toLowerCase()}`;
  emit({ t: "cast", id: s.id, ability: def.id, from: { ...s.pos }, to: { ...first.pos }, books: 0, melee: true, type: p.type });

  for (const e of [first, ...rest]) {
    if (!alive(e) || !g.units.includes(e)) continue;
    const saved = saveRoll(g, e, p.dc);
    const roll = rollDice(g, dice);
    damage(g, owner, e, saved ? Math.floor(roll / 2) : roll, p.type, { via });
    if (!alive(e) || !g.units.includes(e)) continue;
    if (saved) hobble(g, e, alone);
    else if (p.hold) {
      e.status.restrained = Math.max(e.status.restrained ?? 0, p.hold);
      e.moveLeft = 0;
      emit({ t: "text", pos: e.pos, msg: "Pinned", color: "#e0b070" });
    }
  }
}

/**
 * A spirit takes its turn, or as much of it as it can: it walks toward what it is after and strikes if it gets there.
 * Once it has struck it is done for the round. Called at once when it is called up, whipped on or told to guard, and
 * for every spirit when the party's turn ends (`last`: whatever it could not do by then is lost). So a pack called
 * with nothing in reach keeps what movement it has left, and its bite, for when the party's turn ends.
 */
function spiritAct(g: Game, s: Unit, last = false) {
  if (!g.room || !g.units.includes(s) || !alive(s) || s.done) return;
  const def = strikeOf(s);
  const far = reachable(g, s, 99);
  const tgt = spiritTarget(g, s, far);
  if (tgt) {
    if (dist(s.pos, tgt.pos) > def.range) spiritWalk(g, s, tgt.pos, def.range, far);
    if (alive(s) && g.units.includes(s) && alive(tgt) && g.units.includes(tgt) && dist(s.pos, tgt.pos) <= def.range && s.actions > 0) {
      s.actions--;
      spiritStrike(g, s, tgt);
      s.done = true;
    }
  } else {
    // nobody to fight: a guarding pack walks back to its hero
    const ward = s.ward ? unitById(g, s.ward) : undefined;
    if (ward && alive(ward) && dist(s.pos, ward.pos) > 1) spiritWalk(g, s, ward.pos, 1, far);
  }
  if (last && g.units.includes(s)) s.done = true;
}
/** The party's turn is over: every spirit that has not struck this round takes its turn, before the first monster moves. */
function spiritsTurn(g: Game) {
  for (const s of g.units.filter((x) => isSpirit(x))) spiritAct(g, s, true);
}

/** Thorn Whip has hit: every pack of his drops what it was doing, guarding included, and goes for that target. */
function sic(g: Game, u: Unit, target: Unit) {
  const packs = packsOf(g, u);
  if (!packs.length || target.isObject || !alive(target) || !g.units.includes(target)) return;
  for (const s of packs) { s.prey = target.id; delete s.ward; }
  emit({ t: "text", pos: target.pos, msg: "The pack turns on it", color: "#7fe8d0" });
  log(g, packs.length > 1 ? `${u.name}'s spirit packs drop everything and go for ${target.name}.` : `${u.name}'s spirit pack drops everything and goes for ${target.name}.`);
  for (const s of packs) spiritAct(g, s);
}

/**
 * An enemy has struck at a hero, hit or miss. A pack that guards that hero and stands beside the enemy bites it, that
 * one enemy alone: once a round, and apart from the pack's own turn. Returns whether a pack answered (then Sutha's
 * Sentinel does not answer the same blow).
 */
function guardBite(g: Game, e: Unit, victim: Unit): boolean {
  if (!g.room || e.side !== "enemy" || !g.units.includes(e) || !alive(e) || e.burrowed || e.isObject) return false;
  const s = g.units.find((x) => isSpirit(x) && alive(x) && x.ward === victim.id && !x.sentried && !x.status.asleep && dist(x.pos, e.pos) <= strikeOf(x).range);
  if (!s) return false;
  s.sentried = true;
  emit({ t: "text", pos: s.pos, msg: "Guard!", color: "#7fe8d0" });
  // (an ambusher is still "something" while its own blow is being told: acting is what shows it)
  log(g, `The ${s.name.toLowerCase()} guarding ${victim.name} goes for ${e.ambush || e.hidden ? "whatever struck" : `the ${e.name}`}.`);
  spiritStrike(g, s, e, true);
  return true;
}

// ---- the bear's hug (Muddle). What he holds is "grabbed", and restrained for as long as that lasts.
/** While the bear holds a unit its "grabbed" and "restrained" do not run down; this is the count that says so. */
const HELD = 99;
/** Out of the bear's arms. (Roots may still have it.) */
function release(g: Game, e: Unit) {
  delete e.status.grabbed;
  delete e.grabBy;
  if (e.status.rooted) e.status.restrained = e.status.rooted; else delete e.status.restrained;
}
/** A hug lasts while he is up, a bear, and beside what he holds. Whatever ends any of those frees it at once. */
function loosen(g: Game) {
  for (const e of g.units) {
    if (!e.status.grabbed) continue;
    const by = e.grabBy ? unitById(g, e.grabBy) : undefined;
    if (alive(e) && by && alive(by) && by.form === "bear" && dist(by.pos, e.pos) <= 1) continue;
    release(g, e);
    if (alive(e)) emit({ t: "text", pos: e.pos, msg: "Let go", color: "#ccc" });
  }
}
/** The hive's turn begins: what the bear holds strains to get out. Free, with its whole turn, or crushed and still held. */
function hugTurn(g: Game) {
  loosen(g);
  const p = ABILITIES.bearHug.param;
  for (const e of [...g.units]) {
    if (!e.status.grabbed || !alive(e) || !g.units.includes(e)) continue;
    const by = e.grabBy ? unitById(g, e.grabBy) ?? null : null;
    if (saveRoll(g, e, p.dc)) {
      release(g, e);
      emit({ t: "text", pos: e.pos, msg: "Breaks free", color: "#ccc" });
      log(g, `${e.name} tears out of ${by ? by.name + "'s" : "the"} hug (saved against DC ${p.dc}).`);
    } else {
      emit({ t: "text", pos: e.pos, msg: "Crushed", color: "#e0b070" });
      damage(g, by, e, rollDice(g, p.hold), p.type, { via: by ? `${by.name}'s hug` : "The hug" });
    }
  }
}

// ---- what the druids add to the party's blows, and Lifebloom (Borc, 2026-12-29)
/**
 * What is added to a hero's attack roll that hits, once for each hit: a Living Weapon in their hand, a Tree of Life
 * near them, roots that hold the target, the Silver Beam's mark. They all add, and a critical hit doubles their dice
 * (never triples). Heroes only (a blow from Knife Handle's echo is his). Roots and the mark are for the caster's
 * friends, not the caster; the mark is spent by the first hit that takes it.
 */
function gifts(g: Game, u: Unit, target: Unit, crit: boolean): number {
  if (!isHero(u)) return 0;
  let sum = 0;
  const add = (dice: string, why: string) => { const n = rollDice(g, dice, crit ? 2 : 1); sum += n; tapeNote(`${why}: + ${n}`); };
  if (u.status.livingWeapon) add(ABILITIES.livingWeapon.param.dmg, "living weapon");
  const tree = g.units.find((x) => x !== u && isHero(x) && alive(x) && !!kitOf(x).form?.shelter && dist(x.pos, u.pos) <= kitOf(x).form!.shelter!.reach);
  if (tree) add(kitOf(tree).form!.shelter!.dmg, `near ${tree.name}, a tree`);
  if (target.status.rooted && target.rootBy !== u.id) add(ABILITIES.entanglingRoots.param.ally, "held by roots");
  if (target.status.marked && target.markBy !== u.id) {
    add(ABILITIES.silverBeam.param.moon.mark, "the silver mark");
    delete target.status.marked;
    delete target.markBy;
    emit({ t: "text", pos: target.pos, msg: "Mark spent", color: "#cfe0ff" });
  }
  return sum;
}

/** A Lifebloom bursts if its hero is standing below the share of their health it waits for (39% of it, not 40%). */
function bloom(g: Game, h: Unit) {
  const p = ABILITIES.lifebloom.param;
  if (!alive(h) || !h.status.lifebloom || h.hp * 100 >= h.maxHp * p.under) return; // (whole numbers: no rounding at the edge)
  const by = h.bloomBy ? unitById(g, h.bloomBy) : undefined;
  delete h.status.lifebloom;
  delete h.bloomBy;
  // (Long Bloom, a boon: one more die. A caster who is a tree at this moment: half as much again.)
  const amt = Math.round(rollDice(g, moreDice(p.dice, by?.mods?.rejuvTurns ? 1 : 0)) * (by && alive(by) ? healMult(by) : 1));
  emit({ t: "text", pos: h.pos, msg: "Lifebloom bursts", color: "#ffb0d8" });
  emit({ t: "sfx", name: "rejuvenation", pos: h.pos, id: h.id }); // (the recording made for Rejuvenation, which this took the place of)
  const got = heal(g, by ?? null, h, amt);
  log(g, `The Lifebloom on ${h.name} bursts: +${got}.`);
}

/**
 * A save from before 2026-12-29 may hold Muddle's spirits as effects on the board (Fx "pack" and "elemental"), which
 * is what they were then. They are taken off, what the old earth spirit held is let go, and he has the castings back.
 * Returns whether it changed anything. Called when a saved fight is taken up again.
 */
export function retireOldSpirits(g: Game): boolean {
  const r = g.room;
  const old = (r?.fx ?? []).filter((f) => f.kind === "pack" || f.kind === "elemental");
  if (!r || !old.length) return false;
  for (const f of old) {
    const v = f.held ? unitById(g, f.held) : undefined;
    if (v) { if (v.status.rooted) v.status.restrained = v.status.rooted; else delete v.status.restrained; }
    const by = f.by ? unitById(g, f.by) : undefined;
    const id = f.kind === "pack" ? "conjurePack" : "conjureElemental";
    if (by?.uses && by.uses[id] !== undefined) by.uses[id]++;
  }
  r.fx = r.fx.filter((f) => !old.includes(f));
  g.log.push("Muddle's spirits are creatures now: they walk, and the hive can kill them (the rules changed on 2026-12-29). The ones that were out have gone, and he has those castings back.");
  return true;
}

/** Drag a unit toward another, a tile at a time, through whatever lies on the way (Thorn Whip). Bosses do not budge. */
function pullToward(g: Game, to: Unit, tgt: Unit, tiles: number) {
  if (tgt.isObject || hasTag(tgt, "boss")) return;
  const max = hasTag(tgt, "brute") || hasTag(tgt, "heavy") ? Math.min(1, tiles) : tiles;
  for (let i = 0; i < max; i++) {
    if (!alive(tgt) || !g.units.includes(tgt) || dist(tgt.pos, to.pos) <= 1) break;
    const nx = { x: tgt.pos.x + Math.sign(to.pos.x - tgt.pos.x), y: tgt.pos.y + Math.sign(to.pos.y - tgt.pos.y) };
    const t = tileAt(g, nx);
    if (!t || t.t === "wall" || t.t === "climb" || (t.t === "pit" && !isFlyer(tgt))) break;
    if (unitAt(g, nx, true) || echoAt(g, nx)) break;
    if (t.t === "dune" && !sandSafe(tgt)) { // dragged off the edge
      const was = { ...tgt.pos };
      emit({ t: "move", id: tgt.id, path: [was, { ...nx }], slide: true });
      tgt.pos = nx;
      overboard(g, to, tgt, was);
      break;
    }
    emit({ t: "move", id: tgt.id, path: [{ ...tgt.pos }, { ...nx }], slide: true });
    tgt.pos = nx;
    if (enterTile(g, tgt)) break; // quicksand holds it
  }
}

export interface AttackParam {
  hits: number; dmg: string; type: string; atk: number;
  melee?: boolean; ranged?: boolean; critMin?: number; critMult?: number; demonBonus?: string;
  extra?: string; maneuver?: string; imbue?: boolean; fromEcho?: boolean; bonusDmg?: string; bonusType?: string;
  smiteable?: boolean; books?: number; pool?: boolean; corrode?: boolean; eruptBonus?: boolean; group?: string;
  guide?: boolean;
  pull?: number; // on a hit, drag the target this many tiles toward the attacker
  sic?: boolean; // on a hit, the attacker's spirit packs go for the target (Thorn Whip)
  /** Silver Beam: on a hit the target is moonlit (`save` worse on its saves for `turns` rounds) and marked (the next friend's hit does `mark` more; the mark waits `wait` rounds). */
  moon?: { save: number; turns: number; mark: string; wait: number };
  push?: number; // on a hit, throw the target this many tiles away (a boss's backhand)
  sweep?: boolean; // an Arcanomechanic Sentinel: the swing goes on through whoever stands beside the target
  allActions?: boolean; // costs every attack left this turn (Eldritch Blast), not one
  ignite?: boolean; // a hit sets the target alight (burning for two rounds)
  /** Sutha's shark-tooth sword: `per` more damage for every point the target's defense is under `under`, at most `max`. */
  rend?: { under: number; per: number; max: number };
}

/** Sutha's rage: how long it lasts, what share of damage (all but psychic) gets through, and what it adds to her blows. One more attack a turn as well. */
export const RAGE = { turns: 4, resist: 0.5, dmg: 3 };
/** What Sutha in her rage cannot be made to feel (Unstoppable): held, slowed, mired, frightened. */
const HOLDS = ["restrained", "rooted", "slowed", "sunk", "frightened"];
const unstoppable = (u: Unit) => !!u.status.raging && u.tags.includes("unstoppable");
/** Whatever of that has just been put on her comes straight off again. Called when any action has been settled. */
function shrugOff(g: Game) {
  for (const u of g.units) {
    if (!unstoppable(u) || u.down || u.hp <= 0) continue;
    const off = HOLDS.filter((k) => u.status[k]);
    if (!off.length) continue;
    for (const k of off) delete u.status[k];
    emit({ t: "text", pos: u.pos, msg: "Unstoppable", color: "#ff8a5a" });
    emit({ t: "sfx", name: "unstoppable", pos: u.pos, id: u.id }); // heard only with a recording
    log(g, `${u.name} is past holding in her rage: ${off.filter((k) => k !== "rooted" && k !== "sunk").join(", ") || "the mire"} does not take. (Unstoppable.)`);
  }
}
/** An action has been carried out: what it leaves behind is settled, and its events go back. */
function settled(g: Game): Result {
  if (g.room) loosen(g); // (a hug ends the moment the bear is no longer up, a bear, and beside what he holds)
  shrugOff(g);
  fleeIfAllCall(g);
  return { ok: true, events: EV };
}

/** What it costs to strike a thing of fire hand to hand, each blow that lands. */
export const SCALD = "1d6";

/** Whatever was under the ground comes up where it is. */
/** Up out of the ground. Anyone may be standing on the tile above it (they cannot see it): then it comes up beside them. */
function erupt(g: Game, u: Unit) {
  u.burrowed = false;
  standClear(g, u);
  emit({ t: "text", pos: u.pos, msg: "ERUPTS!", color: "#e8c070" });
  emit({ t: "burst", pos: u.pos, color: "#c9a060", radius: 1 });
  emit({ t: "sfx", name: "erupt", pos: u.pos });
}

/**
 * The hydra's turn begins: it mends, and a head comes back whenever that crosses a line. Not if cold reached it since
 * its last turn (its stumps are frozen), and not while it is under the sand.
 */
function regrowHeads(g: Game) {
  for (const h of g.units.filter((u) => u.side === "enemy" && alive(u) && hasTag(u, "heads"))) {
    const frozen = !!h.status.frostbitten;
    delete h.status.frostbitten;
    if (h.hp >= h.maxHp || h.burrowed) continue;
    if (frozen) {
      emit({ t: "text", pos: h.pos, msg: "Frozen: nothing grows back", color: "#9bdcff" });
      log(g, `The ${h.name}'s stumps are frozen. Nothing grows back this turn.`);
      continue;
    }
    const before = headsOf(h);
    const got = heal(g, null, h, regrowOf(h.templ));
    const now = headsOf(h);
    if (now > before) emit({ t: "text", pos: h.pos, msg: "A head grows back!", color: "#ffb070" });
    log(g, now > before
      ? `A head grows back on the ${h.name} (+${got}): ${now} of ${headCount(h.templ)}. Cold damage would have stopped it.`
      : `The ${h.name}'s wounds close (+${got}). Cold damage would have stopped it.`);
  }
}

function attackAbility(g: Game, u: Unit, def: AbilityDef, target: Unit): string | null {
  const p = def.param as AttackParam;
  const echo = echoOf(g, u);
  const origin = p.fromEcho ? echo?.pos : u.pos;
  if (!origin) return "You have no echo.";
  const reach = def.range + (u.burrowed ? 0 : 0);
  const d = dist(origin, target.pos);
  if (d > reach) return "Out of range.";
  if (def.needsLos && !los(g, origin, target.pos)) return "No line of sight.";
  if (target.templ === "echo" && target.side === u.side) return "Can't target your echo.";

  const wasBurrowed = u.burrowed;
  if (wasBurrowed) erupt(g, u);
  const hiddenAtk = !!u.hidden;
  u.hidden = false;
  emit({
    t: "cast", id: u.id, ability: def.id, from: { ...origin }, to: { ...target.pos }, books: p.books ?? 0,
    ranged: !!p.ranged, melee: !!p.melee, type: p.type,
  });
  let landed = false;
  let smiteUsed = false;
  let tdef = effDef(g, target);
  for (let i = 0; i < p.hits; i++) {
    if (target.hp <= 0 || target.down) {
      // A hero with shots or swings left turns them on the nearest other enemy in reach, instead of wasting them.
      const next = isHero(u)
        // (never an egg sac: popping one lets two maggotlings out, so those are only shot on purpose)
        ? enemies(g).filter((e) => e !== target && !e.isObject && !e.burrowed && !e.hidden && !e.ambush && dist(origin, e.pos) <= reach && (!def.needsLos || los(g, origin, e.pos)))
            .sort((a, b) => dist(target.pos, a.pos) - dist(target.pos, b.pos))[0]
        : undefined;
      if (!next) break;
      target = next;
      tdef = effDef(g, target);
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...origin }, to: { ...target.pos }, books: 0, ranged: !!p.ranged, melee: !!p.melee, type: p.type });
    }
    const nat = d20(g);
    const critMin = (p.critMin ?? 20) - (p.critMult ? u.mods?.rifleCrit ?? 0 : 0); // (a boon sharpens the rifle, whose crits are the triple-dice ones)
    const crit = nat >= (u.status.heedless ? Math.min(critMin, ABILITIES.heedless.param.crit) : critMin);
    // Guiding Bolt leaves its target glowing: the next attack against it is far easier, hit or miss.
    const guided = !!target.status.guided;
    if (guided) delete target.status.guided;
    const hb = hitBonus(g, u, target);
    const total = nat + u.atk + p.atk + hb + (guided ? 5 : 0);
    const sgn = (n: number, what: string) => (n ? ` ${n > 0 ? "+" : "−"} ${Math.abs(n)} ${what}` : "");
    const unseen = u.ambush || hiddenAtk; // (the log calls it "Something": so do its dice)
    tapeNote(`to hit: d20 ${nat}${sgn(u.atk, unseen ? "attack" : u.name)}${sgn(p.atk, unseen ? "weapon" : def.name)}${sgn(hb, "situational")}${guided ? " + 5 guided" : ""} = ${total} vs DEF ${tdef}`
      + (nat === 1 ? " · natural 1: miss" : crit ? ` · ${nat === 20 ? "natural 20" : `${nat}+ crits`}: critical hit` : total >= tdef ? " · hit" : " · miss"), true);
    if (nat === 1 || (!crit && total < tdef)) {
      emit({ t: "miss", id: target.id, pos: target.pos });
      // (a natural 1 misses whatever the total: say so, or "rolled 22 vs DEF 16" reads like a bug, as it did on 2026-12-15)
      log(g, `${u.ambush ? "Something" : u.name} misses ${target.name} with ${def.name} (${nat === 1 ? `a natural 1 always misses; ${total} total` : `rolled ${total}`} vs DEF ${tdef}).`);
      continue;
    }
    landed = true;
    if (crit) {
      const hs = g.ledger.heroStats[u.templ];
      if (hs && isHero(u)) hs.crits++;
    }
    const mult = crit ? p.critMult ?? 2 : 1;
    let dmg = rollDice(g, p.dmg, mult);
    if (p.extra) dmg += rollDice(g, p.extra, crit ? 2 : 1);
    if (p.demonBonus && hasTag(target, "demon")) dmg += rollDice(g, p.demonBonus, mult);
    if (p.eruptBonus && wasBurrowed && i === 0) dmg += rollDice(g, "2d6");
    if (u.side === "enemy" && hasTag(u, "vir")) dmg += hiveMods(g).dmg; // Venom Glands (a hive boon)
    if (u.alpha) dmg += HIVE_RULES.alphaDmg;
    if (p.rend) {
      // (a boon sharpens it: more for each point, and the ceiling rises with it)
      // Blood in the Water: what she has marked is reckoned softer than it is, and bleeds more besides.
      const blood = target.status.blooded ? ABILITIES.bloodInWater.param : undefined;
      const rdef = tdef - (blood ? blood.def : 0);
      const per = p.rend.per + (u.mods?.rend ?? 0);
      const more = Math.min(Math.round((p.rend.max / p.rend.per) * per), Math.max(0, p.rend.under - rdef) * per);
      if (more > 0) { dmg += more; tapeNote(`thin armour (DEF ${tdef}${blood ? `, reckoned ${rdef} for the blood on it` : ""}, ${p.rend.under - rdef} under ${p.rend.under}): + ${more}`); }
      if (blood) { const b = rollDice(g, blood.dmg, crit ? 2 : 1); dmg += b; tapeNote(`blood in the water: + ${b}`); }
    }
    if (u.status.raging && p.melee) { dmg += RAGE.dmg; tapeNote(`rage: + ${RAGE.dmg}`); }
    dmg += gifts(g, u, target, crit); // what the druids add to a hero's hit
    damage(g, u, target, dmg, p.type, { crit });
    if (target.hp <= 0 || target.down) {
      // still apply riders? no
    }
    // Riders.
    // Sneak attack (Fahar): once a turn, when he strikes from hiding, when a friend is beside the target,
    // or when the target is off balance. This is what makes his single rifle shot hit so hard.
    if (hasTag(u, "sneak") && !u.sneaked && p.ranged && target.hp > 0) {
      const friendBeside = g.units.some((o) => o !== u && o.side === u.side && !o.down && o.hp > 0 && !isSpirit(o) && dist(o.pos, target.pos) <= 1);
      const offBalance = guided || !!(target.status.prone || target.status.restrained || target.status.frightened);
      if (hiddenAtk || friendBeside || offBalance) {
        u.sneaked = true;
        emit({ t: "text", pos: target.pos, msg: "Sneak attack!", color: "#e0e0ff" });
        damage(g, u, target, rollDice(g, "5d6", crit ? 2 : 1), p.type, { crit });
      }
    }
    if (p.bonusDmg && target.hp > 0) damage(g, u, target, rollDice(g, p.bonusDmg, mult), p.bonusType ?? p.type, { crit });
    if (u.smite && p.melee && !smiteUsed && target.hp > 0) {
      smiteUsed = true;
      const bonus = hasTag(target, "vir") || hasTag(target, "undead") ? "6d8" : "4d8";
      emit({ t: "text", pos: target.pos, msg: "SMITE!", color: "#fff3a8" });
      damage(g, u, target, rollDice(g, bonus, crit ? 2 : 1), "radiant", { crit });
      u.smite = false;
    }
    if (p.imbue && u.imbue && target.hp >= 0) {
      const gem = GEM_INFO[u.imbue];
      damage(g, u, target, rollDice(g, gem.dice, crit ? 2 : 1), gem.type, { crit });
      applyGemRider(g, u, target, u.imbue);
    }
    if (p.corrode && alive(target)) target.status.corroded = 2;
    if (p.ignite && alive(target)) {
      if (!target.status.burning) emit({ t: "text", pos: target.pos, msg: "Set alight", color: "#ff8a3a" });
      target.status.burning = 2;
    }
    // A thing of fire burns whoever lays a blade on it (not an echo's blow, which is nobody's hand).
    if (p.melee && !p.fromEcho && hasTag(target, "scalding") && alive(u)) {
      damage(g, null, u, rollDice(g, SCALD), "fire", { label: `${target.name}'s heat` });
      if (!alive(u)) break;
    }
    if (p.guide && alive(target)) {
      target.status.guided = 2;
      emit({ t: "text", pos: target.pos, msg: "Lit up", color: "#fff3a8" });
    }
    if (p.pool) {
      g.room!.fx.push({ id: newId(g, "fx"), kind: "acidpool", pos: { ...target.pos }, turns: 2 });
    }
    // Silver Beam (Borc): moonlit, so its saves are worse until the round ends, and marked for the next friend's blow.
    if (p.moon && alive(target) && g.units.includes(target) && !target.isObject) {
      target.status.moonlit = p.moon.turns;
      target.status.marked = p.moon.wait;
      target.markBy = u.id;
      emit({ t: "text", pos: target.pos, msg: "Moonlit, marked", color: "#cfe0ff" });
      log(g, `${def.name} leaves ${target.name} moonlit (${p.moon.save} worse on its saves until the round ends) and marked: the next friend to hit it does ${p.moon.mark} more.`);
    }
    if (p.pull && alive(target)) pullToward(g, u, target, p.pull);
    if (p.sic) sic(g, u, target); // (Thorn Whip: his packs go for what it hit)
    if (p.push && alive(target) && g.units.includes(target)) { // a boss's backhand: thrown clear, and whatever they hit hurts
      emit({ t: "shake", amount: 5 });
      shoveAway(g, u, target, p.push, true);
    }
  }
  if (p.sweep) {
    // an Arcanomechanic Sentinel's greatblade goes on through whoever stands beside the one it was swung at
    const by = g.units.filter((v) => v !== target && v !== u && v.side !== u.side && alive(v) && !v.burrowed && !v.hidden && !v.isObject && v.templ !== "echo"
      && dist(v.pos, target.pos) <= 1 && dist(origin, v.pos) <= reach).slice(0, 2);
    for (const v of by) {
      const nat = d20(g);
      const total = nat + u.atk + p.atk + hitBonus(g, u, v);
      if (nat === 1 || (nat < 20 && total < effDef(g, v))) { emit({ t: "miss", id: v.id, pos: v.pos }); continue; }
      emit({ t: "text", pos: v.pos, msg: "Caught in the swing", color: "#ffd" });
      damage(g, u, v, rollDice(g, p.dmg, nat === 20 ? 2 : 1), p.type, { crit: nat === 20 });
      if (!alive(u)) break;
    }
  }
  if (landed && target.hp > 0 && p.maneuver) {
    if (p.maneuver === "trip") {
      target.status.prone = 1;
      target.moveLeft = 0;
      emit({ t: "text", pos: target.pos, msg: "Knocked prone", color: "#ffd" });
    } else if (p.maneuver === "menace") {
      target.status.frightened = 2;
      emit({ t: "text", pos: target.pos, msg: "Frightened", color: "#e0a0ff" });
    }
  }
  return null;
}

function applyGemRider(g: Game, u: Unit, target: Unit, gem: GemType) {
  if (!alive(target) && target.hp <= 0) {
    if (gem === "jet") heal(g, u, u, 10);
    return;
  }
  if (gem === "ruby") target.status.burning = 2;
  else if (gem === "sapphire") { target.status.slowed = 2; target.moveLeft = Math.max(0, target.moveLeft - 2); }
  else if (gem === "emerald") target.status.corroded = 3;
  else if (gem === "jet") heal(g, u, u, 10);
  else if (gem === "topaz") {
    const near = enemies(g).find((e) => e !== target && dist(e.pos, target.pos) <= 2);
    if (near) {
      emit({ t: "arc", from: { ...target.pos }, to: { ...near.pos } });
      damage(g, u, near, rollDice(g, "1d6+3"), "lightning");
    }
  }
}

function inCircle(c: Pos, p: Pos, r: number) {
  return (p.x - c.x) ** 2 + (p.y - c.y) ** 2 <= (r + 0.5) ** 2;
}

/**
 * Summoning stops while this many maggotlings and egg sacs are already on the field. Each summoner also has a small
 * number of uses, but the DM may place more than one boss, and without a ceiling the party drowns.
 */
export const BROOD_CAP = 8;
const broodOut = (g: Game) => enemies(g).filter((e) => e.templ === "maggotling" || e.templ === "eggsac").length;

// ================================================================ heals over time, and roots (Borc)
/** What a caster's shape does to the healing they cast (a Tree of Life heals half as much again). Applied at the spell, never in heal(). */
const healMult = (u: Unit) => kitOf(u).form?.healMult ?? 1;

/** Leave an ability's heal over time on a unit. One per ability: a second casting replaces the first. The caster's shape is counted now, and kept. */
function addHot(g: Game, src: Unit, tgt: Unit, def: AbilityDef) {
  const h = def.param.hot as { amt: number; turns: number };
  const amt = Math.round(h.amt * healMult(src));
  const turns = h.turns + (def.id === "rejuvenation" ? src.mods?.rejuvTurns ?? 0 : 0);
  tgt.hots = (tgt.hots ?? []).filter((x) => x.id !== def.id).concat({ id: def.id, amt, turns, by: src.id });
  emit({ t: "text", pos: tgt.pos, msg: `${def.name}: +${amt} a round`, color: "#9be04a" });
  log(g, `${def.name} is on ${tgt.name}: ${amt} at the end of each round, for ${turns} rounds.`);
}

/** The round ends: every heal over time mends its hero (only the standing, and only if they are hurt), and runs down. */
function hotsTick(g: Game) {
  // one small chime for the round's mending, however many heroes it touches (heard only with a recording)
  const first = g.units.find((u) => alive(u) && u.hots?.length && u.hp < u.maxHp);
  if (first) emit({ t: "sfx", name: "trickle", pos: { ...first.pos }, id: first.id });
  for (const u of g.units) {
    if (!u.hots?.length) continue;
    if (!alive(u)) { u.hots = undefined; continue; }
    for (const h of u.hots) {
      if (u.hp < u.maxHp) heal(g, h.by ? unitById(g, h.by) ?? null : null, u, h.amt);
      h.turns--;
    }
    u.hots = u.hots.filter((h) => h.turns > 0);
    if (!u.hots.length) u.hots = undefined;
  }
  // a Tree of Life mends the friends who stand near it (the form's `shelter`: not the tree itself)
  for (const t of g.units.filter((x) => isHero(x) && alive(x))) {
    const sh = kitOf(t).form?.shelter;
    if (!sh?.mend) continue;
    for (const h of liveHeroes(g)) if (h !== t && h.hp < h.maxHp && dist(h.pos, t.pos) <= sh.reach) heal(g, t, h, sh.mend);
  }
}

/** The hive's turn begins: whatever Entangling Roots still hold is crushed again. (The hold itself runs down with the rounds, like any status.) */
function rootsTurn(g: Game) {
  const p = ABILITIES.entanglingRoots.param;
  for (const e of [...g.units]) {
    if (e.side !== "enemy" || !alive(e) || !e.status.rooted || !g.units.includes(e)) continue;
    emit({ t: "text", pos: e.pos, msg: "Crushed", color: "#8fe060" });
    damage(g, e.rootBy ? unitById(g, e.rootBy) ?? null : null, e, rollDice(g, p.dmg), p.type, { via: "The roots" });
  }
}

// ================================================================ held heroes
/** How much of their speed a hero gets back when an ally pulls them free. */
export const FREED_MOVE = 0.5;
/**
 * Something tries to hold a hero in place: restrained unless they save. `rounds` is counted the way statuses are (it
 * runs down when the hive's turn ends), so 2 means "through their next turn". Any ally beside them can pull them free.
 */
function hold(g: Game, tgt: Unit, dc: number, rounds: number, by: string): boolean {
  if (saveRoll(g, tgt, dc)) {
    emit({ t: "text", pos: tgt.pos, msg: "Breaks free", color: "#ccc" });
    log(g, `${by} cannot keep hold of ${tgt.name} (saved against DC ${dc}).`);
    return false;
  }
  tgt.status.restrained = Math.max(tgt.status.restrained ?? 0, rounds);
  tgt.moveLeft = 0;
  emit({ t: "text", pos: tgt.pos, msg: "Restrained!", color: "#d9a8ff" });
  log(g, `${by} hold${by.endsWith("s") ? "" : "s"} ${tgt.name} fast: restrained through their next turn (cannot move, 2 easier to hit). An ally beside them can spend an action to pull them free.`);
  return true;
}

// ================================================================ the Vir Auditor's rays
// Ten lesser heads, each with a ray of its own (the DM's asks of 2026-12-22 and 2026-12-26). Every one is a save
// against the ability's DC; what a failed save costs is below.
function auditorRay(g: Game, u: Unit, def: AbilityDef, v: Unit) {
  const p = def.param;
  const saved = saveRoll(g, v, p.dc);
  const say = (msg: string, color = "#d9a8ff") => emit({ t: "text", pos: v.pos, msg, color });
  const hurt = (dice: string, type: string) => damage(g, u, v, saved ? Math.floor(rollDice(g, dice) / 2) : rollDice(g, dice), type, { via: `${u.name}'s ${def.name}` });
  log(g, `${u.name} turns one of its heads on ${v.name}: ${def.name}${saved ? ` (saved against DC ${p.dc})` : ""}.`);
  switch (p.ray) {
    case "whisper": { // the hive speaks in their head: they strike a friend, and cannot strike the Auditor
      if (saved) { say("Shakes it off", "#ccc"); break; }
      v.status.charmed = 2;
      say("The hive whispers");
      const friend = liveHeroes(g).filter((o) => o !== v).sort((x, y) => dist(x.pos, v.pos) - dist(y.pos, v.pos)).find((o) => !!watchAttack(g, v, o));
      const blow = friend ? watchAttack(g, v, friend) : undefined;
      if (friend && blow) {
        log(g, `${v.name}'s hand is not their own: they turn on ${friend.name}.`);
        attackAbility(g, v, { ...blow, param: { ...blow.param, hits: 1 } }, friend);
      }
      break;
    }
    case "cocoon": // spun fast in silk: restrained until pulled free
      if (saved) { say("Tears loose", "#ccc"); break; }
      v.status.restrained = Math.max(v.status.restrained ?? 0, 2);
      v.moveLeft = 0;
      say("Cocooned!");
      log(g, `${v.name} is spun fast: restrained through their next turn. An ally beside them can spend an action to pull them free.`);
      break;
    case "dread": // fear of the swarm
      hurt(p.dmg, "psychic");
      if (!saved && alive(v) && !auraProtected(g, v)) { v.status.frightened = 2; say("Frightened", "#e0a0ff"); }
      break;
    case "mire": // the ground under them turns to rot
      hurt(p.dmg, "acid");
      if (!saved && alive(v)) { v.status.sunk = 2; v.status.slowed = 2; v.moveLeft = Math.floor(v.moveLeft / 2); say("Mired: half speed"); }
      break;
    case "wither": { // it drinks what it takes
      const got = hurt(p.dmg, "necrotic");
      if (got > 0 && alive(u) && u.hp < u.maxHp) heal(g, u, u, Math.floor(got / 2));
      break;
    }
    case "fling": // thrown straight away from it
      if (saved) { say("Holds their ground", "#ccc"); break; }
      emit({ t: "shake", amount: 4 });
      shoveAway(g, u, v, p.push, true);
      break;
    case "torpor": // they lose their next turn, unless something hurts them awake first
      if (saved) { say("Stays awake", "#ccc"); break; }
      v.status.asleep = 2;
      say("Asleep");
      log(g, `${v.name} sinks into a torpor: they lose their next turn unless something hurts them first, or an ally beside them spends an action to shake them awake.`);
      break;
    case "chitin": // a shell grows over them, and eats their armour as it sets
      hurt(p.dmg, "acid");
      if (!saved && alive(v)) { v.status.corroded = 3; v.status.slowed = 2; say("Crusted over: 2 easier to hit"); }
      break;
    case "dissolve": // a great deal of acid, and it leaves a pool where they stood
      hurt(p.dmg, "acid");
      g.room!.fx.push({ id: newId(g, "fx"), kind: "acidpool", pos: { ...v.pos }, turns: 2 });
      break;
    case "hatch": { // whoever it drops, something crawls out of
      const at = { ...v.pos };
      hurt(p.dmg, "necrotic");
      if (v.down || v.hp <= 0) {
        let n = 0;
        for (const spot of freeAdjacent(g, at, 2)) { if (n >= 2 || broodOut(g) >= BROOD_CAP) break; if (spawnUnit(g, "maggotling", spot)) n++; }
        if (n) { emit({ t: "text", pos: at, msg: "Something hatches", color: "#9be04a" }); log(g, `Where ${v.name} fell, ${n} maggotling${n === 1 ? "" : "s"} crawl${n === 1 ? "s" : ""} out.`); }
      }
      break;
    }
  }
}

/**
 * Sentinel (Sutha): an enemy beside her that attacks anyone but her gets a cut from her sword for it, free, once a
 * round. If the cut lands, the enemy goes nowhere for the rest of its turn. Called when an enemy's attack has been made.
 */
function sentinelStrike(g: Game, e: Unit, victim: Unit) {
  if (e.side !== "enemy" || !g.room) return;
  for (const h of liveHeroes(g)) {
    if (!hasTag(h, "sentinel") || h === victim || h.sentried || h.status.asleep) continue;
    if (!g.units.includes(e) || !alive(e) || e.burrowed || e.isObject) return;
    if (dist(h.pos, e.pos) > 1) continue;
    if (h.status.charmed && hasTag(e, "charmer")) continue; // (the Whisper: she cannot bring herself to strike it)
    const def = watchAttack(g, h, e);
    if (!def || !def.param?.melee) continue;
    h.sentried = true;
    emit({ t: "text", pos: h.pos, msg: "Sentinel!", color: "#ffb070" });
    log(g, `${h.name} makes the ${e.name} pay for turning on ${victim.templ === "echo" ? "the echo" : victim.name}: ${def.name}.`);
    const before = e.hp;
    attackAbility(g, h, def, e);
    if (g.units.includes(e) && alive(e) && e.hp < before && e.moveLeft > 0) {
      e.moveLeft = 0;
      emit({ t: "text", pos: e.pos, msg: "Held where it stands", color: "#ffd" });
    }
  }
}

// ================================================================ overwatch, and fleeing a fight (2026-12-22)
/** The plain attack a hero would answer with: the first at-will attack on their bar that reaches `e` from where they stand. */
function watchAttack(g: Game, h: Unit, e: Unit): AbilityDef | undefined {
  for (const id of kitOf(h).abilities) {
    const def = ABILITIES[id];
    if (!def || def.kind !== "attack" || def.cost !== "action" || def.uses || def.param?.allActions) continue;
    const origin = def.param?.fromEcho ? echoOf(g, h)?.pos : h.pos;
    if (!origin || dist(origin, e.pos) > def.range) continue;
    if ((def.needsLos || def.range > 1) && !los(g, origin, e.pos)) continue;
    return def;
  }
  return undefined;
}

/**
 * Overwatch: a hero whose player has set it keeps whatever attacks they did not use, and spends one on each enemy
 * that acts where they can reach it during the hive's turn (it walks up, it comes out of the ground, it strikes). One
 * blow an enemy, until the attacks they held are gone. So nothing can dart out of a tunnel, bite and be gone for free.
 */
function overwatchFire(g: Game, e: Unit) {
  if (g.phase !== "dm" || e.side !== "enemy" || !g.room) return;
  const r = g.room;
  for (const h of liveHeroes(g)) {
    if (!h.overwatch || h.actions <= 0 || h.status.asleep) continue;
    if (!g.units.includes(e) || e.hp <= 0 || e.burrowed || e.ambush || e.isObject) return;
    if (h.watched?.includes(e.id)) continue;
    if (h.status.charmed && hasTag(e, "charmer")) continue; // the Whisper holds a held shot as it holds any other
    if (!visibleSet(g).has(e.pos.y * r.w + e.pos.x)) continue;
    const def = watchAttack(g, h, e);
    if (!def) continue;
    h.actions--;
    h.watched = [...(h.watched ?? []), e.id];
    emit({ t: "text", pos: h.pos, msg: "Overwatch!", color: "#ffe9a0" });
    log(g, `${h.name} was waiting for that: ${def.name} on the ${e.name}.`);
    attackAbility(g, h, def, e);
  }
}

/** What running from a fight costs: a share of each standing hero's health, and a share of what this delve has brought in. */
export const FLEE = { hurt: 0.25, loot: 0.25, pack: 2 };

/** A hero's player turns Overwatch on or off, or calls for (or against) the party fleeing. Null, or why not. */
function stanceStep(g: Game, u: Unit, a: Extract<Action, { type: "overwatch" | "flee" }>): string | null {
  if (!isHero(u)) return "Only a hero can do that.";
  if (!g.room || g.phase !== "players") return "Only in the party's own turn of a fight.";
  if (a.type === "overwatch") {
    u.overwatch = a.on;
    emit({ t: "text", pos: u.pos, msg: a.on ? "On overwatch" : "Overwatch off", color: "#ffe9a0" });
    return null;
  }
  u.flee = a.on;
  const up = liveHeroes(g), yes = up.filter((h) => h.flee).length;
  emit({ t: "text", pos: u.pos, msg: a.on ? "Run!" : "Stands fast", color: a.on ? "#ffb070" : "#cfe0ff" });
  log(g, a.on ? `${u.name} calls for the party to run (${yes} of ${up.length} agree).` : `${u.name} will stand and fight.`);
  if (a.on && yes === up.length) fleeFight(g);
  return null;
}

/**
 * Everyone still standing has called for it: the party runs. Asked whenever an action has been settled in the party's
 * turn, because the one who would not run may have fallen since (2026-12-28: until then only a fresh call was counted,
 * so three who had called it stood there until one of them took the call back and made it again).
 */
function fleeIfAllCall(g: Game) {
  if (g.phase !== "players" || !g.room || !g.delve) return;
  const up = liveHeroes(g);
  if (up.length && up.every((h) => h.flee)) fleeFight(g);
}

/** The whole party has called it: they break off and run. It costs blood on the way out and part of what they carried. */
function fleeFight(g: Game) {
  const d = g.delve!, c = g.campaign;
  for (const h of liveHeroes(g)) {
    const n = Math.min(h.hp - 1, Math.ceil(h.maxHp * FLEE.hurt));
    if (n <= 0) continue;
    h.hp -= n;
    emit({ t: "hit", id: h.id, pos: h.pos, amount: n, type: "slashing" });
    const hs = g.ledger.heroStats[h.templ] ?? (g.ledger.heroStats[h.templ] = emptyStats());
    hs.damageTaken += n;
  }
  const kept = Math.max(0, g.ledger.reagents - (g.ledger.flags.tonic ?? 0));
  const lostGold = Math.min(Math.max(0, c.inventory.gold), Math.floor(g.ledger.gold * FLEE.loot));
  const lostReag = Math.min(Math.max(0, c.inventory.reagents), Math.floor(kept * FLEE.loot) + FLEE.pack);
  c.inventory.gold -= lostGold;
  c.inventory.reagents -= lostReag;
  g.ledger.gold = Math.max(0, g.ledger.gold - lostGold);
  g.ledger.reagents = Math.max(0, g.ledger.reagents - lostReag);
  const line = `Running cost every hero still standing a quarter of their health, and the party ${lostGold.toLocaleString("en-US")} gold and ${lostReag} reagent${lostReag === 1 ? "" : "s"} dropped on the way out.`;
  g.ledger.lines.push(line);
  log(g, `The party breaks off and runs for it. ${line}`);
  emit({ t: "banner", text: "THE PARTY FLEES" });
  for (const h of heroes(g)) delete h.flee;
  d.result = "retreat";
  d.fled = true;
  g.phase = "delveEnd";
  finalizeDelve(g);
}

// ================================================================ the lich and his phylactery
// The lich is the one who fights; the phylactery is the one that has to die. It drops beside the tile he is placed
// on. At 0 HP he collapses (he leaves the board, kept whole inside the phylactery) and reforms next to it when the
// hive's turn begins two rounds later. Break the phylactery and he is gone for good, standing or not.
export const LICH = { reformAfter: 2, reformHp: 0.5, ward: 0.5 };
export const phylacteryOf = (g: Game, lich: Unit) => g.units.find((p) => hasTag(p, "phylactery") && p.owner === lich.id && p.hp > 0);
export const lichOf = (g: Game, ph: Unit) => (ph.owner ? g.units.find((u) => u.id === ph.owner && u.hp > 0) : undefined);

function dropPhylactery(g: Game, lich: Unit): Unit | null {
  const r = g.room!;
  const near = (a: Pos, b: Pos) => dist(a, lich.pos) - dist(b, lich.pos);
  const all = freeAdjacent(g, lich.pos, 3).sort(near);
  // not on a tunnel mouth (it would plug the tunnel) and not in a hazard, if there is anywhere else
  const spot = all.find((p) => tileAt(g, p)!.t === "sand" && !r.mouths.some((m) => samePos(m, p))) ?? all[0];
  if (!spot) return null;
  const ph = createUnit(g, "phylactery", spot);
  ph.owner = lich.id;
  g.units.push(ph);
  emit({ t: "spawn", id: ph.id, pos: ph.pos, templ: ph.templ });
  log(g, `${lich.name}'s phylactery drops beside him. It is what has to be destroyed.`);
  return ph;
}

function collapseLich(g: Game, lich: Unit, ph: Unit) {
  g.units = g.units.filter((x) => x !== lich);
  delete lich.grabBy; // (nothing holds what is not there: his statuses go just below)
  lich.hp = 0;
  lich.status = {};
  lich.taunt = undefined;
  lich.hidden = false;
  delete lich.ambush;
  ph.husk = lich;
  ph.reform = g.round + LICH.reformAfter;
  emit({ t: "death", id: lich.id, pos: lich.pos, templ: lich.templ, collapse: true });
  emit({ t: "text", pos: lich.pos, msg: "Collapses!", color: "#b58ae8" });
  emit({ t: "arc", from: { ...lich.pos }, to: { ...ph.pos } });
  log(g, `${lich.name} collapses into grubs and dust. His phylactery still burns: he reforms beside it in ${LICH.reformAfter} rounds unless it is broken. While he is down it takes full damage.`);
}

/** The hive's turn begins: a collapsed lich whose time has come reforms beside his phylactery, and acts this turn. */
function reformLiches(g: Game) {
  for (const ph of g.units.filter((u) => u.husk && u.hp > 0)) {
    if (g.round < (ph.reform ?? 0)) continue;
    const spot = freeAdjacent(g, ph.pos, 5).sort((a, b) => dist(a, ph.pos) - dist(b, ph.pos))[0];
    if (!spot) { ph.reform = g.round + 1; continue; } // walled in on every side: he tries again next round
    const lich = ph.husk!;
    ph.husk = undefined;
    ph.reform = undefined;
    lich.pos = { ...spot };
    lich.hp = Math.ceil(lich.maxHp * LICH.reformHp);
    lich.status = {};
    g.units.push(lich);
    emit({ t: "arc", from: { ...ph.pos }, to: { ...spot } });
    emit({ t: "spawn", id: lich.id, pos: lich.pos, templ: lich.templ, reform: true });
    emit({ t: "text", pos: lich.pos, msg: "Reforms!", color: "#b58ae8" });
    emit({ t: "shake", amount: 6 });
    log(g, `${lich.name} pours back together beside his phylactery, at ${lich.hp} HP.`);
  }
}

function breakPhylactery(g: Game, src: Unit | null, ph: Unit) {
  emit({ t: "burst", pos: ph.pos, color: "#b58ae8", radius: 2 });
  emit({ t: "text", pos: ph.pos, msg: "Shattered!", color: "#e8d0ff" });
  emit({ t: "shake", amount: 8 });
  const lich = ph.owner ? unitById(g, ph.owner) : undefined;
  if (lich && lich.hp > 0) {
    log(g, `The phylactery shatters. ${lich.name} has nothing left to come back to.`);
    lich.hp = 0;
    kill(g, src, lich); // it is no longer on the board, so this time he dies
    return;
  }
  const h = ph.husk;
  ph.husk = undefined;
  if (!h) { log(g, "The phylactery shatters."); return; }
  // he was lying collapsed inside it: this is his death
  const cr = TEMPLATES[h.templ].cr;
  const purse = h.purse && cr !== undefined ? rollGold(g, "carried", cr) : 0;
  if (purse) {
    gainGold(g, purse);
    emit({ t: "loot", pos: ph.pos, kind: "gold", amount: purse, quiet: true });
  }
  emit({ t: "death", id: h.id, pos: ph.pos, templ: h.templ, big: true });
  log(g, `The phylactery shatters, and ${h.name} is unmade with it.${purse ? ` He was carrying ${purse.toLocaleString("en-US")} gold.` : ""}`);
  if (src && isHero(src)) {
    const hs = g.ledger.heroStats[src.templ] ?? (g.ledger.heroStats[src.templ] = emptyStats());
    hs.kills++;
  }
  g.ledger.killsByTempl[h.templ] = (g.ledger.killsByTempl[h.templ] ?? 0) + 1;
}

// ================================================================ the Clockwork Warden
// It never acts at once. Each turn it runs what was queued the round before, takes a short step, and queues the next
// two instructions, which lock to the tiles they will hit and are shown to everyone (shared/program.ts has the
// shapes). The locked tiles are what gets hit, wherever the Warden has been shoved to in the meantime.
export const gridOf = (g: Game): Grid => ({
  solid: (x, y) => { const t = tileAt(g, { x, y }); return !t || t.t === "wall"; },
  tall: (x, y) => tileAt(g, { x, y })?.t === "climb",
  pit: (x, y) => tileAt(g, { x, y })?.t === "pit",
  sand: (x, y) => tileAt(g, { x, y })?.t === "dune",
});

/** Put an instruction on the Warden's queue. Returns a sentence when it cannot be queued. Spends nothing. */
export function queueInstr(g: Game, u: Unit, def: AbilityDef, target?: Pos): string | null {
  if (!hasTag(u, "program") || def.kind !== "program") return "Only the Warden runs a program.";
  const prog = u.program ?? (u.program = []);
  if (prog.length >= PROGRAM_SLOTS) return "Its program is full. Rewrite to start again.";
  const p = def.param;
  if (p.op !== "beam" && prog.some((i) => i.id === def.id)) return `${def.name} is already queued.`;
  const shape = programShape(p.op, p, programOrigin(u.pos, prog), target, gridOf(g));
  if (typeof shape === "string") return shape;
  if (prog.some((i) => i.id === def.id && i.dir === shape.dir && i.tiles[0] && shape.tiles[0] && samePos(i.tiles[0], shape.tiles[0]))) return "That beam is already queued.";
  // once the hive has its gears, the last instruction of the round comes out as noise
  const hidden = prog.length === PROGRAM_SLOTS - 1 && u.hp <= u.maxHp * GLITCH_HIDE;
  const ins: Instr = { id: def.id, tiles: shape.tiles };
  if (shape.dir !== undefined) ins.dir = shape.dir;
  if (shape.end) ins.end = shape.end;
  if (hidden) ins.hidden = true;
  if (p.op === "repair") ins.hpAt = u.hp;
  prog.push(ins);
  return null;
}

/**
 * The journal line for a finished program. Written when the hive's turn ends (and when combat begins), never while the
 * DM is still drafting. Everyone reads the journal, so an unreadable order stays unreadable there too.
 */
function announce(g: Game, u: Unit) {
  const prog = u.program ?? [];
  if (!prog.length) return;
  const words = prog.map((i, n) => `${n + 1} ${i.hidden ? "an order nobody can read" : ABILITIES[i.id].name.toUpperCase() + (i.dir !== undefined ? " " + DIR_NAMES[i.dir] : "")}`);
  log(g, `${u.name} announces: ${words.join(", ")}.`);
  emit({ t: "sfx", name: "progannounce", pos: { ...u.pos }, id: u.id }); // the orders chatter out (heard only with a recording)
}

/** Fill whatever the DM left empty: the Warden picks for itself, by where the heroes stand now. */
export function autoProgram(g: Game, u: Unit) {
  if (!alive(u) || !hasTag(u, "program")) return;
  const grid = gridOf(g);
  const tried = new Set<string>();
  for (let guard = 0; guard < 12 && (u.program?.length ?? 0) < PROGRAM_SLOTS; guard++) {
    const prog = u.program ?? [];
    const from = programOrigin(u.pos, prog);
    const hs = liveHeroes(g);
    if (!hs.length) return;
    const queued = (id: string) => prog.some((i) => i.id === id);
    const usesLeft = (id: string) => (ABILITIES[id].uses ? u.uses[id] ?? 0 : 1);
    const on = (tiles: Pos[]) => hs.filter((h) => tiles.some((t) => samePos(t, h.pos))).length;
    const nearest = [...hs].sort((a, b) => dist(a.pos, from) - dist(b.pos, from))[0];
    const cands: { id: string; target?: Pos; score: number }[] = [];
    const shapeOf = (id: string, target?: Pos) => {
      const s = programShape(ABILITIES[id].param.op, ABILITIES[id].param, from, target, grid);
      return typeof s === "string" ? null : s;
    };
    if (!queued("progRepair") && usesLeft("progRepair") > 0 && u.hp < u.maxHp * 0.6) cands.push({ id: "progRepair", score: 5 });
    const clampN = on(shapeOf("progClamp")?.tiles ?? []);
    if (!queued("progClamp") && clampN) cands.push({ id: "progClamp", score: 6 });
    const slamN = on(shapeOf("progSlam")?.tiles ?? []);
    if (!queued("progSlam") && slamN) cands.push({ id: "progSlam", score: 3 + 1.5 * slamN });
    for (let d = 0; d < 4; d++) {
      const target = { x: from.x + [1, 0, -1, 0][d], y: from.y + [0, 1, 0, -1][d] };
      const s = shapeOf("progBeam", target);
      if (s && on(s.tiles)) cands.push({ id: "progBeam", target, score: 2 + 2 * on(s.tiles) });
    }
    if (!queued("progMarch") && dist(nearest.pos, from) > 4) {
      const s = shapeOf("progMarch", nearest.pos);
      if (s) cands.push({ id: "progMarch", target: nearest.pos, score: 2.2 + 2 * on(s.tiles) });
    }
    if (!queued("progAssemble") && usesLeft("progAssemble") > 0 && enemies(g).filter((e) => e.templ === "drone").length < 3) {
      // (off its own row and column, so a drone is never built in the path of its Beam or its March)
      const spot = freeAdjacent(g, from, 3).filter((p) => p.x !== from.x && p.y !== from.y).sort((a, b) => dist(a, nearest.pos) - dist(b, nearest.pos))[0];
      if (spot) cands.push({ id: "progAssemble", target: spot, score: 2.5 });
    }
    // nothing better: fire down the line the nearest hero is closest to, close the distance, or guard itself. (Slam and
    // Clamp can always be queued, so a slot is never left empty.)
    cands.push({ id: "progBeam", target: nearest.pos, score: 1 });
    if (!queued("progMarch")) cands.push({ id: "progMarch", target: nearest.pos, score: 0.9 });
    if (!queued("progSlam")) cands.push({ id: "progSlam", score: 0.7 });
    if (!queued("progClamp")) cands.push({ id: "progClamp", score: 0.6 });
    const pickC = cands.filter((c) => !tried.has(c.id + JSON.stringify(c.target ?? ""))).sort((a, b) => b.score - a.score)[0];
    if (!pickC) return;
    tried.add(pickC.id + JSON.stringify(pickC.target ?? ""));
    const def = ABILITIES[pickC.id];
    if (queueInstr(g, u, def, pickC.target) === null && def.uses) u.uses[def.id] = Math.max(0, (u.uses[def.id] ?? 0) - 1);
  }
}

/** Move a unit off a tile to the nearest free one that is not in `avoid` (the path of a March). */
function knockAside(g: Game, v: Unit, avoid: Pos[]): boolean {
  const spot = freeAdjacent(g, v.pos, 3)
    .filter((p) => !avoid.some((a) => samePos(a, p)) && isFinite(stepCost(g, v, p.x, p.y)))
    .sort((a, b) => dist(a, v.pos) - dist(b, v.pos))[0];
  if (!spot) return false;
  emit({ t: "move", id: v.id, path: [{ ...v.pos }, { ...spot }], slide: true });
  v.pos = { ...spot };
  if (alive(v)) enterTile(g, v);
  return true;
}

/** The hive's turn begins: the Warden runs what it announced, in order, on the tiles each instruction was locked to. */
function runProgram(g: Game, u: Unit) {
  const prog = u.program ?? [];
  u.program = [];
  const heroesOn = (tiles: Pos[]) => g.units.filter((h) => isHero(h) && alive(h) && !h.burrowed && tiles.some((t) => samePos(t, h.pos)));
  prog.forEach((ins, slot) => {
    if (!alive(u) || !g.units.includes(u)) return;
    const def = ABILITIES[ins.id];
    const p = def.param;
    emit({ t: "program", id: u.id, op: p.op, name: def.name, slot, tiles: ins.tiles, from: { ...u.pos }, dir: ins.dir });
    log(g, `${u.name} runs ${def.name.toUpperCase()}.`);
    switch (p.op) {
      case "beam": {
        const roll = rollDice(g, p.dmg);
        for (const v of heroesOn(ins.tiles)) damage(g, u, v, saveRoll(g, v, p.dc) ? Math.floor(roll / 2) : roll, p.type);
        break;
      }
      case "slam": {
        emit({ t: "shake", amount: 7 });
        const roll = rollDice(g, p.dmg);
        for (const v of heroesOn(ins.tiles)) {
          const saved = saveRoll(g, v, p.dc);
          damage(g, u, v, saved ? Math.floor(roll / 2) : roll, p.type);
          if (!saved && alive(v)) shoveAway(g, u, v, p.push, false);
        }
        break;
      }
      case "clamp": {
        const v = heroesOn(ins.tiles).sort((a, b) => dist(a.pos, u.pos) - dist(b.pos, u.pos) || a.hp - b.hp)[0];
        if (!v) { emit({ t: "text", pos: u.pos, msg: "Clamps on nothing", color: "#ccc" }); break; }
        emit({ t: "arc", from: { ...u.pos }, to: { ...v.pos } });
        damage(g, u, v, rollDice(g, p.dmg), p.type);
        if (alive(v)) hold(g, v, p.dc, p.rounds, "The Warden's clamp");
        break;
      }
      case "assemble": {
        const at = ins.tiles[0];
        const blocker = at ? unitAt(g, at, true) ?? bodyAt(g, at) ?? echoAt(g, at) : undefined;
        const made = at && !blocker ? spawnUnit(g, p.templ, at) : null;
        if (!made) {
          if (at) emit({ t: "text", pos: at, msg: "Blocked!", color: "#cfe0ff" });
          log(g, blocker ? `${blocker.name} is standing where the drone should be built: nothing is assembled.` : "The assembly fails.");
        }
        break;
      }
      case "march": {
        if (u.status.restrained) { emit({ t: "text", pos: u.pos, msg: "Held: cannot march", color: "#ccc" }); break; }
        const path: Pos[] = [{ ...u.pos }];
        const roll = rollDice(g, p.dmg);
        for (const t of ins.tiles) {
          if (!alive(u) || dist(u.pos, t) !== 1) break; // shoved off its line: the march is over
          if (tileAt(g, t)?.t === "dune") break; // (a line locked before 2026-12-28 could run out over the open sand)
          const o = unitAt(g, t, true); // (an echo in the way is a phantom: the Warden walks through it and leaves it be)
          if (o && o !== u) {
            if (o.isObject || o.burrowed) break; // it will not walk through a machine, a sac or a worm in the ground
            if (isHero(o)) {
              const saved = saveRoll(g, o, p.dc);
              damage(g, u, o, saved ? Math.floor(roll / 2) : roll, p.type);
              if (alive(o)) {
                if (!knockAside(g, o, ins.tiles)) break;
                if (!saved && alive(o)) { o.status.prone = 1; emit({ t: "text", pos: o.pos, msg: "Knocked prone", color: "#ffd" }); }
              }
            } else if (!knockAside(g, o, ins.tiles)) break;
            if (unitAt(g, t, true)) break;
          }
          u.pos = { ...t };
          path.push({ ...t });
        }
        if (path.length > 1) { emit({ t: "move", id: u.id, path, slide: true }); emit({ t: "shake", amount: 5 }); }
        // (nothing stands on an echo's tile: if the march ends on one, the phantom drifts aside, unhurt)
        const under = echoAt(g, u.pos);
        if (under) {
          const spot = freeAdjacent(g, u.pos, 3).sort((a, b) => dist(a, u.pos) - dist(b, u.pos))[0];
          if (spot) { emit({ t: "move", id: under.id, path: [{ ...under.pos }, { ...spot }], slide: true }); under.pos = { ...spot }; }
        }
        break;
      }
      case "repair": {
        const lost = (ins.hpAt ?? u.hp) - u.hp;
        if (lost >= p.interrupt) {
          emit({ t: "text", pos: u.pos, msg: "Repair interrupted!", color: "#cfe0ff" });
          log(g, `The party dealt it ${lost} since it began: the repair is interrupted.`);
        } else heal(g, u, u, p.heal);
        break;
      }
    }
  });
}

// ================================================================ abilities
function spend(u: Unit, def: AbilityDef): string | null {
  const key = def.param?.group ?? def.id;
  if (def.uses) {
    if ((u.uses[key] ?? 0) <= 0) return "No uses left.";
    // (the Auditor's stare: while it is on a hero, nothing they have a limited number of answers)
    if (u.status.gazed && u.side === "hero") return "The Rotting Gaze is on you: nothing with limited uses answers until it passes.";
  }
  if (def.cost === "action") {
    if (u.actions <= 0) return "No action left.";
  } else if (def.cost === "bonus") {
    if (u.bonus <= 0) return "No bonus action left.";
  } else if (def.cost === "free") {
    if (u.free <= 0) return "No free action left.";
  }
  return null;
}
function commit(u: Unit, def: AbilityDef) {
  const key = def.param?.group ?? def.id;
  if (def.uses) u.uses[key]--;
  // (never below nothing: a hero can fall in the middle of their own attack, burned by what they struck, which
  // already left them nothing; found by the fuzzer 2026-12-01 on the Burning Rock's fire elementals)
  // Dash: every attack that is left. (Whirling Teeth gave them up before it cut, so that a kill's Stuck In attack is kept.)
  if (def.cost === "action" && def.param?.allActions) { if (def.kind !== "whirl") u.actions = 0; }
  else if (def.cost === "action") u.actions = Math.max(0, u.actions - 1);
  else if (def.cost === "bonus") u.bonus = Math.max(0, u.bonus - 1);
  else if (def.cost === "free") u.free = Math.max(0, u.free - 1);
}

function useAbility(g: Game, u: Unit, a: Extract<Action, { type: "ability" }>, byDm: boolean): string | null {
  let def = ABILITIES[a.ability];
  if (!def) return "Unknown ability.";
  if (!kitOf(u).abilities.includes(def.id)) return allAbilities(u.templ).includes(def.id) ? "Not in this shape." : "Unknown ability.";
  // Re-positioning an echo that already exists is a free action; the first conjuring costs a bonus action.
  if (def.id === "echoPlace" && echoOf(g, u)) def = { ...def, cost: "none" as any };
  if (def.param?.glitch && u.hp > u.maxHp * GLITCH_ACT) return "Only once it is below a third of its health.";
  const err0 = spend(u, def);
  if (err0) return err0;
  if (def.kind === "program") {
    // The Warden never does anything at once: this goes on its queue and runs when the hive's next turn begins.
    const e = queueInstr(g, u, def, a.target);
    if (e) return e;
    commit(u, def);
    u.moveLeft = 0; // the shapes are measured from where it stands, so it stays there
    return null;
  }

  let tgtUnit = a.targetUnit ? unitById(g, a.targetUnit) : a.target ? unitAt(g, a.target) ?? bodyAt(g, a.target) : undefined;
  if ((def.kind === "heal" || def.kind === "revive") && a.target && !a.targetUnit) {
    // A fallen ally often has a monster standing over them: healing aimed at that tile is meant for the ally.
    const body = bodyAt(g, a.target);
    if (body && body.side === u.side && (!tgtUnit || tgtUnit.side !== u.side)) tgtUnit = body;
  }
  // An ambusher that has not shown itself is not there to be aimed at, whatever tile or id a browser names.
  if (!byDm && u.side === "hero" && tgtUnit && tgtUnit.side === "enemy" && tgtUnit.ambush) tgtUnit = undefined;
  let err: string | null = null;

  switch (def.kind) {
    case "attack": {
      if (!tgtUnit || tgtUnit.hp <= 0 && !tgtUnit.down) return "Pick a target.";
      if (tgtUnit.side === u.side && !byDm) return "That's an ally.";
      if (tgtUnit.down) return "Target is down.";
      if (tgtUnit.burrowed) return "Target is underground.";
      if (!byDm && u.side === "hero" && tgtUnit.hidden) return "Can't target that.";
      if (u.status.charmed && hasTag(tgtUnit, "charmer")) return "The Whisper is in your head: you cannot bring yourself to strike it this turn.";
      err = attackAbility(g, u, def, tgtUnit);
      // a pack that guards whoever it struck at answers first; if none does, Sutha may (if it stood beside her and went for somebody else)
      if (!err && u.side === "enemy" && !guardBite(g, u, tgtUnit)) sentinelStrike(g, u, tgtUnit);
      break;
    }
    case "aoe":
    case "aoeSelf": {
      const center = def.kind === "aoeSelf" ? { ...u.pos } : a.target;
      if (!center) return "Pick a tile.";
      if (def.kind === "aoe") {
        if (dist(u.pos, center) > def.range) return "Out of range.";
        if (def.needsLos && !los(g, u.pos, center)) return "No line of sight.";
      }
      const p = def.param;
      const radius = def.radius ?? 2;
      u.hidden = false;
      if (u.burrowed) erupt(g, u);
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...center }, books: p.books ?? 0, aoe: true, radius, type: p.type });
      emit({ t: "burst", pos: center, color: p.color ?? (p.type === "fire" ? "#ff7a3a" : "#9b6ad8"), radius, boom: !!p.boom });
      emit({ t: "shake", amount: 4 });
      if (p.clearRubble) {
        // dynamite blows loose rubble flat
        for (let y = center.y - radius; y <= center.y + radius; y++)
          for (let x = center.x - radius; x <= center.x + radius; x++) {
            const tl = tileAt(g, { x, y });
            if (tl && tl.t === "rubble" && inCircle(center, { x, y }, radius)) tl.t = "sand";
          }
      }
      if (p.type === "cold") coolMagma(g, (q) => inCircle(center, q, radius)); // (a frost flask: the rock it covers sets hard)
      const roll = rollDice(g, p.dmg);
      const victims = g.units.filter((x) => x !== u && x.hp > 0 && !x.down && !x.burrowed && inCircle(center, x.pos, radius));
      // (a sweep that throws people: the farthest first, so nobody is thrown into the one behind them)
      if (p.push) victims.sort((x, y) => dist(y.pos, center) - dist(x.pos, center));
      for (const v of victims) {
        if (u.side === "enemy" && v.side === "enemy") continue;
        if (v.templ === "echo") continue;
        if (u.side === "hero" && isSpirit(v)) continue; // the party's own spells pass through Muddle's spirits
        if (def.id === "fireball" && u.mods?.carefulFire && v.side === u.side) continue; // a boon: her fire knows her friends
        if (!g.units.includes(v) || !alive(v)) continue;
        const saved = saveRoll(g, v, p.dc);
        damage(g, u, v, saved ? Math.floor(roll / 2) : roll, p.type);
        if (p.fright && !saved && alive(v) && !auraProtected(g, v)) v.status.frightened = 2;
        if (p.prone && !saved && alive(v)) { v.status.prone = 1; v.moveLeft = 0; emit({ t: "text", pos: v.pos, msg: "Knocked prone", color: "#ffd" }); }
        if (p.push && !saved && alive(v) && def.kind === "aoeSelf") shoveAway(g, u, v, p.push, true);
      }
      break;
    }
    case "heal": {
      if (!tgtUnit) return "Pick a target.";
      if (def.range && dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (tgtUnit.side !== u.side) return "Heal an ally.";
      if (tgtUnit.templ === "echo") return "Can't heal that.";
      if (tgtUnit.down && !canHealUp(g, tgtUnit)) return `${tgtUnit.name} has been down too long for healing. Only a revive will do.`;
      let amt = Math.round(rollDice(g, def.param.dice) * healMult(u));
      if (u.side === "enemy") amt = Math.floor(amt * (1 + adaptationBonus(g).heal));
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: def.param.books ?? 0, heal: true });
      heal(g, u, tgtUnit, amt);
      if (def.param.hot && alive(tgtUnit)) addHot(g, u, tgtUnit, def);
      break;
    }
    case "hot": {
      // A heal that is all trickle (Rejuvenation). It mends the standing; it cannot raise the fallen.
      if (!tgtUnit || tgtUnit.side !== u.side || tgtUnit.templ === "echo") return "Pick an ally.";
      if (def.range && dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (!alive(tgtUnit)) return `${tgtUnit.name} is down: ${def.name} cannot get anyone up. Use a heal that works at once.`;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, heal: true });
      addHot(g, u, tgtUnit, def);
      break;
    }
    case "massHeal": {
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...u.pos }, books: def.param.books, heal: true, aoe: true, radius: def.range });
      for (const v of g.units.filter((x) => isHero(x) && dist(x.pos, u.pos) <= def.range)) heal(g, u, v, Math.round(rollDice(g, def.param.dice) * healMult(u)));
      break;
    }
    case "roots": {
      // Entangling Roots: one Vir held fast, and crushed a little more each time the hive's turn begins (rootsTurn).
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick an enemy.";
      if (tgtUnit.isObject) return "Roots cannot hold that.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (tgtUnit.burrowed) return "Target is underground.";
      const p = def.param;
      u.hidden = false;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, ranged: true, type: "plant" });
      emit({ t: "burst", pos: tgtUnit.pos, color: "#4fb04a", radius: 1 });
      const roll = rollDice(g, p.dmg);
      if (saveRoll(g, tgtUnit, p.dc)) {
        damage(g, u, tgtUnit, Math.floor(roll / 2), p.type);
        emit({ t: "text", pos: tgtUnit.pos, msg: "Tears free", color: "#ccc" });
        hobble(g, tgtUnit);
        log(g, `${u.name}'s ${def.name}: ${tgtUnit.name} tears out of the roots (saved against DC ${p.dc}), slowed for a turn.`);
      } else {
        damage(g, u, tgtUnit, roll, p.type);
        if (alive(tgtUnit) && g.units.includes(tgtUnit)) {
          tgtUnit.status.restrained = Math.max(tgtUnit.status.restrained ?? 0, p.rounds);
          tgtUnit.status.rooted = p.rounds;
          tgtUnit.rootBy = u.id;
          tgtUnit.moveLeft = 0;
          emit({ t: "text", pos: tgtUnit.pos, msg: "Rooted!", color: "#8fe060" });
          log(g, `${u.name}'s ${def.name} holds ${tgtUnit.name}: restrained for ${p.rounds} rounds, crushed for ${p.dmg} each time the hive's turn begins, and every hit a friend lands on it does ${p.ally} more.`);
        }
      }
      break;
    }
    case "sunbeam": {
      // Borc's Sunbeam: three lanes of sunlight to the far wall. It burns the hive and nothing else.
      if (!a.target || samePos(a.target, u.pos)) return "Click a tile in the direction the beam should go.";
      const p = def.param;
      const tiles = laneTiles(u.pos, dirToward(u.pos, a.target), gridOf(g), p.half ?? 1);
      if (!tiles.length) return "Rock is in the way.";
      u.hidden = false;
      emit({ t: "zap", id: u.id, tiles, from: { ...u.pos }, op: "sun", color: "#ffd86a" });
      emit({ t: "shake", amount: 9 });
      const r1 = rollDice(g, p.dmg), r2 = rollDice(g, p.dmg2);
      const inIt = g.units.filter((v) => v.side === "enemy" && v.hp > 0 && !v.burrowed && tiles.some((t) => samePos(t, v.pos)));
      let burned = 0;
      for (const v of inIt) {
        if (!g.units.includes(v) || v.hp <= 0) continue;
        if (v.templ === "eggsac") { // burned to ash where it hangs: nothing crawls out
          g.units = g.units.filter((x) => x !== v);
          emit({ t: "death", id: v.id, pos: v.pos, templ: v.templ, silent: true });
          emit({ t: "text", pos: v.pos, msg: "Burned away", color: "#ffd86a" });
          burned++;
          continue;
        }
        const saved = saveRoll(g, v, p.dc);
        damage(g, u, v, saved ? Math.floor(r1 / 2) : r1, p.type);
        if (v.hp > 0 && g.units.includes(v)) damage(g, u, v, saved ? Math.floor(r2 / 2) : r2, p.type2);
        if (saved) hobble(g, v);
      }
      log(g, `${u.name}'s ${def.name} burns down the room: ${inIt.length - burned} Vir caught in it${burned ? `, and ${burned} egg sac${burned === 1 ? "" : "s"} burned to ash` : ""}.`);
      break;
    }
    case "gunLine": {
      // The Felis Margarita's swivel gun (bought at Midhaven): one shot a fight, by whoever stands at it.
      const gun = g.room!.gun;
      if (!gun) return "There is no gun aboard.";
      if (dist(u.pos, gun) > 1) return "Stand at the swivel gun to fire it.";
      if (!a.target || samePos(a.target, gun)) return "Click a tile in the direction to fire.";
      const tiles = laneTiles(gun, dirToward(gun, a.target), gridOf(g), 0);
      if (!tiles.length) return "Something solid is in the way.";
      u.hidden = false;
      emit({ t: "zap", id: u.id, tiles, from: { ...gun }, op: "gun", color: "#ffd27a" });
      const roll = rollDice(g, def.param.dmg);
      const inIt = g.units.filter((v) => v.side === "enemy" && v.hp > 0 && !v.burrowed && tiles.some((t) => samePos(t, v.pos)));
      for (const v of inIt) if (g.units.includes(v) && v.hp > 0) damage(g, u, v, roll, def.param.type);
      log(g, `${u.name} fires the swivel gun: ${inIt.length ? `${inIt.length} caught in the shot` : "it hits nothing"}.`);
      break;
    }
    case "grapple": {
      // The arcanomechanic grappling hook (the DM's item): a high place within 7, then any spot within 7 of that.
      if (!a.target) return "Click where to land.";
      if (u.status.restrained) return "You are restrained.";
      const r = g.room!;
      // (what the party has seen: the same tiles a player's screen shows, whoever is driving the hero)
      const seen = visibleSet(g);
      const known = (x: number, y: number) => !!r.explored[y * r.w + x] || seen.has(y * r.w + x);
      const unknownBetween = (p: Pos, q: Pos) => between(p, q).some((t) => !known(t.x, t.y));
      const anchor = grappleAnchor(u.pos, a.target, {
        w: r.w, h: r.h,
        // in the hive a tall wall; under the open sky anything that stands up from the deck or the rock
        high: (x, y) => { const t = r.tiles[y * r.w + x].t; return known(x, y) && (t === "climb" || (!!r.open && t === "wall")); },
        stand: (x, y) => {
          const t = r.tiles[y * r.w + x].t, q = { x, y };
          if (!known(x, y) || t === "wall" || (t === "climb" && !isClimber(u)) || !overGapOk(u, t)) return false;
          return !unitAt(g, q, true) && !bodyAt(g, q) && !echoAt(g, q);
        },
        clear: (p, q) => los(g, p, q) && !unknownBetween(p, q),
      });
      if (!anchor) return "The hook finds nothing that gets you there. It needs a high place within 7 tiles that you can throw to, and a landing within 7 tiles of that.";
      const from = { ...u.pos }, to = { ...a.target };
      const line = (p: Pos, q: Pos) => { const n = Math.max(1, dist(p, q)), out: Pos[] = []; for (let i = 1; i <= n; i++) out.push({ x: Math.round(p.x + ((q.x - p.x) * i) / n), y: Math.round(p.y + ((q.y - p.y) * i) / n) }); return out; };
      emit({ t: "arc", from, to: { ...anchor } });
      emit({ t: "sfx", name: "dash", special: def.id, pos: from, id: u.id }); // the hook's own recording, else a dash
      emit({ t: "move", id: u.id, path: [from, ...line(from, anchor), ...line(anchor, to)], slide: true });
      u.pos = to;
      delete u.status.sunk; // lifted clear
      enterTile(g, u);
      break;
    }
    case "translocate": {
      // Zaxon's misty step: any open tile he can see within range. It is not a walk, so nothing in between matters.
      if (!a.target) return "Click where to step out.";
      const r = g.room!, to = { ...a.target };
      if (to.x < 0 || to.y < 0 || to.x >= r.w || to.y >= r.h) return "Pick a tile.";
      if (samePos(to, u.pos)) return "You are already there.";
      if (dist(u.pos, to) > def.range) return "Out of range.";
      if (!visibleSet(g).has(to.y * r.w + to.x) || !los(g, u.pos, to)) return "You can only step to a tile you can see.";
      const t = r.tiles[to.y * r.w + to.x].t;
      if (t === "wall" || (t === "climb" && !isClimber(u))) return "Solid rock.";
      if (!overGapOk(u, t)) return t === "dune" ? "The open sand would swallow you." : "Nothing to stand on there.";
      if (unitAt(g, to, true) || bodyAt(g, to) || echoAt(g, to)) return "Someone is already there.";
      const from = { ...u.pos };
      const freed = !!u.status.restrained || !!u.status.sunk;
      delete u.status.restrained;
      delete u.status.sunk;
      u.pos = to;
      emit({ t: "tele", id: u.id, ability: def.id, from, to: { ...to } }); // its own recording if there is one, else "tele"
      if (freed) emit({ t: "text", pos: to, msg: "Slips free", color: "#cfe8ff" });
      if (freed) log(g, `${u.name} slips out of what held him.`); // (the usual "uses Translocate" line follows)
      enterTile(g, u);
      break;
    }
    case "recycle": {
      // Borc's Recycle: 1d6 of the reagents the party holds each stretch into two. The extra ones are reagents like any other.
      const inv = g.campaign.inventory;
      if (inv.reagents <= 0) return "No reagents to recycle. Harvest some Vir remains first.";
      const roll = rollDice(g, def.param.dice), n = Math.min(roll, inv.reagents);
      inv.reagents += n;
      g.ledger.reagents += n;
      emit({ t: "burst", pos: u.pos, color: "#8fe060", radius: 1 });
      emit({ t: "text", pos: u.pos, msg: `+${n} tonic${n === 1 ? "" : "s"}`, color: "#9be04a" });
      emit({ t: "sfx", name: "tonic", special: def.id, pos: u.pos, id: u.id }); // its own recording if there is one, else the tonic's
      log(g, `${u.name} recycles (rolled ${roll}): ${n} of the party's reagents stretch into two. The pack holds ${inv.reagents} now.`);
      break;
    }
    case "revive": {
      // Zidrani's Last Page: raises a fallen ally however long they have been down.
      if (!tgtUnit || tgtUnit.side !== u.side || tgtUnit.templ === "echo") return "Pick a fallen ally.";
      if (!tgtUnit.down) return `${tgtUnit.name} is still standing.`;
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: def.param.books ?? 0, heal: true });
      emit({ t: "sfx", name: "bless", pos: tgtUnit.pos, id: tgtUnit.id });
      log(g, `${u.name} turns the last page. ${tgtUnit.name} draws breath again!`);
      heal(g, u, tgtUnit, Math.ceil(tgtUnit.maxHp * (def.param.pct ?? 0.4)), { revive: true });
      break;
    }
    case "surge": {
      // Knife Handle's Action Surge: a second round of attacks, once per room.
      const more = kitOf(u).actions;
      u.actions += more;
      emit({ t: "text", pos: u.pos, msg: "Action Surge!", color: "#ffd25a" });
      emit({ t: "burst", pos: u.pos, color: "#ffd25a", radius: 1 });
      emit({ t: "sfx", name: "surge", pos: u.pos, id: u.id });
      log(g, `${u.name} surges: ${more} more attacks this turn.`);
      break;
    }
    case "disarm": {
      // Fahar's Deft Hands: remove a trap, or make one tile of acid, quicksand, spores or vapor safe.
      if (!a.target) return "Pick a tile.";
      if (dist(u.pos, a.target) > def.range) return "Too far. Get within 2 tiles.";
      const r = g.room!;
      const tile = tileAt(g, a.target);
      if (!tile) return "Pick a tile.";
      const trap = r.traps.find((t) => samePos(t.pos, a.target!));
      const fxHere = r.fx.filter((f) => samePos(f.pos, a.target!) && !f.by); // a friend's plants and spirits are not a hazard to clear
      let what = "";
      if (trap) {
        r.traps = r.traps.filter((t) => t !== trap);
        what = `disarms the ${TRAP_COSTS[trap.kind].name.toLowerCase()}`;
      } else if (tile.t === "quicksand" || tile.t === "acid") {
        what = tile.t === "acid" ? "neutralises the acid" : "packs the quicksand firm";
        tile.t = "sand";
        r.fx = r.fx.filter((f) => !fxHere.includes(f));
      } else if (fxHere.length) {
        r.fx = r.fx.filter((f) => !fxHere.includes(f));
        what = "clears the air";
      } else return "Nothing to disarm there.";
      emit({ t: "text", pos: a.target, msg: trap ? "Disarmed" : "Made safe", color: "#bfe8a0" });
      emit({ t: "burst", pos: a.target, color: "#bfe8a0", radius: 1 });
      emit({ t: "sfx", name: "disarm", pos: a.target });
      log(g, `${u.name} ${what}.`);
      break;
    }
    case "bless": {
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...u.pos }, books: def.param.books, heal: true, aoe: true, radius: def.range });
      for (const v of g.units.filter((x) => isHero(x) && alive(x) && dist(x.pos, u.pos) <= def.range)) {
        v.status.blessed = 3;
        emit({ t: "text", pos: v.pos, msg: "Blessed", color: "#ffeaa0" });
      }
      break;
    }
    case "bind": {
      if (!tgtUnit || tgtUnit.side === u.side) return "Pick an enemy.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (tgtUnit.burrowed) return "Target is underground.";
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: def.param.books, ranged: true });
      if (saveRoll(g, tgtUnit, def.param.dc)) {
        emit({ t: "text", pos: tgtUnit.pos, msg: "Resisted", color: "#ccc" });
        log(g, `${u.name}'s ${def.name}: ${tgtUnit.name} tears through the pages (saved against DC ${def.param.dc}).`);
      } else {
        tgtUnit.status.restrained = Math.max(tgtUnit.status.restrained ?? 0, 2);
        tgtUnit.moveLeft = 0;
        emit({ t: "text", pos: tgtUnit.pos, msg: "Restrained!", color: "#d9a8ff" });
        emit({ t: "burst", pos: tgtUnit.pos, color: "#d9a8ff", radius: 1 });
        log(g, `${u.name}'s ${def.name} wraps ${tgtUnit.name}: restrained for 2 rounds (cannot move, 2 easier to hit).`);
      }
      break;
    }
    case "lore": {
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...u.pos }, books: 6, heal: true, aoe: true, radius: def.range });
      let n = 0;
      for (const e of enemies(g)) {
        if (dist(e.pos, u.pos) <= def.range) {
          e.scanned = true;
          if (e.burrowed || e.ambush) { e.status.revealed = 2; e.ambush = false; }
          n++;
        }
      }
      for (const t of g.room!.traps) if (dist(t.pos, u.pos) <= (def.param?.trapRange ?? 6)) t.revealed = true;
      log(g, `${u.name} reads the hive: ${n} foe${n === 1 ? "" : "s"} laid bare.`);
      break;
    }
    case "bounty": {
      // The Commodore names a hero: every pirate is better to hit them for a few rounds.
      const t = a.targetUnit ? unitById(g, a.targetUnit) : undefined;
      if (!t || !alive(t) || t.side === u.side) return "Pick an enemy.";
      if (dist(u.pos, t.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, t.pos)) return "No line of sight.";
      t.status.bounty = def.param.turns;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...t.pos }, books: 0 });
      emit({ t: "text", pos: t.pos, msg: "A price on your head!", color: "#ffcf7a" });
      log(g, `${u.name} puts a price on ${t.name}'s head: every pirate is ${def.param.atk} better to hit them for ${def.param.turns} rounds.`);
      break;
    }
    case "breathLine": {
      // a blue dragon's lightning (and a wyrmling's, and a dragonborn's): a straight line from it toward the tile picked
      if (!a.target || samePos(a.target, u.pos)) return "Pick a tile to breathe toward.";
      const tiles = breathTiles(g, u.pos, a.target, def.param.len);
      if (!tiles.length) return "Rock is in the way.";
      if (u.burrowed) erupt(g, u);
      u.hidden = false;
      breathe(g, u, def, tiles);
      break;
    }
    case "glassRoad": {
      // the Stormglass Scale (Entheranax's relic): a line of open sand fused into glass
      if (!a.target || samePos(a.target, u.pos)) return "Pick a tile.";
      const tiles = breathTiles(g, u.pos, a.target, def.param.len);
      if (!tiles.some((p) => tileAt(g, p)?.t === "dune")) return "There is no open sand on that line.";
      emit({ t: "zap", id: u.id, tiles, from: { ...u.pos }, op: "breath", color: "#bfe8ff" });
      emit({ t: "sfx", name: "eldritchblast", special: ["relicGlass", "lightningBreath"], pos: u.pos, id: u.id });
      const n = glassOver(g, tiles);
      log(g, `${u.name} holds up the Stormglass Scale: ${n} tile${n === 1 ? "" : "s"} of open sand fuse into glass.`);
      break;
    }
    case "layTrap": {
      // a kobold of the Scale lays a snare beside itself: hidden like any trap, but everyone saw it kneel
      const r = g.room!;
      const spots = freeAdjacent(g, u.pos, 1).filter((p) => tileAt(g, p)?.t === "sand" && !r.traps.some((t) => samePos(t.pos, p))
        && !r.items.some((i) => samePos(i.pos, p)) && !r.start.some((s) => samePos(s, p)) && !r.mouths.some((m) => samePos(m, p)));
      if (!spots.length) return "No room to lay it.";
      const foe = partyUnits(g).sort((x, y) => dist(x.pos, u.pos) - dist(y.pos, u.pos))[0];
      const at = foe ? spots.sort((x, y) => dist(x, foe.pos) - dist(y, foe.pos))[0] : spots[0];
      r.traps.push({ id: newId(g, "trap"), pos: { ...at }, kind: def.param.trap as TrapKind, revealed: false });
      emit({ t: "text", pos: u.pos, msg: "Lays a snare", color: "#ffd25a" });
      emit({ t: "sfx", name: "click", special: def.id, pos: u.pos, id: u.id });
      log(g, `The ${u.name} kneels and lays something on the rock beside it.`);
      break;
    }
    case "callDragon": {
      // the bargain: Entheranax comes up where the party asks, and fights for them for four rounds (ENTHERANAX)
      const dr = g.campaign.chart?.dragon;
      if (!dr?.paid || dr.called || dr.dead) return "There is no bargain to call on.";
      if (!isHero(u)) return "Only one of the party can call him.";
      if (g.units.some((x) => x.hired !== undefined)) return "He is already here.";
      if (!a.target) return "Pick where he comes up.";
      const why = callSpotError(g, u, a.target);
      if (why) return why;
      const d = createUnit(g, "entheranax", a.target);
      d.side = "hero";
      d.id = "entheranax";
      d.manual = false;
      d.tags.push("hired");
      d.hired = g.round + ENTHERANAX.rounds;
      resetTurn(d);
      g.units.push(d);
      dr.called = true;
      emit({ t: "spawn", id: d.id, pos: d.pos, templ: d.templ });
      emit({ t: "burst", pos: d.pos, color: "#8fd8ff", radius: 2 });
      emit({ t: "banner", text: "ENTHERANAX ANSWERS" });
      emit({ t: "shake", amount: 8 });
      log(g, `${u.name} calls in the bargain. The ground heaves, and Entheranax comes up out of it, shaking off the sand: "Four rounds," he says. "I keep my word." Any of the party may move him.`);
      break;
    }
    case "layGun": {
      // A gun crew lays its gun on a line across the deck and fires at once. (Until 2026-12-22 the gun was laid one
      // turn and fired the next, so the party simply stepped off the line: the DM asked for it to just fire.)
      if (!a.target) return "Pick a tile.";
      if (dist(u.pos, a.target) > def.range) return "Out of range.";
      const tiles = gunLine(g, a.target, def.param.len);
      if (!tiles.length) return "Nothing to lay the gun on there.";
      u.program = [{ id: def.id, tiles }];
      fireGuns(g, u);
      break;
    }
    case "rally": {
      // A captain's shout: everyone on her side within reach fights better for a couple of rounds.
      const p = def.param;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...u.pos }, books: 0 });
      for (const e of g.units) {
        if (e.side !== u.side || !alive(e) || e.isObject || dist(e.pos, u.pos) > def.range) continue;
        e.status.rallied = p.turns;
        emit({ t: "text", pos: e.pos, msg: "Rallied", color: "#ffcf7a" });
      }
      break;
    }
    case "hide": {
      for (const e of enemies(g)) if (dist(e.pos, u.pos) <= 1 && !e.burrowed) return "An enemy is too close to hide.";
      if (enemies(g).some((e) => hasTag(e, "sentinel") && alive(e) && dist(e.pos, u.pos) <= SENTINEL_SIGHT)) return `A sentinel is watching: nothing hides within ${SENTINEL_SIGHT} tiles of one.`;
      u.hidden = true;
      g.ledger.flags.hide = (g.ledger.flags.hide ?? 0) + 1;
      emit({ t: "text", pos: u.pos, msg: "Hidden", color: "#ccd" });
      emit({ t: "sfx", name: "hide", pos: u.pos, id: u.id });
      break;
    }
    case "dash": {
      if (u.status.restrained || u.status.rooted) return u.side === "hero" ? "You are restrained." : "It is held fast.";
      u.moveLeft += u.speed;
      emit({ t: "text", pos: u.pos, msg: "Dash!", color: "#ffd" });
      emit({ t: "sfx", name: "dash", pos: u.pos, id: u.id });
      break;
    }
    case "zone": {
      // Plant Growth: the ground itself changes for a few rounds.
      if (!a.target) return "Pick a tile.";
      if (dist(u.pos, a.target) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, a.target)) return "No line of sight.";
      const p = def.param, radius = def.radius ?? 2, r = g.room!;
      const made: Fx[] = [];
      for (let y = a.target.y - radius; y <= a.target.y + radius; y++)
        for (let x = a.target.x - radius; x <= a.target.x + radius; x++) {
          const q = { x, y };
          const tl = tileAt(g, q);
          if (!tl || tl.t === "wall" || tl.t === "climb" || isGap(tl.t) || !inCircle(a.target, q, radius)) continue;
          made.push({ id: newId(g, "fx"), kind: p.fx, pos: q, turns: p.turns, by: u.id });
        }
      if (!made.length) return "Nothing can grow there.";
      r.fx = r.fx.filter((f) => f.kind !== p.fx || !made.some((m) => samePos(m.pos, f.pos))).concat(made);
      u.hidden = false;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...a.target }, books: 0, aoe: true, radius, type: "plant" });
      emit({ t: "burst", pos: a.target, color: "#4fb04a", radius });
      emit({ t: "sfx", name: "growth", pos: a.target });
      break;
    }
    case "callSpirit": {
      // Conjure Animals and Conjure Elemental: a creature of his that walks and strikes by itself (spiritAct), and can be killed.
      if (!a.target) return "Pick a tile.";
      if (dist(u.pos, a.target) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, a.target)) return "No line of sight.";
      const p = def.param, templ: string = p.spirit;
      const on = tileAt(g, a.target)?.t;
      if (!on || on === "wall" || on === "climb") return "It cannot come up in solid rock.";
      if (!canStandOn(TEMPLATES[templ].tags, on)) return "It needs floor to stand on.";
      // (a tile somebody stands on: it comes up on the nearest free floor)
      const at = nearestFree(g, a.target, TEMPLATES[templ].tags);
      if (!at) return "There is no free floor there for it to stand on.";
      // so many at once (a boon lets a second earth spirit walk): one more, and the one out longest leaves
      const mine = spiritsOf(g, u).filter((s) => s.templ === templ);
      if (mine.length >= p.most + (templ === "earthspirit" ? u.mods?.elementals ?? 0 : 0)) dismissSpirit(g, mine[0], "replaced");
      const s = spawnUnit(g, templ, at);
      if (!s) return "There is no free floor there for it to stand on.";
      s.owner = u.id;
      if (p.boonHp && u.mods?.packDice) { s.maxHp += p.boonHp * u.mods.packDice; s.hp = s.maxHp; } // (Bigger Pack, a boon)
      if (p.rounds) s.until = g.round + p.rounds; // (gone as the players' turn begins in that round)
      resetTurn(s);
      u.hidden = false;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...at }, books: 0, aoe: true, radius: 1, type: "plant" });
      emit({ t: "burst", pos: at, color: templ === "earthspirit" ? "#c9a060" : "#7fe8d0", radius: 1 });
      if (templ === "earthspirit") emit({ t: "shake", amount: 5 }); else emit({ t: "sfx", name: "pack", pos: at });
      log(g, templ === "earthspirit" ? `${u.name} calls an earth spirit up out of the floor. It walks for ${p.rounds} rounds.` : `${u.name} calls a pack of spirit animals.`);
      spiritAct(g, s);
      break;
    }
    case "guard": {
      // Guard: the nearer pack is told to keep by a hero. Free, and as often as he likes.
      if (!tgtUnit || !isHero(tgtUnit) || !alive(tgtUnit)) return "Pick a hero for the pack to guard.";
      const packs = packsOf(g, u), to = tgtUnit.pos;
      if (!packs.length) return "Call a pack first (Conjure Animals).";
      const s = packs.slice().sort((x, y) => dist(x.pos, to) - dist(y.pos, to) || Math.hypot(x.pos.x - to.x, x.pos.y - to.y) - Math.hypot(y.pos.x - to.x, y.pos.y - to.y))[0];
      s.ward = tgtUnit.id;
      delete s.prey;
      emit({ t: "text", pos: s.pos, msg: `Guards ${tgtUnit.name.split(" ")[0]}`, color: "#7fe8d0" });
      emit({ t: "sfx", name: "pack", pos: s.pos, id: s.id });
      log(g, `${u.name} tells a spirit pack to guard ${tgtUnit === u ? "him" : tgtUnit.name}.`);
      spiritAct(g, s);
      break;
    }
    case "shape": {
      // A change of shape. The unit stays who it is (same seat, same wounds, same uses); its kit changes. Muddle's four
      // shapes each go into every other, as often as he likes, and leaving one does something: the bear throws back
      // what is beside him, the monkey leaps, Bill sets him down (the tile clicked; his own tile to stay where he is).
      const to: string | undefined = def.param?.form || undefined;
      const ride = !!def.param?.mounted;
      if (u.form === to && !!u.mounted === ride) return to ? "Already in that shape." : "You are in your own shape.";
      const was = shapeKey(u);
      let land: Pos | undefined;
      if (def.target === "tile" && a.target && !samePos(a.target, u.pos)) {
        if (u.status.restrained || u.status.rooted) return "You are held fast: you can change shape, but only where you stand.";
        if (dist(u.pos, a.target) > def.range) return "Out of range.";
        if (!los(g, u.pos, a.target)) return "You cannot see that tile.";
        if (unitAt(g, a.target, true) || bodyAt(g, a.target) || echoAt(g, a.target)) return "Someone is already there.";
        land = { x: a.target.x, y: a.target.y };
      }
      // the tile has to hold the new shape (with no tile named at all, he is set down on the nearest that does: settle)
      const newTags = tagsInShape(u, to, ride);
      if (a.target && !canStandOn(newTags, tileAt(g, land ?? u.pos)?.t)) return land ? "The new shape cannot stand there." : "The new shape cannot stand where you are. Click somewhere it can.";
      if (was === "bear") {
        // leaving the bear: what he was hugging is let go, then everything beside him is thrown back
        const beside = enemies(g).filter((e) => alive(e) && !e.isObject && !e.burrowed && !e.ambush && !e.hidden && dist(e.pos, u.pos) <= 1)
          .sort((x, y) => Number(y.grabBy === u.id) - Number(x.grabBy === u.id));
        for (const e of g.units) if (e.grabBy === u.id) release(g, e);
        if (beside.length) {
          emit({ t: "shake", amount: 5 });
          log(g, `${u.name} bursts out of the bear's shape and throws back ${beside.length === 1 ? `the ${beside[0].name}` : `${beside.length} of them`}.`);
        }
        for (const e of beside) if (g.units.includes(e) && alive(e)) shoveAway(g, u, e, BEAR_THROW.tiles, true, undefined, BEAR_THROW.heavy);
      }
      const had = kitOf(u).actions, wasSpeed = u.speed, flew = isFlyer(u);
      u.form = to;
      u.mounted = ride;
      applyKit(u);
      if (ride) delete u.status.sunk; // lifted clear of the sand
      const now = kitOf(u).actions;
      // an untouched turn becomes the new shape's; a turn already spent on an attack or a spell stays spent
      u.actions = u.actions >= had ? now + (u.actions - had) : now < had ? 0 : u.actions;
      u.moveLeft = u.status.restrained || u.status.rooted ? 0 : Math.max(0, u.moveLeft + u.speed - wasSpeed);
      emit({ t: "burst", pos: u.pos, color: "#6fd05a", radius: 1 });
      emit({ t: "text", pos: u.pos, msg: to ? kitOf(u).form?.name ?? "Changed" : "Himself again", color: "#bfe8a0" });
      emit({ t: "sfx", name: ride ? "mount" : "shape", special: def.id, pos: u.pos, id: u.id }); // a shape with its own recording (treeForm) uses it
      if (land) {
        emit({ t: "move", id: u.id, path: [{ ...u.pos }, { ...land }], slide: true });
        u.pos = land;
        delete u.status.sunk; // (out of the quicksand, if that is where he was)
      }
      // on new ground, or on the ground at all now: whatever is there applies (and somewhere he cannot be, he is set down beside it)
      if (land || (flew && !isFlyer(u)) || !canStandOn(u.tags, tileAt(g, u.pos)?.t)) settle(g, u);
      loosen(g);
      break;
    }
    case "hug": {
      // Bear Hug: no roll to hit. On a failed save the bear has hold of it (loosen says when that ends, hugTurn what it costs).
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick an enemy.";
      if (tgtUnit.isObject) return "There is nothing there to get your arms round.";
      if (tgtUnit.burrowed) return "Target is underground.";
      if (!byDm && tgtUnit.hidden) return "Can't target that.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      const p = def.param;
      u.hidden = false;
      for (const o of g.units) if (o.grabBy === u.id && o !== tgtUnit) release(g, o); // one at a time
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, melee: true, type: p.type });
      const saved = saveRoll(g, tgtUnit, p.dc);
      const roll = rollDice(g, p.dmg);
      damage(g, u, tgtUnit, saved ? Math.floor(roll / 2) : roll, p.type);
      // (a thing of fire burns whoever takes hold of it)
      if (hasTag(tgtUnit, "scalding") && alive(u)) damage(g, null, u, rollDice(g, SCALD), "fire", { label: `${tgtUnit.name}'s heat` });
      if (!alive(tgtUnit) || !g.units.includes(tgtUnit)) break;
      if (saved) {
        hobble(g, tgtUnit);
        if (!tgtUnit.status.grabbed) {
          emit({ t: "text", pos: tgtUnit.pos, msg: "Wriggles out", color: "#ccc" });
          log(g, `${u.name}'s ${def.name}: ${tgtUnit.name} wriggles out (saved against DC ${p.dc}), slowed for a turn.`);
        }
      } else if (alive(u) && u.form === "bear") {
        tgtUnit.status.grabbed = HELD;
        tgtUnit.status.restrained = HELD;
        tgtUnit.grabBy = u.id;
        tgtUnit.moveLeft = 0;
        emit({ t: "text", pos: tgtUnit.pos, msg: "Hugged!", color: "#e0b070" });
        log(g, `${u.name} has hold of ${tgtUnit.name}: restrained while he is up, a bear, and beside it. It strains to get out each time the hive's turn begins (DC ${p.dc}), or is crushed for ${p.hold}.`);
      }
      break;
    }
    case "enliven": {
      // Living Weapon (Borc): a friend's hits do more for a couple of rounds (gifts).
      if (!tgtUnit || !isHero(tgtUnit)) return "Pick a friend.";
      if (!alive(tgtUnit)) return `${tgtUnit.name} is down.`;
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      tgtUnit.status.livingWeapon = def.param.turns;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, heal: true });
      emit({ t: "text", pos: tgtUnit.pos, msg: `Living weapon: +${def.param.dmg}`, color: "#9be04a" });
      log(g, `${u.name}'s ${def.name} is on ${tgtUnit === u ? "himself" : tgtUnit.name}: every attack of theirs that hits does ${def.param.dmg} more, this round and the next.`);
      break;
    }
    case "bloom": {
      // Lifebloom (Borc): it waits on a friend, and bursts into healing when damage leaves them badly hurt (bloom).
      if (!tgtUnit || !isHero(tgtUnit)) return "Pick a friend.";
      if (!alive(tgtUnit)) return `${tgtUnit.name} is down: ${def.name} cannot get anyone up. Use a heal that works at once.`;
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      const p = def.param, turns = p.turns + (u.mods?.rejuvTurns ?? 0);
      tgtUnit.status.lifebloom = turns;
      tgtUnit.bloomBy = u.id;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, heal: true });
      emit({ t: "text", pos: tgtUnit.pos, msg: `Lifebloom: +${p.def} def`, color: "#ffb0d8" });
      log(g, `${u.name}'s ${def.name} settles on ${tgtUnit === u ? "himself" : tgtUnit.name}: +${p.def} defense while it waits (${turns} rounds), and it bursts when damage leaves them under ${p.under}% of their health.`);
      bloom(g, tgtUnit); // already that badly hurt: it bursts at once
      break;
    }
    case "mount": {
      // Call a flying friend to ride (Bill the Bird): over pits, rubble, quicksand, acid and traps, and faster.
      if (u.mounted) return `${def.param?.name ?? "Your mount"} is already carrying you.`;
      const wasSpeed = u.speed;
      u.mounted = true;
      applyKit(u);
      delete u.status.sunk; // lifted clear of the sand
      if (!u.status.restrained) u.moveLeft += u.speed - wasSpeed;
      emit({ t: "burst", pos: u.pos, color: "#f0d9a0", radius: 1 });
      emit({ t: "text", pos: u.pos, msg: `${def.param?.name ?? "Mount"}!`, color: "#f0d9a0" });
      emit({ t: "sfx", name: "mount", pos: u.pos, id: u.id });
      break;
    }
    case "dive": {
      // Falcon Dive: the mount stoops on a foe some way off, and the rider's lance arrives first.
      if (!u.mounted) return "Call Bill first.";
      if (!tgtUnit || tgtUnit.side === u.side || tgtUnit.hp <= 0 || tgtUnit.down) return "Pick an enemy.";
      if (tgtUnit.burrowed) return "Target is underground.";
      if (!byDm && tgtUnit.hidden) return "Can't target that.";
      if (u.status.restrained) return "You are restrained.";
      const d = dist(u.pos, tgtUnit.pos);
      if (d > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (d > 1) {
        const spots: Pos[] = [];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const q = { x: tgtUnit.pos.x + dx, y: tgtUnit.pos.y + dy };
            const tl = tileAt(g, q);
            if ((!dx && !dy) || !tl || tl.t === "wall" || tl.t === "climb") continue;
            if (unitAt(g, q, true) || bodyAt(g, q) || echoAt(g, q)) continue;
            spots.push(q);
          }
        spots.sort((p1, p2) => dist(p1, u.pos) - dist(p2, u.pos) || Math.hypot(p1.x - u.pos.x, p1.y - u.pos.y) - Math.hypot(p2.x - u.pos.x, p2.y - u.pos.y));
        if (!spots.length) return "No room to land beside it.";
        emit({ t: "move", id: u.id, path: [{ ...u.pos }, { ...spots[0] }], slide: true });
        u.pos = { ...spots[0] };
        enterTile(g, u);
      }
      err = attackAbility(g, u, { ...def, range: 1, needsLos: false }, tgtUnit);
      break;
    }
    case "dashAll": {
      // Any hero: trade every attack left this turn for a second move.
      if (u.status.restrained) return "You are restrained.";
      const more = turnSpeed(u);
      if (more <= 0) return "You can't move.";
      u.moveLeft += more;
      emit({ t: "text", pos: u.pos, msg: "Dash!", color: "#ffd" });
      emit({ t: "sfx", name: "dash", pos: u.pos, id: u.id });
      log(g, `${u.name} dashes.`);
      break;
    }
    case "haste": {
      u.status.haste = 3 + (u.mods?.hasteTurns ?? 0);
      u.actions += 1;
      u.moveLeft += 4;
      emit({ t: "text", pos: u.pos, msg: "Hasted", color: "#ffe066" });
      emit({ t: "burst", pos: u.pos, color: "#ffe066", radius: 1 });
      emit({ t: "sfx", name: "haste", pos: u.pos, id: u.id });
      break;
    }
    case "rage": {
      // Sutha: half of all damage but psychic, harder blows, and a third attack, for a few rounds.
      const n = RAGE.turns + (u.mods?.rageTurns ?? 0);
      // Unstoppable: whatever had hold of her has not got it any more, and she has her legs back.
      const wasHeld = !!(u.status.restrained || u.status.rooted), wasSlowed = !!u.status.slowed;
      u.status.raging = n;
      if (unstoppable(u)) {
        for (const k of HOLDS) delete u.status[k];
        if (wasHeld) u.moveLeft = Math.max(u.moveLeft, turnSpeed(u));
        else if (wasSlowed) u.moveLeft += 2;
        if (wasHeld) log(g, `${u.name} tears loose of what held her.`);
      }
      u.actions += 1;
      emit({ t: "text", pos: u.pos, msg: "RAGE!", color: "#ff5a3a" });
      emit({ t: "burst", pos: u.pos, color: "#ff5a3a", radius: 1 });
      emit({ t: "shake", amount: 4 });
      emit({ t: "sfx", name: "roar", special: def.id, pos: u.pos, id: u.id });
      log(g, `${u.name} rages: half damage from everything but psychic, ${RAGE.dmg} more on every blow, and a third attack, for ${n} rounds.`);
      break;
    }
    case "heedless": {
      // Sutha stops guarding herself: surer blows and wider crits for her, surer blows for everything at her, until
      // her next turn begins (the status runs out when the hive's turn ends).
      if (u.status.heedless) return "You are already fighting heedless.";
      u.status.heedless = 1;
      emit({ t: "text", pos: u.pos, msg: "Heedless!", color: "#ff8a5a" });
      emit({ t: "sfx", name: "roar", special: [def.id, "rage"], pos: u.pos, id: u.id });
      log(g, `${u.name} fights heedless: ${def.param.atk} better to hit and crits on ${def.param.crit}+ until her next turn, and everything is ${def.param.open} better to hit her.`);
      break;
    }
    case "whirl": {
      // One cut at everything beside her, for every attack she has left.
      const sword = ABILITIES.sharktooth;
      const near = enemies(g).filter((e) => !e.isObject && !e.burrowed && !e.hidden && !e.ambush && e.templ !== "echo" && !(u.status.charmed && hasTag(e, "charmer")) && dist(e.pos, u.pos) <= sword.range);
      if (!near.length) return "Nothing beside you to cut.";
      u.actions = 0; // (given up here and not afterwards: see commit)
      emit({ t: "text", pos: u.pos, msg: "Whirling Teeth!", color: "#ffb070" });
      emit({ t: "burst", pos: u.pos, color: "#d0553f", radius: 1 });
      emit({ t: "sfx", name: "whoosh", special: def.id, pos: u.pos, id: u.id }); // the spin itself; each cut then sounds as a cut
      log(g, `${u.name} whirls the sword round: a cut at everything beside her (${near.length}).`);
      for (const e of near) {
        if (!alive(u) || u.down) break;
        if (g.units.includes(e) && alive(e)) attackAbility(g, u, sword, e);
      }
      break;
    }
    case "haulOut": {
      // Whatever is under the ground within a tile of her comes up (the party sees a burrower as ripples, but one
      // lying in ambush shows nothing), and one of them gets the sword. Nothing there: the attack is spent, or it
      // would be a free way to sound the floor for ambushers.
      const sword = ABILITIES.sharktooth;
      const under = g.units.filter((e) => e.side !== u.side && e.burrowed && alive(e) && dist(e.pos, u.pos) <= def.range);
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...(under[0]?.pos ?? u.pos) }, melee: true });
      if (!under.length) {
        emit({ t: "text", pos: u.pos, msg: "Nothing down there", color: "#ccc" });
        log(g, `${u.name} drives an arm into the ground and comes up with nothing.`);
        break;
      }
      for (const e of under) {
        erupt(g, e);
        e.moveLeft = 0;
        log(g, `${u.name} hauls the ${e.name} up out of the ground.`);
      }
      const cut = under.filter((e) => dist(e.pos, u.pos) <= sword.range).sort((x, y) => x.hp - y.hp)[0];
      if (cut) attackAbility(g, u, sword, cut);
      break;
    }
    case "bloodMark": {
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit) || tgtUnit.templ === "echo") return "Pick an enemy.";
      if (tgtUnit.burrowed) return "Target is underground.";
      if (!byDm && u.side === "hero" && tgtUnit.hidden) return "Can't target that.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (!los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (tgtUnit.hp >= tgtUnit.maxHp) return "It has not bled yet: mark something that is wounded.";
      tgtUnit.status.blooded = def.param.turns;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos } });
      emit({ t: "text", pos: tgtUnit.pos, msg: "Blood in the water", color: "#e04848" });
      log(g, `${u.name} has the scent of the ${tgtUnit.name}: for ${def.param.turns} rounds her sword does ${def.param.dmg} more to it and reckons its defense ${def.param.def} lower.`);
      break;
    }
    case "bellow": {
      const p = def.param;
      emit({ t: "text", pos: u.pos, msg: "ABSOLUTELY NOT!", color: "#ffb070" });
      emit({ t: "burst", pos: u.pos, color: "#ffb070", radius: def.range });
      emit({ t: "shake", amount: 4 });
      emit({ t: "sfx", name: "roar", special: [def.id, "rage"], pos: u.pos, id: u.id });
      const shaken: string[] = [], firm: string[] = [];
      for (const e of enemies(g)) {
        if (e.isObject || e.burrowed || e.ambush || e.templ === "echo" || dist(e.pos, u.pos) > def.range) continue;
        if (saveRoll(g, e, p.dc)) { firm.push(e.name); emit({ t: "text", pos: e.pos, msg: "Unshaken", color: "#ccc" }); continue; }
        e.status.frightened = Math.max(e.status.frightened ?? 0, p.turns);
        shaken.push(e.name);
        emit({ t: "text", pos: e.pos, msg: "Frightened", color: "#e0a0ff" });
      }
      const steadied = liveHeroes(g).filter((h) => dist(h.pos, u.pos) <= def.range && h.status.frightened);
      for (const h of steadied) { delete h.status.frightened; emit({ t: "text", pos: h.pos, msg: "Steadied", color: "#ffd" }); }
      log(g, `${u.name} bellows. ${shaken.length ? `Frightened for ${p.turns} rounds (4 worse to hit): ${shaken.join(", ")}.` : "Nothing in earshot is frightened."}${firm.length ? ` Saved against DC ${p.dc}: ${firm.join(", ")}.` : ""}${steadied.length ? ` No longer frightened: ${steadied.map((h) => h.name).join(", ")}.` : ""}`);
      break;
    }
    case "hurl": {
      // Sutha picks up something that is not a boss and throws it. `targetUnit` is what she picks up (it must be
      // beside her); `target` is where it goes. The tile of another enemy: no roll, both are hurt, and the one she
      // threw comes down flat on the free tile beside the other that is nearest to her. Or (2026-12-27) an empty tile
      // she can see, a wall, a pit or open sand: on the floor it takes the throw and lies flat, a wall adds a slam, a
      // pit the fall, and open sand does what open sand does. A heavy thing goes 2 tiles at most, as when it is shoved.
      const p = def.param;
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick an enemy beside you to pick up.";
      if (dist(u.pos, tgtUnit.pos) > 1) return "What you pick up must be beside you.";
      if (tgtUnit.burrowed) return "That one is underground.";
      if (!byDm && u.side === "hero" && tgtUnit.hidden) return "Can't target that.";
      if (tgtUnit.isObject || tgtUnit.templ === "echo") return "That is not something to throw.";
      if (hasTag(tgtUnit, "boss")) return "Too big to lift, even for you.";
      if (u.status.restrained) return "You are restrained.";
      const pick = "Now pick where to throw it: another enemy, an empty tile, a wall, a pit or open sand.";
      if (!a.targetUnit || !a.target) return pick;
      const spot = a.target;
      const tl = tileAt(g, spot);
      if (!tl) return pick;
      const heavy = isHeavy(tgtUnit.tags);
      const reach = heavy ? Math.min(p.heavy, def.range) : def.range;
      if (dist(u.pos, spot) > reach) return heavy ? `Too heavy to throw that far: ${reach} tiles at most.` : "Out of range.";
      const at = g.units.find((x) => samePos(x.pos, spot) && x !== tgtUnit && x.side !== u.side && alive(x) && !x.burrowed && x.templ !== "echo");
      if (at && !byDm && u.side === "hero" && (at.hidden || at.ambush)) return pick;
      const more = u.status.raging ? RAGE.dmg : 0;
      const from = { ...tgtUnit.pos };
      const nearest = (x: Pos, y: Pos) => dist(x, u.pos) - dist(y, u.pos);
      const wall = !at && (tl.t === "wall" || tl.t === "climb");
      let land: Pos | undefined;
      if (at) {
        if (!los(g, u.pos, at.pos)) return "No line of sight.";
        land = freeAdjacent(g, at.pos, 1).sort(nearest)[0];
      } else if (wall) {
        // (against the wall from the nearest clear tile at its foot that she can see; that may be where it stands now)
        const foot = freeAdjacent(g, spot, 1).filter((q) => dist(q, u.pos) <= reach && los(g, u.pos, q));
        if (dist(from, spot) <= 1) foot.push(from);
        land = foot.sort(nearest)[0];
        if (!land) return "No clear throw at that wall.";
      } else {
        if (samePos(spot, u.pos) || unitAt(g, spot) || echoAt(g, spot)) return "Something is standing there.";
        if (!los(g, u.pos, spot)) return "No line of sight.";
        land = { ...spot };
      }
      u.hidden = false;
      if (tgtUnit.status.grabbed) release(g, tgtUnit); // (out of the bear's arms)
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...from }, melee: true });
      const into = land ? tileAt(g, land)?.t : undefined;
      const sand = !at && !wall && into === "dune" && !sandSafe(tgtUnit);
      const pit = !at && !wall && into === "pit" && !isFlyer(tgtUnit);
      log(g, `${u.name} picks up the ${tgtUnit.name} and throws it ${at ? `at the ${at.name}` : wall ? "into the wall" : sand ? "out into the open sand" : pit ? "down the pit" : "across the room"}.`);
      if (land && !samePos(land, from)) { tgtUnit.pos = { ...land }; emit({ t: "move", id: tgtUnit.id, path: [from, { ...land }], slide: true, leap: true }); }
      emit({ t: "shake", amount: 5 });
      if (sand) { overboard(g, u, tgtUnit, from); break; }
      const here = () => g.units.includes(tgtUnit!) && alive(tgtUnit!);
      if (at) damage(g, u, at, rollDice(g, p.dmg) + more, p.type, { via: `${u.name}'s ${def.name}` });
      if (here()) damage(g, u, tgtUnit, rollDice(g, p.dmg) + more, p.type, { via: `${u.name}'s ${def.name}` });
      if (wall && here()) damage(g, u, tgtUnit, rollDice(g, p.slam), p.type, { label: "slam" });
      if (pit && here()) pitFall(g, u, tgtUnit);
      else if (here()) {
        tgtUnit.status.prone = 1;
        tgtUnit.moveLeft = 0;
        emit({ t: "text", pos: tgtUnit.pos, msg: "Thrown flat", color: "#ffd" });
        if (land) enterTile(g, tgtUnit);
      }
      break;
    }
    case "smite": {
      u.smite = true;
      emit({ t: "text", pos: u.pos, msg: "Smite ready", color: "#fff3a8" });
      break;
    }
    case "challenge": {
      let n = 0;
      for (const e of enemies(g)) {
        if (dist(e.pos, u.pos) <= def.range && los(g, u.pos, e.pos) && !e.isObject) {
          e.taunt = u.id;
          e.status.challenged = 2;
          n++;
        }
      }
      emit({ t: "burst", pos: u.pos, color: "#ffd25a", radius: def.range });
      emit({ t: "sfx", name: "challenge", pos: u.pos, id: u.id });
      emit({ t: "shake", amount: 3 });
      emit({ t: "text", pos: u.pos, msg: n ? "Challenge!" : "No one to challenge", color: "#ffd25a" });
      break;
    }
    case "echoPlace": {
      if (!a.target) return "Pick a tile.";
      const t = tileAt(g, a.target);
      if (!t || t.t === "wall" || t.t === "climb") return "Invalid tile.";
      if (t.t === "dune") return "Not on the open sand: even an echo needs something under it.";
      if (t.t === "pit") return "Not over a pit: even an echo needs something under it.";
      if (dist(u.pos, a.target) > def.range) return "Too far.";
      if (unitAt(g, a.target, true)) return "Tile is occupied.";
      if (!los(g, u.pos, a.target)) return "No line of sight.";
      let echo = echoOf(g, u);
      if (!echo) {
        echo = createUnit(g, "echo", a.target);
        if (u.mods?.echoHp) echo.hp = echo.maxHp = echo.maxHp + u.mods.echoHp;
        echo.owner = u.id;
        g.units.push(echo);
      } else {
        echo.pos = { ...a.target }; // (moved, not made again: it keeps the wounds it has)
      }
      emit({ t: "spawn", id: echo.id, pos: echo.pos, templ: "echo" });
      emit({ t: "text", pos: echo.pos, msg: "Echo", color: "#8ee" });
      break;
    }
    case "swap": {
      const echo = echoOf(g, u);
      if (!echo) return "No echo placed.";
      const a1 = { ...u.pos }, b1 = { ...echo.pos };
      u.pos = b1;
      echo.pos = a1;
      emit({ t: "tele", id: u.id, from: a1, to: b1 });
      emit({ t: "tele", id: echo.id, from: b1, to: a1 });
      g.ledger.flags.tele = (g.ledger.flags.tele ?? 0) + 1;
      enterTile(g, u);
      break;
    }
    case "feed": {
      const gem = a.opt as GemType;
      if (!gem || !GEM_TYPES.includes(gem)) return "Choose a gem.";
      if (g.campaign.inventory.gems[gem] <= 0) return "You have none of that gem.";
      g.campaign.inventory.gems[gem]--;
      u.imbue = gem;
      g.ledger.flags.gem = (g.ledger.flags.gem ?? 0) + 1;
      emit({ t: "text", pos: u.pos, msg: `${GEM_INFO[gem].name} devoured!`, color: GEM_INFO[gem].color });
      emit({ t: "burst", pos: u.pos, color: GEM_INFO[gem].color, radius: 1 });
      emit({ t: "sfx", name: "feed", pos: u.pos, id: u.id });
      log(g, `The sword gulps down a ${GEM_INFO[gem].name} and gleams (${GEM_INFO[gem].type}).`);
      // The first of a kind: now he knows what it does (the gem picker shows it from here on, for the whole campaign).
      const known = g.campaign.gemsKnown ?? (g.campaign.gemsKnown = []);
      if (!known.includes(gem)) {
        known.push(gem);
        emit({ t: "gemLearned", gem, id: u.id } as any);
        log(g, `First taste of ${GEM_INFO[gem].name}: ${GEM_INFO[gem].blurb} (+${GEM_INFO[gem].dice} ${GEM_INFO[gem].type} on each sword hit, until the room is done.)`);
      }
      break;
    }
    case "jump": {
      // Knife Handle's leap (2026-12-22), and Sutha's longer one: part of the movement, once a turn. Nothing between here and there matters
      // except rock: he goes over pits, acid, rubble and whoever is in the way.
      if (!a.target) return "Click where to land.";
      if (u.status.restrained || u.status.rooted) return "You are restrained.";
      if (u.jumped) return "One leap a turn.";
      const r = g.room!, to = { ...a.target };
      if (to.x < 0 || to.y < 0 || to.x >= r.w || to.y >= r.h) return "Pick a tile.";
      const n = dist(u.pos, to);
      if (!n) return "You are already there.";
      if (n > def.range) return `A leap is ${def.range} tiles at most.`;
      if (u.moveLeft < n) return `That leap takes ${n} movement. You have ${u.moveLeft} left.`;
      if (!los(g, u.pos, to)) return "Rock is in the way.";
      const t = r.tiles[to.y * r.w + to.x].t;
      if (t === "wall" || (t === "climb" && !isClimber(u))) return "Solid rock.";
      if (!overGapOk(u, t)) return t === "dune" ? "The open sand would swallow you." : "Nothing to land on there.";
      if (unitAt(g, to, true) || bodyAt(g, to) || echoAt(g, to)) return "Someone is already there.";
      const from = { ...u.pos };
      u.jumped = true;
      u.moveLeft -= n;
      delete u.status.sunk; // (out of the quicksand, if that is where he was)
      u.pos = to;
      emit({ t: "move", id: u.id, path: [from, { ...to }], slide: true, leap: true });
      emit({ t: "sfx", name: "dash", special: [def.id, "jump"], pos: from, id: u.id }); // (Sutha's leap borrows his sound)
      log(g, `${u.name} leaps ${n} tile${n === 1 ? "" : "s"}.`);
      enterTile(g, u);
      break;
    }
    case "wave": {
      // A wall of fire that rolls out from the efreet in one of four directions: three tiles wide, `len` long. Whoever
      // fails the save is carried along with it, burning. The farthest are thrown first, so nobody lands on a friend.
      if (!a.target || samePos(a.target, u.pos)) return "Click a tile in the direction the wave should roll.";
      const p = def.param;
      const dir = dirToward(u.pos, a.target), dv = DIRS[dir];
      const tiles = laneTiles(u.pos, dir, gridOf(g), p.half ?? 1, p.len);
      if (!tiles.length) return "Rock is in the way.";
      if (u.burrowed) erupt(g, u);
      u.hidden = false;
      emit({ t: "zap", id: u.id, tiles, from: { ...u.pos }, op: "wave", color: p.color ?? "#ff7a2a", big: true });
      emit({ t: "sfx", name: "whoosh", special: [def.id, "pillarOfFire"], pos: u.pos, id: u.id });
      emit({ t: "shake", amount: 7 });
      const roll = rollDice(g, p.dmg);
      const along = (v: Unit) => (v.pos.x - u.pos.x) * dv.x + (v.pos.y - u.pos.y) * dv.y;
      const hit = g.units.filter((v) => v !== u && v.side !== u.side && alive(v) && !v.burrowed && v.templ !== "echo" && tiles.some((q) => samePos(q, v.pos)))
        .sort((x, y) => along(y) - along(x));
      let thrown = 0;
      for (const v of hit) {
        if (!g.units.includes(v) || !alive(v)) continue;
        const saved = saveRoll(g, v, p.dc);
        damage(g, u, v, saved ? Math.floor(roll / 2) : roll, p.type);
        if (saved || !alive(v)) continue;
        if (p.ignite) { if (!v.status.burning) emit({ t: "text", pos: v.pos, msg: "Set alight", color: "#ff8a3a" }); v.status.burning = 2; }
        if (p.push) { thrown++; shoveAway(g, u, v, p.push, true, dv); }
      }
      log(g, `${u.name}'s ${def.name} rolls ${DIR_NAMES[dir]}${hit.length ? `: ${hit.length} caught in it${thrown ? `, ${thrown} carried along with it` : ""}` : ", and catches nobody"}.`);
      break;
    }
    case "eyeRay": {
      // The Vir Auditor: one lesser head, one ray, each head once a turn. What each does is its `ray` (see auditorRay).
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick a target.";
      if (tgtUnit.burrowed) return "Target is underground.";
      if (tgtUnit.templ === "echo" || tgtUnit.isObject) return "The Auditor wants something living.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (!los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (u.raysUsed?.includes(def.id)) return "That head has fired this turn. Each ray once a turn.";
      u.raysUsed = [...(u.raysUsed ?? []), def.id];
      u.hidden = false;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, ranged: true, type: def.param.type ?? "necrotic" });
      emit({ t: "arc", from: { ...u.pos }, to: { ...tgtUnit.pos }, color: def.param.color });
      emit({ t: "sfx", name: "eldritchblast", special: [def.id, "eyeRay"], pos: u.pos, id: u.id });
      auditorRay(g, u, def, tgtUnit);
      break;
    }
    case "gaze": {
      // The Auditor's own stare: a band of rot in one of four directions. Whoever of the party it falls
      // on cannot use anything they have a limited number of (spells, bombs, relic powers) through their next turn.
      if (!a.target || samePos(a.target, u.pos)) return "Click a tile in the direction its stare should fall.";
      const p = def.param;
      const dir = dirToward(u.pos, a.target);
      const tiles = laneTiles(u.pos, dir, gridOf(g), p.half ?? 1, p.len);
      if (!tiles.length) return "Rock is in the way.";
      u.hidden = false;
      emit({ t: "zap", id: u.id, tiles, from: { ...u.pos }, op: "gaze", color: p.color ?? "#9be04a" });
      emit({ t: "sfx", name: "wail", special: def.id, pos: u.pos, id: u.id });
      const hit = g.units.filter((v) => isHero(v) && alive(v) && !v.burrowed && tiles.some((q) => samePos(q, v.pos)));
      for (const v of hit) {
        v.status.gazed = p.rounds ?? 2;
        emit({ t: "text", pos: v.pos, msg: "Under the Gaze", color: "#9be04a" });
      }
      log(g, `${u.name} turns its stare ${DIR_NAMES[dir]}${hit.length ? `: ${hit.map((v) => v.name).join(", ")} cannot use anything with limited uses through their next turn` : ", and it falls on nobody"}.`);
      break;
    }
    case "prism": {
      // The Prism of Changing (bought at Sanspire): pick what your elemental damage comes out as. `opt` is the element; "off" puts it away.
      const el = a.opt ?? "";
      if (el !== "off" && !ELEMENTS.includes(el)) return "Pick an element.";
      if (el === "off") delete u.element; else u.element = el;
      const m = expeditionMap(g);
      if (m) { m.elements = { ...(m.elements ?? {}) }; if (el === "off") delete m.elements[u.templ]; else m.elements[u.templ] = el; }
      emit({ t: "text", pos: u.pos, msg: el === "off" ? "Prism put away" : `Prism: ${el}`, color: "#cfe8ff" });
      emit({ t: "burst", pos: u.pos, color: "#cfe8ff", radius: 1 });
      emit({ t: "sfx", name: "click", special: def.id, pos: u.pos, id: u.id }); // the prism's own chime if it is recorded, else a click
      log(g, el === "off" ? `${u.name} puts the Prism of Changing away: their elements are their own again.` : `${u.name} turns the Prism of Changing: whatever fire, cold, lightning, acid, poison, radiant or necrotic damage they deal is ${el} now.`);
      break;
    }
    case "fling": {
      // A ray that throws (the Auditor's Lesser Head, a relic): one enemy in sight, hurled straight away from the wearer.
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick an enemy.";
      if (tgtUnit.burrowed) return "Target is underground.";
      if (!byDm && u.side === "hero" && tgtUnit.hidden) return "Can't target that.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (!los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, ranged: true, type: "force" });
      emit({ t: "arc", from: { ...u.pos }, to: { ...tgtUnit.pos } });
      emit({ t: "shake", amount: 4 });
      shoveAway(g, u, tgtUnit, def.param.push, true);
      break;
    }
    case "shove": {
      if (!tgtUnit || tgtUnit.side === u.side) return "Pick an enemy.";
      if (dist(u.pos, tgtUnit.pos) > 1) return "Must be adjacent.";
      if (tgtUnit.burrowed) return "Target is underground.";
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, melee: true });
      emit({ t: "shake", amount: 4 });
      shoveAway(g, u, tgtUnit, 4 + (u.mods?.shove ?? 0), true);
      break;
    }
    case "summon": {
      const p = def.param;
      if (p.templ === "maggotling" && broodOut(g) >= BROOD_CAP) return `The brood is already out in force (${BROOD_CAP} or more maggotlings and sacs). It can't be called again until some die.`;
      let n = 0;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...u.pos }, books: 0 });
      for (const spot of freeAdjacent(g, u.pos, 3)) {
        if (n >= p.n) break;
        if (spawnUnit(g, p.templ, spot)) n++;
      }
      log(g, `${u.name} calls ${n} ${TEMPLATES[p.templ].name}${n === 1 ? "" : "s"}!`);
      break;
    }
    case "eggs": {
      if (broodOut(g) >= BROOD_CAP) return `The brood is already out in force (${BROOD_CAP} or more maggotlings and sacs). It can't be called again until some die.`;
      let n = 0;
      const targets = liveHeroes(g);
      for (let tries = 0; tries < 40 && n < def.param.n; tries++) {
        const h = pick(g, targets);
        if (!h) break;
        const q = { x: h.pos.x + randInt(g, -4, 4), y: h.pos.y + randInt(g, -4, 4) };
        if (dist(q, h.pos) < 2) continue;
        if (spawnUnit(g, "eggsac", q)) n++;
      }
      emit({ t: "shake", amount: 5 });
      emit({ t: "sfx", name: "eggBarrage", pos: u.pos, id: u.id });
      log(g, `${u.name} sprays ${n} egg sacs across the chamber!`);
      break;
    }
    case "drain": {
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick a target.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (tgtUnit.burrowed) return "Target is underground.";
      const p = def.param;
      u.hidden = false;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, ranged: true, type: p.type });
      const roll = rollDice(g, p.dmg);
      const dealt = damage(g, u, tgtUnit, saveRoll(g, tgtUnit, p.dc) ? Math.floor(roll / 2) : roll, p.type);
      if (dealt > 0 && alive(u)) {
        emit({ t: "arc", from: { ...tgtUnit.pos }, to: { ...u.pos } });
        heal(g, u, u, dealt);
      }
      break;
    }
    case "grasp": {
      if (!tgtUnit || tgtUnit.side === u.side || !alive(tgtUnit)) return "Pick a target.";
      if (dist(u.pos, tgtUnit.pos) > def.range) return "Out of range.";
      if (def.needsLos && !los(g, u.pos, tgtUnit.pos)) return "No line of sight.";
      if (tgtUnit.burrowed) return "Target is underground.";
      const p = def.param;
      u.hidden = false;
      emit({ t: "cast", id: u.id, ability: def.id, from: { ...u.pos }, to: { ...tgtUnit.pos }, books: 0, ranged: true, type: p.type });
      emit({ t: "burst", pos: tgtUnit.pos, color: p.color ?? "#b58ae8", radius: 1 });
      damage(g, u, tgtUnit, rollDice(g, p.dmg), p.type);
      if (alive(tgtUnit)) hold(g, tgtUnit, p.dc, p.rounds, p.by ?? "The dead hands");
      break;
    }
    case "recall": {
      const ph = phylacteryOf(g, u);
      if (!ph) return "His phylactery is gone.";
      if (dist(u.pos, ph.pos) <= 1) return "He is already beside it.";
      const spot = freeAdjacent(g, ph.pos, 3).sort((x, y) => dist(x, ph.pos) - dist(y, ph.pos))[0];
      if (!spot) return "There is no room beside the phylactery.";
      if (u.status.grabbed) release(g, u); // nothing holds a cloud of grubs
      delete u.status.restrained;
      delete u.status.rooted;
      const from = { ...u.pos };
      u.pos = { ...spot };
      emit({ t: "tele", id: u.id, ability: def.id, from, to: { ...spot } });
      break;
    }
    case "progClear": {
      const prog = u.program ?? [];
      if (!prog.length) return "Nothing is queued.";
      for (const ins of prog) {
        const d = ABILITIES[ins.id];
        if (d?.uses) u.uses[d.id] = Math.min(d.uses, (u.uses[d.id] ?? 0) + 1);
      }
      u.actions = Math.min(kitOf(u).actions, u.actions + prog.length);
      u.program = [];
      break;
    }
    case "burrow": {
      if (u.burrowed) return "Already underground.";
      if (u.status.restrained || u.status.rooted) return "It is held fast.";
      const t = tileAt(g, u.pos);
      if (t && isGap(t.t) && !(t.t === "dune" && hasTag(u, "sandswim"))) return "Can't burrow here.";
      u.burrowed = true;
      emit({ t: "text", pos: u.pos, msg: "Burrows", color: "#c9a060" });
      emit({ t: "sfx", name: "burrow", pos: u.pos });
      emit({ t: "burst", pos: u.pos, color: "#c9a060", radius: 1 });
      break;
    }
    case "submerge": {
      // The hydra goes under the open sand. It costs the whole turn's bites, so it is a way to get somewhere unseen
      // or to wait out a bad round, never something to do after biting. A blue dragon's (`free`) costs nothing, but he
      // still has to go under before he bites; and he can come up again for nothing.
      const free = !!def.param?.free;
      if (u.burrowed) {
        if (!free) return "It is already under the sand.";
        erupt(g, u);
        break;
      }
      if (tileAt(g, u.pos)?.t !== "dune") return "It can only dive from open sand.";
      if (u.status.restrained || u.status.rooted) return "It is held fast.";
      if (u.actions < (headsOf(u) || kitOf(u).actions)) return free ? "Only before attacking this turn." : "It has already bitten this turn. A dive takes the whole turn's bites.";
      u.burrowed = true;
      emit({ t: "text", pos: u.pos, msg: "Dives", color: "#e8c98a" });
      emit({ t: "sfx", name: "burrow", special: def.id, pos: u.pos }); // the hydra's own dive, else a worm burrowing
      emit({ t: "burst", pos: u.pos, color: "#c9a060", radius: 1 });
      break;
    }
    case "tunnel": {
      if (!hasTag(u, "vir")) return "Only Vir can use tunnels.";
      if (u.status.restrained || u.status.rooted) return "It is held fast.";
      const r = g.room!;
      if (!a.target) return "Pick a tunnel mouth.";
      const here = r.mouths.some((m) => dist(m, u.pos) <= 1);
      if (!here) return "You must be at a tunnel mouth.";
      if (!r.mouths.some((m) => samePos(m, a.target!))) return "That isn't a tunnel mouth.";
      if (unitAt(g, a.target, true)) return "Mouth is occupied.";
      const from = { ...u.pos };
      u.pos = { ...a.target };
      emit({ t: "tele", id: u.id, from, to: { ...u.pos } });
      break;
    }
    default:
      return "Not implemented.";
  }
  if (err) return err;
  commit(u, def);
  // what the whole party shares: a flask thrown is one fewer for everyone, and the gun has one shot a fight
  if (def.param?.pack === "flasks") {
    const inv = g.campaign.inventory;
    inv.flasks = Math.max(0, (inv.flasks ?? 0) - 1);
    for (const h of heroes(g)) if (h.uses.frostFlask !== undefined) h.uses.frostFlask = inv.flasks;
  }
  if (def.kind === "callDragon") for (const h of heroes(g)) if (h.uses.callEntheranax !== undefined) h.uses.callEntheranax = 0;
  if (def.kind === "gunLine") {
    g.delve!.gunFired = true;
    for (const h of heroes(g)) if (h.uses.swivelGun !== undefined) h.uses.swivelGun = 0;
  }
  // Staying unseen while working is Fahar's craft. A hero hidden some other way (a relic's cloak) is seen again the
  // moment they do anything but move: otherwise a cloaked healer could mend the party all room and never be a target.
  if (u.side === "hero" && u.hidden && !hasTag(u, "sneak") && !["hide", "dash", "dashAll"].includes(def.kind)) u.hidden = false;
  // (a Rewrite is the DM's draft, not news; a leap, a wave, a ray, the gaze and the prism have said their own piece)
  if (!["attack", "progClear", "jump", "wave", "eyeRay", "gaze", "prism", "rage", "hurl", "heedless", "whirl", "haulOut", "bloodMark", "bellow", "callSpirit", "guard", "hug", "enliven", "bloom"].includes(def.kind)) log(g, `${u.name} uses ${def.name}.`);
  return null;
}

// ================================================================ client-facing actions
export function checkEnd(g: Game) {
  if (!g.room || (g.phase !== "players" && g.phase !== "dm")) return;
  if (liveHeroes(g).length === 0) {
    g.phase = "delveEnd";
    g.delve!.result = "defeat";
    log(g, g.delve!.site ? SITES[g.delve!.site]?.lost ?? "The party has fallen." : "The party has fallen. The hive swallows the light.");
    finalizeDelve(g);
    return;
  }
  // Egg sacs can't act. Once nothing else is left the fight is over: nobody should have to walk the room popping them.
  const left = enemies(g);
  // (a phylactery whose lich lies collapsed is the fight itself: he comes back unless it is broken)
  if (left.length && left.every((e) => e.isObject) && !left.some((e) => e.husk)) {
    g.units = g.units.filter((u) => !(u.side === "enemy" && u.isObject));
    log(g, "Nothing is left to guard the egg sacs. The party burns them where they hang.");
  }
  if (enemies(g).length === 0) {
    const w = wavesOf(g);
    if (w) {
      const d = g.delve!;
      if (d.waveFresh) return; // a wave has only just arrived: the DM has not had his turn to bring it over the rail
      if ((d.wave ?? 0) < w.length - 1) { nextWave(g, g.round); return; } // the board is clear: the next lot come at once
    }
    roomCleared(g);
  }
}

/** The waves of the surface fight being fought, if it comes in waves. */
export function wavesOf(g: Game) {
  const site = g.delve?.site;
  return site && g.room ? SITES[site]?.waves : undefined;
}
/** Rounds until the next wave comes by itself (null: none to come, or not that kind of fight). */
export function waveIn(g: Game): number | null {
  const w = wavesOf(g);
  const d = g.delve;
  if (!w || !d || (d.wave ?? 0) >= w.length - 1) return null;
  return Math.max(0, (d.waveRound ?? 1) + (SITES[d.site!].waveEvery ?? 4) - Math.max(1, g.round));
}
/** The next wave arrives: the DM gets its budget and its wider roster, and brings it over the rail in his turn. */
function nextWave(g: Game, round: number, turnOver = false) {
  const w = wavesOf(g)!;
  const d = g.delve!;
  d.wave = (d.wave ?? 0) + 1;
  d.waveRound = round;
  // He is owed one whole turn with it. If it arrived in the middle of his turn (the last of them died while he was
  // moving), what is left of this turn does not count: he may already have told everything to act.
  // (One that comes on the timer comes as his turn ends: that turn is over, so one is owed, not two.)
  d.waveFresh = g.phase === "dm" && !turnOver ? 2 : 1;
  const wave = w[d.wave];
  g.budget += wave.budget;
  log(g, `Wave ${d.wave + 1} of ${w.length}: ${wave.arrive}`);
  emit({ t: "banner", text: wave.banner });
}

function roomCleared(g: Game) {
  const r = g.room!;
  for (const d of g.units.filter((x) => x.hired !== undefined)) dismissDragon(g, d, "won");
  dismissSpirits(g); // Muddle's spirits go when the room is over
  // Scavenge anything in explored territory.
  markExplored(g);
  const anyHero = liveHeroes(g)[0];
  for (const it of [...r.items]) {
    if (it.kind === "remains") {
      g.campaign.inventory.reagents += it.amount ?? 1;
      g.ledger.reagents += it.amount ?? 1;
      r.items = r.items.filter((i) => i !== it);
      log(g, `The party scavenges ${it.amount ?? 1} reagent(s) from the remains.`);
    } else if (r.explored[it.pos.y * r.w + it.pos.x] && anyHero) {
      pickUp(g, anyHero, it);
    }
  }
  r.items = [];
  // Behind a boss of the hive lies its hoard, by the boss's challenge rating. (Not a dungeon's boss at sea: the draft
  // the DM had built on 2026-12-01 kept a dungeon's reward to boons and the boss's own relic. At CR 14-15 a hoard is
  // 8d8 x 1000 gold, three times over a campaign: his to add if he wants it.)
  if (r.kind === "boss" && anyHero && !g.delve!.site) {
    const boss = TEMPLATES[bossRoomBoss(g)];
    const hoard = rollGold(g, "hoard", boss?.cr ?? 11);
    gainGold(g, hoard);
    g.ledger.lines.push(`The ${boss?.name ?? "guardian"}'s hoard: ${hoard.toLocaleString("en-US")} gold.`);
    log(g, `Behind the ${boss?.name ?? "guardian"} lies its hoard: ${hoard.toLocaleString("en-US")} gold.`);
    emit({ t: "loot", pos: anyHero.pos, kind: "gold", amount: hoard });
  }
  // a boss at sea with a hoard of its own (Entheranax): its row of the hoard table, and gold and gems on top
  const sh = g.delve!.site ? SITES[g.delve!.site]?.hoard : undefined;
  if (r.kind === "boss" && anyHero && sh) {
    const boss = TEMPLATES[SITES[g.delve!.site!].boss ?? ""];
    const gold = rollGold(g, "hoard", boss?.cr ?? 16) + rollDice(g, sh.bonus) * sh.bonusX;
    gainGold(g, gold);
    const gems: GemType[] = [];
    for (let i = rollDice(g, sh.gems); i > 0; i--) gems.push(pick(g, GEM_TYPES));
    for (const gm of gems) { g.campaign.inventory.gems[gm]++; g.ledger.gems[gm]++; }
    const what = `${gold.toLocaleString("en-US")} gold and ${gems.length} gemstones (${gems.join(", ")})`;
    g.ledger.lines.push(`${boss?.name ?? "The dragon"}'s hoard: ${what}.`);
    log(g, `${boss?.name ?? "The dragon"}'s hoard is the party's: ${what}.`);
    emit({ t: "loot", pos: anyHero.pos, kind: "gold", amount: gold });
  }
  g.ledger.roomsCleared++;
  g.phase = "cleared";
  if (!g.delve!.site) log(g, `Room ${g.delve!.index + 1}/${g.delve!.rooms} cleared!`);
  else if (g.delve!.index + 1 < g.delve!.rooms) log(g, `${SITES[g.delve!.site]?.won ?? "The fight is won."} (Room ${g.delve!.index + 1} of ${g.delve!.rooms}.)`);
  emit({ t: "cleared" });
  if (g.delve!.index + 1 >= g.delve!.rooms) {
    g.delve!.result = "victory";
    g.phase = "delveEnd";
    log(g, g.delve!.site ? SITES[g.delve!.site]?.won ?? "The fight is won." : "The last guardian is dead. The delve is won!");
    finalizeDelve(g);
  }
}

export function ledgerSummary(g: Game) {
  const total = Object.values(g.ledger.dmgByType).reduce((a, b) => a + b, 0) || 1;
  const pct: Record<string, number> = new Proxy({}, { get: (_t, k: string) => 0 }) as any;
  const real: Record<string, number> = {};
  for (const [k, v] of Object.entries(g.ledger.dmgByType)) real[k] = v / total;
  const p = new Proxy(real, { get: (t, k: string) => t[k] ?? 0 });
  let kills = 0, heals = 0;
  for (const s of Object.values(g.ledger.heroStats)) { kills += s.kills; heals += s.heals; }
  return { pct: p, kills, heals, flags: new Proxy(g.ledger.flags, { get: (t, k: string) => t[k] ?? 0 }) };
}

function finalizeDelve(g: Game) {
  const c = g.campaign;
  const d = g.delve!;
  if (d.result === "defeat") {
    // Lose half of what was carried this delve (except gems).
    // (Tonics drunk in the fight come out of what it gained first. Before 2026-11-30 they were not counted, so the
    // loss could take reagents twice and leave the pack below nothing.)
    const kept = Math.max(0, g.ledger.reagents - (g.ledger.flags.tonic ?? 0));
    const lostGold = Math.min(Math.max(0, c.inventory.gold), Math.floor(g.ledger.gold / 2));
    const lostReag = Math.min(Math.max(0, c.inventory.reagents), Math.floor(kept / 2));
    c.inventory.gold -= lostGold;
    c.inventory.reagents -= lostReag;
    g.ledger.gold -= lostGold;
    g.ledger.reagents -= lostReag;
    g.ledger.lines.push(`Retreating cost ${lostGold} gold and ${lostReag} reagents.`);
  }
  if (d.result === "victory" && !d.site) c.delvesCompleted++; // (a fight on the surface is not a delve into the hive)
  for (const [h, s] of Object.entries(g.ledger.heroStats)) {
    const l = c.lifetime[h] ?? (c.lifetime[h] = emptyStats());
    for (const k of Object.keys(s) as (keyof HeroStats)[]) l[k] += s[k];
  }
  // Hive memory suggestions. On the overworld the hive only learns from a full delve, not from every small fight.
  const hex = mapHex(g);
  const sum = ledgerSummary(g);
  d.pending = d.site || (hex && hex.kind !== "delve") ? [] : ADAPTATIONS.filter((a) => !c.adaptations.includes(a.id) && a.test(sum)).map((a) => a.id);
  if (hex) finishMapEncounter(g, hex);
  else if (d.sea) finishSeaEncounter(g);
  c.history.push({
    date: new Date().toISOString(),
    result: d.result!,
    rooms: g.ledger.roomsCleared,
    summary: `${g.ledger.roomsCleared}/${d.rooms} rooms, ${g.ledger.gold} gold, ${g.ledger.reagents} reagents`,
  });
}

/** Numbers for the overworld, kept in one place so they are easy to tune after a real game night. */
export const MAP_RULES = {
  breather: 0.2, // share of max HP every hero gets back after winning a hex
  beaten: 0.3, // share of max HP everyone is left with after losing a fight
  downed: 0.3, // share of max HP a hero who ended a won fight on the floor gets up with
  clockBudget: 1, // extra DM budget in every later room, per hive generation
  ringBudget: [5, 2, 0], // extra DM budget by ring: the Heart, the inner ring, the rim
};

/** Numbers for the chart of the Dune Sea (the rest are in CHART_PLAN in chart.ts). Days are what feed the hive. */
export const SEA_RULES = {
  daysPerGeneration: 3, // while the party is away, the hive breeds a generation every this many days
  dungeonDays: 1, // a dungeon takes the rest of the day
  lossDays: 1, // a fight lost at sea costs a day of licking wounds
  repairDays: 1, // mending the boiler
  restDays: 1, // a full rest in port
  dungeonBudget: 6, // extra DM budget in a dungeon's fight, over a small outcropping's
};

/** Days pass on the chart. Inside the hive's bubble that is a long time: every few days is another generation. */
export function seaDays(g: Game, n: number) {
  const ch = g.campaign.chart, m = g.campaign.map;
  if (!ch || !m || n <= 0) return;
  const per = SEA_RULES.daysPerGeneration;
  const before = Math.floor(ch.day / per);
  ch.day += n;
  const gens = Math.floor(ch.day / per) - before;
  if (gens > 0 && !m.won) {
    m.clock += gens;
    log(g, `Day ${ch.day} on the Dune Sea. Inside the hive, where time runs fast, ${gens > 1 ? gens + " more generations have" : "another generation has"} been bred.`);
  }
  // nights with no royal jelly: a new day for it, and an addicted party is that much nearer the end of its withdrawal
  if (jellyNights(m, n)) log(g, "A week without royal jelly. The craving breaks, and the party is itself again.");
}

/** A fight is over: what the party walks away with in its bodies goes back to the expedition. */
function writeWounds(g: Game, m: Overworld) {
  const d = g.delve!;
  const won = d.result === "victory";
  for (const hu of heroes(g)) {
    let hp = hu.hp;
    if (d.result === "defeat") hp = Math.ceil(hu.maxHp * MAP_RULES.beaten);
    else if (hu.down || hp <= 0) hp = Math.ceil(hu.maxHp * MAP_RULES.downed);
    if (won) hp = Math.min(hu.maxHp, hp + Math.ceil(hu.maxHp * MAP_RULES.breather));
    m.heroes[hu.id] = { hp };
  }
  m.resurrectUsed = d.resurrectUsed;
  if (growthOn(m)) m.spent = [...(d.spent ?? [])];
}

/** A fight at sea ended: write the result back to the chart (wounds, the place, boons and a relic, the days it cost). */
function finishSeaEncounter(g: Game) {
  const m = g.campaign.map, ch = g.campaign.chart;
  const d = g.delve!, sea = d.sea!;
  if (!m || !ch) return;
  writeWounds(g, m);
  const place = sea.place !== undefined ? ch.places[sea.place] : undefined;
  if (place && d.lootTaken) place.looted = true; // (won, lost or fled: what was carried off is not laid out again)
  if (d.result === "victory") {
    if (place) place.cleared = true;
    if (place?.dungeon === "lair" && ch.dragon) ch.dragon.dead = true; // (Entheranax raided and slain: no bargain now)
    if (sea.kind === "dungeon") {
      // the boss's own relic if it has one the party has not found, else a strong one (as a node boss's hoard in the hive)
      const boss = SITES[d.sites?.[d.sites.length - 1] ?? d.site ?? ""]?.boss;
      const rel = !growthOn(m) ? undefined : boss ? hoardRelic(m, boss, (m.relics ?? []).length) : unfoundRelic(m, "strong", (m.relics ?? []).length);
      if (rel) {
        m.relics = [...(m.relics ?? []), { id: rel.id, from: place?.name ?? "the Dune Sea" }];
        const line = `Among what was left there lies a relic: ${rel.name}. ${rel.text}`;
        g.ledger.lines.push(line);
        log(g, line);
      }
      if (growthOn(m)) {
        owePicks(m, m.party ?? MAIN_HEROES);
        m.seaRounds = (m.seaRounds ?? 0) + 1;
        const boon = "What the party did here has changed them: each hero chooses a boon.";
        g.ledger.lines.push(boon);
        log(g, boon);
      }
      seaDays(g, SEA_RULES.dungeonDays);
    } else if (sea.kind === "stranded") {
      log(g, "The boiler is mended. It has cost a day.");
      seaDays(g, SEA_RULES.repairDays);
    }
  } else if (d.result === "defeat") {
    log(g, sea.kind === "stranded" || sea.kind === "travel"
      ? "The party is beaten on its own deck. What is left of the attackers strips what it can carry and goes. A day is lost."
      : "The party is driven back to the ship, bloodied. A day is lost.");
    seaDays(g, SEA_RULES.lossDays + (sea.kind === "stranded" ? SEA_RULES.repairDays : 0));
  }
}

/** A map encounter ended: write the result back to the map (wounds, the hex, nodes, the hive's clock). */
function finishMapEncounter(g: Game, hex: MapHex) {
  const m = g.campaign.map!;
  const d = g.delve!;
  const won = d.result === "victory";
  writeWounds(g, m);
  if (won) {
    hex.cleared = true;
    if (growthOn(m) && (hex.kind === "delve" || hex.kind === "heart")) {
      // the boss's hoard holds a relic, and a claimed node is something to learn from
      const boss = TEMPLATES[bossRoomBoss(g)];
      const rel = hoardRelic(m, boss?.templ ?? "", (m.relics ?? []).length);
      m.relics = [...(m.relics ?? []), { id: rel.id, from: boss?.name ?? "a guardian" }];
      const line = `In the ${boss?.name ?? "guardian"}'s hoard lies a relic: ${rel.name}. ${rel.text}`;
      g.ledger.lines.push(line);
      log(g, line);
      if (hex.kind === "delve") {
        owePicks(m, m.party ?? MAIN_HEROES);
        const boon = "What the party learned taking the node has changed them: each hero chooses a boon.";
        g.ledger.lines.push(boon);
        log(g, boon);
      }
    }
    if (hex.kind === "delve") {
      m.nodes++;
      log(g, `A primordium node is claimed (${m.nodes} of ${m.nodesNeeded} needed to unseal the Heart).`);
      if (m.nodes === m.nodesNeeded) log(g, "The seals on the Heart crack open.");
    }
    if (hex.kind === "heart") {
      m.won = true;
      log(g, "The Primordium Heart is claimed. The portal to Mechanus gutters out, and time in the hive slows to a crawl.");
    }
  } else if (d.result === "defeat") {
    m.clock++;
    log(g, "The party is driven back, bloodied. While they recover the hive breeds another generation.");
  }
}

function actorOwnsUnit(g: Game, actor: string, u: Unit): boolean {
  if (actor === "dm") return u.side === "enemy";
  return u.id === actor;
}

/**
 * An action arrives from a browser as whatever it sent. Anything that is not the shape the rules expect is refused
 * here, before a rule reads it: a tile that is not two whole numbers sent the line-of-sight walk round for ever
 * (found by scripts/fuzz.ts, 2026-11-30), which stops the whole table's game.
 */
const isCell = (p: any): p is Pos => !!p && typeof p === "object" && Number.isInteger(p.x) && Number.isInteger(p.y) && Math.abs(p.x) <= 999 && Math.abs(p.y) <= 999;
const isWord = (s: any): s is string => typeof s === "string" && s.length <= 80;
export function actionShapeError(a: any): string | null {
  if (!a || typeof a !== "object" || !isWord(a.type) || !isWord(a.unit)) return "That is not an action.";
  if (a.type === "move") return isCell(a.to) ? null : "Pick a tile.";
  if (a.type === "ability") {
    if (!isWord(a.ability)) return "Unknown ability.";
    if (a.target != null && !isCell(a.target)) return "Pick a tile.";
    if (a.targetUnit != null && !isWord(a.targetUnit)) return "Pick a target.";
    if (a.opt != null && !isWord(a.opt)) return "That is not a choice.";
    return null;
  }
  if (a.type === "endTurn") return null;
  if (a.type === "harvest") return isWord(a.item) ? null : "Nothing to harvest.";
  if (a.type === "useReagent") return a.target == null || isWord(a.target) ? null : "Pick an ally.";
  if (a.type === "freeAlly") return isWord(a.target) ? null : "Pick an ally.";
  if (a.type === "place") return isCell(a.to) ? null : "Pick a tile.";
  if (a.type === "ready") return typeof a.ready === "boolean" ? null : "That is not an action.";
  if (a.type === "overwatch" || a.type === "flee") return typeof a.on === "boolean" ? null : "That is not an action.";
  return "That is not an action.";
}

// ================================================================ setup: the party takes its places
// While the DM arms a room, each player stands their hero on a square of the start box (a 3 x 3 square where the party
// comes in), then says they're ready. Until the whole party is ready anyone may move again (2026-12-15, the DM's ask).

const START_OK = (t: Terrain | undefined) => !!t && !["wall", "climb", "pit", "dune", "mouth", "acid", "magma", "quicksand"].includes(t);

/** The squares the party may start on: the 3 x 3 square round the room's first start tile, what of it is open ground.
 *  Where walls take too much of it for the whole party, the nearest open squares beyond it are added. */
export function startBox(g: Game): Pos[] {
  const r = g.room!;
  const ok = (p: Pos) => START_OK(tileAt(g, p)?.t);
  // the middle: the square that takes in most of the room's own start tiles, then most open ground, then the one
  // furthest toward the side the party comes in from (the left: a ship's stern, a cave's mouth)
  let c = r.start[0] ?? { x: 2, y: Math.floor(r.h / 2) };
  let best = -Infinity;
  for (const s of r.start) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const m = { x: s.x + dx, y: s.y + dy };
    let score = r.start.filter((q) => dist(q, m) <= 1).length * 100 - m.x;
    for (let ey = -1; ey <= 1; ey++) for (let ex = -1; ex <= 1; ex++) if (ok({ x: m.x + ex, y: m.y + ey })) score += 10;
    if (score > best) { best = score; c = m; }
  }
  const box: Pos[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const p = { x: c.x + dx, y: c.y + dy }; if (ok(p)) box.push(p); }
  const need = Math.max(heroes(g).length, 4);
  for (let d = 2; box.length < need && d < 6; d++) {
    const ring: Pos[] = [];
    for (let y = c.y - d; y <= c.y + d; y++) for (let x = c.x - d; x <= c.x + d; x++) {
      const p = { x, y };
      if (dist(p, c) === d && ok(p)) ring.push(p);
    }
    ring.sort((a, b) => Math.abs(a.x - c.x) + Math.abs(a.y - c.y) - (Math.abs(b.x - c.x) + Math.abs(b.y - c.y)));
    box.push(...ring.slice(0, need - box.length));
  }
  return box;
}

/** Stand the party in the start box as the room is built, nearest the middle first, nobody ready yet. */
function standPartyInBox(g: Game) {
  const r = g.room!;
  r.startBox = startBox(g);
  const c = r.start[0] ?? r.startBox[0];
  const spots = [...r.startBox].sort((a, b) => dist(a, c) - dist(b, c) || a.y - b.y || a.x - b.x);
  for (const h of heroes(g)) {
    h.ready = false;
    const spot = spots.find((p) => !g.units.some((o) => o !== h && samePos(o.pos, p)));
    if (spot) h.pos = { ...spot };
  }
}

/** The whole party has placed itself and said so: the places are fixed. */
export const partyReady = (g: Game) => g.phase === "setup" && heroes(g).length > 0 && heroes(g).every((h) => h.ready);

function setupStep(g: Game, u: Unit, a: Extract<Action, { type: "place" | "ready" }>): string | null {
  if (g.phase !== "setup" || !g.room) return "Heroes take their places before the fight starts.";
  if (!isHero(u)) return "Only heroes take places.";
  if (partyReady(g)) return "The party is in position: the places are fixed now.";
  if (a.type === "ready") {
    u.ready = a.ready;
    if (partyReady(g)) {
      log(g, "The party is in position.");
      emit({ t: "text", pos: u.pos, msg: "Party ready", color: "#9fe0a0" });
    }
    return null;
  }
  if (u.ready) return "You said you were ready. Press Move again to change places.";
  const box = g.room.startBox ?? [];
  if (!box.some((p) => samePos(p, a.to))) return "Start inside the gold square.";
  if (samePos(u.pos, a.to)) return null;
  if (g.units.some((o) => o !== u && samePos(o.pos, a.to) && o.hp > 0)) return "Someone is already standing there.";
  if (!isFinite(stepCost(g, u, a.to.x, a.to.y))) return "You can't stand there.";
  emit({ t: "move", id: u.id, path: [{ ...u.pos }, { ...a.to }], slide: true });
  u.pos = { ...a.to };
  markExplored(g);
  return null;
}

export function applyAction(g: Game, actor: string, a: Action): Result {
  EV = []; clearTape();
  const dice = g.rngState;
  const ok = (): Result => settled(g);
  // (a refused action changes nothing, the dice included: a Hurl at a wall with no clear foot had shuffled them first)
  const fail = (error: string): Result => { g.rngState = dice; return { ok: false, error, events: [] }; };
  const shape = actionShapeError(a);
  if (shape) return fail(shape);
  if (a.type === "ability" && a.target) a = { ...a, target: { x: a.target.x, y: a.target.y } };
  if (a.type === "move") a = { ...a, to: { x: a.to.x, y: a.to.y } };
  try {
    const u = unitById(g, (a as any).unit);
    if (!u) return fail("Unknown unit.");
    if (!actorOwnsUnit(g, actor, u)) return fail("Not your unit.");
    if (u.down || u.hp <= 0) return fail("That unit is down.");
    if (isSpirit(u)) return fail("Nobody steers a spirit: it goes by itself.");
    if (a.type === "place" || a.type === "ready") { const err = setupStep(g, u, a); return err ? fail(err) : ok(); }
    // (a stance is not a turn: a hero who has ended theirs can still set one)
    if (a.type === "overwatch" || a.type === "flee") { const err = stanceStep(g, u, a); return err ? fail(err) : ok(); }
    if (u.side === "hero" && g.phase !== "players") return fail("Not the players' phase.");
    if (u.side === "enemy" && g.phase !== "dm") return fail("Not the DM's phase.");
    if (u.done && u.side === "hero") return fail("That hero already ended their turn.");
    const byDm = actor === "dm";

    if (a.type === "move") {
      // (Cunning Dash and Hasten hand out movement in the middle of a turn: being held still holds)
      if (u.status.restrained || u.status.rooted) return fail(u.side === "hero" ? "You are restrained." : "It is held fast.");
      if (u.moveLeft <= 0) return fail("No movement left.");
      const err = doMove(g, u, a.to);
      if (err) return fail(err);
    } else if (a.type === "ability") {
      const err = useAbility(g, u, a, byDm);
      if (err) return fail(err);
      if (u.side === "enemy") u.ambush = false; // acting reveals an ambusher
    } else if (a.type === "endTurn") {
      if (u.side === "hero") u.done = true;
      else u.actions = u.bonus = u.moveLeft = 0;
    } else if (a.type === "harvest") {
      if (u.bonus <= 0) return fail("No bonus action left.");
      const it = g.room!.items.find((i) => i.id === a.item && i.kind === "remains");
      if (!it) return fail("Nothing to harvest.");
      if (dist(it.pos, u.pos) > 1) return fail("Too far to harvest.");
      u.bonus--;
      g.room!.items = g.room!.items.filter((i) => i !== it);
      const n = it.amount ?? 1;
      g.campaign.inventory.reagents += n;
      g.ledger.reagents += n;
      const hs = g.ledger.heroStats[u.templ];
      if (hs) hs.harvested += n;
      u.hidden = false;
      emit({ t: "loot", pos: it.pos, kind: "reagent", amount: n });
      log(g, `${u.name} harvests ${n} reagent${n > 1 ? "s" : ""} from the remains.`);
    } else if (a.type === "useReagent") {
      if (u.bonus <= 0) return fail("No bonus action left.");
      if (g.campaign.inventory.reagents <= 0) return fail("No reagents.");
      const tgt = a.target ? unitById(g, a.target) : u;
      if (!tgt || tgt.side !== "hero" || tgt.templ === "echo") return fail("Pick an ally.");
      if (dist(tgt.pos, u.pos) > 1) return fail("Must be adjacent.");
      if (tgt.down && !canHealUp(g, tgt)) return fail(`${tgt.name} has been down too long for a tonic. Only a revive will do.`);
      u.bonus--;
      g.campaign.inventory.reagents--;
      emit({ t: "text", pos: tgt.pos, msg: "Tonic!", color: "#9be04a" });
      emit({ t: "sfx", name: "tonic", pos: tgt.pos, id: tgt.id });
      heal(g, u, tgt, 35);
      g.ledger.flags.tonic = (g.ledger.flags.tonic ?? 0) + 1;
    } else if (a.type === "freeAlly") {
      // Anyone can pull a restrained friend loose: it costs an action (one attack), and the friend can move again.
      if (!isHero(u)) return fail("Only a hero can do that.");
      if (u.actions <= 0) return fail("No action left.");
      const tgt = unitById(g, a.target);
      if (!tgt || !isHero(tgt) || tgt === u || !alive(tgt)) return fail("Pick an ally.");
      if (dist(tgt.pos, u.pos) > 1) return fail("Must be adjacent.");
      if (!tgt.status.restrained && !tgt.status.asleep) return fail(`${tgt.name} is not restrained.`);
      u.actions--;
      if (tgt.status.asleep) {
        // (the Auditor's Torpor Ray: shaken awake, they have their turn after all)
        delete tgt.status.asleep;
        resetTurn(tgt);
        emit({ t: "text", pos: tgt.pos, msg: "Shaken awake", color: "#cfe0ff" });
        emit({ t: "sfx", name: "freed", pos: tgt.pos, id: tgt.id });
        log(g, `${u.name} shakes ${tgt.name} awake.`);
      } else {
      delete tgt.status.restrained;
      if (!tgt.done) tgt.moveLeft = Math.max(tgt.moveLeft, Math.ceil(turnSpeed(tgt) * FREED_MOVE));
      emit({ t: "text", pos: tgt.pos, msg: "Freed!", color: "#cfe0ff" });
      emit({ t: "sfx", name: "freed", pos: tgt.pos, id: tgt.id });
      log(g, `${u.name} pulls ${tgt.name} free.`);
      }
    }
    // a hero on overwatch answers whatever has just acted where they can reach it
    if (u.side === "enemy" && (a.type === "move" || a.type === "ability")) overwatchFire(g, u);
    markExplored(g);
    checkEnd(g);
    if (g.phase === "players" && liveHeroes(g).every((h) => h.done)) {
      // auto-advance handled by the server (DM may want a beat); mark here.
    }
    return ok();
  } catch (e: any) {
    return fail("Engine error: " + (e?.message ?? e));
  }
}

// ================================================================ phases
function ensureHeroes(g: Game) {
  g.units = g.units.filter((u) => !isHero(u) && u.templ !== "echo" && u.hired === undefined && !isSpirit(u));
}

/** An encounter on the overworld map: the room list is given outright, and the delve remembers its hex. */
export interface EncounterOpts { hex: number; kinds: RoomKind[]; bonus?: number; boss?: string }

export function startDelve(g: Game, rooms: number, heroIds: string[], seed?: number, enc?: EncounterOpts): Result {
  EV = []; clearTape();
  let kinds: RoomKind[] = [];
  if (enc) {
    kinds = [...enc.kinds];
    rooms = kinds.length;
  } else {
    rooms = Math.max(4, Math.min(7, rooms | 0));
    for (let i = 0; i < rooms - 1; i++) kinds.push("skirmish");
    kinds.push("boss");
    if (rooms >= 4) kinds[Math.min(1, rooms - 2)] = "ambush";
    if (rooms >= 5) kinds[rooms - 2] = "elite";
  }
  g.campaign.delvesAttempted++;
  g.ledger = emptyLedger();
  const map = enc ? g.campaign.map : null;
  g.delve = { rooms, index: 0, kinds, seed: seed ?? Math.floor(rand(g) * 1e9), resurrectUsed: !!map?.resurrectUsed, pending: [] };
  if (enc) { g.delve.hex = enc.hex; g.delve.bonus = enc.bonus ?? 0; g.delve.boss = enc.boss; }
  if (enc && growthOn(map) && map.spent?.length) g.delve.spent = [...map.spent];
  g.heroOrder = ROSTER.filter((h) => heroIds.includes(h)).slice(0, PARTY_MAX); // main characters first, four at most
  g.units = [];
  g.round = 0;
  log(g, rooms === 1 ? "A fight in the tunnels." : `A ${rooms}-room delve into the hive begins.`);
  buildRoom(g, true);
  return settled(g);
}

/**
 * A fight on the surface (a key of SITES): one room under the open sky, with its own creatures and none of the hive's
 * rules. It is not a delve: the hive learns nothing from it and it is not counted as one. Started from the lobby for
 * now; the campaign chart will start these on a sailing leg.
 */
export function startSurface(g: Game, site: string, heroIds: string[], seed?: number, sea?: { kind: SeaKind; place?: number; bonus?: number; rooms?: { site: string; kind: RoomKind; budget: number }[] }): Result {
  EV = []; clearTape();
  const rooms = sea?.rooms?.length ? sea.rooms : undefined; // a dungeon of several rooms, fought one after another
  if (rooms) site = rooms[0].site;
  const s = SITES[site];
  if (!s || rooms?.some((r) => !SITES[r.site])) return { ok: false, error: "No such place.", events: [] };
  g.ledger = emptyLedger();
  const map = sea ? g.campaign.map : null; // a fight on the chart is part of the expedition; one from the lobby is not
  g.delve = { rooms: 1, index: 0, kinds: ["elite"], seed: seed ?? Math.floor(rand(g) * 1e9), resurrectUsed: !!map?.resurrectUsed, pending: [], site };
  if (rooms) Object.assign(g.delve, { rooms: rooms.length, kinds: rooms.map((r) => r.kind), sites: rooms.map((r) => r.site), budgets: rooms.map((r) => r.budget) });
  if (sea && map) {
    g.delve.sea = { kind: sea.kind, ...(sea.place !== undefined ? { place: sea.place } : {}) };
    g.delve.bonus = sea.bonus ?? 0;
    if (growthOn(map) && map.spent?.length) g.delve.spent = [...map.spent];
  }
  g.heroOrder = ROSTER.filter((h) => heroIds.includes(h)).slice(0, PARTY_MAX);
  g.units = [];
  g.round = 0;
  log(g, s.intro);
  buildRoom(g, true);
  return settled(g);
}

function bossRoomBoss(g: Game) {
  return g.delve!.boss ?? BOSSES[(g.delve!.seed + g.campaign.delvesAttempted) % BOSSES.length];
}

/**
 * The expedition this fight belongs to, if it belongs to one: a hex of the hive map, or a fight at sea on the chart.
 * Such a fight carries the party's wounds, boons and relics in and writes the result back. A delve or a surface fight
 * started from the lobby belongs to none and stands alone.
 */
export function expeditionMap(g: Game) {
  const d = g.delve, m = g.campaign.map;
  return d && m && (d.hex !== undefined || d.sea) ? m : null;
}

/** The overworld hex this delve is being fought on, if it is a map encounter. */
function mapHex(g: Game) {
  const m = g.campaign.map;
  return m && g.delve?.hex !== undefined ? m.hexes[g.delve.hex] ?? null : null;
}

/** Every room starts with two or three small finds lying about: mostly gold, sometimes a reagent, now and then a gem. */
function seedTreasure(g: Game) {
  const r = g.room!;
  const open: Pos[] = [];
  for (let y = 1; y < r.h - 1; y++)
    for (let x = 1; x < r.w - 1; x++) {
      const p = { x, y };
      if (tileAt(g, p)?.t !== "sand") continue;
      if (r.start.some((s) => dist(s, p) < 6) || r.mouths.some((m) => dist(m, p) < 2)) continue;
      if (unitAt(g, p, true) || r.items.some((i) => samePos(i.pos, p)) || r.traps.some((t) => samePos(t.pos, p))) continue;
      open.push(p);
    }
  const want = 2 + (rand(g) < 0.5 ? 1 : 0);
  // Most of it lies in the room's pockets (a blind bore, a burial chamber: Room.nooks), off the way through, so that
  // going for it is a choice. The rest is anywhere.
  const tucked = open.filter((p) => r.nooks?.some((k) => dist(k, p) <= 1));
  for (let n = 0; n < want && open.length; n++) {
    const from = tucked.length && rand(g) < 0.7 ? tucked : open;
    const pos = from.splice(Math.floor(rand(g) * from.length), 1)[0];
    for (const list of [open, tucked]) { const i = list.indexOf(pos); if (i >= 0) list.splice(i, 1); }
    if (r.items.some((i) => dist(i.pos, pos) < 4)) { n--; continue; } // spread them out
    const roll = rand(g);
    const it: Item = { id: newId(g, "it"), pos, kind: roll < 0.6 ? "gold" : roll < 0.9 ? "reagent" : "gem" };
    if (it.kind === "gem") it.gem = pick(g, GEM_TYPES);
    if (it.kind === "gold") it.amount = rollGold(g, "carried", TREASURE.pouchCr);
    if (it.kind === "reagent") it.amount = 1;
    r.items.push(it);
  }
}

/** An outcropping worth landing on: gemstones lying in the rock, well away from where the party comes ashore and from each other. */
function seedGems(g: Game, n: number) {
  const r = g.room!;
  const open: Pos[] = [];
  for (let y = 1; y < r.h - 1; y++)
    for (let x = 1; x < r.w - 1; x++) {
      const p = { x, y };
      if (tileAt(g, p)?.t !== "sand" || r.start.some((s) => dist(s, p) < 8) || r.mouths.some((m) => dist(m, p) < 2)) continue;
      open.push(p);
    }
  for (let i = 0; i < n && open.length; i++) {
    let pos: Pos | undefined;
    for (let tries = 0; tries < 30 && !pos; tries++) { const c = open[Math.floor(rand(g) * open.length)]; if (!r.items.some((it) => dist(it.pos, c) < 5)) pos = c; }
    if (!pos) break;
    r.items.push({ id: newId(g, "it"), pos, kind: "gem", gem: pick(g, GEM_TYPES) });
  }
}

/** Where a place's boss stands when the place has no lair drawn for it (a rock): beside the fissure furthest from the party. */
function farLair(g: Game): Pos {
  const r = g.room!;
  const far = [...r.mouths].sort((a, b) => dist(b, r.start[0]) - dist(a, r.start[0]))[0];
  if (!far) return { x: r.w - 4, y: Math.floor(r.h / 2) };
  return freeAdjacent(g, far, 3).find((p) => tileAt(g, p)?.t === "sand") ?? far;
}

/** A pirates' stash, or salvage on a wreck: piles of coin lying about, each a small hoard (TREASURE.stashCr), well apart. */
function seedStash(g: Game, n: number) {
  const r = g.room!;
  const open: Pos[] = [];
  for (let y = 1; y < r.h - 1; y++)
    for (let x = 1; x < r.w - 1; x++) {
      const p = { x, y };
      if (tileAt(g, p)?.t !== "sand" || r.start.some((s) => dist(s, p) < 7) || r.mouths.some((m) => dist(m, p) < 1) || (r.lair && dist(r.lair, p) < 2)) continue;
      open.push(p);
    }
  for (let i = 0; i < n && open.length; i++) {
    let pos: Pos | undefined;
    for (let tries = 0; tries < 30 && !pos; tries++) { const c = open[Math.floor(rand(g) * open.length)]; if (!r.items.some((it) => dist(it.pos, c) < 5)) pos = c; }
    if (!pos) break;
    r.items.push({ id: newId(g, "it"), pos, kind: "gold", amount: rollGold(g, "hoard", r.site && SITES[r.site]?.greed ? TREASURE.pileCr : TREASURE.stashCr) });
  }
}

function buildRoom(g: Game, fresh: boolean) {
  const d = g.delve!;
  const kind = d.kinds[d.index];
  const hv = hiveMods(g);
  const room = d.site ? generateSite(d.site, d.seed + d.index * 1013, kind, { gun: !!(d.sea && g.campaign.chart?.ship?.gun) }) : generateRoom(d.seed + d.index * 1013, kind, d.index, hv.mouths);
  delete d.freeBoss; // (an outcropping's one free boss is for the fight being built)
  g.room = room;
  ensureHeroes(g);
  g.units = g.units.filter((u) => u.side !== "enemy");
  const prior = new Map<string, Unit>();
  for (const id of g.heroOrder) {
    const hu = createUnit(g, id, room.start[g.heroOrder.indexOf(id) % room.start.length]);
    applyGear(g, hu); // (before health and spent uses are carried over below, so a higher maximum is not clipped)
    if (addicted(expeditionMap(g))) hu.status.withdrawal = 999; // royal jelly withdrawal lasts the whole fight
    g.units.push(hu);
  }
  // restore carried hp between rooms
  if (!fresh) for (const hu of heroes(g)) {
    const carry = (g as any)._carry?.[hu.id];
    if (carry) { hu.hp = Math.min(hu.maxHp, carry.hp); if (carry.hp <= 0) hu.hp = Math.ceil(hu.maxHp * 0.3); hu.uses = { ...hu.uses, ...carry.keepUses }; if (carry.overwatch) hu.overwatch = true; }
  }
  delete (g as any)._carry;
  // On the overworld, wounds carry from hex to hex: the first room starts with whatever the party walked in with.
  if (fresh && expeditionMap(g)) for (const hu of heroes(g)) {
    const kept = g.campaign.map!.heroes[hu.id];
    if (kept) hu.hp = Math.max(1, Math.min(hu.maxHp, Math.round(kept.hp)));
  }
  g.round = 0;
  g.phase = "setup";
  standPartyInBox(g); // (each player may move their hero within the box while the DM sets the room up)
  const ad = adaptationBonus(g);
  // More to work with in the first rooms, a gentler climb after that, and a flat trickle per round. (It was
  // 10 + 3 per room with +6 in a boss room and +3 a round late on, which starved room one and flooded the last.)
  g.budget = 14 + 2 * d.index + (kind === "ambush" ? 3 : kind === "elite" ? 4 : kind === "boss" ? 2 : 0) + (d.site ? SITES[d.site]?.budget ?? 0 : ad.budget) + (d.bonus ?? 0);
  if (d.budgets?.[d.index] !== undefined) g.budget = d.budgets[d.index] + (d.bonus ?? 0); // a room of a dungeon at sea: its own number
  g.income = 2 + (d.site ? 0 : hv.income); // (Deep Larders, a hive boon: the hive's own rooms only)
  const waves = d.site ? SITES[d.site]?.waves : undefined;
  if (waves) {
    // a fight in waves: each wave brings its own budget, and nothing trickles in between
    g.budget = waves[0].budget + (d.bonus ?? 0);
    g.income = 0;
    d.wave = 0;
    d.waveRound = 1;
    delete d.waveFresh;
  }
  if (!d.site) seedTreasure(g); // (nothing is lying about on the party's own deck)
  if (kind === "boss" && !d.site) { // (a dungeon at sea has its own boss: see the site's below, never one of the hive's)
    const bossT = bossRoomBoss(g);
    const spot = room.mouths.length ? room.mouths[room.mouths.length - 1] : { x: room.w - 4, y: 9 };
    const place = freeAdjacent(g, spot, 4);
    const bpos = unitAt(g, spot) ? place[0] : spot;
    const b = createUnit(g, bossT, bpos);
    b.purse = true;
    g.units.push(b);
    if (b.templ === "lich") dropPhylactery(g, b);
    log(g, mapHex(g)?.kind === "heart" ? `${b.name} guards the Primordium Heart.` : `${b.name} guards a primordium node here.`);
    if (mapHex(g)?.kind === "heart") placeDevice(g);
  }
  // what lies about in a place: gems in an outcropping's rock, a stash, salvage. A dungeon the party has already
  // carried something out of does not lay it out again for a second try.
  const looted = d.sites && d.sea?.place !== undefined && g.campaign.chart?.places[d.sea.place]?.looted;
  if (d.site && SITES[d.site]?.gems && !looted) seedGems(g, SITES[d.site].gems!);
  if (d.site && SITES[d.site]?.stash && !looted) seedStash(g, SITES[d.site].stash!);
  const siteBoss = d.site ? SITES[d.site]?.boss : undefined;
  if (siteBoss) {
    // a surface place with a boss of its own: it is there when the room is built, free, and the only one
    const b = createUnit(g, siteBoss, room.lair ?? farLair(g));
    b.purse = true;
    g.units.push(b);
  }
  // and its guards, at their posts (the Commodore's gun crews at their guns): free, and carrying their pay
  (d.site ? SITES[d.site]?.guards ?? [] : []).forEach((templ, i) => {
    const at = room.posts?.[i];
    const spot = at && !unitAt(g, at) ? at : freeAdjacent(g, at ?? farLair(g), 3)[0];
    if (!spot) return;
    const gd = createUnit(g, templ, spot);
    gd.purse = true;
    g.units.push(gd);
  });
  markExplored(g);
  log(g, d.site && d.rooms === 1 ? `${room.name}.` : `Room ${d.index + 1}/${d.rooms}: ${room.name}.`);
  if (d.site && d.index > 0 && SITES[d.site]?.intro) log(g, SITES[d.site].intro); // (the first room's is logged as the fight starts)
}

/** Heal and refresh heroes between rooms, then build the next room. */
export function nextRoom(g: Game): Result {
  EV = []; clearTape();
  const d = g.delve!;
  const carry: Record<string, any> = {};
  for (const hu of heroes(g)) {
    let hp = hu.hp;
    if (hu.down) hp = Math.ceil(hu.maxHp * 0.3);
    else hp = Math.min(hu.maxHp, hp + Math.ceil(hu.maxHp * 0.4));
    // persistent per-delve uses are kept; the rest refresh.
    // (what is once a delve stays spent from room to room; everything else is fresh in the next room)
    const keepUses: Record<string, number> = {};
    for (const aid of allAbilities(hu.templ)) {
      const ab = ABILITIES[aid];
      if (ab?.perDelve && ab.uses) keepUses[ab.param?.group ?? ab.id] = hu.uses[ab.param?.group ?? ab.id] ?? 0;
    }
    carry[hu.id] = { hp, keepUses, overwatch: !!hu.overwatch }; // (a stance set in one room stands in the next)
  }
  d.index++;
  if (d.sites) { d.site = d.sites[d.index]; delete d.wave; delete d.waveRound; delete d.waveFresh; delete d.gunFired; } // (a dungeon at sea: its next place, and the swivel gun reloaded)
  (g as any)._carry = carry;
  buildRoom(g, false);
  return settled(g);
}

export function beginCombat(g: Game): Result {
  if (g.phase !== "setup") return { ok: false, error: "Not in setup.", events: [] };
  if (enemies(g).length === 0) return { ok: false, error: "Place at least one enemy first.", events: [] };
  EV = []; clearTape();
  g.round = 1;
  g.phase = "players";
  for (const e of g.units.filter((u) => u.side === "enemy")) {
    e.ambush = e.ambush;
  }
  for (const w of enemies(g).filter((u) => hasTag(u, "program"))) { w.ambush = undefined; autoProgram(g, w); announce(g, w); } // its opening orders, so round one is announced too
  startPlayersPhase(g);
  log(g, "Combat begins!");
  emit({ t: "banner", text: "COMBAT BEGINS" });
  return settled(g);
}

function startPlayersPhase(g: Game) {
  for (const d of g.units.filter((x) => x.hired !== undefined && g.round >= x.hired!)) dismissDragon(g, d, "time"); // (his four rounds are up)
  for (const s of g.units.filter((x) => isSpirit(x) && x.until !== undefined && g.round >= x.until)) dismissSpirit(g, s, "time"); // (an earth spirit's three)
  for (const u of g.units.filter((x) => x.side === "hero")) {
    if (u.down) continue;
    resetTurn(u);
    if (u.mods?.regen && g.round > 1) {
      // Hydra's Blood (a relic): the wearer mends a little as their turn begins, unless cold reached them
      if (u.status.frostbitten) { delete u.status.frostbitten; emit({ t: "text", pos: u.pos, msg: "Cold: no mending", color: "#9bdcff" }); }
      else if (u.hp < u.maxHp) heal(g, null, u, u.mods.regen);
    }
  }
  markExplored(g);
}

export function endPlayersPhase(g: Game): Result {
  EV = []; clearTape();
  if (g.phase !== "players") return { ok: false, error: "Not the players' phase.", events: [] };
  g.phase = "dm";
  const surge = surgeIn(g) === 0;
  if (surge) timeSurge(g); // before the hive's turn is dealt out, so the quickened and the newly hatched act in it
  rootsTurn(g); // whatever Entangling Roots hold is crushed a little more
  hugTurn(g); // what Muddle the bear holds strains to get out, or is crushed
  spiritsTurn(g); // his spirits that have not struck this round go now, before the first monster
  reformLiches(g); // a collapsed lich whose time has come pours back together beside his phylactery
  regrowHeads(g); // the hydra mends, unless cold reached it
  for (const w of g.units.filter((u) => u.side === "enemy" && hasTag(u, "program") && alive(u))) runProgram(g, w); // what the Warden announced last round
  fireGuns(g); // the Commodore's gun crews fire where they laid their guns
  risingHeat(g); // the efreet's rock runs molten round its fissures
  strikeCharge(g); // lightning strikes where Entheranax's hoard was charged
  // an Arcanomechanic Sentinel sees whoever of the party was hiding near it
  for (const h of partyUnits(g).filter((x) => x.hidden && enemies(g).some((e) => hasTag(e, "sentinel") && dist(e.pos, x.pos) <= SENTINEL_SIGHT))) {
    h.hidden = false;
    emit({ t: "text", pos: h.pos, msg: "Seen!", color: "#ffd" });
    log(g, `A sentinel's head turns: ${h.name} is seen.`);
  }
  for (const e of g.units.filter((u) => u.side === "enemy")) {
    resetTurn(e);
    if (e.status.challenged && !e.taunt) delete e.status.challenged;
  }
  emit({ t: "banner", text: surge ? "TIME SURGE" : g.delve?.site ? SITES[g.delve.site]?.banner ?? "THEY COME ON" : "THE HIVE MOVES" });
  checkEnd(g);
  return settled(g);
}

export function endDmPhase(g: Game): Result {
  EV = []; clearTape();
  if (g.phase !== "dm") return { ok: false, error: "Not the DM's phase.", events: [] };
  for (const w of enemies(g).filter((u) => hasTag(u, "program"))) { autoProgram(g, w); announce(g, w); } // slots the DM left empty fill themselves
  for (const c of enemies(g).filter((u) => hasTag(u, "gunner") && !u.program?.length)) autoLay(g, c); // (a gun the DM did not fire fires itself)
  if (g.delve?.waveFresh) { g.delve.waveFresh--; if (!g.delve.waveFresh) delete g.delve.waveFresh; } // he has had a turn with the wave that came
  // a fanatic that would not fall has had its turn: now it falls
  for (const f of enemies(g).filter((e) => e.stood && e.status.lastStand !== undefined)) {
    delete f.status.lastStand;
    f.hp = 0;
    log(g, `The ${f.name} has had its last turn. It falls.`);
    kill(g, null, f);
  }
  chargeLair(g); // Entheranax's hoard: where the lightning strikes next
  tickRound(g);
  if (g.phase === "dm") {
    g.round++;
    g.phase = "players";
    startPlayersPhase(g);
    emit({ t: "banner", text: `ROUND ${g.round}` });
    if (surgeIn(g) === 0) {
      // a round's warning, so the party can go for a conduit or brace
      const names = conduits(g).map((c) => c.name.replace(" Conduit", "")).join(", ");
      emit({ t: "banner", text: "THE DEVICE WINDS UP" });
      log(g, `The device winds up: a time surge hits when the hive moves this round. Conduits standing: ${names}.`);
    }
    checkEnd(g);
  }
  return settled(g);
}

function tickRound(g: Game) {
  const r = g.room!;
  // Damage over time and hazards.
  for (const u of [...g.units]) {
    if (u.hp <= 0 || u.down) continue;
    if (u.status.burning) damage(g, null, u, rollDice(g, "2d4"), "fire", { label: "burning", noStats: false });
    if (u.hp <= 0 || u.down) continue;
    if (u.burrowed || u.templ === "echo") continue;
    for (const fx of r.fx) {
      if (!samePos(fx.pos, u.pos)) continue;
      if (hasTag(u, "vir") && fx.kind !== "acidpool") continue; // Vir are at home in their own vapors
      if (fx.kind === "vapor") damage(g, null, u, rollDice(g, "1d6"), "poison", { label: "vapor" });
      else if (fx.kind === "sporecloud") damage(g, null, u, rollDice(g, "2d6"), "poison", { label: "spores" });
      else if (fx.kind === "acidpool" && !isFlyer(u)) damage(g, null, u, rollDice(g, "2d6"), "acid", { label: "acid" });
      if (u.hp <= 0 || u.down) break;
    }
    if (u.hp <= 0 || u.down) continue;
    const t = tileAt(g, u.pos);
    if (t?.t === "acid" && !isFlyer(u)) damage(g, null, u, rollDice(g, "2d6"), "acid", { label: "acid" });
    if (t?.t === "magma" && !isFlyer(u) && !magmaProof(u)) damage(g, null, u, rollDice(g, MAGMA.dmg), "fire", { label: "magma" });
  }
  hotsTick(g); // Regrowth and a Tree of Life mend a little, after the hive has done its worst
  // Decay fx, items, statuses.
  for (const fx of r.fx) fx.turns--;
  r.fx = r.fx.filter((f) => f.turns > 0);
  for (const it of r.items) if (it.ttl !== undefined) it.ttl--;
  const faded = r.items.filter((i) => i.kind === "remains" && (i.ttl ?? 1) <= 0);
  if (faded.length) {
    r.items = r.items.filter((i) => !faded.includes(i));
    log(g, "Remains sublimate into vapor.");
  }
  for (const u of g.units) {
    for (const k of Object.keys(u.status)) {
      // Knocked flat lasts until its owner's next turn begins, which halves that turn's movement and stands them up
      // (resetTurn). Counted down here it was gone before a hero's turn ever came: every knock-down the hive dealt
      // (Tremor, the worm, the Warden's March, a fall, going overboard) cost a hero nothing. Found 2026-11-30.
      if (k === "prone") continue;
      u.status[k]--;
      if (u.status[k] <= 0) {
        delete u.status[k];
        if (k === "challenged") u.taunt = undefined;
        if (k === "marked") delete u.markBy;
        if (k === "lifebloom") delete u.bloomBy; // (its wait ran out: nothing happens)
      }
    }
    if (u.hp > 0 && u.status.revealed === undefined && u.ambush === false) delete u.ambush;
  }
  // (what the bear holds stays restrained for as long as he holds it, not for a count of rounds)
  loosen(g);
  for (const v of g.units) if (v.status.grabbed && alive(v)) { v.status.grabbed = HELD; v.status.restrained = HELD; }
  // Budget income (hive time runs fast).
  g.budget += g.income;
  const wv = wavesOf(g);
  if (wv) {
    // a fight in waves: the next lot come by themselves when their time is up, whatever still stands on the deck
    const d = g.delve!;
    const more = (d.wave ?? 0) < wv.length - 1;
    const left = more ? (d.waveRound ?? 1) + (SITES[d.site!].waveEvery ?? 4) - (g.round + 1) : 0;
    if (more && left <= 0) { log(g, `Round ${g.round} ends.`); nextWave(g, g.round + 1, true); }
    else log(g, more ? `Round ${g.round} ends. The next sail is ${left} round${left === 1 ? "" : "s"} off, or here sooner if the deck is cleared.` : `Round ${g.round} ends. No more sails stand in: this is the last of them.`);
  } else
  log(g, g.delve?.site ? `Round ${g.round} ends. More are on their way (+${g.income} budget).` : `Round ${g.round} ends. The hive stirs (+${g.income} budget).`);
  if (liveHeroes(g).length === 0) checkEnd(g);
}

export function concedeRoom(g: Game): Result {
  EV = []; clearTape();
  if (g.phase !== "players" && g.phase !== "dm" && g.phase !== "setup") return { ok: false, error: "Nothing to end.", events: [] };
  g.units = g.units.filter((u) => u.side === "hero" || u.templ === "echo");
  log(g, g.delve?.site ? "What is left of them breaks off." : "The remaining Vir retreat into the tunnels.");
  if (g.phase === "setup") { g.phase = "players"; g.round = 1; }
  roomCleared(g);
  return settled(g);
}

// ================================================================ DM tools
export type DmAction =
  | { type: "spawn"; templ: string; pos: Pos; ambush?: boolean }
  | { type: "trap"; kind: TrapKind; pos: Pos }
  | { type: "terrain"; kind: keyof typeof TERRAIN_COSTS; pos: Pos }
  | { type: "treasure"; kind: "gem" | "reagent" | "gold"; pos: Pos }
  | { type: "remove"; id: string }
  | { type: "setHp"; id: string; hp: number }
  | { type: "moveUnit"; id: string; pos: Pos }
  | { type: "addBudget"; amount: number }
  | { type: "healAll" }
  /** Spend a one-fight hive boon (hive.ts) on the fight on the board. `id`: the creature, for an Alpha. */
  | { type: "hiveSpend"; boon: string; id?: string };

/** A fight on a small outcropping: the DM may stand one boss on it for free while he sets it up (his ask of 2026-12-22). */
export const outcropFight = (g: Game) => g.delve?.site === "outcrop" || g.delve?.sea?.kind === "outcrop";
/** Is this something the DM could bring to the fight on the board, wherever it is? (The spawn list and the server both ask.) */
export function spawnAllowed(g: Game, templ: string): boolean {
  const site = g.delve?.site;
  if (SUMMONED.includes(templ)) return true; // (called up at the table: it comes wherever the party is)
  if (!site) return !SURFACE_UNITS.includes(templ) || BOSSES.includes(templ);
  if (siteRoster(site, g.delve?.wave).includes(templ)) return true;
  if (outcropFight(g) && OUTCROP_BOSSES.includes(templ)) return true;
  return hiveMods(g).surface && SPAWNABLE.includes(templ); // Surface Brood (a hive boon): the Vir have left the hive
}

/** A tile at the edge of a surface place: open sand lies beside it. */
export function atRail(g: Game, pos: Pos) {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const n = tileAt(g, { x: pos.x + dx, y: pos.y + dy });
    if (!n || n.t === "dune") return true; // (the board's edge is open sand too)
  }
  return false;
}

function dmCanPlaceHere(g: Game, pos: Pos, kind: string, templ?: string): string | null {
  const t = tileAt(g, pos);
  if (!t) return "Off the map.";
  if (t.t === "wall" || t.t === "climb") return "That's solid rock.";
  // (the party's start box is theirs to stand in while they choose their places)
  if (g.phase === "setup" && kind !== "treasure" && g.room!.startBox?.some((p) => samePos(p, pos))) return "That square is where the party starts.";
  if (kind === "spawn") {
    if (unitAt(g, pos, true)) return "Tile occupied.";
    if (g.phase === "setup") return null;
    if (SUMMONED.includes(templ ?? "")) return null; // (a summoned boss arrives where it likes, in plain sight if it likes)
    const vis = visibleSet(g);
    const seen = vis.has(pos.y * g.room!.w + pos.x);
    const mouth = g.room!.mouths.some((m) => samePos(m, pos));
    const sdef = g.room!.site ? SITES[g.room!.site] : undefined;
    if (seen && sdef?.surfacing && t.t === "dune" && TEMPLATES[templ ?? ""]?.tags.includes("sandswim")) return null; // it comes up out of the sand
    if (seen && sdef?.rail && t.t !== "dune" && atRail(g, pos)) return null; // over the rail, wherever there is room
    if (seen && !mouth) return g.room!.site ? `Players can see that tile. More can only arrive at ${SITES[g.room!.site]?.boarding ?? "a way in"}.` : "Players can see that tile. Spawn in darkness or at a tunnel mouth.";
  }
  return null;
}

export function dmAction(g: Game, a: DmAction): Result {
  EV = []; clearTape();
  const fail = (error: string): Result => ({ ok: false, error, events: [] });
  const r = g.room;
  if (!r) return fail("No active room.");
  // (the same care as applyAction: a tile that is not two whole numbers left a unit standing nowhere the screen could draw)
  const raw = a as any;
  if (!raw || typeof raw !== "object" || !isWord(raw.type)) return fail("That is not an action.");
  if ("pos" in raw && !isCell(raw.pos)) return fail("Pick a tile.");
  if ("id" in raw && !isWord(raw.id)) return fail("Unknown unit.");
  if ("templ" in raw && !isWord(raw.templ)) return fail("Unknown creature.");
  if (raw.pos) a = { ...raw, pos: { x: raw.pos.x, y: raw.pos.y } };
  try {
    switch (a.type) {
      case "spawn": {
        const tpl = TEMPLATES[a.templ];
        if (!tpl || tpl.side !== "enemy") return fail("Unknown creature.");
        // the surface and the hive keep to themselves
        const site = g.delve?.site;
        // (two ways round that: an outcropping's one free boss, and the hive boon that lets the Vir out)
        const summoned = SUMMONED.includes(a.templ); // (called up at the table: anywhere, free, as often as the DM likes)
        const outcropBoss = !summoned && outcropFight(g) && OUTCROP_BOSSES.includes(a.templ);
        const abroad = !!site && !summoned && !outcropBoss && hiveMods(g).surface && SPAWNABLE.includes(a.templ);
        if (site && !summoned && !outcropBoss && !abroad && !SITES[site]?.roster.includes(a.templ)) return fail("Nothing of the hive is out here.");
        if (site && !summoned && !outcropBoss && !abroad && !siteRoster(site, g.delve?.wave).includes(a.templ)) return fail("Not yet: that one comes with a later wave.");
        if (!site && SURFACE_UNITS.includes(a.templ) && !BOSSES.includes(a.templ)) return fail("That belongs to the surface, not the hive.");
        if (outcropBoss) {
          if (g.phase !== "setup") return fail("An outcropping's boss is stood on it while you set the fight up, not once it has begun.");
          if (g.units.some((x) => x.id === g.delve!.freeBoss && x.hp > 0)) return fail("An outcropping gets one boss for free, and it is already here. Remove it to choose another.");
        }
        const boss = BOSSES.includes(a.templ) || outcropBoss || summoned;
        const cost = boss ? 0 : tpl.cost + (a.ambush ? 1 : 0);
        if (g.phase !== "setup" && g.phase !== "dm" && g.phase !== "players") return fail("Not now.");
        if (g.budget < cost) return fail(`Need ${cost} budget.`);
        const e = dmCanPlaceHere(g, a.pos, "spawn", a.templ);
        if (e) return fail(e);
        const u = spawnUnit(g, a.templ, a.pos);
        if (!u) return fail("Can't place there.");
        if (a.ambush && !hasTag(u, "program")) { u.ambush = true; } // (the Warden calls its orders out loud: it cannot lie in ambush)
        u.purse = true; // bought by the DM: it has coin on it
        if (u.templ === "lich") dropPhylactery(g, u);
        if (outcropBoss) { g.delve!.freeBoss = u.id; log(g, `Something has made this rock its own: ${u.name}.`); }
        g.budget -= cost;
        if (g.phase === "setup") {
          const tmpl = TEMPLATES[u.templ];
          u.moveLeft = 0;
        }
        break;
      }
      case "trap": {
        const c = TRAP_COSTS[a.kind];
        if (!c) return fail("Unknown trap.");
        if (g.delve?.site) return fail("The hive's traps are the hive's. Not out here.");
        if (g.budget < c.cost) return fail(`Need ${c.cost} budget.`);
        const e = dmCanPlaceHere(g, a.pos, "trap");
        if (e) return fail(e);
        const t = tileAt(g, a.pos)!;
        if (t.t === "pit") return fail("Not on a pit.");
        if (r.traps.some((x) => samePos(x.pos, a.pos))) return fail("Already trapped.");
        r.traps.push({ id: newId(g, "tr"), pos: { ...a.pos }, kind: a.kind, revealed: false });
        g.budget -= c.cost;
        break;
      }
      case "terrain": {
        const c = TERRAIN_COSTS[a.kind];
        if (!c) return fail("Unknown terrain.");
        if (g.delve?.site) return fail("The hive's ground is the hive's. Not out here.");
        if (g.budget < c.cost) return fail(`Need ${c.cost} budget.`);
        const e = dmCanPlaceHere(g, a.pos, "terrain");
        if (e) return fail(e);
        const t = tileAt(g, a.pos)!;
        if (a.kind === "vapor") {
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const p = { x: a.pos.x + dx, y: a.pos.y + dy };
              const tt = tileAt(g, p);
              if (!tt || tt.t === "wall" || tt.t === "climb") continue;
              r.fx.push({ id: newId(g, "fx"), kind: "vapor", pos: p, turns: 3 });
            }
        } else {
          if (t.t !== "sand" && t.t !== "rubble") return fail("Needs open floor.");
          t.t = a.kind === "acidpool" ? "acid" : a.kind;
        }
        g.budget -= c.cost;
        break;
      }
      case "treasure": {
        const c = TREASURE_COSTS[a.kind];
        if (!c) return fail("Unknown treasure.");
        const e = dmCanPlaceHere(g, a.pos, "treasure");
        if (e) return fail(e);
        const t = tileAt(g, a.pos)!;
        if (t.t === "pit") return fail("Not on a pit.");
        if (t.t === "dune") return fail("Not on the open sand: it would be gone.");
        if (g.delve?.site && a.kind === "reagent") return fail("Reagents are what the Vir leave. There are none out here.");
        if (r.items.some((x) => samePos(x.pos, a.pos))) return fail("Something is already there.");
        const it: Item = { id: newId(g, "it"), pos: { ...a.pos }, kind: a.kind };
        if (a.kind === "gem") it.gem = pick(g, GEM_TYPES);
        if (a.kind === "gold") it.amount = rollGold(g, "carried", TREASURE.pouchCr);
        if (a.kind === "reagent") it.amount = 1;
        r.items.push(it);
        g.budget += c.gain; // treasure is a bargain with the party: more loot for them, more monsters for the DM
        break;
      }
      case "remove": {
        const u = unitById(g, a.id);
        if (!u || u.side !== "enemy") return fail("Pick an enemy.");
        // a lich and his phylactery go together
        const other = u.templ === "lich" ? phylacteryOf(g, u) : hasTag(u, "phylactery") ? lichOf(g, u) : undefined;
        // (what the party never saw goes without a sign on their screens: the server keeps a dmOnly event from players)
        const unseen = !!(u.ambush || u.hidden);
        if (other) { g.units = g.units.filter((x) => x !== other); emit({ t: "death", id: other.id, pos: other.pos, templ: other.templ, silent: true, ...(unseen ? { dmOnly: true } : {}) }); }
        g.units = g.units.filter((x) => x !== u);
        if (g.phase === "setup") g.budget += BOSSES.includes(u.templ) || SUMMONED.includes(u.templ) ? 0 : TEMPLATES[u.templ].cost + (u.ambush ? 1 : 0);
        emit({ t: "death", id: u.id, pos: u.pos, templ: u.templ, silent: true, ...(unseen ? { dmOnly: true } : {}) });
        break;
      }
      case "setHp": {
        const u = unitById(g, a.id);
        if (!u) return fail("Unknown unit.");
        u.hp = Math.max(0, Math.min(u.maxHp, a.hp | 0));
        if (u.hp <= 0 && (u.side === "enemy" || (isHero(u) && !u.down))) kill(g, null, u); // 0 HP downs a hero too
        else if (u.hp > 0 && u.down) { u.down = false; standClear(g, u); resetTurn(u); }
        break;
      }
      case "moveUnit": {
        const u = unitById(g, a.id);
        if (!u) return fail("Unknown unit.");
        const t = tileAt(g, a.pos);
        if (!t || t.t === "wall") return fail("Invalid tile.");
        if ((unitAt(g, a.pos, true) && unitAt(g, a.pos, true) !== u) || (echoAt(g, a.pos) && echoAt(g, a.pos) !== u)) return fail("Occupied.");
        const from = { ...u.pos };
        u.pos = { ...a.pos };
        emit({ t: "tele", id: u.id, from, to: { ...a.pos } });
        break;
      }
      case "addBudget":
        g.budget = Math.max(0, g.budget + (a.amount | 0));
        break;
      case "healAll":
        for (const hu of heroes(g)) { hu.hp = hu.maxHp; if (hu.down) { hu.down = false; standClear(g, hu); resetTurn(hu); } }
        break;
      case "hiveSpend": {
        // a one-fight hive boon (hive.ts), spent on the fight on the board
        // (in a fight that belongs to the expedition: one started from the lobby stands alone, see hiveMods)
        const m = expeditionMap(g);
        if (!m && g.campaign.map) return fail("This fight is not part of the expedition. The hive's boons stay with the map.");
        if (!isWord(raw.boon) || !m || hiveCharges(m, a.boon) <= 0) return fail("You have no such boon to spend.");
        if (g.phase !== "setup" && g.phase !== "dm" && g.phase !== "players") return fail("Not now.");
        if (a.boon === "hf_swarm") {
          g.budget += HIVE_RULES.swarm;
          log(g, `More of them are on their way than there should be (+${HIVE_RULES.swarm} budget).`);
        } else if (a.boon === "hf_frenzy") {
          const side = enemies(g).filter((e) => !e.isObject);
          if (!side.length) return fail("Nothing of yours is on the board to drive into a frenzy.");
          for (const e of side) e.status.frenzied = HIVE_RULES.frenzyRounds;
          emit({ t: "banner", text: "FRENZY" });
          log(g, `A frenzy takes them: everything on the DM's side is ${HIVE_RULES.frenzyAtk} better to hit for ${HIVE_RULES.frenzyRounds} rounds.`);
        } else if (a.boon === "hf_alpha") {
          const u = a.id ? unitById(g, a.id) : undefined;
          if (!u || u.side !== "enemy" || u.hp <= 0) return fail("Select one of your creatures first.");
          if (u.isObject || hasTag(u, "boss")) return fail("Not a boss, an egg sac or a machine: something that fights.");
          if (u.alpha) return fail("It is an alpha already.");
          const more = Math.round(u.maxHp * HIVE_RULES.alphaHp);
          u.alpha = true;
          u.maxHp += more;
          u.hp += more;
          u.name = `Alpha ${u.name}`;
          emit({ t: "text", pos: u.pos, msg: "Alpha", color: "#ffd25a", ...(u.ambush || u.hidden ? { dmOnly: true } : {}) });
          if (!u.ambush && !u.hidden) log(g, `One of them stands taller than the rest: an ${u.name} (+${more} health, ${HIVE_RULES.alphaAtk} better to hit, ${HIVE_RULES.alphaDmg} more damage a hit).`);
        } else return fail("That boon is not spent in a fight.");
        m.hiveCharges = { ...(m.hiveCharges ?? {}), [a.boon]: hiveCharges(m, a.boon) - 1 };
        break;
      }
    }
    markExplored(g);
    checkEnd(g);
    return settled(g);
  } catch (e: any) {
    return fail("Engine error: " + (e?.message ?? e));
  }
}

export function approveAdaptations(g: Game, ids: string[]): Result {
  const c = g.campaign;
  for (const id of ids) if (ADAPTATIONS.some((a) => a.id === id) && !c.adaptations.includes(id)) c.adaptations.push(id);
  if (g.delve) g.delve.pending = [];
  return { ok: true, events: [] };
}

/** The party walks out mid-delve: no win, no loss, loot and stats so far are kept, the hive still learns. */
export function retreatDelve(g: Game): Result {
  EV = []; clearTape();
  if (!g.delve || !["setup", "players", "dm", "cleared"].includes(g.phase)) return { ok: false, error: "No delve is running.", events: [] };
  g.delve.result = "retreat";
  g.phase = "delveEnd";
  log(g, "The party withdraws from the hive. The delve ends here.");
  finalizeDelve(g);
  return settled(g);
}

/**
 * What the chart does when the table comes back to it from a fight: a long voyage may have more to meet (chart.ts sets
 * this; the engine does not know the travel cards).
 */
export const seaHooks: { back?: (g: Game) => GameEvent[] } = {};

/** Leave a finished or called-off delve: back to the overworld map if it was fought there, otherwise the lobby. */
export function leaveDelve(g: Game, wasMapEncounter = g.delve?.hex !== undefined || !!g.delve?.sea): Result {
  returnToLobby(g);
  const m = g.campaign.map, ch = g.campaign.chart;
  // back to where the table was: the hive map, or the chart if this was a fight at sea
  if (wasMapEncounter && m && m.started) g.phase = ch && !ch.inHive ? "chart" : "map";
  return { ok: true, events: g.phase === "chart" ? seaHooks.back?.(g) ?? [] : [] };
}

export function returnToLobby(g: Game): Result {
  g.phase = "lobby";
  g.room = null;
  g.delve = null;
  g.units = [];
  g.round = 0;
  g.budget = 0;
  return { ok: true, events: [] };
}

export { SPAWNABLE };
