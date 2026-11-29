import type { Campaign, Game, Item, Pos, Trap, Fx, Phase, Unit, HeroStats, HexKind, MapHex, MapPath, Overworld, Instr } from "./types";
import { ABILITIES, ADAPTATIONS, TEMPLATES } from "./data";
import { alive, isHero, visibleSet, conduits, surgeIn, DEVICE, lichOf } from "./engine";
import { encounterFor, lockedParty, mapHp, mapMoves, mapParty } from "./overworld";

// The server never sends a player the true state. It sends a view filtered by what that player could see.

export interface ViewUnit {
  id: string;
  side: "hero" | "enemy";
  templ: string;
  name: string;
  pos: Pos;
  hp: number; // exact for allies / DM / scanned, otherwise estimated (percent of maxHp * 100)
  maxHp: number;
  exact: boolean;
  def?: number;
  atk?: number;
  save?: number;
  resist?: Record<string, number>;
  status: Record<string, number>;
  uses?: Record<string, number>;
  moveLeft: number;
  actions: number;
  bonus: number;
  free: number;
  done: boolean;
  hidden?: boolean;
  burrowed?: boolean;
  down?: boolean;
  fallen?: boolean; // down for too long for ordinary healing: needs a revive
  scanned?: boolean;
  imbue?: string;
  smite?: boolean;
  owner?: string;
  manual?: boolean;
  ambush?: boolean;
  isObject?: boolean;
  form?: string; // a shape other than its own (see `forms` on the template)
  mounted?: boolean;
  tags: string[];
  /** Heals over time on this unit (Borc's Rejuvenation and Regrowth): what, how much at the end of each round, for how many more rounds. */
  hots?: { id: string; name: string; amt: number; turns: number }[];
  /** A phylactery: its lich lies collapsed inside it, and reforms when the hive moves in this many rounds (0 = this round). */
  reformIn?: number;
  /** A phylactery: its lich is standing, so it takes half damage. */
  warded?: boolean;
  /** The Clockwork Warden, for the DM only: what is queued, unmasked. Everyone gets `View.programs`. */
  program?: ViewInstr[];
}

/** One queued instruction of the Clockwork Warden as a client may know it. An unreadable one is `{ hidden: true }` and nothing else. */
export interface ViewInstr {
  id?: string;
  name?: string;
  tiles?: Pos[];
  dir?: number;
  end?: Pos;
  hidden?: boolean;
}

export interface View {
  role: "dm" | "player" | "spectator";
  heroId?: string;
  phase: Phase;
  round: number;
  budget?: number;
  income?: number;
  room: null | {
    w: number;
    h: number;
    tiles: string; // one char per tile; '?' = never seen
    items: Item[];
    traps: Trap[];
    fx: Fx[];
    name: string;
    kind?: string;
    visible: number[]; // tile indices currently in sight
    mouths: Pos[];
  };
  units: ViewUnit[];
  log: string[];
  delve: null | { rooms: number; index: number; result?: string; kinds?: string[]; pending?: string[] };
  inventory: Campaign["inventory"];
  lifetime: Record<string, HeroStats>;
  ledger: { gems: any; reagents: number; gold: number; heroStats: Record<string, HeroStats>; dmgByType: Record<string, number>; roomsCleared: number; lines: string[] };
  adaptations: { id: string; name: string; desc: string; why: string }[];
  pendingAdaptations: { id: string; name: string; desc: string; why: string }[];
  history: Campaign["history"];
  /** Who sits where. `party` is the fixed party when there is one (a map that has begun, or a fight in progress); null while seats are open. */
  lobby?: { taken: Record<string, string>; away?: string[]; players: number; dmConnected: boolean; party?: string[] | null; max?: number };
  /** For a player: every hero they hold (one player may run several). `heroId` is the first of them. */
  mine?: string[];
  delvesCompleted: number;
  map: ViewMap | null;
  /** Set while a map encounter is being fought or has just ended: what kind of hex it is. */
  mapHex?: HexKind;
  /**
   * The Heart's last room: the device that beams stolen time. Which conduits still stand, and how many rounds until
   * the next surge (0 = when the hive moves this round, null = no more surges). Everyone may know this.
   */
  device?: { conduits: { templ: string; name: string; alive: boolean }[]; next: number | null; every: number; silent: boolean };
  /**
   * What each Clockwork Warden has announced: it runs when the hive's next turn begins. Everyone gets this, whether or
   * not they can see the Warden (it calls its orders out loud). Players get it once the hive's turn is over, so they
   * never watch the DM write, and an unreadable instruction reaches them as `{ hidden: true }` only.
   */
  programs?: { id: string; name: string; slots: ViewInstr[] }[];
}

