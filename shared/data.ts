import type { AbilityDef, GemType, UnitTemplate, TrapKind, PathKind } from "./types";

// ---------------------------------------------------------------- gems
export const GEM_INFO: Record<
  GemType,
  { name: string; color: string; type: string; dice: string; blurb: string }
> = {
  ruby: { name: "Ruby", color: "#e2483d", type: "fire", dice: "2d8", blurb: "Fire. Target burns for 2 rounds." },
  sapphire: { name: "Sapphire", color: "#4aa3ff", type: "cold", dice: "2d6", blurb: "Cold. Target is slowed." },
  topaz: { name: "Topaz", color: "#f5c542", type: "lightning", dice: "2d6", blurb: "Lightning. Arcs to a neighbour." },
  emerald: { name: "Emerald", color: "#5fd36b", type: "acid", dice: "2d6", blurb: "Acid. Target armor is corroded." },
  jet: { name: "Jet", color: "#a070d8", type: "necrotic", dice: "2d6", blurb: "Necrotic. Sword drinks 10 life." },
};

export const DAMAGE_COLORS: Record<string, string> = {
  slashing: "#e8e0d0",
  piercing: "#e8e0d0",
  bludgeoning: "#e8e0d0",
  fire: "#ff7a3a",
  cold: "#7fd0ff",
  lightning: "#ffe95a",
  acid: "#9be04a",
  poison: "#6fbf4a",
  necrotic: "#b58ae8",
  radiant: "#fff3a8",
  force: "#d9a8ff",
  psychic: "#ff8ad8",
};

// ---------------------------------------------------------------- abilities
/**
 * Muddle's four shapes and the twelve ways between them (the DM's ask of 2026-12-29, as Virband3D has it). Each change
 * is a bonus action with no limit a room, and leaving a shape does something: the bear throws back what is beside
 * him, the monkey leaps, Bill sets him down. On Bill he is `form: "monkey"` with `mounted` set, as he always was.
 */
const MUDDLE_SHAPE: Record<string, { name: string; icon: string; form: string; mounted?: boolean; into: string; leap?: number; leaving: string }> = {
  gnome: {
    name: "Gnome Again", icon: "🧙", form: "", into: "Back to your own shape, with your plant spells.", leaving: "",
  },
  bear: {
    name: "Bear", icon: "🐻", form: "bear",
    into: "Become a very large bear, still wearing the hat: defense 16, speed 6, heavy, and two attacks a turn (Claws, or a Bear Hug). Blades, points and blows do a third less to you, and the hive goes for you before the others. No spells but Forest Remedy and Guard.",
    leaving: "Leaving the bear throws every enemy beside you back 2 tiles (heavy ones and bosses 1), whatever you were hugging first, and it hurts if they hit something.",
  },
  monkey: {
    name: "Monkey", icon: "🐒", form: "monkey", leap: 4,
    into: "Become a spider monkey with a lance: speed 7, defense 17, two attacks a turn, and a climber: tall walls and quicksand are no trouble, and on a tall wall you have the high ground (+2 to hit, +2 defense).",
    leaving: "Leaving the monkey is a free leap over anything: click a free tile you can see within 4 to land there, or your own tile to stay where you are.",
  },
  bill: {
    name: "Call Bill", icon: "🦅", form: "monkey", mounted: true, leap: 5,
    into: "Whistle up Bill the Bird and ride him as a spider monkey: you fly (over pits, rubble, quicksand, acid and traps) at speed 10, defense 17, with two lance attacks a turn, and Falcon Dive opens up.",
    leaving: "Bill sets you down as you change: click a free tile you can see within 5, or your own tile to stay where you are.",
  },
};
export const shapeKey = (u: { form?: string; mounted?: boolean }) => (u.mounted ? "bill" : u.form || "gnome");
/** Leaving the bear's shape throws every enemy beside him back this far; the heavy ones (brutes, bosses) less. */
export const BEAR_THROW = { tiles: 2, heavy: 1 };
const MUDDLE_SHAPES: AbilityDef[] = Object.entries(MUDDLE_SHAPE).flatMap(([from, was]) => Object.entries(MUDDLE_SHAPE).filter(([to]) => to !== from).map(([to, s]): AbilityDef => ({
  id: from + to[0].toUpperCase() + to.slice(1), name: s.name, icon: s.icon, cost: "bonus", target: was.leap ? "tile" : "none", range: was.leap ?? 0, needsLos: !!was.leap, kind: "shape",
  desc: `Bonus action, as often as you like. ${s.into}${was.leaving ? " " + was.leaving : ""} Your health, statuses and uses stay as they are. While restrained you can change shape, but only where you stand.`,
  param: { form: s.form, mounted: !!s.mounted, from },
})));

