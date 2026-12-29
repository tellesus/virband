// Shared type definitions for Virband (rules engine, server, client).

export type Pos = { x: number; y: number };

export type Terrain =
  | "sand" // normal floor
  | "wall"
  | "climb" // tall wall, only climbers may stand on it
  | "rubble" // costs 2 to enter
  | "quicksand" // entering ends movement; sunk next turn
  | "acid" // damages on entry / start of turn
  | "pit" // impassable; shoved units fall
  | "dune" // the open Dune Sea (surface fights only): its sand holds nothing up. A monster that goes in is gone; a hero is hauled back
  | "magma" // the Burning Rock's heart: rock run molten round the efreet's fissures. Fire damage on entry and as a round ends
  | "glass" // open sand a blue dragon's lightning has fused: solid footing, and nothing swims through it
  | "mouth"; // Vir tunnel mouth (teleport network + free spawn point)

export interface Tile {
  t: Terrain;
  v: number; // visual variant (0..255)
}

export type GemType = "ruby" | "sapphire" | "topaz" | "emerald" | "jet";
export const GEM_TYPES: GemType[] = ["ruby", "sapphire", "topaz", "emerald", "jet"];

export type TrapKind = "barbs" | "spores" | "collapse";
export type ItemKind = "gem" | "reagent" | "gold" | "remains";

export interface Item {
  id: string;
  pos: Pos;
  kind: ItemKind;
  gem?: GemType;
  amount?: number;
  ttl?: number; // remains vanish after this many rounds
}

export interface Trap {
  id: string;
  pos: Pos;
  kind: TrapKind;
  revealed: boolean;
}

export interface Fx {
  id: string;
  // "growth" is a hero's spell (Muddle). "pack" and "elemental" were his spirits before 2026-12-29, when they became
  // units: only a save from before then holds one, and it is taken off the board when it loads (retireOldSpirits).
  kind: "vapor" | "acidpool" | "sporecloud" | "growth" | "pack" | "elemental";
  pos: Pos;
  turns: number;
  by?: string; // the unit that made it, so what it does is counted as theirs
  bit?: string[]; // a spirit pack or elemental: the units it has already gone for this round (once each a round)
  held?: string; // an elemental: the unit it has in its grip
}

export interface Room {
  w: number;
  h: number;
  tiles: Tile[]; // flat, index = y*w+x
  explored: boolean[];
  items: Item[];
  traps: Trap[];
  fx: Fx[];
  start: Pos[]; // hero start tiles
  /** Where the party may stand when the fight starts: a 3 x 3 square at the start (see startBox in engine.ts). */
  startBox?: Pos[];
  mouths: Pos[];
  /** Pockets off the main way (a blind bore, a burial chamber, a sanctum): where what is lying about likes to lie. Never sent to players. */
  nooks?: Pos[];
  kind: RoomKind;
  name: string;
  seed: number;
  /** A surface place (see SITES in data.ts): open sky, so the party sees all of it, and none of the hive's rules apply. */
  open?: boolean;
  /** The Felis Margarita's swivel gun, when one is fitted (shop.ts): the deck tile it stands on. */
  gun?: Pos;
  /** Where a surface place's own boss stands when the room is built (see SITES in data.ts). */
  lair?: Pos;
  /** Where a place's guards stand when the room is built (SITES[site].guards: the Commodore's gun crews at their guns). */
  posts?: Pos[];
  site?: string;
  /** Entheranax's hoard (SITES[site].charged): where lightning strikes when his side's next turn begins. Everyone sees it. */
  charged?: Pos[][];
  /** The Heart's last room only: the device that beams stolen time. `last` is the round of the latest surge. */
  device?: { every: number; last?: number; silent?: boolean };
}

export type RoomKind = "skirmish" | "ambush" | "elite" | "boss";

export type Side = "hero" | "enemy";