export interface ViewHex {
  id: number;
  q: number;
  r: number;
  ring: number;
  kind: HexKind | "unknown"; // players only learn it once the party has been there (or scouted it)
  revealed: boolean;
  cleared: boolean;
  lore?: { id?: string; title: string; text: string; dm?: string }; // dm notes are for the DM alone
  loot?: MapHex["loot"]; // DM only
  rooms?: number;
}
export interface ViewMap {
  hexes: ViewHex[];
  paths: MapPath[]; // players only get paths with at least one end they have seen
  at: number;
  prev: number;
  started: boolean;
  nodes: number;
  nodesNeeded: number;
  clock: number;
  /** The fixed party once the expedition has begun; null while the table is still choosing. */
  party: string[] | null;
  heroes: Record<string, { hp: number; maxHp: number }>; // the party (before the expedition begins: everyone who could be in it)
  resurrectUsed: boolean;
  lore: number | null;
  won: boolean;
  moves: number[]; // hexes the party can walk to right now
}

function makeMapView(m: Overworld, isDm: boolean): ViewMap {
  const hexes: ViewHex[] = m.hexes.map((h) => {
    const known = isDm || h.revealed;
    const v: ViewHex = { id: h.id, q: h.q, r: h.r, ring: h.ring, kind: known ? h.kind : "unknown", revealed: h.revealed, cleared: h.cleared };
    if (known) {
      const enc = encounterFor(m, h);
      if (enc) v.rooms = enc.kinds.length;
      // players read a lore card when they get there, not from across the map
      if (h.lore && (isDm || h.cleared || m.lore === h.id)) v.lore = { id: h.lore.id, title: h.lore.title, text: h.lore.text, dm: isDm ? h.lore.dm : undefined };
      if (isDm && h.loot) v.loot = h.loot;
    }
    return v;
  });
  return {
    hexes,
    paths: m.paths.filter((p) => isDm || m.hexes[p.a].revealed || m.hexes[p.b].revealed).map((p) => ({ ...p })),
    at: m.at, prev: m.prev, started: m.started, nodes: m.nodes, nodesNeeded: m.nodesNeeded, clock: m.clock,
    party: lockedParty(m),
    heroes: Object.fromEntries(mapParty(m).map((id) => [id, { hp: mapHp(m, id), maxHp: TEMPLATES[id].hp }])),
    resurrectUsed: m.resurrectUsed, lore: m.lore, won: m.won,
    moves: mapMoves(m),
  };
}

const CODE: Record<string, string> = {
  sand: "s", wall: "w", climb: "c", rubble: "r", quicksand: "q", acid: "a", pit: "p", mouth: "m",
};

