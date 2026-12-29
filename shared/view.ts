import type { Campaign, Chart, ChartLane, Game, Item, Pos, Trap, Fx, Phase, Unit, HeroStats, HexKind, LoreCard, MapHex, MapPath, Overworld, Instr, SeaKind } from "./types";
import { ABILITIES, ADAPTATIONS, ENTHERANAX, OUTCROP_BOSSES, SPAWNABLE, TEMPLATES, headsOf, kitOf, siteRoster } from "./data";
import { adaptationBonus, alive, isHero, outcropFight, visibleSet, conduits, surgeIn, DEVICE, lichOf, wavesOf, waveIn, expeditionMap, SEA_RULES, DICE_MARK } from "./engine";
import { HIVE_BOONS, hiveBoonBlocked, hiveCharges, hiveHas, hiveMods, hiveOwed } from "./hive";
import { CHART_PLAN, DUNGEONS, PLACE_INFO, TRAVEL_INFO, canLand, chartMoves, daysToGeneration, dragonOffer, hasLanes, placeLook, tripBetween } from "./chart";
import { GOODS, SHOP_RULES, buyBlocked, flasksLeft, goodText, waitBlocked, waitCost } from "./shop";
import { JELLY, addicted, dosesToday } from "./jelly";
import { encounterFor, growthBudget, lockedParty, mapHp, mapMoves, mapParty } from "./overworld";
import { GROWTH_RULES, boonOffer, boonsOf, growthOn, mapMaxHp, relicById, relicsOf } from "./growth";
import type { BoonDef, RelicDef } from "./growth";

/** A boon or relic as a client shows it. `abilities` are the buttons it changes. */
export interface ViewGain { kind: "boon" | "relic"; id: string; name: string; text: string; abilities?: string[]; uses?: Record<string, number>; rarity?: string; tabletop?: string }
const gainOf = (kind: "boon" | "relic", d: BoonDef | RelicDef): ViewGain => ({
  kind, id: d.id, name: d.name, text: d.text, abilities: [...(d.abilities ?? []), ...(d.grant ?? [])], ...(d.uses ? { uses: { ...d.uses } } : {}),
  ...(kind === "relic" ? { rarity: (d as RelicDef).rarity, tabletop: (d as RelicDef).tabletop } : {}),
});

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
  /** Setup: placed, and the player has said they're ready. */
  ready?: boolean;
  hidden?: boolean;
  burrowed?: boolean;
  /** Entheranax fighting for the party: his turns still to come, this one included. */
  hiredLeft?: number;
  /** A many-headed thing (the fire hydra): how many heads it has now. Everyone can count them. */
  heads?: number;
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
  /** One of Muddle's spirits: the hero it guards, what a Thorn Whip set it on, and the round at whose start it goes (an earth spirit). */
  ward?: string;
  prey?: string;
  until?: number;
  tags: string[];
  /** Heals over time on this unit (Borc's Rejuvenation and Regrowth): what, how much at the end of each round, for how many more rounds. */
  hots?: { id: string; name: string; amt: number; turns: number }[];
  /** A phylactery: its lich lies collapsed inside it, and reforms when the hive moves in this many rounds (0 = this round). */
  reformIn?: number;
  /** A phylactery: its lich is standing, so it takes half damage. */
  warded?: boolean;
  /** The Clockwork Warden, for the DM only: what is queued, unmasked. Everyone gets `View.programs`. */
  program?: ViewInstr[];
  /** A hero on a map with boons and relics: abilities a relic adds to their bar, and everything they have gained. */
  granted?: string[];
  gear?: ViewGain[];
  /** A hero's stances: on overwatch (holds unused attacks for the hive's turn), and calling for the party to flee. */
  overwatch?: boolean;
  flee?: boolean;
  /** Knife Handle has leapt this turn. */
  jumped?: boolean;
  /** The Prism of Changing: what this hero's elemental damage comes out as. */
  element?: string;
  /** An enemy the DM spent an Alpha on (a hive boon). */
  alpha?: boolean;
  /** The Vir Auditor: the lesser heads that have fired this turn. */
  raysUsed?: string[];
}