export interface Unit {
  id: string;
  side: Side;
  templ: string;
  name: string;
  pos: Pos;
  hp: number;
  maxHp: number;
  def: number;
  speed: number;
  save: number;
  atk: number;
  moveLeft: number;
  actions: number;
  bonus: number;
  free: number; // free "swap" style actions
  done: boolean;
  /** Setup: this hero's player has placed them and said they're ready. */
  ready?: boolean;
  status: Record<string, number>; // status -> rounds left
  uses: Record<string, number>; // ability id -> uses left
  resist: Record<string, number>; // damage type -> multiplier
  tags: string[];
  hidden?: boolean;
  burrowed?: boolean;
  down?: boolean;
  downAt?: number; // the round a hero went down: ordinary healing only raises them in that round or the next
  manual?: boolean; // DM controls, skipped by auto-act
  scanned?: boolean; // Lore revealed full stats
  imbue?: GemType;
  smite?: boolean;
  sneaked?: boolean; // sneak attack used this turn
  owner?: string; // echo owner id; for a spirit (the "spirit" tag: Muddle's pack and earth spirit), the hero who called it
  taunt?: string; // unit id this enemy must target
  tauntAttackPenalty?: boolean;
  spawned?: number; // number of tunnelers spawned (brute cap)
  isObject?: boolean;
  ambush?: boolean; // placed hidden by DM
  form?: string; // a shape other than the unit's own (a key of its template's `forms`), e.g. Muddle's "monkey"
  mounted?: boolean; // carried by a flying mount (Muddle on Bill): the unit has the "flying" tag while this is set
  purse?: boolean; // carries coin: placed by the DM, or a boss. What the hive hatches or summons mid-fight carries nothing.
  hots?: Hot[]; // healing still to come, a little each round (Borc's Rejuvenation and Regrowth)
  rootBy?: string; // the hero whose Entangling Roots hold this unit (while its "rooted" status lasts)
  // ---- the druids as reworked on 2026-12-29
  ward?: string; // a spirit pack: the hero it guards
  prey?: string; // a spirit pack: the enemy Thorn Whip set it on, until that one is dead or gone
  until?: number; // an earth spirit: the round in which it is gone, as the players' turn begins
  grabBy?: string; // the bear that has hold of this unit (while its "grabbed" status lasts)
  markBy?: string; // who marked this unit with Silver Beam (while its "marked" status lasts): their own hits do not spend it
  bloomBy?: string; // who put the Lifebloom on this hero (while their "lifebloom" status lasts)
  // ---- what a hero has gained on a map with boons and relics (see growth.ts): set when the unit is made
  mods?: Record<string, number>; // numbers the rules add in: def, speed, and the named switches in MOD_NOTES
  gearTags?: string[]; // tags a relic lends, kept through every change of shape
  granted?: string[]; // abilities a relic adds to the bar
  // ---- a phylactery (its `owner` is its lich's id)
  husk?: Unit; // the lich while he is collapsed: kept whole, so he reforms as the same creature with the same spells spent
  reform?: number; // the round in which he reforms beside it, when the hive's turn begins
  // ---- the Clockwork Warden
  program?: Instr[]; // what it will run when the hive's turn next begins, in order
  // ---- Entheranax, called in by the party that paid him (chart.ts): he leaves as the players' turn of this round begins
  hired?: number;
  // ---- a fanatic of the Brotherhood of the Scale that has already refused to fall once
  stood?: boolean;
  // ---- stances a hero's player sets (2026-12-22)
  /** Overwatch: attacks this hero has not used are held through the hive's turn, one at each enemy that acts within reach. */
  overwatch?: boolean;
  watched?: string[]; // the enemies an overwatching hero has already struck this hive turn (one blow each)
  /** This hero's player has called for the party to flee. When every standing hero has, the party runs (fleeFight). */
  flee?: boolean;
  jumped?: boolean; // Knife Handle (or Sutha) has made their one leap this turn
  sentried?: boolean; // Sutha has made her one Sentinel cut this round (it comes back as her turn begins)
  stuckIn?: boolean; // Sutha has had her one Stuck In this turn (a kill while she rages: movement back and one more attack)
  /** A hero carrying the Prism of Changing: the damage type their elemental damage is turned into (missing: unchanged). */
  element?: string;
  /** The Vir Auditor: the rays it has fired this turn (each lesser head once a turn). */
  raysUsed?: string[];
  /** An alpha (a hive boon the DM spent on it): it is told apart on the board. */
  alpha?: boolean;
}

