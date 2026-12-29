// Boons and relics: how a party grows over a campaign. A boon is something a hero learns (picked from three after a
// primordium node is claimed); a relic is a thing found in a cache or a boss's hoard and carried by whoever the players
// choose. Both only ever change numbers and switches the rules already have: what each one does is the `mods`,
// `uses`, `tags`, `resist` and `grant` below, and the engine reads those off the unit.
//
// The ids are what a save file holds, so they never change. Names and texts are placeholders until the setting notes
// arrive and can be rewritten freely.

import type { Overworld } from "./types";
import { TEMPLATES } from "./data";

/** What a boon or relic changes on the hero who has it. */
export interface Gain {
  /** Plain numbers the engine adds: hp, def, speed, save, and the named switches listed in MOD_NOTES. */
  mods?: Record<string, number>;
  /** Extra uses of an ability (or of a shared pool such as Fahar's "maneuver" dice), per room or per delve as the ability is. */
  uses?: Record<string, number>;
  tags?: string[];
  /** Damage type -> multiplier (0.5 = half). The lower of this and what the hero already has applies. */
  resist?: Record<string, number>;
  /** Abilities added to the hero's bar. */
  grant?: string[];
  /** The abilities this touches, so their buttons can say so. */
  abilities?: string[];
}

export interface BoonDef extends Gain {
  id: string;
  hero?: string; // missing = a general boon anyone can take
  name: string;
  text: string;
}

/** "shop": bought in a port (shop.ts). Never dealt to a cache or a hoard. */
export type RelicTier = "minor" | "strong" | "boss" | "shop";
export interface RelicDef extends Gain {
  id: string;
  tier: RelicTier;
  boss?: string; // a boss relic: found in this boss's hoard
  name: string;
  text: string;
  /** For the tabletop summary: a rarity the DM knows, and what it would do at the table. */
  rarity: "Uncommon" | "Rare" | "Very rare";
  tabletop: string;
}

/** The switches `mods` can carry besides hp, def, speed and save, and where the engine reads each. */
export const MOD_NOTES: Record<string, string> = {
  echoHp: "Knife Handle's echo has this much more health",
  shove: "Titan Shove throws this many tiles farther",
  rifleCrit: "rifle shots (the triple-dice crits) crit this much lower on the die",
  hasteTurns: "Hasten lasts this many rounds longer",
  aura: "the protective aura reaches this many tiles farther",
  carefulFire: "Tome-Fireball leaves the party unharmed",
  packDice: "a spirit pack bites for this many more dice, and has 15 more health for each",
  elementals: "this many more earth spirits can walk at once",
  rejuvTurns: "Lifebloom waits this many rounds longer, and heals 1d8 more",
  treeSpeed: "this much faster as a Tree of Life",
  rageTurns: "Sutha's Rage lasts this many rounds longer",
  rend: "the shark-tooth sword does this much more for each point of thin armour",
  rise: "once between camps, gets back up after falling",
  lifeline: "hauled out of the open sand for half the damage, and not knocked flat",
  regen: "heals this much as their turn begins, unless cold damage reached them since their last turn",
};

/** Numbers in one place, to tune after a real game night. */
export const GROWTH_RULES = {
  relicCap: 3, // relics one hero can carry
  cacheRelics: 3, // caches on a map that hold a minor relic
  ownOffered: 2, // of a hero's own boons in each offer
  offered: 3, // boons in an offer
  boonBudget: 2, // extra DM budget in every later room, per round of boons handed out
  riseHp: 0.3, // share of max HP the relic's wearer gets back up with
};