const A: AbilityDef[] = [
  // ---- Knife Handle
  {
    id: "sword", name: "Mimic Blade", icon: "⚔", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "One heavy strike with the gem-hungry mimic sword. You get three attacks a turn, each at any enemy in reach.",
    param: { hits: 1, dmg: "2d8+9", type: "slashing", atk: 0, melee: true, imbue: true },
  },
  {
    id: "echoStrike", name: "Echo Strike", icon: "👤", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "Your echo swings at an enemy next to IT, using your sword. Uses one of your three attacks.",
    param: { hits: 1, dmg: "2d8+9", type: "slashing", atk: 0, melee: true, imbue: true, fromEcho: true },
  },
  {
    id: "surge", name: "Action Surge", icon: "⚔", cost: "none", target: "none", range: 0, uses: 1, kind: "surge",
    desc: "Once per room, costing nothing: three more attacks this turn.",
  },
  {
    id: "echoPlace", name: "Conjure Echo", icon: "◌", cost: "bonus", target: "tile", range: 8, kind: "echoPlace",
    desc: "Place your echo up to 8 tiles away (bonus action). After that, click the echo to command it: moving it is free, and it can strike enemies next to it.",
  },
  {
    id: "swap", name: "Swap Places", icon: "⇄", cost: "free", target: "none", range: 0, kind: "swap",
    desc: "Instantly trade places with your echo.",
  },
  {
    id: "feed", name: "Feed Gem", icon: "💎", cost: "bonus", target: "none", range: 0, kind: "feed",
    desc: "Feed a gem to your sword. It gains that element for the rest of the room.",
  },
  {
    id: "shove", name: "Titan Shove", icon: "✋", cost: "action", target: "enemy", range: 1, kind: "shove",
    desc: "Belt-of-giants strength. Hurl a foe up to 4 tiles away. Walls, pits and acid hurt. Uses one of your three attacks.",
  },
  {
    id: "jump", name: "Leap", icon: "🦘", cost: "none", target: "tile", range: 3, kind: "jump", needsLos: true,
    desc: "Once a turn, as part of your movement: leap up to 3 tiles to any open spot you can see, over pits, acid, rubble and anyone in the way. It costs 1 movement for each tile, and no attack or bonus action. Not while restrained.",
  },
  // ---- Fahar
  {
    id: "rifle", name: "Fel Shot", icon: "🔫", cost: "action", target: "enemy", range: 16, kind: "attack", needsLos: true,
    desc: "Devastating rifle shot. Crits on 18+ and crits hit for triple dice. Extra vs demons. Sneak attack: once a turn +5d6 if you fire from hiding, a friend stands beside the target, or the target is prone, restrained or frightened.",
    param: { hits: 1, dmg: "5d10+10", type: "piercing", atk: 2, ranged: true, critMin: 18, critMult: 3, demonBonus: "3d6" },
  },
  {
    id: "revolvers", name: "Twin Revolvers", icon: "⁂", cost: "action", target: "enemy", range: 7, kind: "attack", needsLos: true,
    desc: "Four fast shots from your dual revolvers. If the target drops, the remaining shots go to the nearest other enemy in range (never an egg sac: those only get shot if you aim at one). Sneak attack applies once.",
    param: { hits: 4, dmg: "1d10+7", type: "piercing", atk: 0, ranged: true, critMin: 19, demonBonus: "1d6" },
  },
  {
    id: "tripShot", name: "Trip Shot", icon: "↯", cost: "action", target: "enemy", range: 14, uses: 4, kind: "attack", needsLos: true,
    desc: "Rifle shot + 1d8. Target is knocked prone (loses its movement). Uses a maneuver die.",
    param: { hits: 1, dmg: "5d10+10", type: "piercing", atk: 2, ranged: true, critMin: 18, critMult: 3, demonBonus: "3d6", extra: "1d8", maneuver: "trip", group: "maneuver" },
  },
  {
    id: "menaceShot", name: "Menacing Shot", icon: "☠", cost: "action", target: "enemy", range: 14, uses: 4, kind: "attack", needsLos: true,
    desc: "Rifle shot + 1d8. Target is frightened (-4 to attack) for 2 rounds. Uses a maneuver die.",
    param: { hits: 1, dmg: "5d10+10", type: "piercing", atk: 2, ranged: true, critMin: 18, critMult: 3, demonBonus: "3d6", extra: "1d8", maneuver: "menace", group: "maneuver" },
  },
  {
    id: "precision", name: "Precision Shot", icon: "◎", cost: "action", target: "enemy", range: 16, uses: 4, kind: "attack", needsLos: true,
    desc: "Rifle shot with +6 to hit and +1d8. Uses a maneuver die.",
    param: { hits: 1, dmg: "5d10+10", type: "piercing", atk: 8, ranged: true, critMin: 18, critMult: 3, demonBonus: "3d6", extra: "1d8", maneuver: "precision", group: "maneuver" },
  },
  {
    id: "hide", name: "Slip Away", icon: "🕶", cost: "bonus", target: "none", range: 0, kind: "hide",
    desc: "Vanish from sight. Enemies only notice you at point blank. A shot from hiding always gets sneak attack (+5d6).",
  },
  {
    id: "disarm", name: "Deft Hands", icon: "🔧", cost: "bonus", target: "tile", range: 2, kind: "disarm",
    desc: "Disarm a trap, or make one tile of acid, quicksand, spores or vapor safe, within 2 tiles. Fahar also spots hidden traps within 2 tiles and will not walk onto one.",
  },
  {
    id: "dash", name: "Cunning Dash", icon: "»", cost: "bonus", target: "none", range: 0, kind: "dash", uses: 2,
    desc: "Bonus action, twice a room: extra movement equal to your speed, and you keep your shot.",
  },
  {
    id: "dynamite", name: "Dynamite", icon: "🧨", cost: "action", target: "tile", range: 8, radius: 1, uses: 1, kind: "aoe", needsLos: true,
    desc: "Once a room: throw a stick of dynamite up to 8 tiles. 6d8 fire to everything in a 3×3 area, DC 17 for half. Hurts friends too, bursts egg sacs, and blows rubble flat.",
    param: { dmg: "6d8", type: "fire", dc: 17, boom: true, clearRubble: true },
  },
  // ---- every hero
  {
    id: "dashAll", name: "Dash", icon: "»", cost: "action", target: "none", range: 0, kind: "dashAll",
    desc: "Give up every attack you have left this turn (you need at least one) to move again, up to your speed.",
    param: { allActions: true },
  },
  // ---- Zaxon
  {
    id: "frostbrand", name: "Frostbrand", icon: "❄", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "One crushing strike with the frost-wreathed blade. You get two attacks a turn (three while hasted), each at any enemy in reach. Smite can ride along.",
    param: { hits: 1, dmg: "3d8+9", type: "slashing", atk: 0, melee: true, bonusDmg: "1d8", bonusType: "cold", smiteable: true },
  },
  {
    // His one level of warlock, with no invocations behind it: the thing he does when he cannot reach anybody.
    id: "eldritchBlast", name: "Eldritch Blast", icon: "✺", cost: "action", target: "enemy", range: 12, kind: "attack", needsLos: true,
    desc: "Your one ranged option, and a modest one: three beams of 1d10 force at up to 12 tiles. It takes every attack you have left this turn (you need at least one). If the target drops, the remaining beams go to the next enemy. No smite, no frost.",
    param: { hits: 3, dmg: "1d10", type: "force", atk: 0, ranged: true, allActions: true },
  },
  {
    id: "haste", name: "Hasten", icon: "⚡", cost: "bonus", target: "self", range: 0, uses: 1, kind: "haste",
    desc: "For 3 rounds: a third attack each turn, +4 speed, +2 defense.",
  },
  {
    id: "smite", name: "Divine Smite", icon: "✦", cost: "bonus", target: "self", range: 0, uses: 3, kind: "smite",
    desc: "Your next melee hit adds 4d8 radiant (more vs Vir and undead).",
  },
  {
    id: "challenge", name: "Iron Challenge", icon: "⛨", cost: "bonus", target: "none", range: 6, uses: 2, kind: "challenge",
    desc: "Every foe within 6 tiles that can see you must target you or suffer -4 to hit, for 2 rounds (hover the button to see the area).",
  },
  {
    // The DM's addition (2026-12-05): a misty step.
    id: "translocate", name: "Translocate", icon: "✧", cost: "bonus", target: "tile", range: 6, uses: 2, perDelve: true, kind: "translocate", needsLos: true,
    desc: "Twice a delve, a bonus action: you vanish and step out of the air on any open tile you can see within 6 tiles. Nothing between matters but your line of sight: no pits, no walls, no one in the way. It shakes off anything holding you (restrained, or sinking in quicksand). Spider climb still works: you can land on a tall wall. The uses do not come back between rooms.",
  },
  // ---- Zidrani
  {
    id: "pagecut", name: "Page Cut", icon: "📖", cost: "action", target: "enemy", range: 11, kind: "attack", needsLos: true,
    desc: "Razor-edged phantom pages slice a foe.",
    param: { hits: 1, dmg: "4d8+7", type: "force", atk: 0, ranged: true, books: 4 },
  },
  {
    id: "guidingBolt", name: "Guiding Bolt", icon: "✴", cost: "action", target: "enemy", range: 14, uses: 3, kind: "attack", needsLos: true,
    desc: "A lance of radiant light: 7d6 radiant. The target is left glowing for 2 rounds, so the next attack against it gets +5 to hit, and Fahar gets his sneak attack on it.",
    param: { hits: 1, dmg: "7d6", type: "radiant", atk: 2, ranged: true, books: 3, guide: true },
  },
  {
    id: "fireball", name: "Tome-Fireball", icon: "🔥", cost: "action", target: "tile", range: 14, radius: 2, uses: 3, kind: "aoe", needsLos: true,
    desc: "The books ignite and detonate. 8d6 fire in a radius, DC 18 for half. Hurts friends too.",
    param: { dmg: "8d6", type: "fire", dc: 18, books: 6 },
  },
  {
    id: "bindingPages", name: "Binding Pages", icon: "⛓", cost: "action", target: "enemy", range: 10, uses: 2, kind: "bind", needsLos: true,
    desc: "Pages wrap a foe within 10 tiles. It saves against DC 18 or is restrained for 2 rounds: it cannot move on the hive's next two turns, it is 2 easier to hit, and Fahar gets his sneak attack on it. You are told at once which it was (\"Restrained!\" or \"Resisted\"), and a held Vir wears violet bands marked HELD until it gets loose.",
    param: { dc: 18, books: 5 },
  },
  {
    id: "lore", name: "Scholar's Insight", icon: "👁", cost: "bonus", target: "none", range: 10, kind: "lore",
    desc: "Bonus action, no target: the books flare open and read everything within 10 tiles of you, through walls (hover the button to see the area). Every Vir in it shows its exact HP, defense, weaknesses and abilities when you hover it, for the rest of the room; burrowed and ambushing Vir in it are flushed into view for 2 rounds. Hidden traps within 6 tiles are revealed.",
    param: { trapRange: 6 },
  },
  {
    id: "healWord", name: "Healing Page", icon: "✚", cost: "bonus", target: "allyOrSelf", range: 10, uses: 4, kind: "heal", needsLos: true,
    desc: "Heal one ally within 10 tiles that you can see for 3d8+12. If that ally is down, it gets them back on their feet, provided they fell this round or last round.",
    param: { dice: "3d8+12", books: 2 },
  },
  {
    id: "massHeal", name: "Mass Healing Chapter", icon: "❦", cost: "action", target: "none", range: 7, uses: 1, kind: "massHeal",
    desc: "Every ally within 7 tiles of you heals 6d8, and so do you (hover the button to see the area). A downed ally inside those 7 tiles gets back on their feet as well, but only if they fell this round or last round. It does nothing for anyone farther away, and nothing for the long fallen: that takes Last Page.",
    param: { dice: "6d8", books: 8 },
  },
  {
    id: "revive", name: "Last Page", icon: "✝", cost: "action", target: "downedAlly", range: 2, uses: 1, kind: "revive",
    desc: "Once per room: raise a fallen ally within 2 tiles at 40% health, however long they have been down.",
    param: { pct: 0.4, books: 8 },
  },
  {
    id: "bless", name: "Blessed Margin", icon: "✎", cost: "action", target: "none", range: 10, uses: 2, kind: "bless",
    desc: "You and every ally within 10 tiles of you gain +3 to attack and +3 to saves for 3 rounds (hover the button to see the area).",
    param: { books: 6 },
  },

  // ---- Muddle (mercenary): gnome druid. He has no sheet behind him, so every number here is a first pass. Reworked
  // on 2026-12-29 to match Virband3D (the DM's ask): his spirits are creatures that walk and can be killed (the
  // templates "spiritpack" and "earthspirit"), there is a bear, and every shape goes into every other (MUDDLE_SHAPES).
  {
    id: "thornWhip", name: "Thorn Whip", icon: "🌿", cost: "action", target: "enemy", range: 6, kind: "attack", needsLos: true,
    desc: "A vine of thorns lashes out from the staff: 3d6+6 piercing, and on a hit the target is dragged 2 tiles toward you, through whatever lies in between. On a hit every spirit pack of yours also drops what it is doing, guarding included, and goes for that target until it is dead: a pack that has not bitten this round goes at once. Brutes come 1 tile; bosses do not budge.",
    param: { hits: 1, dmg: "3d6+6", type: "piercing", atk: 1, ranged: true, pull: 2, sic: true },
  },
  {
    // The pack is one creature with one pool of health (TEMPLATES.spiritpack); its bite is the ability "packBite".
    id: "conjurePack", name: "Conjure Animals", icon: "🐺", cost: "action", target: "tile", range: 10, uses: 2, kind: "callSpirit", needsLos: true,
    desc: "Twice a room: call a pack of spirit animals, your friends from the woods, to a tile within 10 (the nearest free tile, if that one is taken). The pack is a creature: 45 health, defense 14, speed 8, and the hive can kill it. Nobody steers it. Once a round it runs at the nearest enemy the party can see and bites it and up to 2 more enemies beside the pack: 4d10 slashing each (DC 18: half, and slowed for a turn). It goes at once when it is called, and after that when the party's turn ends. Two packs at most. A heal aimed at it works. The packs go if you go down.",
    param: { spirit: "spiritpack", most: 2, boonHp: 15 },
  },
  {
    // (the id is from when this sent a pack to a tile: ids are what a save holds, so it keeps it)
    id: "sendPack", name: "Guard", icon: "🛡", cost: "none", target: "allyOrSelf", range: 99, kind: "guard",
    desc: "Free, as often as you like, in every shape: tell a pack to guard a hero anywhere in the room, yourself too. With two packs the nearer one goes. It runs to them and stays by them, and goes only for enemies within 3 tiles of them. Once a round, when an enemy beside the pack strikes the hero it guards, hit or miss, the pack bites that enemy. Thorn Whip calls it off guard.",
    param: { near: 3 },
  },
  {
    // It walks now (TEMPLATES.earthspirit); its blow is the ability "stoneFist".
    id: "conjureElemental", name: "Conjure Elemental", icon: "⛰", cost: "action", target: "tile", range: 8, uses: 1, kind: "callSpirit", needsLos: true,
    desc: "Once a room: an earth spirit heaves up out of the floor on a tile within 8 (the nearest free tile, if that one is taken) and walks for 3 rounds, this one included. It is a creature: 90 health, defense 15, speed 4, heavy. Nobody steers it. Once a round it goes for the nearest enemy the party can see and strikes it: 5d8 bludgeoning (DC 18: half, and slowed for a turn), and on a failed save the enemy is restrained until the round ends. It goes at once when it is called, and after that when the party's turn ends. It crumbles if you go down.",
    param: { spirit: "earthspirit", most: 1, rounds: 3 },
  },
  {
    id: "packBite", name: "Bite", icon: "🐺", cost: "action", target: "enemy", range: 1, kind: "spiritBite",
    desc: "The pack's own, once a round and by itself: its target and up to 2 more enemies beside it take 4d10 slashing each (DC 18: half, and slowed for a turn).",
    param: { dmg: "4d10", type: "slashing", dc: 18, more: 2, sfx: "maul" },
  },
  {
    id: "stoneFist", name: "Stone Fist", icon: "⛰", cost: "action", target: "enemy", range: 1, kind: "spiritBite",
    desc: "The earth spirit's own, once a round and by itself: one enemy beside it takes 5d8 bludgeoning (DC 18: half, and slowed for a turn). On a failed save it is also restrained until the round ends.",
    param: { dmg: "5d8", type: "bludgeoning", dc: 18, hold: 1, sfx: "elemental" },
  },
  {
    id: "plantGrowth", name: "Plant Growth", icon: "☘", cost: "action", target: "tile", range: 10, radius: 3, uses: 1, kind: "zone", needsLos: true,
    desc: "Once a room: everything within 3 tiles chokes with roots and creepers for 4 rounds. The Vir pay 3 movement for every tile of it. It parts for the party. Flyers and burrowed worms ignore it.",
    param: { fx: "growth", turns: 4 },
  },
  {
    id: "remedy", name: "Forest Remedy", icon: "🍃", cost: "bonus", target: "allyOrSelf", range: 8, uses: 3, kind: "heal", needsLos: true,
    desc: "Moss, berries and a kind word: heal an ally 2d8+8. Gets a downed ally back on their feet if they fell this round or last round. Works in every shape, the bear included, and on a spirit pack or the earth spirit.",
    param: { dice: "2d8+8", books: 0 },
  },
  // The twelve changes of shape (gnomeBear, bearMonkey, monkeyBill, billGnome and so on) are built by MUDDLE_SHAPES above.
  ...MUDDLE_SHAPES,
  {
    id: "bearClaw", name: "Claws", icon: "🐾", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "A swipe of the bear's paw: 2d8+8 slashing. Two attacks a turn.",
    param: { hits: 1, dmg: "2d8+8", type: "slashing", atk: 1, melee: true },
  },
  {
    id: "bearHug", name: "Bear Hug", icon: "🫂", cost: "action", target: "enemy", range: 1, kind: "hug",
    desc: "For one of your attacks, with no roll to hit: 3d8 bludgeoning to an enemy beside you (DC 18: half, and slowed for a turn). If it fails the save you have hold of it: restrained for as long as you are up, a bear, and beside it. Each time the hive's turn begins it strains to get out (DC 18): free, with its whole turn, or crushed for 2d8 more. One at a time: hugging another lets go of the first. Bosses can be hugged; egg sacs and machines cannot.",
    param: { dmg: "3d8", type: "bludgeoning", dc: 18, hold: "2d8" },
  },
  // Wild Shape, Call Bill and Gnome Again as they were before 2026-12-29: on no bar now, kept so that an old save still
  // finds them (see wildShape here, and callBill and revert below).
  {
    id: "wildShape", name: "Wild Shape", icon: "🐒", cost: "bonus", target: "none", range: 0, kind: "shape",
    desc: "Become a spider monkey. (Replaced on 2026-12-29 by the buttons that go from each shape to each other one.)",
    param: { form: "monkey" },
  },
  {
    id: "monkeyLance", name: "Monkey Lance", icon: "➹", cost: "action", target: "enemy", range: 2, kind: "attack", needsLos: true,
    desc: "The staff, shrunk to a lance: 1d10+6 piercing plus 1d8 more piercing from the staff's magic, with 2 tiles of reach. Two of these a turn.",
    param: { hits: 1, dmg: "1d10+6", type: "piercing", atk: 1, melee: true, bonusDmg: "1d8", bonusType: "piercing" },
  },
  {
    id: "callBill", name: "Call Bill", icon: "🦅", cost: "free", target: "none", range: 0, kind: "mount",
    desc: "Free: whistle up Bill the Bird, a falcon big enough to carry a monkey. While you ride him you fly: over pits, rubble, quicksand, acid and traps, 3 tiles faster, and Falcon Dive opens up. Bill leaves when you change back or go down.",
    param: { name: "Bill", speed: 3 },
  },
  {
    id: "falconDive", name: "Falcon Dive", icon: "⤵", cost: "action", target: "enemy", range: 8, uses: 2, kind: "dive", needsLos: true,
    desc: "Twice a room, riding Bill: stoop on an enemy up to 8 tiles away. You land beside it and the lance arrives first: 3d10+6 piercing, and a hit knocks it prone. Costs one of your two attacks and no movement.",
    param: { hits: 1, dmg: "3d10+6", type: "piercing", atk: 2, melee: true, maneuver: "trip" },
  },
  {
    id: "revert", name: "Gnome Again", icon: "🧙", cost: "bonus", target: "none", range: 0, kind: "shape",
    desc: "Bonus action: back to your own shape, with your plant spells. Bill sets you down first (not over a pit).",
    param: { form: "" },
  },

  // ---- Sutha (mercenary, the DM's ask of 2026-12-26): a half-orc berserker off a fifth-level sheet, grown to stand
  // beside the others. Every number is a first pass. The sword's bite on thin armour is `rend`; her rage is RAGE in the
  // engine; and two things she does without being asked are tags: "sentinel" and "relentless".
  {
    id: "sharktooth", name: "Sharktooth", icon: "🦈", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "One sawing cut with the shark-tooth sword: 2d8+7 slashing, and it tears deeper the less armour is in the way: +2 for every point the target's defense is under 19, up to +12. Two attacks a turn, three while you rage.",
    param: { hits: 1, dmg: "2d8+7", type: "slashing", atk: 0, melee: true, rend: { under: 19, per: 2, max: 12 } },
  },
  {
    id: "hurl", name: "Hurl", icon: "🤾", cost: "action", target: "enemy", range: 5, uses: 3, kind: "hurl", needsLos: true,
    desc: "Three times a room, for one of your attacks: pick up an enemy beside you (anything but a boss) and throw it up to 5 tiles (a heavy one 2). Click the one to pick up, then where it goes. At another enemy you can see: 2d8+7 bludgeoning to each, no roll to hit, and the one you threw lands flat beside the other. At an empty tile you can see: it takes the 2d8+7 and lies flat. Into a wall: 3d8 more. Into a pit: the fall as well. Into acid, magma or open sand: whatever that does to it.",
    param: { dmg: "2d8+7", type: "bludgeoning", slam: "3d8", heavy: 2 },
  },
  {
    id: "heedless", name: "Heedless Attack", icon: "💢", cost: "none", target: "self", range: 0, kind: "heedless",
    desc: "Free, at any point in your turn, and it cannot be taken back: you stop guarding yourself. Until your next turn begins every Sharktooth cut (the Sentinel cut too) is 4 better to hit and crits on 18 or more, and every enemy is 4 better to hit you.",
    param: { atk: 4, crit: 18, open: 4 },
  },
  {
    id: "whirlingTeeth", name: "Whirling Teeth", icon: "🌀", cost: "action", target: "self", range: 1, uses: 2, kind: "whirl",
    desc: "Twice a room, for every attack you have left this turn (you need at least one): one Sharktooth cut at every enemy beside you. Egg sacs are left alone.",
    param: { allActions: true },
  },
  {
    id: "haulOut", name: "Get Out Here", icon: "🕳", cost: "action", target: "self", range: 1, kind: "haulOut",
    desc: "For one of your attacks: you drive an arm into the ground. Every burrowed enemy within 1 tile of you (under your own feet too) is hauled up into the open, and you cut one of them with Sharktooth for free. If nothing is down there the attack is spent all the same.",
  },
  {
    id: "bloodInWater", name: "Blood in the Water", icon: "🩸", cost: "bonus", target: "enemy", range: 8, uses: 2, kind: "bloodMark", needsLos: true,
    desc: "Twice a room, a bonus action: mark an enemy you can see within 8 tiles that is already wounded. For 3 rounds your Sharktooth cuts do 2d8 more to it and reckon its defense 4 lower for the thin-armour bonus.",
    param: { turns: 3, dmg: "2d8", def: 4 },
  },
  {
    id: "absolutelyNot", name: "Absolutely Not", icon: "🗯", cost: "bonus", target: "self", range: 3, uses: 2, kind: "bellow",
    desc: "Twice a room, a bonus action: a bellow that needs no line of sight. Every enemy within 3 tiles is frightened for 2 rounds (4 worse to hit) unless it saves against DC 16, and every ally within 3 tiles, you too, stops being frightened.",
    param: { dc: 16, turns: 2 },
  },
  {
    id: "longLeap", name: "Long Leap", icon: "🦘", cost: "none", target: "tile", range: 5, kind: "jump", needsLos: true,
    desc: "Once a turn, as part of your movement: leap up to 5 tiles to any open spot you can see, over pits, acid, rubble and anyone in the way. It costs 1 movement for each tile, and no attack or bonus action. Not while restrained.",
  },
  {
    id: "rage", name: "Rage", icon: "🔥", cost: "bonus", target: "self", range: 0, uses: 1, kind: "rage",
    desc: "Once a room, a bonus action, for 4 rounds: you take half damage from everything but psychic, every Sharktooth cut and every Hurl does 3 more, and you get a third attack each turn (the first one at once). Unstoppable: while it lasts you cannot be restrained, slowed or frightened, and starting it breaks any hold already on you. Stuck In: once in each of your turns while it lasts, dropping an enemy gives you your movement back and one more attack.",
  },
  // ---- Borc (mercenary): firbolg druid, more a healer out of a video game than a tabletop druid. No sheet behind him:
  // every number is a first pass. His heals over time are the `hot` blocks; the tree's bonus is `healMult` on his form.
  {
    id: "silverBeam", name: "Silver Beam", icon: "☾", cost: "action", target: "enemy", range: 12, kind: "attack", needsLos: true,
    desc: "A silvery beam of arcane light comes down on one foe within 12: 2d8 force and 2d8 radiant. On a hit the foe is also moonlit (3 worse on its saves until the round ends, so cast this before Roots, a Bear Hug or a Fireball) and marked: the next friend to hit it does 2d8 more, which spends the mark. The mark waits until the end of next round. No limit. Not on egg sacs or machines, and not while you are a tree.",
    param: { hits: 1, dmg: "2d8", type: "force", atk: 1, ranged: true, bonusDmg: "2d8", bonusType: "radiant", moon: { save: 3, turns: 1, mark: "2d8", wait: 2 } },
  },
  {
    id: "livingWeapon", name: "Living Weapon", icon: "🌱", cost: "bonus", target: "allyOrSelf", range: 10, uses: 4, kind: "enliven", needsLos: true,
    desc: "Four times a room, a bonus action: what a friend within 10 (or you) fights with puts out leaves and thorns. For 2 rounds, this one and the next, every attack of theirs that hits does 1d8 more. Casting it again starts the 2 rounds afresh.",
    param: { turns: 2, dmg: "1d8" },
  },
  {
    id: "lifebloom", name: "Lifebloom", icon: "🌸", cost: "bonus", target: "allyOrSelf", range: 10, uses: 3, kind: "bloom", needsLos: true,
    desc: "Three times a room, a bonus action: a flower settles on a friend within 10 (or you) and waits 4 rounds. While it waits they have +2 defense. When damage leaves them standing below 40% of their health it bursts at once and heals 3d8+10 (half as much again if you are a tree at that moment), and the defense goes with it. On somebody already that badly hurt it bursts straight away. It does not stop the blow that drops them, and it cannot be put on somebody who is down. One flower to a hero: casting it again starts the wait afresh. If the wait runs out, nothing happens.",
    param: { turns: 4, def: 2, under: 40, dice: "3d8+10" },
  },
  // Rejuvenation: replaced by Lifebloom on 2026-12-29 and on no bar now. Kept so that one still running in an old save runs out.
  {
    id: "rejuvenation", name: "Rejuvenation", icon: "❀", cost: "bonus", target: "allyOrSelf", range: 10, uses: 4, kind: "hot", needsLos: true,
    desc: "Bonus action: an ally within 10 (or you) heals 12 at the end of each round, for 3 rounds. It stacks with Regrowth's trickle; casting it again on the same ally starts its 3 rounds afresh. It cannot get a downed ally up, and it ends if they go down. As a tree: 18 a round.",
    param: { hot: { amt: 12, turns: 3 } },
  },
  {
    id: "regrowth", name: "Regrowth", icon: "✚", cost: "action", target: "allyOrSelf", range: 10, uses: 3, kind: "heal", needsLos: true,
    desc: "Heal an ally within 10 (or yourself) for 4d8+12 now, and 6 more at the end of each round for 3 rounds. It gets a downed ally back on their feet if they fell this round or last round. As a tree, half as much again of both.",
    param: { dice: "4d8+12", books: 0, hot: { amt: 6, turns: 3 } },
  },
  {
    id: "entanglingRoots", name: "Entangling Roots", icon: "❧", cost: "action", target: "enemy", range: 10, uses: 3, kind: "roots", needsLos: true,
    desc: "Roots burst up under one Vir within 10. It saves against DC 19 or takes 3d8 piercing and is restrained for 2 rounds (cannot move, 2 easier to hit, Fahar gets his sneak attack), and the roots crush it for 3d8 more each time the hive's turn begins while they hold. While they hold it, every hit a friend lands on it does 1d6 more (not yours). On a save: half damage, no hold, and slowed for a turn. Works as a tree. Not on egg sacs or machines.",
    param: { dmg: "3d8", type: "piercing", dc: 19, rounds: 2, ally: "1d6" },
  },
  {
    id: "treeForm", name: "Tree of Life", icon: "🌳", cost: "bonus", target: "none", range: 0, uses: 2, kind: "shape",
    desc: "Twice a room: take root as a tree. Every heal you cast is half as much again (and a trickle keeps that bonus after you change back), you are harder to hurt (DEF 17), and Tranquility opens up. Friends within 2 tiles of you do 1d6 more with every hit, and heal 5 at the end of each round if they are up and hurt. But you are slow (speed 3) and cannot cast Silver Beam or Sunbeam. Roots, Living Weapon, Lifebloom, Regrowth and Recycle still work.",
    param: { form: "tree" },
  },
  {
    id: "tranquility", name: "Tranquility", icon: "❁", cost: "action", target: "none", range: 4, uses: 1, kind: "massHeal",
    desc: "Tree only, once a room: you and every ally within 4 tiles heal 3d8, half as much again for being a tree (hover the button to see the area). A downed ally in reach gets back on their feet if they fell this round or last round.",
    param: { dice: "3d8", books: 0 },
  },
  {
    id: "borcRevert", name: "Walk Again", icon: "🚶", cost: "bonus", target: "none", range: 0, kind: "shape",
    desc: "Bonus action: pull up your roots and be yourself again, with Silver Beam and Sunbeam back.",
    param: { form: "" },
  },
  {
    // Three lanes wide, to the far wall. It burns only the hive: the party stands in it unharmed. The shape is laneTiles in program.ts.
    id: "sunbeam", name: "Sunbeam", icon: "☀", cost: "action", target: "tile", range: 40, uses: 1, perDelve: true, kind: "sunbeam",
    desc: "Once a delve: a beam of burning sunlight three tiles wide, from you to the far wall, in one of four directions (click a tile that way). The outline shows what it covers as far as the party has explored; the beam itself carries on through the dark to the wall. Every Vir in it takes 5d8 radiant and 5d8 fire (DC 20: half, and slowed for a turn). It passes over the party without harm, and it burns egg sacs to ash: nothing hatches. Not while you are a tree.",
    param: { dmg: "5d8", type: "radiant", dmg2: "5d8", type2: "fire", dc: 20, half: 1 },
  },
  {
    id: "recycle", name: "Recycle", icon: "♻", cost: "bonus", target: "none", range: 0, uses: 1, perDelve: true, kind: "recycle",
    desc: "Once a delve, a bonus action: roll 1d6. That many of the reagents the party is holding (or all of them, if it holds fewer) each stretch into two, so the pack gains that many tonics. They count as reagents in the delve's report. Needs at least one reagent in the pack.",
    param: { dice: "1d6" },
  },

  // ---- Enemy abilities
  {
    id: "bite", name: "Gnash", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "1d8+4", type: "piercing", atk: 0, melee: true },
  },
  {
    id: "blade2", name: "Soap-Blade", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "1d10+6", type: "slashing", atk: 0, melee: true },
  },
  {
    id: "acidSpit", name: "Acid Spit", icon: "", cost: "action", target: "enemy", range: 9, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "2d8+5", type: "acid", atk: 0, ranged: true, pool: true },
  },
  {
    id: "erupt", name: "Erupt", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "2d8+5", type: "piercing", atk: 0, melee: true, maneuver: "trip", eruptBonus: true },
  },
  {
    id: "burrow", name: "Burrow", icon: "", cost: "bonus", target: "none", range: 0, kind: "burrow",
    desc: "Dive beneath the sand, untargetable, until you erupt.",
  },
  {
    id: "useTunnel", name: "Use Tunnel", icon: "", cost: "bonus", target: "tile", range: 40, kind: "tunnel",
    desc: "Vir only: step into a tunnel mouth and emerge from another.",
  },
  {
    id: "rotBlessing", name: "Rotten Blessing", icon: "", cost: "action", target: "ally", range: 9, kind: "heal", needsLos: true,
    desc: "", param: { dice: "3d8+8", books: 0, enemy: true },
  },
  {
    id: "maggotBolt", name: "Maggot Bolt", icon: "", cost: "action", target: "enemy", range: 9, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "3d8+5", type: "necrotic", atk: 0, ranged: true },
  },
  {
    id: "brood", name: "Brood Call", icon: "", cost: "action", target: "none", range: 0, uses: 2, kind: "summon",
    desc: "Calls forth maggotlings.", param: { templ: "maggotling", n: 2 },
  },
  {
    id: "rotBurst", name: "Rot Burst", icon: "", cost: "action", target: "tile", range: 10, radius: 2, uses: 3, kind: "aoe", needsLos: true,
    desc: "", param: { dmg: "6d6", type: "necrotic", dc: 17 },
  },
  {
    id: "larvalBolt", name: "Larval Bolt", icon: "", cost: "action", target: "enemy", range: 9, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "3d10+4", type: "poison", atk: 1, ranged: true },
  },
  {
    id: "maul", name: "Rending Maul", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "2d10+8", type: "bludgeoning", atk: 0, melee: true },
  },
  {
    id: "cleave3", name: "Dissolving Cleave", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 3, dmg: "2d8+8", type: "slashing", atk: 0, melee: true, corrode: true },
  },
  {
    id: "imp", name: "Vir-Venom Sting", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "2d6+6", type: "poison", atk: 0, melee: true },
  },
  {
    id: "archer", name: "Splinter Shot", icon: "", cost: "action", target: "enemy", range: 13, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "2d8+7", type: "piercing", atk: 0, ranged: true },
  },
  // Bosses
  {
    id: "fiendClaws", name: "Maggot-Riddled Claws", icon: "", cost: "action", target: "enemy", range: 2, kind: "attack",
    desc: "", param: { hits: 2, dmg: "3d8+9", type: "slashing", atk: 0, melee: true },
  },
  // The big ones throw people (the DM's ask of 2026-12-22): each has one way to clear the ground around it, a few times a fight.
  {
    id: "fiendHurl", name: "Backhand", icon: "", cost: "action", target: "enemy", range: 2, uses: 3, kind: "attack",
    desc: "Three times a fight: one blow at a hero within 2 tiles, 3d8+9 bludgeoning, and on a hit they are thrown 4 tiles straight away. Walls, pits and whoever they land against hurt.",
    param: { hits: 1, dmg: "3d8+9", type: "bludgeoning", atk: 0, melee: true, push: 4 },
  },
  {
    id: "tailSweep", name: "Tail Sweep", icon: "", cost: "action", target: "none", range: 0, radius: 2, uses: 2, kind: "aoeSelf",
    desc: "Twice a fight: her tail goes round the whole of her. 4d8 bludgeoning to every hero within 2 tiles (DC 18 for half), and those who fail are thrown 3 tiles away from her.",
    param: { dmg: "4d8", type: "bludgeoning", dc: 18, push: 3 },
  },
  {
    id: "wingBuffet", name: "Wing Buffet", icon: "🐉", cost: "action", target: "none", range: 0, radius: 2, uses: 2, kind: "aoeSelf",
    desc: "Twice a fight: his wings come down. 3d10 bludgeoning to every hero within 2 tiles (DC 18 for half), and those who fail are thrown 3 tiles away from him. On a deck or a rock that can mean over the side.",
    param: { dmg: "3d10", type: "bludgeoning", dc: 18, push: 3 },
  },
  {
    id: "wail", name: "Maggot Wail", icon: "", cost: "action", target: "none", range: 0, radius: 5, uses: 2, kind: "aoeSelf",
    desc: "", param: { dmg: "5d8", type: "psychic", dc: 18, fright: true },
  },
  {
    id: "burstOpen", name: "Burst Open", icon: "", cost: "bonus", target: "none", range: 0, uses: 2, kind: "summon",
    desc: "", param: { templ: "maggotling", n: 3 },
  },
  {
    id: "hellfire", name: "Hellfire Pulse", icon: "", cost: "action", target: "tile", range: 13, radius: 2, uses: 2, kind: "aoe", needsLos: true,
    desc: "", param: { dmg: "7d6", type: "fire", dc: 18 },
  },
  {
    id: "acidLash", name: "Acid Lash", icon: "", cost: "action", target: "enemy", range: 3, kind: "attack",
    desc: "", param: { hits: 2, dmg: "3d8+8", type: "acid", atk: 0, melee: true, corrode: true },
  },
  {
    id: "eggBarrage", name: "Egg Barrage", icon: "", cost: "action", target: "none", range: 0, uses: 2, kind: "eggs",
    desc: "", param: { n: 2 },
  },
  // ---- The Infested Lich: a long bar of spells. He cannot be killed while his phylactery stands.
  {
    id: "graveBolt", name: "Grave Bolt", icon: "☄", cost: "action", target: "enemy", range: 13, kind: "attack", needsLos: true,
    desc: "Two bolts of grave-light at one hero: 3d8+7 necrotic each. No limit.",
    param: { hits: 2, dmg: "3d8+7", type: "necrotic", atk: 0, ranged: true },
  },
  {
    id: "rotBloom", name: "Bloom of Rot", icon: "✺", cost: "action", target: "tile", range: 13, radius: 2, uses: 3, kind: "aoe", needsLos: true,
    desc: "A bloom of rot bursts on a tile: 8d6 necrotic to every hero within 2 (DC 18 for half). It spares the hive.",
    param: { dmg: "8d6", type: "necrotic", dc: 18 },
  },
  {
    id: "lifeDrain", name: "Life Drain", icon: "❦", cost: "action", target: "enemy", range: 6, uses: 3, kind: "drain", needsLos: true,
    desc: "Pulls the life out of one hero within 6: 6d8 necrotic (DC 18 for half), and the lich heals by what it deals.",
    param: { dmg: "6d8", type: "necrotic", dc: 18 },
  },
  {
    id: "graspingDead", name: "Grasping Dead", icon: "✋", cost: "action", target: "enemy", range: 10, uses: 2, kind: "grasp", needsLos: true,
    desc: "Dead hands come up through the floor under one hero: 3d8 necrotic, and restrained through their next turn (DC 18: no hold). A restrained hero cannot move and is 2 easier to hit; an ally beside them can spend an action to pull them free.",
    param: { dmg: "3d8", type: "necrotic", dc: 18, rounds: 2 },
  },
  {
    id: "hollowScream", name: "Hollow Scream", icon: "◉", cost: "action", target: "none", range: 0, radius: 4, uses: 2, kind: "aoeSelf",
    desc: "A scream from a throat full of grubs: 4d8 psychic to every hero within 4, and frightened for 2 rounds (4 worse to hit) on a failed DC 18 save. Zaxon's aura shields those beside him from the fear.",
    param: { dmg: "4d8", type: "psychic", dc: 18, fright: true },
  },
  {
    id: "raiseHollow", name: "Raise the Hollow", icon: "⚰", cost: "action", target: "none", range: 0, uses: 2, kind: "summon",
    desc: "Two Hollow Archers claw up out of the floor within 3 tiles of him. They act from the hive's next turn and carry no gold.",
    param: { templ: "archer", n: 2 },
  },
  {
    id: "phylacteryCall", name: "Phylactery's Call", icon: "⌖", cost: "bonus", target: "none", range: 0, uses: 2, kind: "recall",
    desc: "Bonus action: he comes apart into grubs and pours back together beside his phylactery, wherever he was. Use it to get out of a ring of blades, or to stand guard over the jar.",
  },
  // ---- The Clockwork Warden: it does nothing at once. Each of these is an instruction: queued now, run when the hive's
  // next turn begins, on the tiles it was locked to when queued.
  {
    id: "progBeam", name: "Beam", icon: "⟶", cost: "action", target: "tile", range: 40, kind: "program",
    desc: "Instruction. Click any tile east, south, west or north of it: a beam one tile wide runs that way from where it stands until it meets rock (it strikes a tall wall and whoever is up on it, and stops there). When it runs: 10d10 force to every hero on those tiles (DC 17 for half). It spares the hive.",
    param: { op: "beam", dmg: "10d10", type: "force", dc: 17 },
  },
  {
    id: "progSlam", name: "Slam", icon: "◎", cost: "action", target: "none", range: 0, radius: 2, kind: "program",
    desc: "Instruction. Every tile within 2 of where it stands, tall walls included. When it runs: 8d8 bludgeoning to every hero there (DC 17 for half), and those who fail are thrown 2 tiles back.",
    param: { op: "slam", dmg: "8d8", type: "bludgeoning", dc: 17, radius: 2, push: 2 },
  },
  {
    id: "progClamp", name: "Clamp", icon: "⊓", cost: "action", target: "none", range: 2, kind: "program",
    desc: "Instruction. The 5×5 square around it. When it runs, the nearest hero in the square is seized: 4d8 bludgeoning, and restrained through their next turn (DC 17: no hold). Queue a Beam through them next round. An ally beside a restrained hero can spend an action to pull them free.",
    param: { op: "clamp", dmg: "4d8", type: "bludgeoning", dc: 17, reach: 2, rounds: 2 },
  },
  {
    id: "progAssemble", name: "Assemble", icon: "⚙", cost: "action", target: "tile", range: 3, uses: 3, kind: "program",
    desc: "Instruction. Click a tile of open floor within 3. When it runs, a Gear-Grub Drone is built there, and acts on that same turn. If anyone is standing on the tile, nothing is built: the party can block it.",
    param: { op: "assemble", templ: "drone", range: 3 },
  },
  {
    id: "progMarch", name: "March", icon: "⇶", cost: "action", target: "tile", range: 40, kind: "program",
    desc: "Instruction. Click a direction: it marches up to 6 tiles in a straight line, stopping at rock, a pit or a machine. When it runs: every hero in its way takes 6d8 bludgeoning (DC 17 for half), is knocked aside, and is knocked prone on a failed save. Vir step aside unhurt. Instructions queued after a March are measured from where the March ends.",
    param: { op: "march", dmg: "6d8", type: "bludgeoning", dc: 17, tiles: 6 },
  },
  {
    id: "progRepair", name: "Repair", icon: "✚", cost: "action", target: "none", range: 0, uses: 2, kind: "program",
    desc: "Instruction. When it runs it mends itself for 60, unless the party has dealt it 40 damage or more since this was queued: then the repair is interrupted and nothing happens.",
    param: { op: "repair", heal: 60, interrupt: 40 },
  },
  {
    id: "progClear", name: "Rewrite", icon: "⌫", cost: "none", target: "none", range: 0, kind: "progClear",
    desc: "Wipes what you have queued this turn and gives the instructions back, so you can queue again. It does not give back its step: writing a program roots it for the turn.",
  },
  {
    id: "glitchSpray", name: "Maggot Spray", icon: "≋", cost: "bonus", target: "tile", range: 6, radius: 1, kind: "aoe", needsLos: true,
    desc: "Glitch: only below a third of its health, once a turn, and never announced. The casing splits and sprays: 5d8 acid to every hero in a 3×3 area within 6 (DC 17 for half). Happens at once.",
    param: { dmg: "5d8", type: "acid", dc: 17, glitch: true },
  },
  {
    id: "glitchBurst", name: "Casing Splits", icon: "❋", cost: "bonus", target: "none", range: 0, uses: 2, kind: "summon",
    desc: "Glitch: only below a third of its health, once a turn, and never announced. Three maggotlings pour out of its casing at once.",
    param: { templ: "maggotling", n: 3, glitch: true },
  },
  {
    id: "droneSaw", name: "Saw Arm", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "2d8+6", type: "slashing", atk: 0, melee: true },
  },
  // ---- the Dune Sea: sand pirates (2026-11-29). They are not Vir and are never met in the hive.
  {
    id: "cutlass", name: "Cutlass", icon: "🗡", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "1d10+5", type: "slashing", atk: 0, melee: true },
  },
  {
    id: "musket", name: "Musket", icon: "🔫", cost: "action", target: "enemy", range: 12, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "3d8+6", type: "piercing", atk: 0, ranged: true },
  },
  {
    id: "harpoon", name: "Harpoon", icon: "⚓", cost: "action", target: "enemy", range: 6, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "2d8+5", type: "piercing", atk: 0, ranged: true, pull: 2 },
  },
  {
    id: "powderBomb", name: "Powder Bomb", icon: "💣", cost: "action", target: "tile", range: 8, radius: 1, uses: 2, kind: "aoe", needsLos: true,
    desc: "", param: { dmg: "4d6", type: "fire", dc: 15, boom: true },
  },
  {
    id: "thrownKnife", name: "Thrown Knife", icon: "🔪", cost: "action", target: "enemy", range: 6, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "1d8+4", type: "piercing", atk: 0, ranged: true },
  },
  {
    id: "sabre", name: "Captain's Sabre", icon: "⚔", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "2d8+7", type: "slashing", atk: 0, melee: true },
  },
  {
    id: "captainPistol", name: "Brace of Pistols", icon: "🔫", cost: "action", target: "enemy", range: 8, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "3d8+6", type: "piercing", atk: 0, ranged: true },
  },
  {
    id: "rally", name: "Rally", icon: "🏴", cost: "bonus", target: "none", range: 5, uses: 2, kind: "rally",
    desc: "A bonus action, twice a fight: the captain and every pirate within 5 tiles get +2 to hit for 2 rounds.",
    param: { atk: 2, turns: 2 },
  },
  // ---- the Dune Sea: the fire hydra (2026-11-29). It bites once a turn for each head it still has (HYDRA below).
  {
    id: "hydraBite", name: "Bite", icon: "🐍", cost: "action", target: "enemy", range: 1, kind: "attack", needsLos: true,
    desc: "One head strikes whoever is beside it: 2d6+5 piercing and 1d6 fire. It has one bite a turn for each head it still has, each at whoever it likes. Whoever it can bite can strike it back, even from the rail while it lies in the sand.",
    param: { hits: 1, dmg: "2d6+5", type: "piercing", atk: 0, melee: true, bonusDmg: "1d6", bonusType: "fire" },
  },
  {
    id: "fireBreath", name: "Fire Breath", icon: "🔥", cost: "bonus", target: "tile", range: 6, radius: 2, uses: 3, kind: "aoe", needsLos: true,
    desc: "Once a turn on top of its bites, three times a fight: every head breathes at one spot within 6. 7d6 fire to every hero within 2 tiles of it (DC 17 for half).",
    param: { dmg: "7d6", type: "fire", dc: 17 },
  },
  {
    id: "sandDive", name: "Dive", icon: "⤵", cost: "action", target: "none", range: 0, uses: 2, kind: "submerge",
    desc: "Twice a fight, from open sand, instead of biting (it needs every bite of the turn unspent and spends them all; it can still move): it goes under. Under the sand nothing can reach it, it swims only through open sand, and it grows nothing back. It comes up where it is the moment it bites or breathes.",
    param: { allActions: true },
  },
  {
    id: "hatchlingBite", name: "Snap", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "1d10+4", type: "piercing", atk: 0, melee: true, bonusDmg: "1d4", bonusType: "fire" },
  },
  {
    id: "yearlingBite", name: "Bite", icon: "🐍", cost: "action", target: "enemy", range: 1, kind: "attack", needsLos: true,
    desc: "One head strikes whoever is beside it: 2d6+4 piercing and 1d6 fire. One bite a turn for each head it still has.",
    param: { hits: 1, dmg: "2d6+4", type: "piercing", atk: 0, melee: true, bonusDmg: "1d6", bonusType: "fire" },
  },
  // ---- the three dungeons of the Dune Sea (2026-12-01): the Commodore of the pirates and her guns, and the efreet
  {
    id: "boardingSabre", name: "Boarding Sabre", icon: "⚔", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "2d10+8", type: "slashing", atk: 0, melee: true },
  },
  {
    id: "priceOnHead", name: "Price on Your Head", icon: "💰", cost: "bonus", target: "enemy", range: 12, uses: 2, kind: "bounty", needsLos: true,
    desc: "A bonus action, twice a fight: she names one hero she can see. For 3 rounds every pirate is 3 better to hit that hero.",
    param: { atk: 3, turns: 3 },
  },
  {
    id: "broadside", name: "Broadside", icon: "💥", cost: "action", target: "tile", range: 30, kind: "layGun",
    desc: "The crew lays its gun on a line of 5 tiles across the deck and fires at once: 6d10 bludgeoning to everyone standing on those tiles, pirates too (DC 16 for half). Once a turn. Kill the crew and its gun is silent.",
    param: { len: 5, dmg: "6d10", type: "bludgeoning", dc: 16, op: "broadside" },
  },
  {
    id: "efreetScimitar", name: "Scimitar", icon: "⚔", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "2d8+8", type: "slashing", atk: 0, melee: true, bonusDmg: "3d6", bonusType: "fire" },
  },
  // (The Efreet was tuned up on 2026-12-22 at the DM's ask: every number below went up, and the Wave of Fire is new.)
  {
    id: "hurlFlame", name: "Hurl Flame", icon: "🔥", cost: "action", target: "enemy", range: 12, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "8d6", type: "fire", atk: 0, ranged: true, ignite: true },
  },
  {
    id: "pillarOfFire", name: "Pillar of Fire", icon: "🔥", cost: "action", target: "tile", range: 12, radius: 1, uses: 3, kind: "aoe", needsLos: true,
    desc: "Three times a fight: a column of fire comes down on one spot. 10d6 fire to everyone within 1 tile of it (DC 18 for half).",
    param: { dmg: "10d6", type: "fire", dc: 18, color: "#ff6a2a" },
  },
  {
    id: "fireWave", name: "Wave of Fire", icon: "🌊", cost: "action", target: "tile", range: 8, uses: 2, kind: "wave",
    desc: "Twice a fight: a wall of fire three tiles wide rolls 8 tiles out from him, east, south, west or north (click a tile on that side). 6d8 fire to every hero in it (DC 18 for half). Those who fail are set alight and carried 3 tiles along with it: into a wall, into each other, into the magma or over the edge.",
    param: { dmg: "6d8", type: "fire", dc: 18, half: 1, len: 8, push: 3, ignite: true, color: "#ff7a2a" },
  },
  // ---- Entheranax, the blue dragon, and his servants (the DM's design of 2026-12-01). A blue dragon's lightning goes
  // in a straight line and fuses the open sand it crosses into glass: solid footing, and nothing swims through it.
  {
    id: "dragonRend", name: "Rend", icon: "🐉", cost: "action", target: "enemy", range: 2, kind: "attack", needsLos: true,
    desc: "Teeth the length of a sword, at anyone within 2 tiles: 2d10+7 piercing and 1d10 lightning. Two a turn.",
    param: { hits: 1, dmg: "2d10+7", type: "piercing", atk: 0, melee: true, bonusDmg: "1d10", bonusType: "lightning" },
  },
  {
    id: "lightningBreath", name: "Lightning Breath", icon: "⚡", cost: "action", target: "tile", range: 12, uses: 2, kind: "breathLine",
    desc: "Twice a fight: a bolt of lightning 12 tiles long, in a straight line from him toward the tile picked, stopped only by rock. 10d10 lightning to everyone on it (DC 18 for half). Open sand on the line fuses into glass.",
    param: { dmg: "10d10", type: "lightning", dc: 18, len: 12, color: "#8fd8ff" },
  },
  {
    id: "sandflight", name: "Through the Sand", icon: "〰", cost: "none", target: "none", range: 0, kind: "submerge",
    desc: "The Dune Sea's sand is air to a blue dragon. Free, from open sand, before attacking this turn: under it. Under the sand he moves through open sand as fast as through air and nothing can reach him, though everyone sees the sand move where he is. He comes up the moment he bites or breathes, or for free (use this again). Glass stops him.",
    param: { free: true },
  },
  {
    id: "wyrmlingBite", name: "Bite", icon: "🐉", cost: "action", target: "enemy", range: 1, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "1d10+3", type: "piercing", atk: 0, melee: true, bonusDmg: "1d10", bonusType: "lightning" },
  },
  {
    id: "wyrmlingBreath", name: "Lightning Breath", icon: "⚡", cost: "action", target: "tile", range: 6, uses: 1, kind: "breathLine",
    desc: "Once a fight: a bolt 6 tiles long in a straight line. 4d10 lightning to everyone on it (DC 13 for half). Open sand on the line fuses into glass.",
    param: { dmg: "4d10", type: "lightning", dc: 13, len: 6, color: "#8fd8ff" },
  },
  {
    id: "koboldSpear", name: "Spear", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "1d8+2", type: "piercing", atk: 0, melee: true },
  },
  {
    id: "koboldSnare", name: "Lay a Snare", icon: "🪤", cost: "bonus", target: "none", range: 1, uses: 1, kind: "layTrap",
    desc: "Once a fight, a bonus action: a barbed snare on a tile beside it, hidden like any trap. Everyone sees it kneel to lay it. Fahar can spot it and disarm it.",
    param: { trap: "barbs" },
  },
  {
    id: "fanaticGlaive", name: "Glaive", icon: "", cost: "action", target: "enemy", range: 2, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "1d10+4", type: "slashing", atk: 0, melee: true },
  },
  {
    id: "fanaticBreath", name: "Lightning Breath", icon: "⚡", cost: "action", target: "tile", range: 6, uses: 1, kind: "breathLine",
    desc: "Once a fight: a dragonborn's breath, 6 tiles in a straight line. 3d10 lightning to everyone on it (DC 14 for half). Open sand on the line fuses into glass.",
    param: { dmg: "3d10", type: "lightning", dc: 14, len: 6, color: "#8fd8ff" },
  },
  {
    id: "sentinelBlade", name: "Greatblade", icon: "⚔", cost: "action", target: "enemy", range: 2, kind: "attack", needsLos: true,
    desc: "A two-handed blade as long as a man, at anyone within 2 tiles: 3d10 slashing. The swing goes on through anyone of the party standing beside the one it was aimed at, with a roll to hit each.",
    param: { hits: 1, dmg: "3d10", type: "slashing", atk: 0, melee: true, sweep: true },
  },
  // ---- relics of the Dune Sea's bosses (growth.ts)
  {
    id: "relicFlag", name: "The Commodore's Flag", icon: "🏴", cost: "bonus", target: "none", range: 5, uses: 1, kind: "rally",
    desc: "Once a room, a bonus action: you and every ally within 5 tiles are 2 better to hit for 2 rounds.",
    param: { atk: 2, turns: 2 },
  },
  {
    id: "relicHurlFlame", name: "Hurl Flame", icon: "🔥", cost: "action", target: "enemy", range: 12, uses: 1, kind: "attack", needsLos: true,
    desc: "Once a room: the bangle's fire, thrown at one enemy you can see within 12. 5d6 fire.",
    param: { hits: 1, dmg: "5d6", type: "fire", atk: 0, ranged: true },
  },
  {
    id: "relicGlass", name: "Stormglass Scale", icon: "🔷", cost: "bonus", target: "tile", range: 8, uses: 1, kind: "glassRoad",
    desc: "A relic. Once a room, a bonus action: a line 8 tiles long from you toward the tile picked. Open sand on it fuses into glass that anyone can stand on.",
    param: { len: 8 },
  },
  // ---- the bargain with Entheranax (chart.ts): lent to every hero while the party has one call of him owed
  {
    id: "callEntheranax", name: "Call Entheranax", icon: "🐉", cost: "none", target: "tile", range: 6, uses: 1, kind: "callDragon",
    desc: "The bargain the party paid 100,000 gold for, once in the whole campaign: Entheranax comes up on the tile picked (any open tile the party can see, within 6 of you) and fights for the party for four rounds, this one included. Any player may move him and use his abilities: settle between you whose turn he is. His breath spares the party. If he is badly hurt he leaves early. Once called, the bargain is spent.",
    param: { pack: "dragon" },
  },
  // ---- the Dune Sea: things of earth and fire, met on an outcropping (2026-11-29)
  {
    id: "mephitClaws", name: "Claws", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "1d8+3", type: "slashing", atk: 0, melee: true },
  },
  {
    id: "xornClaws", name: "Claws and Bite", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 3, dmg: "1d8+4", type: "slashing", atk: 0, melee: true, eruptBonus: true },
  },
  {
    id: "stoneSlam", name: "Slam", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "2d8+7", type: "bludgeoning", atk: 0, melee: true },
  },
  {
    id: "tremor", name: "Tremor", icon: "", cost: "action", target: "none", range: 0, radius: 2, uses: 1, kind: "aoeSelf",
    desc: "Once a fight: the ground heaves. 3d8 bludgeoning to every hero within 2 (DC 15 for half), and those who fail are knocked prone.",
    param: { dmg: "3d8", type: "bludgeoning", dc: 15, prone: true },
  },
  {
    id: "magminTouch", name: "Burning Touch", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "2d8+2", type: "fire", atk: 0, melee: true, ignite: true },
  },
  {
    id: "flameTouch", name: "Touch of Flame", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 2, dmg: "2d10+6", type: "fire", atk: 0, melee: true, ignite: true },
  },
  {
    id: "hotSpear", name: "Hot Spear", icon: "", cost: "action", target: "enemy", range: 2, kind: "attack", needsLos: true,
    desc: "", param: { hits: 1, dmg: "2d8+6", type: "piercing", atk: 0, melee: true, bonusDmg: "2d6", bonusType: "fire" },
  },
  {
    id: "tailCoil", name: "Tail Coil", icon: "", cost: "action", target: "enemy", range: 1, uses: 2, kind: "grasp",
    desc: "Twice a fight: its tail goes round one hero beside it. 2d6 fire, and restrained through their next turn (DC 15: no hold). An ally beside them can spend an action to pull them free.",
    param: { dmg: "2d6", type: "fire", dc: 15, rounds: 2, by: "The salamander's coils", color: "#ff8a3a" },
  },
  // ---- what relics add to a hero's bar (growth.ts)
  {
    id: "relicHide", name: "Dusk Cloak", icon: "🌘", cost: "bonus", target: "none", range: 0, uses: 1, kind: "hide",
    desc: "A relic. Once a room, a bonus action: vanish from sight until you attack, cast or use anything else (moving and dashing are fine). Enemies only notice you at point blank. Not with an enemy beside you.",
  },
  {
    id: "relicStride", name: "Warden's Mainspring", icon: "⚙", cost: "free", target: "none", range: 0, uses: 1, kind: "dash",
    desc: "A relic. Once a room, for free: move again, up to your speed. It costs no attack and no bonus action.",
  },
  {
    id: "grapple", name: "Arcanomechanic Grappling Hook", icon: "🪝", cost: "bonus", target: "tile", range: 14, uses: 3, kind: "grapple",
    desc: "A relic. Three times a room, a bonus action: the hook bites on a high place within 7 tiles and you swing to any open spot within 7 tiles of that high place. In the hive a high place is a tall wall. Under the open sky it is anything that stands up from the deck or the rock: a stack, the wheelhouse, a mast, a boulder. It needs a clear throw to the high place and open air for the swing.",
  },
  {
    id: "prismTune", name: "Prism of Changing", icon: "🔷", cost: "free", target: "none", range: 0, kind: "prism",
    desc: "Bought at Sanspire. For free, once a turn: choose an element. Whatever fire, cold, lightning, acid, poison, radiant or necrotic damage you deal, from spells, weapons and abilities alike, comes out as that element instead, until you turn the prism again or put it away. It stays set from fight to fight. Blades, bullets, force and psychic damage are not elements and do not change.",
  },
  {
    id: "relicFling", name: "Auditor's Lesser Head", icon: "👁", cost: "bonus", target: "enemy", range: 8, uses: 1, kind: "fling", needsLos: true,
    desc: "A relic. Once a room, a bonus action: the little head opens its eyes on one enemy you can see within 8 tiles and throws it 5 tiles straight away from you. Walls, pits, acid and whoever it lands against hurt. The biggest things only go 2.",
    param: { push: 5 },
  },
  // ---- the Vir Auditor (the DM's asks of 2026-12-22 and 2026-12-26): ten rays, one from each of its lesser heads.
  // Every ray is its own head and fires once a turn; with three actions it fires three different ones. See auditorRay.
  {
    id: "auditorBite", name: "Maw", icon: "", cost: "action", target: "enemy", range: 1, kind: "attack",
    desc: "", param: { hits: 1, dmg: "4d8+6", type: "piercing", atk: 0, melee: true },
  },
  ...([
    ["rayWhisper", "Hive's Whisper", "whisper", "", "#e79bff", "DC 17, or the hive speaks in their head: they strike the nearest ally they can reach, once, and cannot attack the Auditor on their next turn."],
    ["rayCocoon", "Cocooning Ray", "cocoon", "", "#e8e3d0", "DC 17, or spun fast in silk: restrained through their next turn (cannot move, 2 easier to hit). An ally beside them can spend an action to pull them free."],
    ["rayDread", "Dread of the Swarm", "dread", "3d8", "#b07cff", "3d8 psychic (DC 17 for half), and on a failed save frightened through their next turn (4 worse to hit)."],
    ["rayMire", "Mire Ray", "mire", "3d6", "#8fb24a", "3d6 acid (DC 17 for half), and on a failed save the ground under them rots: half speed through their next turn."],
    ["rayWither", "Withering Ray", "wither", "8d8", "#7d5aa8", "8d8 necrotic (DC 17 for half). The Auditor mends by half of what it takes."],
    ["rayFling", "Flinging Ray", "fling", "", "#cfe8ff", "DC 17, or thrown 5 tiles straight away from the Auditor. Walls, pits, acid and whoever they land against hurt."],
    ["rayTorpor", "Torpor Ray", "torpor", "", "#9bb8ff", "DC 17, or asleep: they lose their next turn, unless something hurts them first or an ally beside them spends an action to shake them awake."],
    ["rayChitin", "Chitin Ray", "chitin", "4d8", "#c9a25a", "4d8 acid (DC 17 for half), and on a failed save a shell crusts over them: 2 easier to hit for three rounds and 2 slower through their next turn."],
    ["rayDissolve", "Dissolving Ray", "dissolve", "10d8", "#9be04a", "10d8 acid (DC 17 for half), and it leaves a pool of acid where they stand."],
    ["rayHatch", "Hatching Ray", "hatch", "8d10", "#d24a6a", "8d10 necrotic (DC 17 for half). Whoever it drops, two maggotlings crawl out of."],
  ] as const).map(([id, name, ray, dmg, color, desc]): AbilityDef => ({
    id, name, icon: "👁", cost: "action", target: "enemy", range: 12, kind: "eyeRay", needsLos: true,
    desc: `${desc} Each head once a turn.`,
    param: { ray, dc: 17, color, ...(dmg ? { dmg } : {}), ...(ray === "fling" ? { push: 5 } : {}) },
  })),
  {
    id: "rotGaze", name: "Rotting Gaze", icon: "👁", cost: "bonus", target: "tile", range: 10, kind: "gaze",
    desc: "The great head's own stare, once a turn as a bonus action: a band three tiles wide and 10 long, east, south, west or north (click a tile on that side). No save. Every hero in it cannot use anything they have a limited number of (spells, bombs, relic powers, potions from their own bar) through their next turn. Plain attacks still work.",
    param: { half: 1, len: 10, rounds: 2, color: "#9be04a" },
  },
  // ---- what the pack and the ship add, in a fight that belongs to an expedition (shop.ts)
  {
    id: "frostFlask", name: "Frost Flask", icon: "❄", cost: "action", target: "tile", range: 6, radius: 1, uses: 1, kind: "aoe", needsLos: true,
    desc: "From the pack (bought at Midhaven). An action: throw it up to 6 tiles. 3d6 cold to everything within 1 tile of where it breaks, friend or foe. The party shares its flasks: the number is how many are left.",
    param: { dmg: "3d6", type: "cold", dc: 99, color: "#9bdcff", pack: "flasks" },
  },
  {
    id: "swivelGun", name: "Swivel Gun", icon: "🎯", cost: "action", target: "tile", range: 40, uses: 1, kind: "gunLine",
    desc: "The Felis Margarita's own gun (fitted at Midhaven). Once a fight, by whichever hero stands at it: an action, 6d6 piercing to every enemy in a straight line from the gun to the first solid thing. It passes over the party.",
    param: { dmg: "6d6", type: "piercing", origin: "gun", half: 0 },
  },
];