/** A hive boon as the DM's page shows it (hive.ts). `why`: the reason it cannot be taken right now. */
export interface ViewHiveBoon { id: string; kind: "lasting" | "fight"; name: string; text: string; have?: boolean; charges?: number; why?: string }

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
  /** DM only, in a fight: how near a hidden hero must be before the hive's creatures notice them. */
  detect?: number;
  /** DM only, a fight on an outcropping: the bosses he may stand on it for free (one), and whether he has. */
  outcrop?: { bosses: string[]; used: boolean };
  /** DM only, a fight on the surface with Surface Brood (a hive boon): the hive's creatures he may bring to it. */
  abroad?: string[];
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
    open?: boolean; // a place under the open sky (a deck, an outcropping)
    /** DM only: the tiles the party has not seen yet (the DM's own `tiles` show them all). */
    unknown?: number[];
    gun?: Pos; // the ship's swivel gun, when she carries one
    /** Entheranax's hoard: the patches where lightning strikes when his side's next turn begins (everyone sees them). */
    charged?: Pos[][];
    /** Setup only: the squares the party may start on (each player places their own hero there). */
    startBox?: Pos[];
  };
  units: ViewUnit[];
  log: string[];
  /** Beside `log`, line for line: the dice rolled for it, one roll a line ("" when none). The detailed chronicle shows them. */
  logDice?: string[];
  /** `site`: set for a fight on the surface (a key of SITES in data.ts), missing for a delve into the hive. */
  delve: null | { rooms: number; index: number; result?: string; /** the party ran from a fight */ fled?: boolean; kinds?: string[]; pending?: string[]; site?: string;
    /** A surface fight in waves: which is on the board (1-based), of how many, its name, and the rounds until the next comes by itself (null: this is the last). */
    wave?: { n: number; of: number; name: string; next: number | null };
    /** Set for a fight at sea that is part of the campaign on the chart: what kind it is. */
    sea?: SeaKind };
  inventory: Campaign["inventory"];
  /** The gems whose effect the party has found out (Knife Handle has fed one of each to his sword). */
  gemsKnown: string[];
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
  /** The chart of the Dune Sea, when the campaign is one. The party itself (wounds, boons, relics) is in `map`. */
  chart: ViewChart | null;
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