export function makeView(g: Game, role: "dm" | "player" | "spectator", heroId?: string): View {
  const isDm = role === "dm";
  const r = g.room;
  const vis = r ? visibleSet(g) : new Set<number>();
  const adapt = (id: string) => {
    const a = ADAPTATIONS.find((x) => x.id === id)!;
    return { id: a.id, name: a.name, desc: a.desc, why: a.why };
  };

  const instrView = (i: Instr): ViewInstr => ({ id: i.id, name: ABILITIES[i.id]?.name, tiles: i.tiles, dir: i.dir, end: i.end, hidden: i.hidden });
  const units: ViewUnit[] = [];
  for (const u of g.units) {
    const hero = u.side === "hero";
    const here = r ? vis.has(u.pos.y * r.w + u.pos.x) : false;
    if (!isDm && !hero) {
      if (!here) continue; // (a phylactery too: it is in plain sight, but under the same fog as everything else)
      if (u.hidden || u.ambush) continue;
      if (u.ambush && !u.status.revealed) continue;
    }
    const exact = isDm || hero || !!u.scanned;
    const vu: ViewUnit = {
      id: u.id, side: u.side, templ: u.templ, name: u.name, pos: { ...u.pos },
      hp: exact ? u.hp : Math.max(u.hp > 0 ? 1 : 0, Math.round((u.hp / u.maxHp) * 100)),
      maxHp: exact ? u.maxHp : 100,
      exact,
      status: { ...u.status },
      moveLeft: u.moveLeft, actions: u.actions, bonus: u.bonus, free: u.free, done: u.done,
      hidden: u.hidden, burrowed: u.burrowed, down: u.down, scanned: u.scanned,
      fallen: !!u.down && u.downAt !== undefined && g.round - u.downAt > 1,
      imbue: u.imbue, smite: u.smite, owner: u.owner, manual: u.manual, isObject: u.isObject, form: u.form, mounted: u.mounted,
      tags: u.tags,
    };
    if (isDm) vu.ambush = u.ambush;
    if (exact) {
      vu.def = u.def; vu.atk = u.atk; vu.save = u.save; vu.resist = { ...u.resist };
    }
    if (hero || isDm) vu.uses = { ...u.uses };
    if (u.hots?.length) vu.hots = u.hots.map((h) => ({ id: h.id, name: ABILITIES[h.id]?.name ?? h.id, amt: h.amt, turns: h.turns }));
    if (u.tags.includes("phylactery")) {
      if (u.husk) vu.reformIn = Math.max(0, (u.reform ?? g.round) - g.round);
      else if (lichOf(g, u)) vu.warded = true;
    }
    if (isDm && u.program) vu.program = u.program.map(instrView);
    units.push(vu);
  }
  const programs = g.units.filter((u) => u.side === "enemy" && u.hp > 0 && u.tags.includes("program") && !(u.ambush && !isDm)).map((u) => ({
    id: u.id, name: u.name,
    slots: !isDm && g.phase === "dm" ? [] : (u.program ?? []).map((i) => (i.hidden && !isDm ? { hidden: true } : instrView(i))),
  }));

  let room: View["room"] = null;
  if (r) {
    let tiles = "";
    for (let i = 0; i < r.tiles.length; i++) {
      if (isDm || r.explored[i] || vis.has(i)) tiles += CODE[r.tiles[i].t] ?? "s";
      else tiles += "?";
    }
    const visArr = [...vis];
    room = {
      w: r.w, h: r.h, tiles,
      items: r.items.filter((i) => isDm || vis.has(i.pos.y * r.w + i.pos.x)),
      traps: r.traps.filter((t) => isDm || t.revealed),
      // (the party always knows where its own plant spells lie, in sight or not: their movement depends on it)
      fx: r.fx.filter((f) => isDm || vis.has(f.pos.y * r.w + f.pos.x) || (!!f.by && r.explored[f.pos.y * r.w + f.pos.x])),
      name: r.name,
      kind: isDm ? r.kind : undefined,
      visible: visArr,
      mouths: r.mouths.filter((m) => isDm || r.explored[m.y * r.w + m.x] || vis.has(m.y * r.w + m.x)),
    };
  }

  const d = g.delve;
  const v: View = {
    role, heroId, phase: g.phase, round: g.round,
    room, units,
    log: g.log.slice(-60),
    delve: d ? { rooms: d.rooms, index: d.index, result: d.result, kinds: isDm ? d.kinds : undefined, pending: isDm ? d.pending : undefined } : null,
    inventory: g.campaign.inventory,
    lifetime: g.campaign.lifetime,
    ledger: {
      gems: g.ledger.gems, reagents: g.ledger.reagents, gold: g.ledger.gold, heroStats: g.ledger.heroStats,
      dmgByType: g.ledger.dmgByType, roomsCleared: g.ledger.roomsCleared, lines: g.ledger.lines,
    },
    adaptations: g.campaign.adaptations.map(adapt),
    pendingAdaptations: isDm && d ? d.pending.map(adapt) : [],
    history: g.campaign.history.slice(-8),
    delvesCompleted: g.campaign.delvesCompleted,
    map: g.campaign.map ? makeMapView(g.campaign.map, isDm) : null,
  };
  if (d?.hex !== undefined && g.campaign.map) v.mapHex = g.campaign.map.hexes[d.hex]?.kind;
  if (g.room?.device && g.phase !== "lobby" && g.phase !== "map") {
    const standing = new Set(conduits(g).map((c) => c.templ));
    v.device = {
      conduits: DEVICE.kinds.map((templ) => ({ templ, name: TEMPLATES[templ].name, alive: standing.has(templ) })),
      next: surgeIn(g), every: g.room.device.every, silent: !!g.room.device.silent || !standing.size,
    };
  }
  if (programs.length && r && ["players", "dm"].includes(g.phase)) v.programs = programs;
  if (isDm) {
    v.budget = g.budget;
    v.income = g.income;
  }
  return v;
}