export const ABILITIES: Record<string, AbilityDef> = Object.fromEntries(A.map((a) => [a.id, a]));

// ---------------------------------------------------------------- units
const T: UnitTemplate[] = [
  // Heroes
  {
    templ: "knife", name: "Knife Handle", side: "hero", hp: 165, def: 17, speed: 6, save: 8, atk: 13, cost: 0, actions: 3,
    abilities: ["sword", "echoStrike", "echoPlace", "swap", "feed", "shove", "jump", "surge", "dashAll"], tags: ["hero", "halfelf", "godgift"], ai: "hero",
    color: "#3fb6a8",
    talents: { gate: "Knife Handle sets his shoulder to the slab and heaves. The gate screams open." },
    desc: "Half-elf echo knight. Three attacks a turn, and an Action Surge once a room. His mimic sword eats gems and spits out magic. Carries a demigod's gift: one free resurrection per delve.",
  },
  {
    templ: "fahar", name: "Fahar", side: "hero", hp: 118, def: 17, speed: 7, save: 9, atk: 13, cost: 0,
    abilities: ["rifle", "revolvers", "tripShot", "menaceShot", "precision", "dynamite", "hide", "dash", "disarm", "dashAll"], tags: ["hero", "human", "sneak", "trapsense"], ai: "hero",
    color: "#f0d9a0", threat: -1,
    talents: { rubble: "Fahar packs the rubble with charges, lights the fuse and strolls back round the corner. The tunnel is open." },
    desc: "Rogue-gunslinger. One rifle shot a turn that hits like a siege weapon, harder still with sneak attack; twin revolvers for close work, and one stick of dynamite a room. Spots and disarms traps.",
  },
  {
    templ: "zaxon", name: "Zaxon", side: "hero", hp: 185, def: 23, speed: 5, save: 10, atk: 13, cost: 0, actions: 2,
    abilities: ["frostbrand", "haste", "smite", "challenge", "eldritchBlast", "translocate", "dashAll"], tags: ["hero", "warforged", "aura", "climber"], ai: "hero",
    resist: { poison: 0.5 },
    color: "#9aa6b4",
    talents: { climb: "Zaxon walks down the wall like a spider and anchors a line for the others." },
    desc: "Warforged blade-paladin. Two attacks a turn, three while hasted. Terrifying armor, and auras that harden his allies. A weak Eldritch Blast for when nothing is in reach. Spider climb: only he can walk onto tall walls (the rock with bone rungs), and up there he has the high ground: +2 to hit and +2 defense, where nothing on the floor can follow him.",
  },
  {
    templ: "zidrani", name: "Zidrani", side: "hero", hp: 108, def: 18, speed: 6, save: 11, atk: 12, cost: 0,
    abilities: ["pagecut", "guidingBolt", "fireball", "bindingPages", "lore", "healWord", "massHeal", "bless", "revive", "dashAll"], tags: ["hero", "kalashtar", "books"], ai: "hero",
    color: "#4fd08a", threat: -2,
    talents: { dark: "Zidrani's Guiding Bolt streaks down the tunnel and hangs there like a star. The way is lit, and she has seen what waits at the far end." },
    desc: "Kalashtar knowledge cleric. Phantom books orbit her and burst into spells. Her healing gets the freshly downed back up, and her Last Page raises the fallen once a room.",
  },
  // Mercenaries
  {
    templ: "muddle", name: "Muddle", side: "hero", hp: 120, def: 16, speed: 5, save: 11, atk: 12, cost: 0,
    abilities: ["thornWhip", "conjurePack", "sendPack", "conjureElemental", "plantGrowth", "remedy", "gnomeBear", "gnomeMonkey", "gnomeBill", "dashAll"], tags: ["hero", "gnome"], ai: "hero",
    color: "#5b9cff", threat: -1,
    talents: { climb: "Muddle shrinks into a spider monkey, skitters down the resin with a rope in his tail, and ties it off at the bottom." },
    forms: {
      bear: {
        name: "Bear", abilities: ["bearClaw", "bearHug", "sendPack", "remedy", "bearMonkey", "bearBill", "bearGnome", "dashAll"],
        actions: 2, speed: 6, def: 16, tags: ["heavy"], threat: -3, resist: { slashing: 0.67, piercing: 0.67, bludgeoning: 0.67 },
        desc: "Muddle as a very large bear, still wearing the hat. Two attacks a turn: Claws, or a Bear Hug that holds an enemy fast. Heavy, and blades, points and blows do a third less to him. The hive goes for him before the others. When he leaves the shape, everything beside him is thrown back.",
      },
      monkey: {
        name: "Spider monkey", abilities: ["monkeyLance", "sendPack", "remedy", "monkeyBear", "monkeyBill", "monkeyGnome", "dashAll"],
        actions: 2, speed: 7, def: 17, tags: ["climber"], ridden: "bill",
        desc: "Muddle as a spider monkey with a lance, still wearing the hat. Two attacks a turn, and he climbs tall walls. When he leaves the shape he leaps up to 4 tiles for free.",
      },
      // (riding Bill he is the monkey still, `form: "monkey"` with `mounted` set: this is the kit he has up there)
      bill: {
        name: "On Bill", abilities: ["monkeyLance", "falconDive", "sendPack", "remedy", "billBear", "billMonkey", "billGnome", "dashAll"],
        actions: 2, speed: 10, def: 17, tags: ["climber", "flying"],
        desc: "Muddle as a spider monkey on Bill the Bird, a falcon big enough to carry one. He flies: over pits, rubble, quicksand, acid and traps. Two lance attacks a turn, and Falcon Dive. When he leaves the shape Bill sets him down within 5 tiles.",
      },
    },
    desc: "Gnome druid, a mercenary: he lives in the woods with his friends and came for his share of the gold. He calls packs of spirit animals that run down the Vir by themselves and can be told to guard a friend, raises an earth spirit that walks the room for three rounds, chokes the floor with Plant Growth, drags foes about with Thorn Whip (and sets the packs on whatever it hits), and patches up friends the way he does animals. And he changes shape as often as he likes: a very large bear that hugs and throws, a spider monkey with a lance, or the monkey on Bill the Bird.",
  },
  {
    templ: "borc", name: "Borc", side: "hero", hp: 130, def: 15, speed: 6, save: 12, atk: 12, cost: 0,
    abilities: ["silverBeam", "livingWeapon", "lifebloom", "regrowth", "entanglingRoots", "treeForm", "sunbeam", "recycle", "dashAll"], tags: ["hero", "firbolg"], ai: "hero",
    color: "#f08a3c", threat: -2,
    talents: { dark: "Borc lifts one big hand. A column of silver light comes down at the far end of the tunnel and stays there, like a moon somebody hung up. The way is lit, and he has seen what waits at the far end." },
    forms: {
      tree: {
        name: "Tree of Life", abilities: ["livingWeapon", "lifebloom", "regrowth", "tranquility", "entanglingRoots", "recycle", "borcRevert", "dashAll"],
        speed: 3, def: 17, healMult: 1.5, shelter: { reach: 2, dmg: "1d6", mend: 5 },
        desc: "Borc as a tree, still with the hair. Every heal he casts is half as much again and Tranquility opens up. Friends within 2 tiles of him do 1d6 more with every hit and heal 5 as each round ends. But he is slow and cannot cast Silver Beam or Sunbeam.",
      },
    },
    desc: "Firbolg druid, a mercenary: a gentle giant in robes with a great cloud of green hair, here for his share and to tidy up. He makes his friends hit harder: Living Weapon on what they fight with, a silver beam that spoils a Vir's saves and marks it for the next blow, roots that hold one fast for the others. Lifebloom waits on a friend and bursts into healing when they are badly hurt; Regrowth mends now and for rounds after. Once a delve he burns a whole lane clear with Sunbeam. As a Tree of Life he heals harder still and shelters whoever stands near him, and gives up his attacks. And he recycles: once a delve he stretches the party's reagents into more tonics.",
  },
  {
    templ: "sutha", name: "Sutha", side: "hero", hp: 170, def: 16, speed: 8, save: 10, atk: 13, cost: 0, actions: 2,
    abilities: ["sharktooth", "heedless", "whirlingTeeth", "hurl", "haulOut", "longLeap", "rage", "bloodInWater", "absolutelyNot", "dashAll"],
    tags: ["hero", "halforc", "sentinel", "relentless", "unstoppable", "stuckin"], ai: "hero",
    color: "#d0553f",
    talents: { gate: "Sutha squats, gets both hands under the slab and stands up. The gate goes up with her, and she holds it there until the last of them is through." },
    desc: "Half-orc berserker, a mercenary: big, built like a powerlifter and far faster than she looks (speed 8, and a leap of 5 tiles). Her sword is edged with shark's teeth and tears deepest where armour is thinnest. Two attacks a turn. Once a room she rages: half damage from nearly everything, harder blows and a third attack. While she rages nothing holds, slows or frightens her, and a kill sends her on to the next one. She picks up anything short of a boss and throws it: at something else, into a wall, down a pit or out into the sand. She can fight heedless (better to hit, easier to be hit), cut everything beside her at once, haul a burrower up out of the ground, mark a wounded enemy for the sword, and bellow the fear out of her friends and into the hive. Sentinel: once a round, an enemy beside her that attacks anyone but her gets a free cut from the sword, and if it lands it goes nowhere for the rest of its turn. Relentless: once a delve (on a map with boons, once between camps), the blow that should have dropped her leaves her standing at 1 HP.",
  },
  {
    templ: "echo", name: "Echo", side: "hero", hp: 5, def: 16, speed: 0, save: 5, atk: 0, cost: 0,
    abilities: [], tags: ["echo"], ai: "none", desc: "A phantom copy of Knife Handle. It has 5 health, and nothing heals it or gives any back: when it shatters he conjures another.", isObject: true,
  },
  // What Muddle calls (2026-12-29). They fight on the party's side, act by themselves (spiritAct in engine.ts), and
  // nobody plays them: the "spirit" tag keeps them out of everything that asks for a hero. `owner` is who called them.
  {
    templ: "spiritpack", name: "Spirit Pack", side: "hero", hp: 45, def: 14, speed: 8, save: 6, atk: 0, cost: 0,
    abilities: ["packBite"], tags: ["spirit"], ai: "spirit", color: "#7fe8d0", threat: 2,
    desc: "A pack of spirit animals, Muddle's friends from the woods: one creature with one pool of health. It runs and bites by itself, once a round: its target and up to 2 more enemies beside it, 4d10 slashing each (DC 18: half, and slowed). It can be told to guard a hero, and Thorn Whip sets it on a target. The hive can kill it; a heal aimed at it works.",
  },
  {
    templ: "earthspirit", name: "Earth Spirit", side: "hero", hp: 90, def: 15, speed: 4, save: 8, atk: 0, cost: 0,
    abilities: ["stoneFist"], tags: ["spirit", "heavy"], ai: "spirit", color: "#e0b070", threat: 0,
    desc: "A spirit of the rock that Muddle called up. It walks for 3 rounds and strikes by itself, once a round, at the nearest enemy: 5d8 bludgeoning (DC 18: half, and slowed), and restrained until the round ends on a failed save. Heavy. The hive can kill it.",
  },
  // Vir roster
  {
    templ: "maggotling", cr: 0.5, name: "Maggotling", side: "enemy", hp: 22, def: 12, speed: 6, save: 2, atk: 6, cost: 1,
    abilities: ["bite", "useTunnel"], tags: ["vir"], ai: "melee", desc: "Person-sized maggot. Fast, hungry, and mostly mouth.",
  },
  {
    templ: "soldier", cr: 4, name: "Unfurled Soldier", side: "enemy", hp: 70, def: 16, speed: 5, save: 5, atk: 9, cost: 3,
    abilities: ["blade2", "useTunnel"], tags: ["vir"], ai: "melee", desc: "The maggot's head has split open and a not-quite-human torso rises, gripping a soapy green blade.",
  },
  {
    templ: "spitter", cr: 3, name: "Acid Spitter", side: "enemy", hp: 48, def: 14, speed: 5, save: 4, atk: 9, cost: 3,
    abilities: ["acidSpit", "useTunnel"], tags: ["vir"], ai: "ranged", desc: "Lobs globs of corrosive bile that pool on the ground.",
  },
  {
    templ: "burrower", cr: 3, name: "Tunneler Worm", side: "enemy", hp: 52, def: 15, speed: 8, save: 4, atk: 9, cost: 3,
    abilities: ["erupt", "burrow"], tags: ["vir", "burrower"], ai: "burrower", desc: "Swims beneath the sand, then erupts under a victim's feet.",
  },
  {
    templ: "archer", cr: 3, name: "Hollow Archer", side: "enemy", hp: 45, def: 15, speed: 5, save: 3, atk: 9, cost: 3,
    abilities: ["archer"], tags: ["vir", "undead"], resist: { poison: 0, necrotic: 0.5 }, ai: "ranged",
    desc: "A skeleton packed with wriggling maggots, firing bone splinters.",
  },
  {
    templ: "priest", cr: 5, name: "Infested Priest", side: "enemy", hp: 62, def: 14, speed: 5, save: 7, atk: 9, cost: 5,
    abilities: ["rotBlessing", "maggotBolt", "brood"], tags: ["vir", "undead", "caster"], resist: { necrotic: 0.5, poison: 0 }, ai: "support",
    desc: "A desiccated cleric whose chest cavity writhes. Mends the Vir and calls the brood.",
  },
  {
    templ: "mage", cr: 6, name: "Maggot-Mage", side: "enemy", hp: 56, def: 13, speed: 5, save: 8, atk: 10, cost: 5,
    abilities: ["rotBurst", "larvalBolt"], tags: ["vir", "undead", "caster"], resist: { necrotic: 0.5, poison: 0 }, ai: "caster",
    desc: "A wizard-corpse robed in larvae, hurling blooms of rot.",
  },
  {
    templ: "brute", cr: 8, name: "Infested Brute", side: "enemy", hp: 165, def: 16, speed: 6, save: 6, atk: 10, cost: 6,
    abilities: ["maul", "useTunnel"], tags: ["vir", "beast", "brute"], ai: "melee",
    desc: "A great desert beast hollowed out by the hive. When it bleeds, tunnelers pour out.",
  },
  {
    templ: "champion", cr: 9, name: "Unfurled Champion", side: "enemy", hp: 145, def: 19, speed: 6, save: 8, atk: 12, cost: 8,
    abilities: ["cleave3", "useTunnel"], tags: ["vir", "elite"], ai: "melee", desc: "A veteran of the hive, blade eating at armor.",
  },
  {
    templ: "imp", cr: 3, name: "Summoned Imp", side: "enemy", hp: 45, def: 17, speed: 8, save: 5, atk: 9, cost: 4,
    abilities: ["imp"], tags: ["demon", "flying"], resist: { fire: 0, poison: 0.5 }, ai: "melee",
    desc: "A real demon, dragged in by someone who should know better. Fahar's rifle loves these.",
  },
  {
    templ: "eggsac", name: "Egg Sac", side: "enemy", hp: 32, def: 8, speed: 0, save: 0, atk: 0, cost: 2,
    abilities: [], tags: ["vir", "sac"], ai: "sac", isObject: true,
    desc: "A pulsing sac. When it ruptures, maggotlings pour out.",
  },
  // The device at the Heart: three conduits that pour stolen time into the hive. They are objects: they never act, the
  // DM cannot buy them, and the fight does not wait for them (a room with only objects left is cleared).
  {
    templ: "conduitHaste", name: "Quickening Conduit", side: "enemy", hp: 55, def: 10, speed: 0, save: 0, atk: 0, cost: 0,
    abilities: [], tags: ["device"], ai: "sac", isObject: true,
    desc: "Part of the device at the Heart. On every time surge the lesser Vir act as if hasted: one more attack and 4 more movement. Smash it and that stops.",
  },
  {
    templ: "conduitBrood", name: "Hatching Conduit", side: "enemy", hp: 55, def: 10, speed: 0, save: 0, atk: 0, cost: 0,
    abilities: [], tags: ["device"], ai: "sac", isObject: true,
    desc: "Part of the device at the Heart. On every time surge all egg sacs hatch at once, two maggotlings crawl out of time beside it, and the hive gains 4 budget. Smash it and that stops.",
  },
  {
    templ: "conduitMend", name: "Mending Conduit", side: "enemy", hp: 55, def: 10, speed: 0, save: 0, atk: 0, cost: 0,
    abilities: [], tags: ["device"], ai: "sac", isObject: true,
    desc: "Part of the device at the Heart. On every time surge wounds run backwards: the Matriarch heals 40 and every other Vir 10. Smash it and that stops.",
  },
  // The Dune Sea: sand pirates. Not Vir: the hive's adaptations do nothing for them, they leave no reagents, and they
  // are only ever met on the surface (SITES below), never in a hive room.
  {
    templ: "pirate", cr: 3, name: "Sand Pirate", side: "enemy", hp: 60, def: 15, speed: 6, save: 4, atk: 9, cost: 3,
    abilities: ["cutlass"], tags: ["pirate"], ai: "melee", desc: "A deckhand off a sailing sandship, first across the plank with a cutlass in each fist.",
  },
  {
    templ: "musketeer", cr: 3, name: "Pirate Musketeer", side: "enemy", hp: 45, def: 14, speed: 5, save: 3, atk: 9, cost: 3,
    abilities: ["musket"], tags: ["pirate"], ai: "ranged", desc: "Stays on his own deck and shoots across the gap.",
  },
  {
    templ: "harpooner", cr: 4, name: "Pirate Harpooner", side: "enemy", hp: 55, def: 15, speed: 5, save: 4, atk: 9, cost: 4,
    abilities: ["harpoon"], tags: ["pirate"], ai: "ranged",
    desc: "A barbed harpoon on a line. A hit drags its target 2 tiles toward him, and if the open sand lies between, into it.",
  },
  {
    templ: "grenadier", cr: 4, name: "Pirate Grenadier", side: "enemy", hp: 40, def: 14, speed: 5, save: 4, atk: 9, cost: 4,
    abilities: ["thrownKnife", "powderBomb"], tags: ["pirate", "caster"], ai: "caster",
    desc: "Two powder bombs in the sash and a taste for crowds. Knives when the bombs are gone.",
  },
  {
    templ: "captain", cr: 8, name: "Pirate Captain", side: "enemy", hp: 140, def: 18, speed: 6, save: 8, atk: 11, cost: 8,
    abilities: ["sabre", "captainPistol", "rally"], tags: ["pirate", "elite", "heavy"], ai: "captain", actions: 2,
    desc: "Two attacks a turn: a sabre cut for whoever is beside her, a pistol from her brace for whoever keeps away, or one of each. And a voice that carries: her crew fights better near her. Too heavy on her feet to be thrown far.",
  },
  // The Dune Sea: the fire hydra. It is the boss of its own place (SITES.hydra) and of nowhere else: it is not in
  // BOSSES, so the hive never deals it into a boss room. Its heads are its health: see HYDRA below.
  {
    templ: "hydra", cr: 14, name: "Fire Hydra", side: "enemy", hp: 450, def: 18, speed: 7, save: 11, atk: 12, cost: 0,
    abilities: ["hydraBite", "fireBreath", "sandDive"], tags: ["boss", "beast", "sandswim", "heads"], heads: 5, regrow: 25, resist: { fire: 0.5 },
    ai: "hydra", actions: 5, manual: true,
    desc: "Five heads on one body, and it swims in the open sand as if it were water. Every 90 health is a head, and it bites once a turn for each head it still has. When its turn begins it grows back 25 health, a head with it whenever that crosses a line: unless it took cold damage since its last turn, which freezes the stumps. Fire only half hurts it. It can haul itself onto a deck, and going over the rail does it no harm.",
  },
  {
    templ: "hatchling", cr: 2, name: "Hydra Hatchling", side: "enemy", hp: 38, def: 14, speed: 7, save: 3, atk: 8, cost: 2,
    abilities: ["hatchlingBite"], tags: ["beast", "sandswim"], resist: { fire: 0.5 }, ai: "melee",
    desc: "One head, the length of a horse, and already at home in the sand. It comes up beside the hull and over the rail.",
  },
  // The Dune Sea: things of the planes of earth and fire, met on an outcropping (SITES.outcrop) and nowhere else.
  // Earth: at home in rock and sand, so the open sand does not take them (`sandswim`). Fire: immune to fire, hurt
  // half as much again by cold, and smothered by the open sand like anything else.
  {
    templ: "dustmephit", cr: 1, name: "Dust Mephit", side: "enemy", hp: 26, def: 13, speed: 7, save: 2, atk: 7, cost: 2,
    abilities: ["mephitClaws"], tags: ["earthborn", "flying"], resist: { poison: 0 }, ai: "melee",
    deathBurst: { radius: 1, dc: 13, blind: true, what: "bursts into a cloud of grit" },
    desc: "A winged imp of grit and bad temper. Flies, so the open sand is nothing to it. When it dies it bursts into dust: every hero beside it is blinded through their next turn (4 worse to hit) unless they save, DC 13.",
  },
  {
    templ: "xorn", cr: 5, name: "Xorn", side: "enemy", hp: 85, def: 18, speed: 5, save: 5, atk: 10, cost: 5,
    abilities: ["xornClaws", "burrow"], tags: ["earthborn", "burrower", "gemgut"], resist: { poison: 0 }, ai: "burrower",
    desc: "Three arms, three eyes, and a mouth on top that eats gemstones. It sinks into the rock and comes up under someone, with three blows. One that the DM placed leaves a gem where it dies. Under the ground it keeps to the rock; on its feet the open sand takes it like anything else.",
  },
  {
    templ: "earthel", cr: 7, name: "Earth Elemental", side: "enemy", hp: 150, def: 17, speed: 5, save: 6, atk: 10, cost: 6,
    abilities: ["stoneSlam", "tremor"], tags: ["earthborn", "heavy", "sandswim"], resist: { poison: 0 }, ai: "bruiser",
    desc: "The outcropping, standing up. Two slams a turn, and once a fight a Tremor that puts everyone near it on the ground. Too heavy to be thrown far, and the open sand does not take it: it wades.",
  },
  {
    templ: "magmin", cr: 1, name: "Magmin", side: "enemy", hp: 24, def: 14, speed: 6, save: 2, atk: 7, cost: 2,
    abilities: ["magminTouch"], tags: ["fireborn"], resist: { fire: 0, cold: 1.5 }, ai: "melee",
    deathBurst: { radius: 1, dc: 13, dmg: "2d6", type: "fire", what: "goes up like a dropped lamp" },
    desc: "A squat thing of cooling slag with fire in the cracks. Its touch sets a hero alight (burning for two rounds). When it dies it bursts: 2d6 fire to every hero beside it, DC 13 for half.",
  },
  {
    templ: "fireel", cr: 7, name: "Fire Elemental", side: "enemy", hp: 110, def: 15, speed: 8, save: 6, atk: 10, cost: 6,
    abilities: ["flameTouch"], tags: ["fireborn", "scalding"], resist: { fire: 0, cold: 1.5 }, ai: "melee",
    desc: "A walking fire, and fast. Two touches a turn, each of which sets a hero alight. Whoever strikes it hand to hand is burned for 1d6 each blow. Fire does nothing to it; cold hurts it half as much again; the open sand smothers it.",
  },
  {
    templ: "salamander", cr: 6, name: "Salamander", side: "enemy", hp: 95, def: 16, speed: 6, save: 6, atk: 10, cost: 5,
    abilities: ["hotSpear", "tailCoil"], tags: ["fireborn"], resist: { fire: 0, cold: 1.5 }, ai: "bruiser",
    desc: "A serpent of the fire plane with a man's arms and a spear kept red hot (reach 2). Twice a fight its tail coils round a hero and holds them fast.",
  },
  // The three dungeons of the Dune Sea (2026-12-01). None of these is in BOSSES or SPAWNABLE: each is met in one
  // room of one dungeon, placed by the place itself (SITES below), and nowhere in the hive.
  {
    templ: "commodore", cr: 14, name: "The Commodore", side: "enemy", hp: 320, def: 19, speed: 6, save: 10, atk: 13, cost: 0,
    abilities: ["boardingSabre", "priceOnHead"], tags: ["pirate", "boss", "heavy"], ai: "commodore", actions: 2, manual: true,
    desc: "The sand pirates' own commodore, on the deck of her flagship. Two sabre cuts a turn. Twice a fight she puts a price on one hero's head, and every pirate goes for them. Her two gun crews lay their guns on the Felis Margarita's deck: kill the crews and the guns fall silent.",
  },
  {
    templ: "gunCrew", cr: 3, name: "Gun Crew", side: "enemy", hp: 50, def: 14, speed: 0, save: 3, atk: 0, cost: 0,
    abilities: ["broadside"], tags: ["pirate", "gunner"], ai: "gunner",
    desc: "A gun on the flagship's rail and the hands that serve it. It does not leave its gun. Each turn it lays the gun on a line across the deck and fires along it at once: 6d10 (DC 16 for half), pirates too. Kill it and its gun is silent.",
  },
  {
    templ: "yearling", cr: 6, name: "Hydra Yearling", side: "enemy", hp: 150, def: 16, speed: 7, save: 5, atk: 10, cost: 0,
    abilities: ["yearlingBite"], tags: ["beast", "sandswim", "heads"], heads: 2, regrow: 15, resist: { fire: 0.5 }, ai: "hydra",
    desc: "A hydra half grown: two heads, each 75 of its health, and a bite for each it still has. When its turn begins it grows back 15 health, and a head with it, unless it took cold damage since its last turn. Fire only half hurts it.",
  },
  {
    templ: "efreet", cr: 16, name: "The Efreet", side: "enemy", hp: 420, def: 19, speed: 6, save: 11, atk: 14, cost: 0,
    abilities: ["efreetScimitar", "hurlFlame", "fireWave", "pillarOfFire"], tags: ["fireborn", "boss", "flying", "heatbringer"], resist: { fire: 0, cold: 1.5 },
    ai: "boss", actions: 2, manual: true,
    desc: "A genie of the plane of fire, bound in the heart of the rock. He flies. Two scimitar cuts a turn, each with fire on it, or flame hurled from afar that sets its mark alight. Twice a fight a Wave of Fire: a wall of flame three tiles wide that rolls 8 tiles out from him and carries whoever fails the save along with it. Three times a fight a pillar of fire. Fire does nothing to him and cold hurts him half as much again. While he lives the rock heats: when his turn begins, three tiles beside a fissure or the magma turn to magma (3d10 fire to whoever steps in or stands there as a round ends; things of fire walk it freely). A frost flask cools what it covers, and all of it cools when he dies.",
  },
  // Entheranax and his servants (the DM's design of 2026-12-01). None of them is in BOSSES or SPAWNABLE: they are met
  // in his lair only (SITES below). Entheranax is also the party's to call into one fight, if they paid him (chart.ts).
  {
    templ: "entheranax", cr: 16, name: "Entheranax", side: "enemy", hp: 420, def: 19, speed: 8, save: 12, atk: 14, cost: 0,
    abilities: ["dragonRend", "lightningBreath", "wingBuffet", "sandflight"], tags: ["dragon", "boss", "flying", "sandswim", "heavy", "greedy"], resist: { lightning: 0 },
    ai: "dragon", actions: 2, manual: true, color: "#5aa8ff",
    desc: "A blue dragon, greedy and clever, and old enough to bargain. He flies, and the Dune Sea's sand is air to him: from open sand he can go under it and move through it unseen but for the moving sand, and come up biting. Two bites a turn, reach 2; twice a fight a line of lightning 12 tiles long that fuses open sand into glass, which he cannot pass under; twice a fight a buffet of his wings that throws everyone near him 3 tiles away. Lightning does nothing to him. In his hoard, whoever of the party picks up his gold is a thief: he and his faithful are 3 better to hit them.",
  },
  {
    templ: "blueWyrmling", cr: 3, name: "Blue Wyrmling", side: "enemy", hp: 65, def: 17, speed: 7, save: 4, atk: 7, cost: 4,
    abilities: ["wyrmlingBite", "wyrmlingBreath", "sandflight"], tags: ["dragon", "flying", "sandswim"], resist: { lightning: 0 }, ai: "breather",
    desc: "A blue dragon the size of a pony. It flies, and goes through the open sand the way its parent does: under it, unseen but for the moving sand, and up again to bite. Once a fight a 6-tile line of lightning that fuses open sand into glass. Lightning does nothing to it.",
  },
  {
    templ: "scaleKobold", cr: 1, name: "Kobold of the Scale", side: "enemy", hp: 22, def: 13, speed: 6, save: 2, atk: 6, cost: 1,
    abilities: ["koboldSpear", "koboldSnare"], tags: ["scale", "kobold", "packtactics"], ai: "kobold",
    desc: "A small, scaled fanatic of the Brotherhood of the Scale, who will die for the dragon and would rather you did. 2 better to hit a hero who has another of the hive's side beside them. Once a fight it lays a barbed snare beside itself (hidden, but everyone sees it kneel).",
  },
  {
    templ: "scaleFanatic", cr: 5, name: "Dragonborn Fanatic", side: "enemy", hp: 80, def: 16, speed: 6, save: 5, atk: 9, cost: 5,
    abilities: ["fanaticGlaive", "fanaticBreath"], tags: ["scale", "dragonborn", "fanatic"], resist: { lightning: 0.5 }, ai: "breather", actions: 2,
    desc: "A blue dragonborn of the Brotherhood of the Scale. Two glaive cuts a turn (reach 2); once a fight a 6-tile line of lightning. The first time it falls it does not: it stands on at 1 health until the end of its next turn, and then it dies.",
  },
  {
    templ: "arcSentinel", cr: 9, name: "Arcanomechanic Sentinel", side: "enemy", hp: 190, def: 19, speed: 4, save: 8, atk: 11, cost: 0,
    abilities: ["sentinelBlade"], tags: ["construct", "heavy", "sentinel", "lightningfed"], resist: { poison: 0, psychic: 0 }, ai: "melee", actions: 2,
    desc: "One of the handful of iron giants that guard Entheranax's lair: arcanomechanic work, with senses keener than any guard's. Nobody of the party can hide within 10 tiles of it. Two swings of a greatblade a turn (reach 2), each going on through anyone beside its target. Lightning does not hurt it: it heals it. Too heavy to be thrown far.",
  },
  // Bosses
  {
    templ: "pitfiend", cr: 15, name: "Maw of Sanspire", side: "enemy", hp: 430, def: 21, speed: 7, save: 12, atk: 15, cost: 0,
    abilities: ["fiendClaws", "fiendHurl", "wail", "burstOpen", "hellfire"], tags: ["vir", "demon", "boss"], resist: { fire: 0, poison: 0.5 },
    ai: "boss", actions: 2, manual: true,
    desc: "A fiend the hive has swallowed and rebuilt. Maggots seethe in every wound. Three times a fight its backhand throws a hero 4 tiles.",
  },
  {
    templ: "matriarch", cr: 16, name: "Hive Matriarch", side: "enemy", hp: 400, def: 20, speed: 6, save: 12, atk: 15, cost: 0,
    abilities: ["acidLash", "tailSweep", "eggBarrage", "burstOpen", "wail"], tags: ["vir", "boss"], resist: { acid: 0, poison: 0.5 },
    ai: "boss", actions: 2, manual: true,
    desc: "The oldest of the Vir in this hive, bloated with brood and unfurled to its full height. Twice a fight her tail sweeps everyone near her 3 tiles away.",
  },
  // The Vir Auditor (the DM's asks of 2026-12-22 and 2026-12-26): a floating head whose ten tentacles each end in a
  // smaller head. It keeps its distance and fires three different rays a turn, one from each of three lesser heads;
  // its own stare rots the party's limited powers. See auditorRay in the engine. It is never dealt into a boss room:
  // the party calls it up at the table and the DM stands it in the room (SUMMONED below).
  {
    templ: "auditor", cr: 15, name: "Vir Auditor", side: "enemy", hp: 400, def: 19, speed: 5, save: 12, atk: 14, cost: 0,
    abilities: ["rayWhisper", "rayCocoon", "rayDread", "rayMire", "rayWither", "rayFling", "rayTorpor", "rayChitin", "rayDissolve", "rayHatch", "rotGaze", "auditorBite"],
    tags: ["vir", "aberration", "boss", "flying", "charmer"], resist: { poison: 0.5, psychic: 0.5 },
    ai: "auditor", actions: 3, manual: true, color: "#9be04a",
    desc: "The hive's own assessor, bred to weigh the Vir against whatever is killing them and decide what they become next: a great drifting head, and from it ten long tentacles, each ending in a smaller head that watches, judges and reports. It comes when it is called. It floats over pits and acid and keeps its distance. Three rays a turn, each lesser head once (range 12, DC 17): the hive's whisper, a cocoon of silk, dread, mire, withering, a throw, torpor, a crust of chitin, dissolving and hatching. Once a turn, as a bonus action, the great head's stare rots a band of the room: heroes in it cannot use anything with limited uses through their next turn.",
  },
  // The lich is in two pieces. He is the one who fights; the phylactery is the one that has to die. It drops beside
  // the tile he is placed on. At 0 HP he collapses and reforms next to it two rounds later with half his health; break
  // the phylactery and he is gone for good, standing or not. While he stands it takes half damage.
  {
    templ: "lich", cr: 15, name: "Infested Lich", side: "enemy", hp: 260, def: 19, speed: 6, save: 12, atk: 15, cost: 0,
    abilities: ["graveBolt", "rotBloom", "lifeDrain", "graspingDead", "hollowScream", "raiseHollow", "phylacteryCall"],
    tags: ["vir", "undead", "boss", "caster"], resist: { necrotic: 0, poison: 0, cold: 0.5 },
    ai: "lich", actions: 2, manual: true,
    desc: "A wizard who would not die, and then the hive found him. His phylactery drops beside the tile you place him on, and it is what has to be destroyed: at 0 HP he collapses and reforms beside it two rounds later with half his health, with whatever spells he had left. Break the phylactery and he is gone for good. While he stands, it takes half damage.",
  },
  {
    templ: "phylactery", name: "Phylactery", side: "enemy", hp: 180, def: 15, speed: 0, save: 6, atk: 0, cost: 0,
    abilities: [], tags: ["phylactery"], resist: { necrotic: 0.5, poison: 0, psychic: 0 }, ai: "sac", isObject: true,
    desc: "The lich's soul in a jar of grubs. Break it and he dies for good, standing or not. While he stands it takes half damage; while he lies collapsed it takes all of it. It is not hidden: the party sees it as soon as it is in their sight.",
  },
  // The Warden announces what it is going to do. See shared/program.ts and "the Clockwork Warden" in the engine.
  {
    templ: "warden", cr: 15, name: "Clockwork Warden", side: "enemy", hp: 520, def: 21, speed: 3, save: 12, atk: 15, cost: 0,
    abilities: ["progBeam", "progSlam", "progClamp", "progAssemble", "progMarch", "progRepair", "progClear", "glitchSpray", "glitchBurst"],
    tags: ["vir", "construct", "boss", "program"], resist: { poison: 0, psychic: 0.5 },
    ai: "warden", actions: 2, manual: true,
    desc: "A machine of Mechanus, sent through the portal to shut it, with the hive now packed into its casing. It still runs its orders and announces every one. Each turn: it runs the two instructions queued last round, takes a short step (3), then you queue the next two, which everyone sees painted on the floor. Whatever you leave empty it fills in itself. Below two thirds of its health the second instruction is unreadable to the players; below a third it also gets one unannounced Vir action a turn.",
  },
  {
    templ: "drone", cr: 2, name: "Gear-Grub Drone", side: "enemy", hp: 42, def: 16, speed: 5, save: 4, atk: 9, cost: 0,
    abilities: ["droneSaw"], tags: ["vir", "construct"], resist: { poison: 0.5 }, ai: "melee",
    desc: "A small machine the Warden bolts together, with a grub at the controls.",
  },
];