export const BOONS: BoonDef[] = [
  // ---- Knife Handle
  { id: "k_surge", hero: "knife", name: "Second Surge", text: "Action Surge twice a room (once before).", uses: { surge: 1 }, abilities: ["surge"] },
  { id: "k_echo", hero: "knife", name: "Hardened Echo", text: "The echo has 15 HP (5 before).", mods: { echoHp: 10 }, abilities: ["echoPlace"] },
  { id: "k_shove", hero: "knife", name: "Giant's Heave", text: "Titan Shove throws a foe 6 tiles (4 before).", mods: { shove: 2 }, abilities: ["shove"] },
  // ---- Fahar
  { id: "f_dynamite", hero: "fahar", name: "Second Stick", text: "Dynamite twice a room (once before).", uses: { dynamite: 1 }, abilities: ["dynamite"] },
  { id: "f_crit", hero: "fahar", name: "Deadeye", text: "Every rifle shot crits on 17+ (18+ before). The revolvers are unchanged.", mods: { rifleCrit: 1 }, abilities: ["rifle", "tripShot", "menaceShot", "precision"] },
  { id: "f_maneuver", hero: "fahar", name: "Deep Bandolier", text: "6 maneuver dice a room (4 before).", uses: { maneuver: 2 }, abilities: ["tripShot", "menaceShot", "precision"] },
  // ---- Zaxon
  { id: "z_smite", hero: "zaxon", name: "Deep Well", text: "5 Divine Smites a room (3 before).", uses: { smite: 2 }, abilities: ["smite"] },
  { id: "z_haste", hero: "zaxon", name: "Long Hasten", text: "Hasten lasts 5 rounds (3 before).", mods: { hasteTurns: 2 }, abilities: ["haste"] },
  { id: "z_aura", hero: "zaxon", name: "Wide Aura", text: "His protective aura reaches 3 tiles (2 before).", mods: { aura: 1 } },
  // ---- Zidrani
  { id: "zi_fire", hero: "zidrani", name: "Careful Fire", text: "Tome-Fireball no longer hurts the party.", mods: { carefulFire: 1 }, abilities: ["fireball"] },
  { id: "zi_mass", hero: "zidrani", name: "Second Chapter", text: "Mass Healing Chapter twice a room (once before).", uses: { massHeal: 1 }, abilities: ["massHeal"] },
  { id: "zi_bolt", hero: "zidrani", name: "Bright Pages", text: "5 Guiding Bolts a room (3 before).", uses: { guidingBolt: 2 }, abilities: ["guidingBolt"] },
  // ---- Muddle
  { id: "m_pack", hero: "muddle", name: "Bigger Pack", text: "Spirit packs bite for 5d10 (4d10 before) and have 60 health (45 before).", mods: { packDice: 1 }, abilities: ["conjurePack", "sendPack"] },
  { id: "m_elemental", hero: "muddle", name: "Second Spirit", text: "Conjure Elemental twice a room (once before), and two earth spirits can walk at once.", uses: { conjureElemental: 1 }, mods: { elementals: 1 }, abilities: ["conjureElemental"] },
  { id: "m_dive", hero: "muddle", name: "Bill's Stoop", text: "Falcon Dive 3 times a room (2 before).", uses: { falconDive: 1 }, abilities: ["falconDive"] },
  // ---- Borc
  // (the id and the mod's name are from when this lengthened Rejuvenation: ids are what a save holds)
  { id: "b_rejuv", hero: "borc", name: "Long Bloom", text: "Lifebloom waits 6 rounds (4 before) and heals 1d8 more.", mods: { rejuvTurns: 2 }, abilities: ["lifebloom"] },
  { id: "b_tree", hero: "borc", name: "Walking Tree", text: "As a Tree of Life he moves at speed 5 (3 before).", mods: { treeSpeed: 2 }, abilities: ["treeForm"] },
  { id: "b_sun", hero: "borc", name: "Second Sunrise", text: "Sunbeam twice a fight (once before).", uses: { sunbeam: 1 }, abilities: ["sunbeam"] },
  // ---- Sutha
  { id: "s_rage", hero: "sutha", name: "Long Fury", text: "Rage lasts 6 rounds (4 before).", mods: { rageTurns: 2 }, abilities: ["rage"] },
  { id: "s_hurl", hero: "sutha", name: "Shot Put", text: "Hurl 5 times a room (3 before).", uses: { hurl: 2 }, abilities: ["hurl"] },
  { id: "s_teeth", hero: "sutha", name: "Fresh Teeth", text: "Sharktooth does +3 for every point of defense under 19, up to +18 (+2, up to +12 before).", mods: { rend: 1 }, abilities: ["sharktooth"] },
  // ---- anyone
  { id: "g_hp", name: "Hardy", text: "+20 maximum HP.", mods: { hp: 20 } },
  { id: "g_def", name: "Tough Hide", text: "+1 defense.", mods: { def: 1 } },
  { id: "g_speed", name: "Fleet", text: "+1 speed.", mods: { speed: 1 } },
  { id: "g_save", name: "Steady", text: "+1 to saves.", mods: { save: 1 } },
];