/** A heal over time on a unit: `amt` at the end of each round, for `turns` more rounds. One per ability; recasting refreshes it. */
export interface Hot {
  id: string; // the ability that left it
  amt: number;
  turns: number;
  by?: string; // who cast it, so the healing is counted as theirs
}

/** One queued instruction of the Clockwork Warden: an ability of kind "program", locked to the tiles it will hit. */
export interface Instr {
  id: string; // the ability
  tiles: Pos[];
  dir?: number; // Beam and March: 0 east, 1 south, 2 west, 3 north
  end?: Pos; // March: where it means to stop
  hidden?: boolean; // the players see "???" (the infestation has its gears)
  hpAt?: number; // Repair: its health when queued, to tell whether it was interrupted
}

export type Phase = "lobby" | "map" | "chart" | "setup" | "players" | "dm" | "cleared" | "delveEnd";

// The overworld ------------------------------------------------------------
// A small map of hexes joined by paths. The party starts on the rim and works inward to the Heart.
export type HexKind = "entrance" | "cache" | "fight" | "lore" | "delve" | "heart";
/** What bars a path. Each has one hero who deals with it for free; anyone else can force it, which costs time. */
export type PathKind = "open" | "gate" | "rubble" | "dark" | "climb";

export interface LoreCard {
  id?: string;
  title: string;
  text: string; // read by everyone when the party arrives
  dm: string; // notes only the DM sees
}

export interface MapHex {
  id: number;
  q: number; // axial coordinates, the Heart is 0,0
  r: number;
  ring: number; // 0 = the Heart, higher = further out
  kind: HexKind;
  seed: number;
  revealed: boolean; // the party knows what is here
  cleared: boolean; // dealt with: looted, heard, or won
  lore?: LoreCard;
  loot?: { gold: number; reagents: number; gem?: GemType; relic?: string }; // relic: an id from growth.ts, only on a map with growth on
}

export interface MapPath {
  a: number;
  b: number;
  kind: PathKind;
  open: boolean; // false while an obstacle still bars it
}

export interface Overworld {
  seed: number;
  hexes: MapHex[];
  paths: MapPath[];
  at: number; // the hex the party stands on
  prev: number; // the hex it came from (the only way out of an unbeaten hex)
  started: boolean; // false while the DM is still arranging it
  nodes: number; // primordium nodes claimed
  nodesNeeded: number; // how many unseal the Heart
  clock: number; // hive generations: time runs fast here, and every one makes later rooms richer for the DM
  /** Who is on this expedition (four at most), fixed when it begins. Missing on maps begun before mercenaries existed: those are the main four. */
  party?: string[];
  heroes: Record<string, { hp: number }>; // wounds carry between hexes
  resurrectUsed: boolean; // Knife Handle's gift, once per rest
  /** Royal jelly (jelly.ts): doses since the party last slept; whether it is addicted; nights of withdrawal behind it. */
  jelly?: { today: number; addicted?: boolean; clean?: number };
  lore: number | null; // the lore hex being played out
  won: boolean;
  // ---- boons and relics (growth.ts). All missing on a map charted without them, which plays as it always did.
  growth?: boolean;
  boons?: Record<string, string[]>; // hero -> the boons they have taken
  owed?: Record<string, number>; // hero -> boon picks still to make
  boonRounds?: number; // how many times boons have been handed out (each makes every later room richer for the DM)
  /** How many of those rounds were won out on the Dune Sea. The hive never saw them, so it does not answer them:
   *  they make later fights at sea richer for the DM, not the hive's rooms. */
  seaRounds?: number;
  relics?: { id: string; holder?: string; from: string }[]; // every relic found; no holder = still in the pack
  spent?: string[]; // once-between-camps relic powers already used
  // ---- what the hive gains as the party grows (hive.ts): one pick for the DM each time boons are handed out
  hiveBoons?: string[]; // lasting ones taken (ids from HIVE_BOONS)
  hivePicks?: number; // picks made so far, lasting or not
  hiveCharges?: Record<string, number>; // one-fight boons bought and not yet spent
  /** The Prism of Changing: the element each hero last set it to, so it need not be set again in every room. */
  elements?: Record<string, string>;
}