export const TEMPLATES: Record<string, UnitTemplate> = Object.fromEntries(T.map((t) => [t.templ, t]));

// ---------------------------------------------------------------- who can be played
/** The main characters: the four the story is about. */
export const MAIN_HEROES = ["knife", "fahar", "zaxon", "zidrani"];
/** Mercenaries: hired for a share of the gold. In play they are party members like any other; the difference is lore. */
export const MERCENARIES: string[] = ["muddle", "borc", "sutha"];

/** Too heavy to be shoved or thrown far: 2 tiles at most (Knife Handle's Titan Shove, Sutha's Hurl). */
export const isHeavy = (tags: string[]) => tags.includes("brute") || tags.includes("boss") || tags.includes("heavy");
/**
 * May something with these tags stand on this kind of tile? Never on rock; on a tall wall only a climber; over a pit
 * only what flies; on open sand only what flies or swims in it. (The rules and the page's previews both ask.)
 */
export function canStandOn(tags: string[], terrain: string | undefined): boolean {
  if (!terrain || terrain === "wall") return false;
  if (terrain === "climb") return tags.includes("climber");
  if (terrain === "pit") return tags.includes("flying");
  if (terrain === "dune") return tags.includes("flying") || tags.includes("sandswim");
  return true;
}
/** Muddle's spirits: on the party's side, but nobody's to play. They go by themselves. */
export const isSpiritTempl = (templ: string) => !!TEMPLATES[templ]?.tags.includes("spirit");
/**
 * The tags a unit would carry in another of its shapes: that shape's own, and whatever it has now that is not its
 * present shape's (what a relic lends, which stays through every change). The rules and the page's aiming both ask.
 */