export interface ViewPlace {
  id: number;
  kind: "home" | "port" | "mark";
  /** What it is to look at: home, port, dungeon, outcrop, sand, or unknown (a mark nobody aboard has sighted). */
  look: string;
  name: string;
  blurb: string;
  x: number; y: number;
  cleared: boolean;
  seen: boolean;
  land: boolean; // there is a fight to be had by going ashore
  dungeon?: string; // a sighted dungeon: which one (a key of DUNGEONS), whatever the DM has named it
}
export interface ViewChart {
  places: ViewPlace[];
  lanes: ChartLane[];
  at: number;
  started: boolean;
  inHive: boolean;
  day: number;
  toGeneration: number; // days until the hive breeds again
  perGeneration: number;
  moves: number[]; // where the ship can sail now: any other place on the chart
  /**
   * What each of those voyages costs, by place id: days, travel cards drawn on the way, whether it follows a charted
   * lane (or the river), and how many generations the hive breeds before the ship arrives.
   */
  trips: Record<number, { days: number; cards: number; lane: boolean; river: boolean; breeds: number }>;
  /** While something met on a voyage is unanswered: where on the way the ship was met (`f` from 0 to 1), and which day of the voyage's days it is. */
  voyage?: { from: number; to: number; f: number; day?: number; days?: number };
  /** What was met on the lane and has to be answered. A strange sight carries its card (the DM's notes only for the DM). */
  event: null | { card: string; name: string; text: string; sight?: { title: string; text: string; dm?: string } };
  /** A port's card held up for everyone. */
  showing: null | { key: string; title: string; text: string; dm?: string };
  lastRoll?: { n: number; day: number };
  die: number; breaks: number; // the boiler roll: this die, and it breaks on this or lower
  /** How much of the chart a day under steam covers, for the day rings. Missing on a chart with lanes (drawn before 2026-11-30). */
  reach?: number;
  shifts: number;
  /** The DM's cards, to rewrite: the two ports and the strange sights. */
  cards?: { queen: LoreCard; midhaven: LoreCard; sights: LoreCard[] };
  /** Entheranax, once the party has met him: `offer` while his offer is on the table (met on the way, or off his lair). */
  dragon?: { offer: "met" | "lair" | null; price: number; paid: boolean; called: boolean; dead: boolean; lair?: number };
  /**
   * What gold buys, once the expedition has begun (shop.ts). `here`: sold where the ship lies. `why`: the reason it
   * cannot be bought right now, in words. `left`: how many of a thing that restocks are still for sale.
   */
  shop?: {
    goods: { id: string; name: string; text: string; price: number; kind: string; port: string; here: boolean; bought: boolean; left?: number; why?: string }[];
    ship: { glass: boolean; gun: boolean };
    sight: number; // days' sail the party sights marks from
    stakes: number[]; gambled: boolean; die: number;
    jellyCost: number;
  };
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
  /**
   * Royal jelly (jelly.ts), once the expedition has begun: doses since the party last slept, whether it is addicted,
   * the numbers of the rule, and what waiting out the withdrawal would cost from here (`why`: why it cannot be done).
   */
  jelly?: {
    today: number; addicted: boolean; die: number; addictOn: number; week: number; shortRest: number; toHit: number;
    wait?: { days: number; breeds: number; why?: string };
  };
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
  /**
   * Boons and relics, on a map charted with them (missing otherwise). `offers` holds the three boons each hero who
   * is owed a pick is choosing between; `relics` is every relic found, by its place in the list, and who carries it.
   */
  growth?: {
    on: true;
    boons: Record<string, ViewGain[]>;
    owed: Record<string, number>;
    offers: Record<string, ViewGain[]>;
    relics: (ViewGain & { index: number; holder?: string; from: string })[];
    cap: number; // relics one hero can carry
    rounds: number; // times boons have been handed out
    budget?: number; // DM only: extra budget in every room that the boons have earned the hive
    spent: string[]; // once-between-camps relic powers used
    /** DM only: the hive's own boons (hive.ts). `owed`: picks he has not made yet. */
    hive?: { owed: number; picks: number; boons: ViewHiveBoon[] };
  };
}