// ---- the chart of the Dune Sea (chart.ts): the campaign's top level. The hive map above is one place on it.
/** What a mark in the sand holds: a dungeon (stable rock), a small outcropping (the sand moves these), or nothing. */
export type MarkHolds = "dungeon" | "outcrop" | "sand";
export interface ChartPlace {
  id: number;
  kind: "home" | "port" | "mark";
  name: string;
  x: number; y: number; // where it is drawn, on a 1000 by 640 chart
  holds?: MarkHolds; // a mark only
  dungeon?: string; // a mark holding a dungeon: which one (a key of DUNGEONS in chart.ts)
  seed: number;
  cleared?: boolean; // won (a dungeon) or picked clean (an outcropping)
  seen?: boolean; // the party has sighted it and knows what it holds
  /** A three-room dungeon whose stash or gems the party has already carried off: a second try does not lay them out again. */
  looted?: boolean;
}
export interface ChartLane { a: number; b: number; days: number; river?: boolean }
/** What kind of fight at sea a delve is: at a place, on a lane, or on the stranded ship. */
export type SeaKind = "dungeon" | "outcrop" | "travel" | "stranded";
/** A travel card that stops the ship. `day`: which card of its voyage it was (1 is the first). */
export interface SeaCard { card: "pirates" | "brood" | "sight" | "stranded" | "dragon"; sight?: number; day?: number }
export interface Chart {
  seed: number;
  places: ChartPlace[];
  lanes: ChartLane[];
  at: number; // the place the Felis Margarita lies at
  started: boolean; // false while the DM is still arranging it
  day: number; // days since the expedition began
  /** Seeded state for the travel cards and the boiler roll: saved, so taking a move back does not roll again. */
  rng: number;
  deck: string[]; // travel cards still to be drawn (reshuffled when it runs out)
  /** Something met on the way that the table has to answer before anything else happens. */
  event: null | SeaCard;
  /** Only in a save from before 2026-11-30, when a voyage's cards were all drawn as she set out: those still to answer. */
  pending?: SeaCard[];
  /**
   * The voyage under way, gone once she arrives. She sails it a day at a time: `gone` of its `days` have passed, each
   * of the first `n` draws a travel card, and `at` stays the place she left until the last day is done. `met` once
   * anything has been met on it. (A save from before 2026-11-30 has no `days`: its days were all paid as she set out.)
   */
  voyage?: { from: number; to: number; n: number; days?: number; gone?: number; met?: boolean };
  /** A port's card held up for everyone to read (the DM opens and closes it). */
  showing: null | "queen" | "midhaven";
  inHive: boolean; // the table is looking at the hive map, not the chart
  /** The DM's own cards: the two ports, and the strange sights met at sea. All of it is his to rewrite. */
  cards: { queen: LoreCard; midhaven: LoreCard; sights: LoreCard[] };
  lastRoll?: { n: number; day: number }; // the last boiler roll, for the screen
  /** What has been fitted to the Felis Margarita on this chart (shop.ts). */
  ship?: { glass?: boolean; gun?: boolean };
  /** What the party has bought on this chart. `flasksSold` and `gambled` start again each time the ship makes port. */
  shop?: { bought: string[]; flasksSold?: number; gambled?: boolean };
  shifts: number; // how many times the sand has moved
  /** The dungeons are three rooms each (DUNGEONS in chart.ts). Missing on a chart drawn before 2026-12-01, whose
   *  dungeons stay the one fight each they were when it was drawn. */
  deep?: boolean;
  /**
   * Entheranax, the blue dragon (the DM's design of 2026-12-01): met once on the way, he offers his help for gold.
   * at: where his lair is charted if the party meets him and does not pay; lair: that place's id once it is charted.
   * paid: the party may call him into one fight; called: they have. dead: his lair was raided and he fell.
   * Missing on a chart drawn before he was built.
   */
  dragon?: { at: { x: number; y: number }; met?: boolean; paid?: boolean; called?: boolean; dead?: boolean; lair?: number };
}