export function tagsInShape(u: { templ: string; form?: string; mounted?: boolean; tags: string[] }, form: string | undefined, mounted: boolean): string[] {
  const now = kitOf(u).tags;
  return [...kitOf({ templ: u.templ, form, mounted }).tags, ...u.tags.filter((t) => !now.includes(t))];
}
/** Everyone who can be played. A party is at most PARTY_MAX of these. */
export const ROSTER = [...MAIN_HEROES, ...MERCENARIES];
/** Rooms are balanced for four. Fewer is allowed (and harder); more is not. */
export const PARTY_MAX = 4;
export const heroColor = (id: string) => TEMPLATES[id]?.color ?? "#e8dcc0";

/** What a unit can do in the shape it is in right now: its ability bar, attacks a turn, speed and defense. */
export function kitOf(u: { templ: string; form?: string; mounted?: boolean; granted?: string[] }) {
  const t = TEMPLATES[u.templ];
  const own = u.form ? t?.forms?.[u.form] : undefined;
  // (carried by a mount, a shape may have another kit: Muddle the monkey on Bill)
  const f = (u.mounted && own?.ridden ? t?.forms?.[own.ridden] : undefined) ?? own;
  return {
    abilities: [...(f?.abilities ?? t?.abilities ?? []), ...(u.granted ?? [])], // (granted: what a relic adds, in every shape)
    actions: f?.actions ?? t?.actions ?? 1,
    speed: f?.speed ?? t?.speed ?? 0,
    def: f?.def ?? t?.def ?? 0,
    tags: [...(t?.tags ?? []), ...(f?.tags ?? [])],
    form: f,
  };
}
/** Every ability a template has in any of its shapes. */
export function allAbilities(templ: string): string[] {
  const t = TEMPLATES[templ];
  return [...new Set([...(t?.abilities ?? []), ...Object.values(t?.forms ?? {}).flatMap((f) => f.abilities)])];
}