function makeChartView(g: Game, ch: Chart, isDm: boolean): ViewChart {
  const places: ViewPlace[] = ch.places.map((p) => {
    // (players know the ports; a mark only once it has been sighted, and nothing of the marks before the expedition begins)
    const look = isDm || p.kind !== "mark" || (ch.started && !!p.seen) ? placeLook(p) : "unknown";
    const info = look === "dungeon" ? { name: p.name, blurb: DUNGEONS[p.dungeon ?? ""]?.blurb ?? PLACE_INFO.dungeon.blurb } : PLACE_INFO[look] ?? PLACE_INFO.unknown;
    return {
      id: p.id, kind: p.kind, look, x: p.x, y: p.y,
      name: look === "unknown" ? PLACE_INFO.unknown.name : p.name,
      blurb: info.blurb,
      cleared: look === "unknown" ? false : !!p.cleared,
      seen: !!p.seen,
      land: look !== "unknown" && canLand(p),
      ...(look === "dungeon" && p.dungeon ? { dungeon: p.dungeon } : {}),
    };
  });
  const moves = g.phase === "chart" ? chartMoves(g) : [];
  const per = SEA_RULES.daysPerGeneration;
  const trips: ViewChart["trips"] = {};
  for (const id of moves) {
    const t = tripBetween(ch, ch.at, id);
    if (t) trips[id] = { ...t, breeds: g.campaign.map?.won ? 0 : Math.floor((ch.day + t.days) / per) - Math.floor(ch.day / per) };
  }
  const sightCard = ch.event?.card === "sight" ? ch.cards.sights[ch.event.sight ?? 0] : undefined;
  const shown = ch.showing ? ch.cards[ch.showing] : undefined;
  return {
    places, lanes: ch.lanes.map((l) => ({ ...l })), at: ch.at, started: ch.started, inHive: ch.inHive, day: ch.day,
    toGeneration: daysToGeneration(ch), perGeneration: SEA_RULES.daysPerGeneration,
    moves, trips,
    ...(ch.event?.day && ch.voyage ? { voyage: { from: ch.voyage.from, to: ch.voyage.to, f: (ch.event.day - 0.5) / Math.max(1, ch.voyage.n), ...(ch.voyage.days !== undefined ? { day: ch.voyage.gone ?? 0, days: ch.voyage.days } : {}) } } : {}),
    event: ch.event ? {
      card: ch.event.card,
      name: sightCard ? sightCard.title : TRAVEL_INFO[ch.event.card]?.name ?? "",
      text: sightCard ? sightCard.text : TRAVEL_INFO[ch.event.card]?.text ?? "",
      ...(sightCard ? { sight: { title: sightCard.title, text: sightCard.text, ...(isDm ? { dm: sightCard.dm } : {}) } } : {}),
    } : null,
    showing: shown && ch.showing ? { key: ch.showing, title: shown.title, text: shown.text, ...(isDm ? { dm: shown.dm } : {}) } : null,
    ...(ch.lastRoll ? { lastRoll: { ...ch.lastRoll } } : {}),
    die: CHART_PLAN.boilerDie, breaks: CHART_PLAN.boilerBreaks,
    ...(hasLanes(ch) ? {} : { reach: CHART_PLAN.dayReach }),
    shifts: ch.shifts,
    ...(isDm ? { cards: ch.cards } : {}),
    ...(ch.dragon && (ch.dragon.met || ch.event?.card === "dragon") ? { dragon: {
      offer: dragonOffer(ch), price: ENTHERANAX.price, paid: !!ch.dragon.paid, called: !!ch.dragon.called, dead: !!ch.dragon.dead,
      ...(ch.dragon.lair !== undefined ? { lair: ch.dragon.lair } : {}),
    } } : {}),
    ...(ch.started ? {
      shop: {
        goods: GOODS.map((gd) => {
          const why = g.phase === "chart" ? buyBlocked(g, gd.id) : "Not now.";
          return {
            id: gd.id, ...goodText(gd), price: gd.price, kind: gd.kind, port: gd.port, here: ch.places[ch.at].kind === gd.port,
            bought: gd.kind !== "flask" && !!ch.shop?.bought.includes(gd.id),
            ...(gd.kind === "flask" ? { left: flasksLeft(ch) } : {}), ...(why ? { why } : {}),
          };
        }),
        ship: { glass: !!ch.ship?.glass, gun: !!ch.ship?.gun },
        sight: ch.ship?.glass ? CHART_PLAN.glassDays : CHART_PLAN.sightDays,
        stakes: [...SHOP_RULES.stakes], gambled: !!ch.shop?.gambled, die: SHOP_RULES.die,
        jellyCost: SHOP_RULES.jellyReagents,
      },
    } : {}),
  };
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
    heroes: Object.fromEntries(mapParty(m).map((id) => [id, { hp: mapHp(m, id), maxHp: mapMaxHp(m, id) }])),
    resurrectUsed: m.resurrectUsed, lore: m.lore, won: m.won,
    moves: mapMoves(m),
    ...(growthOn(m) ? { growth: growthView(m, isDm) } : {}),
  };
}