export interface HeroStats {
  damage: number;
  kills: number;
  heals: number;
  downs: number;
  crits: number;
  harvested: number;
  damageTaken: number;
}

export interface Ledger {
  gems: Record<GemType, number>;
  reagents: number;
  gold: number;
  heroStats: Record<string, HeroStats>;
  dmgByType: Record<string, number>;
  roomsCleared: number;
  killsByTempl: Record<string, number>;
  flags: Record<string, number>; // behavioural tallies for hive memory
  lines: string[];
}

export interface Campaign {
  version: number;
  delvesCompleted: number;
  delvesAttempted: number;
  adaptations: string[]; // approved adaptation ids
  /** `flasks` and `jelly`: frost flasks bought at Midhaven and doses of royal jelly from Primordia (shop.ts). */
  inventory: { gems: Record<GemType, number>; reagents: number; gold: number; flasks?: number; jelly?: number };
  /** The gems Knife Handle's sword has eaten at least once: what each of these does is known. The rest are a mystery until he tries one. */
  gemsKnown?: GemType[];
  lifetime: Record<string, HeroStats>;
  history: { date: string; result: string; rooms: number; summary: string }[];
  map?: Overworld | null;
  /** The chart of the Dune Sea, when the campaign is one. Then `map` above is its hive, with boons and relics on. */
  chart?: Chart | null;
}

export interface Delve {
  hex?: number; // set when this delve is an encounter on the overworld map
  site?: string; // set when this is a fight on the surface (a key of SITES), not a delve into the hive
  /** Set when a surface fight is part of the campaign on the chart: it carries the party's wounds, boons and relics
   *  in and writes the result back. Missing for a fight started from the lobby, which stands alone. */
  sea?: { kind: SeaKind; place?: number };
  gunFired?: boolean; // the ship's swivel gun has had its one shot this fight
  /** A surface fight that comes in waves (SITES[site].waves): which wave is on the board (0-based), the round it
   *  arrived for, and how many of the DM's turns it is still owed before an empty board counts as beating it (a wave
   *  that has only just arrived has not been brought over the rail yet). */
  wave?: number;
  waveRound?: number;
  waveFresh?: number;
  bonus?: number; // extra DM budget in every room (deeper hexes, hive generations)
  boss?: string; // a fixed boss for the last room
  /** A dungeon on the Dune Sea: the surface place each room is (`site` above is the one being fought), and the DM's
   *  budget in each, before `bonus`. Missing for a fight of one room. */
  sites?: string[];
  budgets?: number[];
  /** Something lying in one of a dungeon's rooms (its stash, its gems) has been picked up: the place remembers it. */
  lootTaken?: boolean;
  rooms: number;
  index: number; // 0-based
  kinds: RoomKind[];
  seed: number;
  resurrectUsed: boolean;
  spent?: string[]; // once-between-camps relic powers used (a map encounter carries the map's list in and out)
  pending: string[]; // adaptation suggestions awaiting DM review (ids)
  result?: "victory" | "defeat" | "retreat";
  /** The party fled in the middle of a fight (fleeFight): a retreat that cost it blood and part of its takings. */
  fled?: boolean;
  /** A fight on a small outcropping: the id of the one boss the DM has stood on it for free. */
  freeBoss?: string;
}

export interface Game {
  phase: Phase;
  round: number;
  units: Unit[];
  room: Room | null;
  delve: Delve | null;
  rngState: number;
  nextId: number;
  budget: number;
  income: number;
  log: string[];
  campaign: Campaign;
  ledger: Ledger;
  heroOrder: string[]; // hero ids in play
}