// Things the DM can spawn, ordered for the palette.
export const SPAWNABLE = [
  "maggotling", "soldier", "spitter", "burrower", "archer", "priest", "mage",
  "brute", "champion", "imp", "eggsac",
];

export const BOSSES = ["pitfiend", "matriarch", "lich", "warden"];
/**
 * Bosses that are never dealt into a boss room and guard no node: the party calls one up at the table and the DM stands
 * it in whatever fight is on the board, in the hive or under the open sky, for free and on any free tile (it arrives
 * where it likes). The Vir Auditor is the first (the DM's ask of 2026-12-26).
 */
export const SUMMONED = ["auditor"];
/** What the DM may stand on a small outcropping for free, one a fight (his ask of 2026-12-22): the hive's bosses, and the two the surface has that fit on a rock. */
export const OUTCROP_BOSSES = [...BOSSES, "efreet", "hydra"];

/**
 * Places on the surface where a fight can happen. Each has its own room (built by generateSite in mapgen.ts) and its
 * own list of what the DM can bring: none of it is in SPAWNABLE or BOSSES, so none of it ever turns up in the hive,
 * and nothing of the hive turns up here. A new kind of surface creature is one more name in a roster.
 */
export interface SiteDef {
  room: string; // the room's name; no two places share one (the client picks the look from it)
  look: "deck" | "rock"; // which ground the client paints: ships' decks, or bare rock
  /** This many gemstones lie about when the fight is built (an outcropping is worth landing on). */
  gems?: number;
  /** This many piles of coin lie about when the fight is built (a pirates' stash, salvage on a wreck): TREASURE.stashCr. */
  stash?: number;
  rosterName: string;
  roster: string[]; // what the DM can buy here
  /** Stands in the room when it is built: free, never bought, one only. Not in the roster. */
  boss?: string;
  /** Also stand in the room when it is built, free, at the room's posts (the Commodore's two gun crews). */
  guards?: string[];
  /** While a creature tagged "heatbringer" lives, the rock turns to magma round its fissures (the efreet's Rising Heat). */
  heat?: boolean;
  intro: string; // the first line of the journal
  budget: number; // on top of an elite room's 18
  place: string; // the DM's hint in setup: where things may be put
  boarding: string; // where more can arrive once the fight is on (completes "More can only arrive at ...")
  /** What swims in the sand may come up on any tile of open sand, in plain sight. */
  surfacing?: boolean;
  banner: string; // across the screen when the DM's turn begins
  turn: string; // the name of the DM's turn
  moving: string; // what the players read while the DM moves
  won: string; lost: string; // the journal's last line
  titles: { won: string; fled: string; lost: string }; // the end screen
  notes: { won: string; fled: string; lost: string };
  button: string; blurb: string; // the lobby
  /**
   * The fight comes in waves instead of a trickle: the DM gets each wave's budget when it arrives and nothing per
   * round. The next wave arrives when the board is clear of the last, or by itself `waveEvery` rounds after the last
   * one came, whichever is first. The fight is won when the last wave is beaten. Each wave's roster is what the DM may
   * bring from then on (write them widening); `roster` above stays the union of them all.
   */
  waves?: { name: string; budget: number; roster: string[]; banner: string; arrive: string }[];
  waveEvery?: number;
  /** Once the fight is on, more arrive over the rail: any free tile of the place that touches open sand. */
  rail?: boolean;
  /** Not offered in the lobby: it is only ever met on the chart. */
  hidden?: boolean;
  /** Pools of open sand inside a rock (an outcropping has 2 or 3). */
  pools?: number;
  /** The stash is the dragon's own gold (a pile is TREASURE.pileCr), and whoever of the party picks some up while a
   *  creature tagged "greedy" lives is a thief: it and its faithful are 3 better to hit them. */
  greed?: boolean;
  /** While a creature tagged "dragon" and "boss" lives, two patches are charged each turn and lightning strikes them (CHARGE). */
  charged?: boolean;
  /** A boss's hoard when the room is won, at sea (a hive boss always has one): the boss's own hoard row, then `bonus`
   *  × `bonusX` gold and `gems` gemstones on top. */
  hoard?: { bonus: string; bonusX: number; gems: string };
}
/** What the DM may bring to a surface place right now (a place with waves widens its list wave by wave). */
export const siteRoster = (site: string, wave?: number): string[] => {
  const s = SITES[site];
  if (!s) return [];
  return s.waves ? s.waves[Math.max(0, Math.min(s.waves.length - 1, wave ?? 0))].roster : s.roster;
};
export const SITES: Record<string, SiteDef> = {
  deck: {
    room: "The Deck of the Felis Margarita",
    look: "deck",
    rosterName: "Sand pirates",
    roster: ["pirate", "musketeer", "harpooner", "grenadier", "captain"],
    intro: "Grapnels bite the rail. A sailing sandship has the Felis Margarita fast, and her crew are coming across.",
    budget: 8, // this is one fight on its own, with the party fresh
    place: "Place on any deck.",
    boarding: "a hatch on the pirates' deck",
    banner: "THE PIRATES COME ON", turn: "The Pirates' Turn", moving: "The pirates come on…",
    won: "The deck is yours. What is left of them cuts the grapnels and runs.",
    lost: "The party has fallen. The deck is lost.",
    titles: { won: "THE DECK IS YOURS", fled: "THE FELIS MARGARITA BREAKS AWAY", lost: "THE DECK IS LOST" },
    notes: {
      won: "The last of them is over the side or under it. The grapnels are cut, the paddlewheels bite, and the sailing ship falls astern.",
      fled: "She is a blockade runner: she runs. The party keeps what it took.",
      lost: "The party is beaten on its own deck. Half the coin from this fight is lost with it.",
    },
    button: "Pirates alongside!",
    blurb: "One fight on the deck of the Felis Margarita against sand pirates, with open sand all round. The party and the pirates work on safety lines: whoever goes over the rail is hauled back battered (a pirate officer unhurt, unless helpless). Anything else that goes over is gone.",
  },
  hydra: {
    room: "The Felis Margarita, Dead in the Sand",
    look: "deck",
    rosterName: "Out of the sand",
    roster: ["hatchling"],
    boss: "hydra",
    intro: "Something strikes the hull from below and the paddlewheels race on nothing. Off the bow the sand opens, and five heads come up out of it.",
    budget: -6, // the hydra is free and is most of the fight; the rest buys its young
    place: "Place on the deck, or in the open sand for what swims in it.",
    boarding: "a tile of open sand, where what swims in it comes up",
    surfacing: true,
    banner: "THE SAND MOVES", turn: "The Hydra's Turn", moving: "The sand moves…",
    won: "The last head goes down and does not come up. The sand closes over it.",
    lost: "The party has fallen. The hydra has the ship.",
    titles: { won: "THE HYDRA IS DEAD", fled: "THE FELIS MARGARITA OUTRUNS IT", lost: "THE SHIP IS LOST" },
    notes: {
      won: "The sand lies still. The paddlewheels catch, and the Felis Margarita gets under way again with scorch marks down both rails.",
      fled: "The wheels bite and she runs. Astern, the dunes heave once and settle. The party keeps what it took.",
      lost: "The party is beaten on its own deck. Half the coin from this fight is lost with it.",
    },
    button: "Something in the sand!",
    blurb: "One fight against a fire hydra, with the Felis Margarita lying alone in open sand. It swims in the sand and comes over the rail; it grows its heads back unless it is hit with cold.",
  },
  stranded: {
    // The DM's rule (2026-11-29): the Felis Margarita is experimental, and outrunning an enemy on a roll of 1 breaks
    // her boiler; while it is mended the party fights three waves of progressively harder attackers who take the
    // stranded ship for easy prey. The roll belongs to the chart; this is the fight.
    room: "The Felis Margarita, Stranded",
    look: "deck",
    rosterName: "Sand pirates",
    roster: ["pirate", "musketeer", "harpooner", "grenadier", "captain"],
    intro: "The boiler lets go with a bang that shakes the whole deck, and the paddlewheels stop. The Felis Margarita lies dead in the open sand while her crew tear the boiler down below. Sails are already turning toward her.",
    budget: 0, // (the waves carry the budget)
    place: "Place the first wave anywhere on her deck. Later waves come over the rail.",
    boarding: "the rail: any free deck tile that touches the open sand",
    rail: true,
    waveEvery: 4,
    waves: [
      { name: "Scavengers", budget: 20, roster: ["pirate", "musketeer"], banner: "SCAVENGERS", arrive: "" },
      {
        name: "A boarding crew", budget: 28, roster: ["pirate", "musketeer", "harpooner", "grenadier"], banner: "A SECOND SAIL",
        arrive: "A second sail closes on the stranded ship: a proper boarding crew this time, with harpoons and powder.",
      },
      {
        name: "The captain's own", budget: 38, roster: ["pirate", "musketeer", "harpooner", "grenadier", "captain"], banner: "THE CAPTAIN COMES",
        arrive: "The biggest ship yet heaves to alongside. Her captain has watched two crews soften the prize, and now she comes for it herself.",
      },
    ],
    banner: "OVER THE RAIL", turn: "The Pirates' Turn", moving: "They come over the rail…",
    won: "The last of them goes over the side. Below, the boiler holds its pressure, and the paddlewheels begin to turn.",
    lost: "The party has fallen. The ship is taken where she lies.",
    titles: { won: "UNDER WAY AGAIN", fled: "THEY DRAW OFF", lost: "THE SHIP IS TAKEN" },
    notes: {
      won: "Three crews came for a ship that could not run, and none of them has her. The boiler is patched, the wheels bite, and the Felis Margarita leaves the wreckage astern.",
      fled: "The sails stand off out of range to think again. The party keeps what it took, and the boiler is mended before they find their nerve.",
      lost: "The party is beaten on its own deck with the boiler still in pieces. Half the coin from this fight is lost with it.",
    },
    button: "The boiler's blown!",
    blurb: "The Felis Margarita lies stranded with her boiler under repair, and the party holds the deck against three waves of sand pirates, each harder than the last. A wave comes when the one before is beaten, or four rounds after it at the latest.",
  },
  brood: {
    // Met on a sea lane of the chart (a travel card): hydra young with no mother. This game's addition.
    room: "The Felis Margarita, Among the Young",
    look: "deck",
    hidden: true,
    rosterName: "Out of the sand",
    roster: ["hatchling"],
    intro: "The sand round the hull begins to boil. Small heads break the surface on every side: a brood of hydra young, and the Felis Margarita has sailed into the middle of it.",
    budget: 2,
    place: "Place on the deck, or in the open sand for what swims in it.",
    boarding: "a tile of open sand, where what swims in it comes up",
    surfacing: true,
    banner: "THE SAND MOVES", turn: "The Brood's Turn", moving: "The sand moves…",
    won: "The last of the brood slides back under. The sand lies still.",
    lost: "The party has fallen. The brood has the deck.",
    titles: { won: "THE BROOD IS BEATEN", fled: "THE FELIS MARGARITA PULLS CLEAR", lost: "THE DECK IS LOST" },
    notes: {
      won: "Whatever is left of them has gone deep. The paddlewheels bite and the Felis Margarita sails on.",
      fled: "The wheels bite and she pulls clear of the boiling sand. The party keeps what it took.",
      lost: "The party is beaten on its own deck. Half the coin from this fight is lost with it.",
    },
    button: "A brood in the sand",
    blurb: "One fight against hydra young, with the Felis Margarita alone in open sand.",
  },
  outcrop: {
    room: "A Nameless Outcropping",
    look: "rock",
    rosterName: "Out of the rock and the fire",
    roster: ["dustmephit", "xorn", "earthel", "magmin", "salamander", "fireel"],
    intro: "The Felis Margarita ties up to bare rock, and the party goes down the gangway. There are gems in the stone, plain to see. Then the ground shifts underfoot, and something in the cracks begins to glow.",
    budget: 12, // these come at the party on foot across open rock, one kind of attack each: they need the numbers
    gems: 3,
    place: "Place on the rock. The open sand takes whatever cannot fly or wade it.",
    boarding: "a fissure in the rock",
    banner: "THE ROCK WAKES", turn: "The Outcropping's Turn", moving: "The rock wakes…",
    won: "The last of them is rubble and cooling slag. The outcropping is quiet, and what lies in it is the party's.",
    lost: "The party has fallen. The outcropping keeps what it has.",
    titles: { won: "THE OUTCROPPING IS YOURS", fled: "BACK TO THE SHIP", lost: "LEFT ON THE ROCK" },
    notes: {
      won: "Nothing else gets up. The party prises what it can out of the stone and goes back up the gangway before the sand covers the place again.",
      fled: "Up the gangway, lines cast off, wheels turning. The party keeps what it took; the rest stays in the rock.",
      lost: "The party is beaten on bare rock. Half the coin from this fight is lost with it.",
    },
    button: "Go ashore",
    blurb: "One fight on a rocky outcropping in the Dune Sea, against things of earth and fire that come up out of it. Gems lie in the stone for whoever is left to pick them up, and pools of open sand lie in it too.",
  },
  // ---- the rooms of the three dungeons (2026-12-01). Only ever met inside a dungeon on the chart (DUNGEONS in chart.ts).
  anchorRock: {
    room: "The Anchorage",
    look: "rock",
    hidden: true,
    rosterName: "Sand pirates",
    roster: ["pirate", "musketeer", "harpooner", "grenadier", "captain"],
    stash: 2,
    intro: "The picket ship is beaten, and the Felis Margarita runs in to the rock where the pirates lie up. Their stash is ashore, and so are they.",
    budget: 0, // (a dungeon's rooms carry their own budgets: DUNGEONS in chart.ts)
    place: "Place on the rock.",
    boarding: "a cleft in the rock, where their boats are drawn up",
    banner: "THE ANCHORAGE WAKES", turn: "The Pirates' Turn", moving: "The pirates come on…",
    won: "The anchorage is quiet. What is left of them has run for the flagship.",
    lost: "The party has fallen on the pirates' rock.",
    titles: { won: "THE ANCHORAGE IS TAKEN", fled: "BACK TO THE SHIP", lost: "LEFT ON THE ROCK" },
    notes: {
      won: "The stash is the party's. Out past the rock the flagship is making sail.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten on the pirates' own rock. Half the coin from this fight is lost with it.",
    },
    button: "The Anchorage",
    blurb: "The second room of the Pirates' Anchorage: their rock, their stash, and the crew that lives on it.",
  },
  flagship: {
    room: "Alongside the Flagship",
    look: "deck",
    hidden: true,
    rosterName: "Sand pirates",
    roster: ["pirate", "musketeer", "harpooner", "grenadier", "captain"],
    boss: "commodore",
    guards: ["gunCrew", "gunCrew"],
    intro: "The flagship comes alongside with her guns run out, and the Commodore herself stands at her rail.",
    budget: 0,
    place: "Place on any deck.",
    boarding: "a hatch on the flagship's deck",
    banner: "THE COMMODORE COMES ON", turn: "The Commodore's Turn", moving: "The flagship's crew come on…",
    won: "The Commodore is down. Her crew cut the grapnels and the flagship drifts away empty-handed.",
    lost: "The party has fallen. The Commodore has the Felis Margarita.",
    titles: { won: "THE COMMODORE FALLS", fled: "THE FELIS MARGARITA BREAKS AWAY", lost: "THE SHIP IS TAKEN" },
    notes: {
      won: "The pirates of this stretch of sand have no commodore now, and something of hers is worth keeping.",
      fled: "She is a blockade runner: she runs. The party keeps what it took.",
      lost: "The party is beaten on its own deck. Half the coin from this fight is lost with it.",
    },
    button: "The Flagship",
    blurb: "The last room of the Pirates' Anchorage: the Commodore, her flagship, and two gun crews laying their guns on the deck.",
  },
  wrecks: {
    room: "Among the Wrecks",
    look: "deck",
    hidden: true,
    rosterName: "Out of the sand",
    roster: ["hatchling"],
    boss: "yearling",
    stash: 2,
    surfacing: true,
    intro: "A wrecked sandship lies across the Felis Margarita's bow, half under, her hold burst open. Something has been feeding here, and it is not grown yet.",
    budget: 0,
    place: "Place on the deck, or in the open sand for what swims in it.",
    boarding: "a tile of open sand, where what swims in it comes up",
    banner: "THE SAND MOVES", turn: "The Young's Turn", moving: "The sand moves…",
    won: "The yearling goes still in the sand. The wreck's hold is the party's to pick over.",
    lost: "The party has fallen among the wrecks.",
    titles: { won: "THE YEARLING IS DEAD", fled: "THE FELIS MARGARITA PULLS CLEAR", lost: "THE DECK IS LOST" },
    notes: {
      won: "Salvage from the wreck, and further in, the sand heaving where something much larger lies.",
      fled: "The wheels bite and she pulls clear. The party keeps what it took.",
      lost: "The party is beaten on its own deck. Half the coin from this fight is lost with it.",
    },
    button: "Among the Wrecks",
    blurb: "The second room of the Hydra's Ground: a wreck to pick over, hatchlings, and a hydra yearling that teaches what cold does to its kind.",
  },
  shore: {
    room: "The Burning Rock: the Shore",
    look: "rock",
    hidden: true,
    rosterName: "Out of the rock",
    roster: ["dustmephit", "xorn", "earthel"],
    intro: "The Felis Margarita ties up to rock that is warm underfoot. The stone shifts, and the things that live in it stand up.",
    budget: 0,
    place: "Place on the rock. The open sand takes whatever cannot fly or wade it.",
    boarding: "a fissure in the rock",
    banner: "THE ROCK WAKES", turn: "The Rock's Turn", moving: "The rock wakes…",
    won: "The last of them is rubble. Further in, the cracks glow red.",
    lost: "The party has fallen on the Burning Rock.",
    titles: { won: "THE SHORE IS TAKEN", fled: "BACK TO THE SHIP", lost: "LEFT ON THE ROCK" },
    notes: {
      won: "The shore is quiet. Further in, the rock is hotter.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten on bare rock. Half the coin from this fight is lost with it.",
    },
    button: "The Shore",
    blurb: "The first room of the Burning Rock: things of the plane of earth.",
  },
  fissures: {
    room: "The Burning Rock: the Fissures",
    look: "rock",
    hidden: true,
    rosterName: "Out of the fire",
    roster: ["magmin", "salamander", "fireel"],
    gems: 3,
    intro: "Further in the rock glows through its cracks, and there are gems in the stone. Things of fire come up out of the fissures.",
    budget: 0,
    place: "Place on the rock. The open sand smothers what cannot fly.",
    boarding: "a fissure in the rock",
    banner: "THE FIRE RISES", turn: "The Fire's Turn", moving: "The fire rises…",
    won: "The last of them gutters out. The gems are the party's, and the heat ahead is worse.",
    lost: "The party has fallen among the fissures.",
    titles: { won: "THE FISSURES ARE TAKEN", fled: "BACK TO THE SHIP", lost: "LEFT ON THE ROCK" },
    notes: {
      won: "The gems are prised out of the stone. At the heart of the rock something is waiting, and it is not cooling down.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten on bare rock. Half the coin from this fight is lost with it.",
    },
    button: "The Fissures",
    blurb: "The second room of the Burning Rock: things of the plane of fire, and gems in the stone.",
  },
  burningHeart: {
    room: "The Burning Rock: the Heart",
    look: "rock",
    hidden: true,
    rosterName: "Out of the fire",
    roster: ["magmin", "salamander", "fireel"],
    boss: "efreet",
    heat: true,
    intro: "At the heart of the rock the air shakes with heat. A genie of fire rises out of the deepest fissure, and the stone round it begins to run.",
    budget: 0,
    place: "Place on the rock.",
    boarding: "a fissure in the rock",
    banner: "THE ROCK RUNS", turn: "The Efreet's Turn", moving: "The heat rises…",
    won: "The efreet comes apart in a gust of sparks, and the magma dulls to black rock.",
    lost: "The party has fallen at the heart of the rock.",
    titles: { won: "THE EFREET IS BANISHED", fled: "BACK TO THE SHIP", lost: "LEFT ON THE ROCK" },
    notes: {
      won: "The rock is cooling. Where the efreet rose, something of his still burns.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten on burning rock. Half the coin from this fight is lost with it.",
    },
    button: "The Heart of the Rock",
    blurb: "The last room of the Burning Rock: the efreet, and the rock turning to magma round its fissures while he lives.",
  },
  // Entheranax's lair (the DM's design of 2026-12-01): three rooms on stable rock, met only when the party did not pay him.
  lairMouth: {
    room: "Entheranax's Lair: the Brotherhood's Camp",
    look: "rock",
    hidden: true,
    rosterName: "The Brotherhood of the Scale",
    roster: ["scaleKobold", "scaleFanatic", "blueWyrmling"],
    surfacing: true,
    intro: "Blue banners hang over the rock where the Felis Margarita ties up. The Brotherhood of the Scale keeps its camp at the mouth of the lair, and the faithful come out of their tents with spears.",
    budget: 0,
    place: "Place on the rock, or a wyrmling in the open sand.",
    boarding: "a fissure in the rock, or for a wyrmling any tile of open sand",
    banner: "THE FAITHFUL COME ON", turn: "The Brotherhood's Turn", moving: "The faithful come on…",
    won: "The camp is broken. Further in, something large is breathing.",
    lost: "The party has fallen among the faithful.",
    titles: { won: "THE CAMP IS BROKEN", fled: "BACK TO THE SHIP", lost: "TAKEN BY THE FAITHFUL" },
    notes: {
      won: "The Brotherhood's camp is broken. Further in the rock, iron is moving.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten on bare rock. Half the coin from this fight is lost with it.",
    },
    button: "The Brotherhood's Camp",
    blurb: "The first room of Entheranax's Lair: kobolds and dragonborn of the Brotherhood of the Scale, and wyrmlings in the sand.",
  },
  sentinelHall: {
    room: "Entheranax's Lair: the Gallery",
    look: "rock",
    hidden: true,
    rosterName: "The Brotherhood of the Scale",
    roster: ["scaleKobold", "scaleFanatic", "blueWyrmling"],
    guards: ["arcSentinel", "arcSentinel"],
    surfacing: true,
    intro: "Further in, two Arcanomechanic Sentinels stand among the rocks, each twice the height of a man, blades grounded. Their heads turn together toward the party.",
    budget: 0,
    place: "Place on the rock, or a wyrmling in the open sand.",
    boarding: "a fissure in the rock, or for a wyrmling any tile of open sand",
    banner: "THE SENTINELS WAKE", turn: "The Lair's Turn", moving: "Iron moves…",
    won: "The sentinels are scrap. Ahead the rock opens round a lake of sand, and the sand glitters.",
    lost: "The party has fallen before the sentinels.",
    titles: { won: "THE SENTINELS FALL", fled: "BACK TO THE SHIP", lost: "CUT DOWN IN THE LAIR" },
    notes: {
      won: "Two iron giants lie in pieces. Ahead, the hoard, and its owner.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten on bare rock. Half the coin from this fight is lost with it.",
    },
    button: "The Gallery",
    blurb: "The second room of Entheranax's Lair: two Arcanomechanic Sentinels, and more of the faithful.",
  },
  dragonHoard: {
    room: "Entheranax's Lair: the Hoard",
    look: "rock",
    hidden: true,
    rosterName: "The Brotherhood of the Scale",
    roster: ["scaleKobold", "scaleFanatic", "blueWyrmling"],
    boss: "entheranax",
    guards: ["arcSentinel"],
    surfacing: true,
    pools: 4,
    stash: 4,
    gems: 2,
    greed: true,
    charged: true,
    hoard: { bonus: "4d6", bonusX: 1000, gems: "1d4+2" },
    intro: "The rock opens round a lake of loose sand, and the sand is full of gold. Entheranax comes up out of it, blue and enormous, and the air goes sharp as before a storm. \"You could have paid,\" he says.",
    budget: 0,
    place: "Place on the rock, or a wyrmling in the open sand.",
    boarding: "a fissure in the rock, or for a wyrmling any tile of open sand",
    banner: "ENTHERANAX RISES", turn: "Entheranax's Turn", moving: "The air crackles…",
    won: "Entheranax falls across his own gold, and the crackle goes out of the air.",
    lost: "The party has fallen in the dragon's hoard.",
    titles: { won: "ENTHERANAX IS SLAIN", fled: "BACK TO THE SHIP", lost: "THE HOARD KEEPS ITS OWN" },
    notes: {
      won: "His hoard is the party's, and something of his that still holds the storm.",
      fled: "Up the gangway and away. The party keeps what it took.",
      lost: "The party is beaten in the dragon's lair. Half the coin from this fight is lost with it.",
    },
    button: "The Hoard",
    blurb: "The last room of Entheranax's Lair: the blue dragon himself, a sentinel, his gold lying about, and lightning striking where it is charged.",
  },
};