export const RELICS: RelicDef[] = [
  // ---- minor: found in caches
  { id: "r_def", tier: "minor", name: "Warding Charm", text: "+1 defense.", mods: { def: 1 }, rarity: "Uncommon", tabletop: "+1 to AC while worn." },
  { id: "r_speed", tier: "minor", name: "Fleet Charm", text: "+1 speed.", mods: { speed: 1 }, rarity: "Uncommon", tabletop: "+5 feet of walking speed while worn." },
  { id: "r_save", tier: "minor", name: "Steady Charm", text: "+1 to saves.", mods: { save: 1 }, rarity: "Uncommon", tabletop: "+1 to saving throws while worn." },
  { id: "r_traps", tier: "minor", name: "Trapfinder's Lens", text: "Spots hidden traps within 2 tiles and will not walk onto one, as Fahar does.", tags: ["trapsense"], rarity: "Uncommon", tabletop: "Advantage on checks to find traps within 10 feet." },
  // ---- strong: found in a node boss's hoard
  { id: "r_acid", tier: "strong", name: "Acid-Proof Mantle", text: "Half damage from acid.", resist: { acid: 0.5 }, rarity: "Rare", tabletop: "Resistance to acid damage while worn." },
  { id: "r_necrotic", tier: "strong", name: "Grave-Proof Mantle", text: "Half damage from necrotic.", resist: { necrotic: 0.5 }, rarity: "Rare", tabletop: "Resistance to necrotic damage while worn." },
  { id: "r_climb", tier: "strong", name: "Rung-Hook Boots", text: "Walks tall walls and has the high ground there, as Zaxon does. Quicksand is no trouble.", tags: ["climber"], rarity: "Rare", tabletop: "A climbing speed equal to walking speed, on walls and ceilings, hands free." },
  { id: "r_hide", tier: "strong", name: "Dusk Cloak", text: "Once a room, a bonus action: vanish from sight until you attack or cast. Moving does not give you away.", grant: ["relicHide"], rarity: "Rare", tabletop: "Once per short rest, become invisible as a bonus action until the end of your next turn or until you attack." },
  // ---- boss relics: found in that boss's hoard
  { id: "r_lich", tier: "boss", boss: "lich", name: "Shard of the Phylactery", text: "Once between camps: when the wearer falls, they get back up at once with 30% of their health.", mods: { rise: 1 }, rarity: "Very rare", tabletop: "Once per long rest, when you drop to 0 hit points you drop to 1 instead and regain hit points equal to a third of your maximum." },
  // ---- bought in port (shop.ts): never found
  { id: "s_lifeline", tier: "shop", name: "Sailor's Lifeline", text: "Hauled out of the open sand, the wearer takes half the battering and keeps their feet.", mods: { lifeline: 1 }, rarity: "Uncommon", tabletop: "Advantage on saving throws against being pushed, pulled or knocked prone." },
  { id: "s_firecoat", tier: "shop", name: "Salamander-Hide Coat", text: "Half damage from fire.", resist: { fire: 0.5 }, rarity: "Rare", tabletop: "Resistance to fire damage while worn." },
  { id: "s_respirator", tier: "shop", name: "Resin Respirator", text: "Half damage from poison: spore pods, vapour, venom.", resist: { poison: 0.5 }, rarity: "Rare", tabletop: "Resistance to poison damage while worn." },
  { id: "s_grapple", tier: "shop", name: "Arcanomechanic Grappling Hook", text: "Three times a room, a bonus action: the hook bites on a high place within 7 tiles, and the wearer swings to any open spot within 7 tiles of that high place.", grant: ["grapple"], rarity: "Very rare", tabletop: "Attach to a high place within 7 squares and swing to any spot within 7 squares of that high place." },
  { id: "s_prism", tier: "shop", name: "Prism of Changing", text: "For free, once a turn: choose an element. Whatever fire, cold, lightning, acid, poison, radiant or necrotic damage the wearer deals comes out as that element instead, until they turn the prism again. It stays set from fight to fight.", grant: ["prismTune"], rarity: "Rare", tabletop: "When you deal acid, cold, fire, lightning, poison, radiant or necrotic damage, you can change it to another type from that list. Choose the type when you attune, and again as a bonus action." },
  // ---- the Vir Auditor (2026-12-22): left where it falls (it is summoned, and guards no hoard)
  { id: "r_auditor", tier: "boss", boss: "auditor", name: "Auditor's Lesser Head", text: "Once a room, a bonus action: one enemy you can see within 8 tiles is thrown 5 tiles straight away from you.", grant: ["relicFling"], rarity: "Very rare", tabletop: "Once per short rest, as a bonus action, a creature you can see within 40 feet must succeed on a DC 16 Strength save or be hurled 25 feet away from you, taking 3d8 bludgeoning damage if it strikes something." },
  // ---- the Dune Sea's dungeon bosses (2026-12-01): found in that boss's hoard, at the end of its dungeon
  { id: "r_commodore", tier: "boss", boss: "commodore", name: "The Commodore's Flag", text: "Once a room, a bonus action: you and every ally within 5 tiles are 2 better to hit for 2 rounds.", grant: ["relicFlag"], rarity: "Very rare", tabletop: "Once per short rest, as a bonus action, you and allies within 25 feet who can see the flag gain +2 to attack rolls until the end of your next turn." },
  { id: "r_hydra", tier: "boss", boss: "hydra", name: "Hydra's Blood", text: "When your turn begins you heal 5, unless you took cold damage since your last turn.", mods: { regen: 5 }, rarity: "Very rare", tabletop: "At the start of each of your turns you regain 5 hit points if you have at least 1, unless you took cold damage since the start of your last turn." },
  { id: "r_efreet", tier: "boss", boss: "efreet", name: "Brass Bangle", text: "Half damage from fire, and once a room: Hurl Flame (5d6 fire at an enemy within 12).", resist: { fire: 0.5 }, grant: ["relicHurlFlame"], rarity: "Very rare", tabletop: "Resistance to fire damage while worn. Once per short rest, as an action, make a ranged spell attack (+9) against a creature within 60 feet: 5d6 fire on a hit." },
  // ---- Entheranax (2026-12-01): found in his hoard, if the party raided his lair instead of paying him
  { id: "r_entheranax", tier: "boss", boss: "entheranax", name: "Stormglass Scale", text: "Half damage from lightning, and once a room: fuse a line of open sand 8 tiles long into glass anyone can stand on.", resist: { lightning: 0.5 }, grant: ["relicGlass"], rarity: "Very rare", tabletop: "Resistance to lightning damage while worn. Once per short rest, as a bonus action, you can fuse a 40-foot line of loose sand within 40 feet into solid glass that can be walked on." },
  { id: "r_warden", tier: "boss", boss: "warden", name: "Warden's Mainspring", text: "Once a room, for free: move again, up to your speed.", grant: ["relicStride"], rarity: "Very rare", tabletop: "Once per short rest, move up to your speed without using an action, and this movement provokes no opportunity attacks." },
];