// Ability definitions -------------------------------------------------------
export type Cost = "action" | "bonus" | "free" | "none"; // "none" costs nothing (it may still have limited uses)
export type TargetKind =
  | "enemy"
  | "ally"
  | "allyOrSelf"
  | "self"
  | "tile"
  | "none"
  | "downedAlly";

export interface AbilityDef {
  id: string;
  name: string;
  icon: string;
  cost: Cost;
  target: TargetKind;
  range: number; // in tiles (chebyshev-ish distance)
  radius?: number;
  uses?: number; // per encounter (0/undefined = at-will)
  perDelve?: boolean; // its uses come back when a delve starts (on the map: each hex's fight), not with each room
  kind: string; // handler key
  desc: string;
  needsLos?: boolean;
  param?: any;
}

export interface UnitTemplate {
  templ: string;
  name: string;
  side: Side;
  hp: number;
  def: number;
  speed: number;
  save: number;
  atk: number;
  cost: number;
  abilities: string[];
  tags: string[];
  resist?: Record<string, number>;
  ai: string;
  actions?: number;
  manual?: boolean;
  desc: string;
  isObject?: boolean;
  // ---- heroes
  color?: string; // name, token rim and map marker
  threat?: number; // how much the Vir want this one dead: negative draws them (the healer), positive puts them off
  /** Barred map paths this hero opens for free, each with the line the journal shows when they do. */
  talents?: Partial<Record<PathKind, string>>;
  /** Other shapes this hero can take. A form swaps the ability bar and may change speed, defense, attacks and tags. */
  forms?: Record<string, UnitForm>;
  // ---- monsters
  /** What happens to the heroes near it when it dies: a burst of `dmg` (save for half), and/or blinded on a failed save. */
  deathBurst?: { radius: number; dc: number; dmg?: string; type?: string; blind?: boolean; what: string };
  cr?: number; // challenge rating, for the treasure it carries (see TREASURE in data.ts)
  /** A creature with heads (the "heads" tag): how many it has when whole, and what it grows back each turn. */
  heads?: number;
  regrow?: number;
}

export interface UnitForm {
  name: string;
  abilities: string[];
  actions?: number;
  speed?: number;
  def?: number;
  tags?: string[]; // added to the unit's own while in this form
  healMult?: number; // healing this unit casts while in this form is multiplied by this (Borc as a tree)
  /** Damage of these types is multiplied by this while in this form (Muddle the bear). */
  resist?: Record<string, number>;
  /** How much the hive wants this shape dead, in place of the template's `threat`. */
  threat?: number;
  /** The form whose kit this one has while a mount carries it (Muddle the monkey on Bill). */
  ridden?: string;
  /** Friends within `reach` tiles (not the unit itself) do `dmg` more with every hit, and heal `mend` as each round ends (Borc as a tree). */
  shelter?: { reach: number; dmg: string; mend: number };
  desc: string;
}

// Actions the clients can send ---------------------------------------------
export type Action =
  | { type: "move"; unit: string; to: Pos }
  | { type: "ability"; unit: string; ability: string; target?: Pos; targetUnit?: string; opt?: string }
  | { type: "endTurn"; unit: string }
  | { type: "harvest"; unit: string; item: string }
  | { type: "useReagent"; unit: string; target?: string }
  | { type: "freeAlly"; unit: string; target: string } // pull a restrained ally beside you loose (one action)
  // ---- while the DM sets a room up: each player stands their hero somewhere in the start box, then says they're ready
  | { type: "place"; unit: string; to: Pos }
  | { type: "ready"; unit: string; ready: boolean }
  // ---- stances: hold unused attacks for the hive's turn, or call for the party to flee the fight
  | { type: "overwatch"; unit: string; on: boolean }
  | { type: "flee"; unit: string; on: boolean };

export interface GameEvent {
  t: string; // move | hit | miss | cast | heal | spawn | death | text | shake | proj | burst | status | down | revive | loot | tele
  [k: string]: any;
}