/**
 * Entheranax's numbers (the DM's design of 2026-12-01): what he asks to help against the hive, and how long he fights
 * for the party when they call him. CHARGE: in his hoard, while he lives, two patches crackle each turn (everyone sees
 * them) and lightning strikes them when his side's next turn begins.
 */
export const ENTHERANAX = { price: 100000, rounds: 4, callRange: 6 };
export const CHARGE = { patches: 2, radius: 1, dmg: "4d10", dc: 17 };
/** Everything that lives on the surface only: what the rosters hold, and the places' own bosses. */
export const SURFACE_UNITS: string[] = [...new Set(Object.values(SITES).flatMap((s) => [...s.roster, ...(s.boss ? [s.boss] : []), ...(s.guards ?? [])]))];
export const SITE_ROOM_NAMES: string[] = Object.values(SITES).map((s) => s.room);
/** The look of a place on the surface, from its room's name. */
export const siteOfRoom = (roomName: string): string | undefined => Object.keys(SITES).find((k) => SITES[k].room === roomName);

/**
 * The fire hydra's heads. Its health is cut into `heads` equal parts and it has one head (one bite a turn) for each
 * part it still has any of. When its turn begins it mends `regrow`, unless it took cold damage since its last turn.
 */
export const HYDRA = { heads: 5, regrow: 25 }; // (the fire hydra's; each creature with heads has its own: headCount, regrowOf)
/** How many heads a creature with heads has when whole (the hydra five, its yearling two). */
export const headCount = (templ: string) => TEMPLATES[templ]?.heads ?? HYDRA.heads;
/** What it grows back when its turn begins, unless cold reached it. */
export const regrowOf = (templ: string) => TEMPLATES[templ]?.regrow ?? HYDRA.regrow;
export function headsOf(u: { templ: string; hp: number; maxHp: number; tags: string[] }): number {
  if (!u.tags.includes("heads") || u.hp <= 0) return 0;
  const n = headCount(u.templ);
  return Math.max(1, Math.min(n, Math.ceil(u.hp / (u.maxHp / n))));
}