function growthView(m: Overworld, isDm: boolean): NonNullable<ViewMap["growth"]> {
  const party = mapParty(m);
  const owed: Record<string, number> = {}, offers: Record<string, ViewGain[]> = {};
  for (const id of party) {
    const n = m.started ? m.owed?.[id] ?? 0 : 0;
    if (!n) continue;
    owed[id] = n;
    offers[id] = boonOffer(m, id).map((b) => gainOf("boon", b));
  }
  return {
    on: true,
    boons: Object.fromEntries(party.map((id) => [id, boonsOf(m, id).map((b) => gainOf("boon", b))])),
    owed, offers,
    relics: (m.relics ?? []).flatMap((r, index) => {
      const d = relicById(r.id);
      return d ? [{ ...gainOf("relic", d), index, holder: r.holder, from: r.from }] : [];
    }),
    cap: GROWTH_RULES.relicCap,
    rounds: m.boonRounds ?? 0,
    ...(isDm ? { budget: growthBudget(m) } : {}),
    spent: [...(m.spent ?? [])],
    ...(isDm ? {
      hive: {
        owed: m.started ? hiveOwed(m) : 0, picks: m.hivePicks ?? 0,
        boons: HIVE_BOONS.map((b) => {
          const why = hiveBoonBlocked(m, b.id);
          return { id: b.id, kind: b.kind, name: b.name, text: b.text, ...(hiveHas(m, b.id) ? { have: true } : {}), ...(b.kind === "fight" ? { charges: hiveCharges(m, b.id) } : {}), ...(why ? { why } : {}) };
        }),
      },
    } : {}),
  };
}