export const boonById = (id: string) => BOONS.find((b) => b.id === id);
export const relicById = (id: string) => RELICS.find((r) => r.id === id);

/** Is growth switched on for this map? (A map charted without it, and every map from before it existed, plays exactly as it always did.) */
export const growthOn = (m: Overworld | null | undefined): m is Overworld => !!m && !!m.growth;

export const boonsOf = (m: Overworld | null | undefined, hero: string): BoonDef[] =>
  growthOn(m) ? (m.boons?.[hero] ?? []).map(boonById).filter((b): b is BoonDef => !!b) : [];
export const relicsOf = (m: Overworld | null | undefined, hero: string): RelicDef[] =>
  growthOn(m) ? (m.relics ?? []).filter((r) => r.holder === hero).map((r) => relicById(r.id)).filter((r): r is RelicDef => !!r) : [];

/** Everything a hero has gained on this map, merged: what the engine puts on the unit. */
export interface Gear { mods: Record<string, number>; uses: Record<string, number>; tags: string[]; resist: Record<string, number>; grant: string[] }
export function gearOf(m: Overworld | null | undefined, hero: string): Gear | null {
  const all: Gain[] = [...boonsOf(m, hero), ...relicsOf(m, hero)];
  if (!all.length) return null;
  const g: Gear = { mods: {}, uses: {}, tags: [], resist: {}, grant: [] };
  for (const a of all) {
    for (const [k, v] of Object.entries(a.mods ?? {})) g.mods[k] = (g.mods[k] ?? 0) + v;
    for (const [k, v] of Object.entries(a.uses ?? {})) g.uses[k] = (g.uses[k] ?? 0) + v;
    for (const t of a.tags ?? []) if (!g.tags.includes(t)) g.tags.push(t);
    for (const [k, v] of Object.entries(a.resist ?? {})) g.resist[k] = Math.min(g.resist[k] ?? 1, v);
    for (const id of a.grant ?? []) if (!g.grant.includes(id)) g.grant.push(id);
  }
  return g;
}