// ---------------------------------------------------------------- plant zones (a hero's spells on the ground)
/**
 * What a tile of each zone does. `cost` is the movement it takes to enter on foot (flyers and burrowed worms ignore
 * zones); `foesOnly` zones part for the party. How long a zone lasts and how big it is are on the ability that makes it.
 */
export const ZONES: Record<string, { name: string; cost: number; foesOnly: boolean; tip: string }> = {
  growth: {
    name: "Plant Growth", cost: 3, foesOnly: true,
    tip: "Plant Growth: the Vir pay 3 movement for every tile of it. It parts for the party. Flyers and burrowed worms ignore it.",
  },
};

// ---------------------------------------------------------------- DM budget
export const TRAP_COSTS: Record<TrapKind, { name: string; cost: number; desc: string }> = {
  barbs: { name: "Barbed Snare", cost: 2, desc: "Hidden. 3d10 piercing and restrained a round." },
  spores: { name: "Spore Pod", cost: 2, desc: "Hidden. Bursts into a poison cloud." },
  collapse: { name: "Tunnel Collapse", cost: 3, desc: "Hidden. 4d8 crushing in radius 1, leaves rubble." },
};
/** What the DM reads when hovering a trap in the palette: the whole rule, not the one-line summary. */
export const TRAP_TIPS: Record<TrapKind, string> = {
  barbs: "One tile. The hero who steps on it takes 3d10 piercing, stops there, and is restrained for a round (no movement, 2 easier to hit).",
  spores: "One tile. The hero who steps on it takes 2d6 poison and stops, and a 3×3 spore cloud hangs there for 3 rounds: 2d6 poison at the end of each round to anyone in it who is not Vir.",
  collapse: "One tile. The roof comes down on the hero who steps on it: 4d8 bludgeoning to everyone within 1 tile, and the tiles around turn to rubble.",
};
export const TRAP_RULES = "Traps are hidden from the players until someone steps on one. Only heroes set them off; the Vir walk over them. Fahar notices any within 2 tiles, stops short of it, and can disarm it; Scholar's Insight reveals those within 6 tiles; a flyer passes over. Not on a pit, and one to a tile.";

export const TERRAIN_COSTS: Record<"quicksand" | "acidpool" | "vapor" | "rubble", { name: string; cost: number; desc: string }> = {
  quicksand: { name: "Quicksand Patch", cost: 2, desc: "Turns one tile of open floor to quicksand. It costs 2 movement to enter, and whoever walks in stops there and is sunk: half movement on its next turn. It catches the Vir as well as heroes. Climbers (Zaxon, Muddle as a monkey) and flyers are not caught. Fahar can pack it firm." },
  acidpool: { name: "Acid Pool", cost: 2, desc: "Turns one tile of open floor to acid: 2d6 acid to anything that walks into it, and again to anything standing in it when the round ends. It burns the Vir as well as heroes. Flyers pass over it, Titan Shove can throw a foe in, and Fahar can neutralise it." },
  vapor: { name: "Noxious Vapor", cost: 2, desc: "A 3×3 cloud that hangs for 3 rounds: 1d6 poison at the end of each round to anyone in it who is not Vir. It does not block sight or movement. Fahar can clear a tile of it." },
  rubble: { name: "Rubble", cost: 1, desc: "One tile of rough ground: it costs 2 movement to cross (flyers 1). It does not block sight. Dynamite blows it flat." },
};

// ---------------------------------------------------------------- gold (D&D 2024 Dungeon Master's Guide, chapter 7)
/**
 * Gold follows the two treasure tables of the 2024 Dungeon Master's Guide, both read by challenge rating:
 *   "Random Individual Treasure": what one monster carries.   CR 0-4: 3d6 gp · 5-10: 2d8 x 10 gp · 11-16: 2d10 x 10 pp · 17+: 2d8 x 100 pp
 *   "Random Treasure Hoard":      a hoard.                    CR 0-4: 2d4 x 100 gp · 5-10: 8d10 x 100 gp · 11-16: 8d8 x 1,000 gp · 17+: 6d10 x 10,000 gp
 * Everything is kept in gold pieces (1 platinum = 10 gold). The book prints the CR 11-16 hoard as "8d8 x 10,000" with
 * an average of 36,000; the average only fits x 1,000, so that is what is used here.
 * Checked against online copies of the tables: the hoard rows and the first two individual rows. NOT checked: the two
 * platinum rows of the individual table (CR 11-16 and 17+), which are from memory. Only bosses use them. Compare with
 * the book (pages 120-121) and correct the numbers below if they differ.
 * The party is around level 13, so its own tier is CR 11-16. Each row: the highest CR it covers, dice, sides, multiplier.
 */
export const TREASURE = {
  carried: [{ cr: 4, n: 3, d: 6, x: 1 }, { cr: 10, n: 2, d: 8, x: 10 }, { cr: 16, n: 2, d: 10, x: 100 }, { cr: 99, n: 2, d: 8, x: 1000 }],
  hoard: [{ cr: 4, n: 2, d: 4, x: 100 }, { cr: 10, n: 8, d: 10, x: 100 }, { cr: 16, n: 8, d: 8, x: 1000 }, { cr: 99, n: 6, d: 10, x: 10000 }],
  pouchCr: 5, // a pouch on the floor (seeded, or placed by the DM): what a dead delver was carrying, the CR 5-10 individual row
  cacheCr: [10, 10, 4], // a cache on the hive map is a small hoard, by ring: (the Heart), the inner ring, the rim. Lore gifts of gold use the same row.
  stashCr: 4, // a pile of a pirates' stash, or salvage on a wreck (a sea dungeon's middle room): a small hoard, 2d4 × 100 gp
  pileCr: 10, // a pile of Entheranax's own gold lying in his hoard (SITES.dragonHoard): 8d10 × 100 gp
};
const treasureRow = (kind: "carried" | "hoard", cr: number) => TREASURE[kind].find((r) => cr <= r.cr) ?? TREASURE[kind][TREASURE[kind].length - 1];
/** Roll a row of a treasure table. `die(sides)` rolls one die, so the caller chooses the source of randomness. */
export function treasureGold(kind: "carried" | "hoard", cr: number, die: (sides: number) => number): number {
  const row = treasureRow(kind, cr);
  let sum = 0;
  for (let i = 0; i < row.n; i++) sum += die(row.d);
  return sum * row.x;
}
/** The row as the book writes it, for tooltips: "2d8 × 10 gp". */
export function treasureDice(kind: "carried" | "hoard", cr: number): string {
  const row = treasureRow(kind, cr);
  return `${row.n}d${row.d}${row.x > 1 ? " × " + row.x.toLocaleString("en-US") : ""} gp`;
}
export const crText = (cr: number) => (cr === 0.5 ? "1/2" : cr === 0.25 ? "1/4" : String(cr));

/** Treasure costs the DM nothing. Placing it ADDS this much budget: more loot for the party, more monsters to earn it. */
export const TREASURE_COSTS = {
  gem: { name: "Gemstone", gain: 3 },
  reagent: { name: "Vir Reagent", gain: 2 },
  gold: { name: "Gold Pouch", gain: 1 },
};

// ---------------------------------------------------------------- hive memory
export interface Adaptation {
  id: string;
  name: string;
  desc: string;
  why: string;
  test: (l: any) => boolean; // l = ledger summary
  resist?: Record<string, number>;
  defBonus?: number;
  budgetBonus?: number;
  healBonus?: number;
  detect?: number;
}

export const ADAPTATIONS: Adaptation[] = [
  {
    id: "cinder", name: "Cinder-Skinned Brood", why: "The party leaned hard on fire.",
    desc: "Vir take half damage from fire.", test: (l) => l.pct.fire >= 0.25, resist: { fire: 0.5 },
  },
  {
    id: "frostblood", name: "Antifreeze Ichor", why: "Cold damage kept dropping the brood.",
    desc: "Vir take half damage from cold.", test: (l) => l.pct.cold >= 0.15, resist: { cold: 0.5 },
  },
  {
    id: "gleam", name: "Lightless Eyes", why: "Radiant light was burning them out.",
    desc: "Vir take half damage from radiant.", test: (l) => l.pct.radiant >= 0.12, resist: { radiant: 0.5 },
  },
  {
    id: "plating", name: "Chitin Plating", why: "Shots and blades found their mark too easily.",
    desc: "All Vir gain +1 defense.", test: (l) => l.pct.piercing + l.pct.slashing >= 0.5, defBonus: 1,
  },
  {
    id: "gluttony", name: "Gorge-Brood", why: "The party cut through swarms with ease.",
    desc: "The DM gains +3 budget in every room.", test: (l) => l.kills >= 18, budgetBonus: 3,
  },
  {
    id: "graveHunger", name: "Grave Hunger", why: "A great deal of healing kept the party standing.",
    desc: "Vir healing is 50% stronger.", test: (l) => l.heals >= 150, healBonus: 0.5,
  },
  {
    id: "voidSight", name: "Void-Sight", why: "Stealth and vanishing tricks were used.",
    desc: "Vir notice hidden heroes at 4 tiles instead of 2.", test: (l) => l.flags.hide >= 2, detect: 4,
  },
  {
    id: "forcefast", name: "Warded Skins", why: "Force magic shredded them.",
    desc: "Vir take half damage from force.", test: (l) => l.pct.force >= 0.2, resist: { force: 0.5 },
  },
];

export const ROOM_NAMES = [
  "The Gaping Larder", "Brood Nursery", "Weeping Warrens", "The Soap-Slick Gallery", "Hollow Reliquary",
  "Chitin Cathedral", "The Sagging Hall", "Larval Pits", "Maw Gallery", "Bone-Salt Vault",
  "The Dripping Throat", "Wormwalk", "Spawning Chancel", "The Gnawed Crypt", "The Buried Undercroft",
];

export const BOSS_ROOM_NAMES = ["The Primordium Heart", "Throne of Grubs", "The Last Burrow", "Maw of the Hive"];