const CODE: Record<string, string> = {
  sand: "s", wall: "w", climb: "c", rubble: "r", quicksand: "q", acid: "a", pit: "p", mouth: "m", dune: "d", magma: "l", glass: "g",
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
      ...(u.tags.includes("heads") ? { heads: headsOf(u) } : {}),
      ...(u.hired !== undefined ? { hiredLeft: Math.max(1, u.hired - g.round) } : {}),
      ...(g.phase === "setup" && u.ready ? { ready: true } : {}),
    };
    if (isDm) vu.ambush = u.ambush;
    if (hero && u.overwatch) vu.overwatch = true;
    if (hero && u.flee) vu.flee = true;
    if (hero && u.jumped) vu.jumped = true;
    if (hero && u.element) vu.element = u.element;
    if (u.alpha) vu.alpha = true;
    if (isDm && u.raysUsed?.length) vu.raysUsed = [...u.raysUsed];
    if (exact) {
      vu.def = u.def; vu.atk = u.atk; vu.save = u.save; vu.resist = { ...u.resist };
      // (what its present shape shrugs off as well: Muddle the bear)
      for (const [k, m] of Object.entries(kitOf(u).form?.resist ?? {})) vu.resist[k] = (vu.resist[k] ?? 1) * m;
    }
    if (hero && u.ward) vu.ward = u.ward;
    if (hero && u.prey) vu.prey = u.prey;
    if (hero && u.until !== undefined) vu.until = u.until;
    if (hero || isDm) vu.uses = { ...u.uses };
    if (u.hots?.length) vu.hots = u.hots.map((h) => ({ id: h.id, name: ABILITIES[h.id]?.name ?? h.id, amt: h.amt, turns: h.turns }));
    if (hero && u.granted?.length) vu.granted = [...u.granted];
    if (hero && u.mods && expeditionMap(g)) {
      // (a unit only has `mods` in a map encounter with growth on: this is what put them there)
      const gear = [...boonsOf(g.campaign.map, u.templ).map((b) => gainOf("boon", b)), ...relicsOf(g.campaign.map, u.templ).map((r) => gainOf("relic", r))];
      if (gear.length) vu.gear = gear;
    }
    if (u.tags.includes("phylactery")) {
      if (u.husk) vu.reformIn = Math.max(0, (u.reform ?? g.round) - g.round);
      else if (lichOf(g, u)) vu.warded = true;
    }
    if (isDm && u.program) vu.program = u.program.map(instrView);
    units.push(vu);
  }
  // (the Clockwork Warden's orders, and where the Commodore's gun crews have laid their guns)
  const programs = g.units.filter((u) => u.side === "enemy" && u.hp > 0 && (u.tags.includes("program") || u.tags.includes("gunner")) && !(u.ambush && !isDm)).map((u) => ({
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
      ...(r.open ? { open: true } : {}), ...(r.gun ? { gun: { ...r.gun } } : {}), ...(r.charged?.length ? { charged: r.charged.map((p) => p.map((q) => ({ ...q }))) } : {}),
      ...(isDm && !r.open ? { unknown: r.tiles.map((_t, i) => i).filter((i) => !r.explored[i] && !vis.has(i)) } : {}),
      ...(g.phase === "setup" && r.startBox?.length ? { startBox: r.startBox.map((p) => ({ ...p })) } : {}),
    };
  }

  const d = g.delve;
  const v: View = {
    role, heroId, phase: g.phase, round: g.round,
    room, units,
    // (each line's dice ride behind DICE_MARK in the game's log: split off here, so nothing else has to know)
    log: g.log.slice(-60).map((l) => l.split(DICE_MARK)[0]),
    logDice: g.log.slice(-60).map((l) => l.split(DICE_MARK)[1] ?? ""),
    delve: d ? { rooms: d.rooms, index: d.index, result: d.result, kinds: isDm ? d.kinds : undefined, pending: isDm ? d.pending : undefined, ...(d.site ? { site: d.site } : {}), ...(d.fled ? { fled: true } : {}), ...(d.sea ? { sea: d.sea.kind } : {}), ...(wavesOf(g) ? { wave: { n: (d.wave ?? 0) + 1, of: wavesOf(g)!.length, name: wavesOf(g)![d.wave ?? 0].name, next: waveIn(g) } } : {}) } : null,
    inventory: g.campaign.inventory,
    gemsKnown: g.campaign.gemsKnown ?? [],
    lifetime: g.campaign.lifetime,
    ledger: {
      gems: g.ledger.gems, reagents: g.ledger.reagents, gold: g.ledger.gold, heroStats: g.ledger.heroStats,
      dmgByType: g.ledger.dmgByType, roomsCleared: g.ledger.roomsCleared, lines: g.ledger.lines,
    },
    adaptations: g.campaign.adaptations.map(adapt),
    pendingAdaptations: isDm && d ? d.pending.map(adapt) : [],
    history: g.campaign.history.slice(-8),
    delvesCompleted: g.campaign.delvesCompleted,
    map: g.campaign.map ? {
      ...makeMapView(g.campaign.map, isDm),
      ...(g.campaign.map.started ? {
        jelly: {
          today: dosesToday(g.campaign.map), addicted: addicted(g.campaign.map), die: JELLY.die, addictOn: JELLY.addictOn,
          week: JELLY.withdrawalDays, shortRest: JELLY.shortRest, toHit: JELLY.toHit,
          ...(addicted(g.campaign.map) ? { wait: { ...waitCost(g), ...(waitBlocked(g) ? { why: waitBlocked(g)! } : {}) } } : {}),
        },
      } : {}),
    } : null,
    chart: g.campaign.chart && g.campaign.map ? makeChartView(g, g.campaign.chart, isDm) : null,
  };
  if (d?.hex !== undefined && g.campaign.map) v.mapHex = g.campaign.map.hexes[d.hex]?.kind;
  if (g.room?.device && g.phase !== "lobby" && g.phase !== "map" && g.phase !== "chart") {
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
    if (r && d) {
      // what the hive can tell of a hidden hero, and what the DM may bring to this fight beyond the place's own list
      v.detect = adaptationBonus(g).detect;
      if (outcropFight(g)) v.outcrop = { bosses: [...OUTCROP_BOSSES], used: g.units.some((x) => x.id === d.freeBoss && x.hp > 0) };
      if (d.site && hiveMods(g).surface) v.abroad = SPAWNABLE.filter((t) => !siteRoster(d.site!, d.wave).includes(t));
    }
  }
  return v;
}