/** A hero's full health on this map: the sheet's, plus whatever they have gained. */
export const mapMaxHp = (m: Overworld | null | undefined, hero: string) => (TEMPLATES[hero]?.hp ?? 1) + (gearOf(m, hero)?.mods.hp ?? 0);

// A small seeded shuffle of its own, so nothing here ever touches the map generator's stream or a fight's dice.
function rndOf(seed: number) {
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
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/**
 * The boons a hero is choosing between right now: two of their own and one anyone can take, none of them already
 * taken. It depends only on the map's seed, the hero, and how many boons they have, so it stays the same until they
 * pick. (With fewer of their own left, general ones fill the gap; with nothing left, the offer is empty.)
 */
export function boonOffer(m: Overworld, hero: string): BoonDef[] {
  const taken = new Set(m.boons?.[hero] ?? []);
  const rnd = rndOf(m.seed + hash(hero) + taken.size * 7919);
  const own = shuffled(rnd, BOONS.filter((b) => b.hero === hero && !taken.has(b.id)));
  const general = shuffled(rnd, BOONS.filter((b) => !b.hero && !taken.has(b.id)));
  const out = own.slice(0, GROWTH_RULES.ownOffered);
  for (const b of general) if (out.length < GROWTH_RULES.offered) out.push(b);
  for (const b of own.slice(GROWTH_RULES.ownOffered)) if (out.length < GROWTH_RULES.offered) out.push(b);
  return out;
}

/** A node is claimed: everyone in the party is owed a pick (if there is anything left for them to take). */
export function owePicks(m: Overworld, party: string[]) {
  m.boonRounds = (m.boonRounds ?? 0) + 1;
  const owed = m.owed ?? (m.owed = {});
  for (const id of party) owed[id] = (owed[id] ?? 0) + 1;
}

/** Relics of a tier that this map has not yet turned up (found, or still lying in a cache), in a seeded order. */
export function freshRelics(m: Overworld, tier: RelicTier, salt: number): RelicDef[] {
  const out = new Set([...(m.relics ?? []).map((r) => r.id), ...m.hexes.map((h) => h.loot?.relic).filter(Boolean)]);
  const pool = RELICS.filter((r) => r.tier === tier);
  const left = pool.filter((r) => !out.has(r.id));
  return shuffled(rndOf(m.seed + 104729 * (salt + 1)), left.length ? left : pool);
}

/** A relic of this tier the map has not turned up yet, or nothing: unlike a hive hoard, the sea never hands out a second copy. */
export function unfoundRelic(m: Overworld, tier: RelicTier, salt: number): RelicDef | undefined {
  const out = new Set([...(m.relics ?? []).map((r) => r.id), ...m.hexes.map((h) => h.loot?.relic).filter(Boolean)]);
  return shuffled(rndOf(m.seed + 7907 * (salt + 1)), RELICS.filter((r) => r.tier === tier && !out.has(r.id)))[0];
}

/** The relic a boss's hoard holds: its own if it has one the party has not found yet, otherwise a strong one. */
export function hoardRelic(m: Overworld, boss: string, salt: number): RelicDef {
  const own = RELICS.find((r) => r.tier === "boss" && r.boss === boss && !(m.relics ?? []).some((x) => x.id === r.id));
  return own ?? freshRelics(m, "strong", salt)[0];
}

/** Put minor relics in caches until the map holds as many as the rules ask for (never more than it has caches). */
export function dealCacheRelics(m: Overworld) {
  const caches = m.hexes.filter((h) => h.kind === "cache" && h.loot && !h.cleared);
  const have = caches.filter((h) => h.loot!.relic).length;
  const empty = shuffled(rndOf(m.seed + 15485863 + have), caches.filter((h) => !h.loot!.relic));
  for (let n = have; n < GROWTH_RULES.cacheRelics && empty.length; n++) empty.shift()!.loot!.relic = freshRelics(m, "minor", n)[0].id;
}
export function stripCacheRelics(m: Overworld) {
  for (const h of m.hexes) if (h.loot?.relic) delete h.loot.relic;
}

/** The lines the DM can paste for the table: every relic found, what it is worth, and who has it. */
export function relicSummary(m: Overworld | null | undefined): string[] {
  if (!growthOn(m)) return [];
  return (m.relics ?? []).map((r) => {
    const d = relicById(r.id);
    if (!d) return "";
    const who = r.holder ? TEMPLATES[r.holder]?.name ?? r.holder : "nobody yet";
    return `${d.name} (${d.rarity}, carried by ${who}): ${d.tabletop}`;
  }).filter(Boolean);
}
