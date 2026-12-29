// Rule checks for boons and relics (the first slice of the campaign layer, built 2026-11-29). Run:
//   npx tsx scripts/growthtest.ts
// 1. The lists themselves.  2. Each boon and relic, one by one, in a bare room.  3. The map: where relics lie, who
// gets a boon and when, who carries what.  4. A map charted without them plays exactly as before.
import {
  applyAction, auraProtected, beginCombat, checkEnd, damage, enemies, heroes, leaveDelve, newGame, nextRoom, spawnUnit, startDelve,
  endPlayersPhase, endDmPhase, concedeRoom, packsOf,
} from "../shared/engine";
import { d20, rollDice } from "../shared/rng";
import { ABILITIES, MAIN_HEROES, ROSTER, TEMPLATES, kitOf } from "../shared/data";
import {
  encounterFor, generateMap, growthBudget, mapBegin, mapBoon, mapCamp, mapEnter, mapHp, mapMove, mapRelic, mapSetGrowth, mapSetKind, mapSwap,
  mapTonic, neighboursOf, newMap, pathBetween,
} from "../shared/overworld";
import { BOONS, GROWTH_RULES, MOD_NOTES, RELICS, boonOffer, gearOf, mapMaxHp, relicById, relicSummary } from "../shared/growth";
import { DEFAULT_LORE } from "../shared/lore";
import { makeView } from "../shared/view";
import type { Game, Overworld, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);

/** A begun map with growth on, and whatever boons and relics `give` puts on it. */
function grownMap(party: string[], give: (m: Overworld) => void = () => {}, seed = 4242): { g: Game; m: Overworld } {
  const g = newGame();
  g.rngState = 7;
  const r = newMap(g, seed, DEFAULT_LORE, true);
  if (!r.ok) throw new Error(r.error);
  const m = g.campaign.map!;
  if (!mapBegin(g, party).ok) throw new Error("could not begin");
  give(m);
  return { g, m };
}
const boon = (m: Overworld, h: string, ...ids: string[]) => { m.boons = { ...(m.boons ?? {}), [h]: [...(m.boons?.[h] ?? []), ...ids] }; };
const relic = (m: Overworld, h: string, ...ids: string[]) => { m.relics = [...(m.relics ?? []), ...ids.map((id) => ({ id, holder: h, from: "a test" }))]; };

/** A bare hall (x 2..24 by y 3..9) fought as an encounter on that map's entrance hex, the party down the left wall. */
function hall(party: string[], give: (m: Overworld) => void = () => {}, rooms = 1): { g: Game; m: Overworld } {
  const { g, m } = grownMap(party, give);
  startDelve(g, rooms, party, 11, { hex: m.at, kinds: Array(rooms).fill("skirmish") });
  clear(g);
  return { g, m };
}
function clear(g: Game) {
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
}
function spawn(g: Game, templ: string, pos: Pos, hp = 0) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  if (hp) u.hp = u.maxHp = hp;
  return u;
}
const MAIN = [...MAIN_HEROES];

// ================================================================ 1. the lists
{
  const ids = [...BOONS.map((b) => b.id), ...RELICS.map((r) => r.id)];
  check("every boon and relic has its own id", new Set(ids).size === ids.length);
  check("every hero on the roster has three boons of their own", ROSTER.every((h) => BOONS.filter((b) => b.hero === h).length === 3), ROSTER.map((h) => BOONS.filter((b) => b.hero === h).length).join());
  check("no boon belongs to someone who is not on the roster", BOONS.every((b) => !b.hero || ROSTER.includes(b.hero)));
  check("there are four boons anyone can take", BOONS.filter((b) => !b.hero).length === 4);
  const all = [...BOONS, ...RELICS];
  const usesKeys = new Set(Object.values(ABILITIES).filter((a) => a.uses).map((a) => a.param?.group ?? a.id));
  check("every extra use is of something that has uses", all.every((x) => Object.keys(x.uses ?? {}).every((k) => usesKeys.has(k))), all.flatMap((x) => Object.keys(x.uses ?? {})).filter((k) => !usesKeys.has(k)).join());
  check("a boon's extra uses are of its own hero's abilities", BOONS.every((b) => !b.hero || Object.keys(b.uses ?? {}).every((k) => Object.values(ABILITIES).some((a) => (a.param?.group ?? a.id) === k && [...TEMPLATES[b.hero!].abilities, ...Object.values(TEMPLATES[b.hero!].forms ?? {}).flatMap((f) => f.abilities)].includes(a.id)))));
  check("every ability a boon or relic names exists", all.every((x) => [...(x.abilities ?? []), ...(x.grant ?? [])].every((id) => !!ABILITIES[id])));
  check("every number it changes is one the rules read", all.every((x) => Object.keys(x.mods ?? {}).every((k) => ["hp", "def", "speed", "save"].includes(k) || k in MOD_NOTES)));
  check("every one says what it does", all.every((x) => x.name.length > 3 && x.text.length > 8));
  check("every relic has a rarity and a line for the table", RELICS.every((r) => !!r.rarity && r.tabletop.length > 15));
  check("the lich and the Warden each leave a relic of their own", ["lich", "warden"].every((b) => RELICS.some((r) => r.tier === "boss" && r.boss === b)));
  check("what a relic adds to the bar has a written card", RELICS.flatMap((r) => r.grant ?? []).every((id) => ABILITIES[id].desc.length > 30 && (!!ABILITIES[id].uses || ABILITIES[id].kind === "prism"))); // (the Prism of Changing is turned as often as its wearer likes)
}

// ================================================================ 2. each boon, in a bare room
// ---- Knife Handle
{
  const { g } = hall(MAIN, (m) => boon(m, "knife", "k_surge", "k_echo", "k_shove"));
  const knife = hero(g, "knife");
  const foe = spawn(g, "soldier", { x: 3, y: 3 }, 9000);
  beginCombat(g);
  check("Second Surge: Action Surge twice a room", knife.uses.surge === 2 && act(g, knife, "surge").ok && act(g, knife, "surge").ok && !act(g, knife, "surge").ok);
  const e = act(g, knife, "echoPlace", { target: { x: 5, y: 5 } });
  const echo = g.units.find((u) => u.templ === "echo");
  check("Hardened Echo: the echo has 15 HP", e.ok && echo?.hp === 15 && echo.maxHp === 15, e.error ?? echo?.hp); // (5 without it, since 2026-12-22)
  knife.actions = 1;
  const s = act(g, knife, "shove", { targetUnit: foe.id });
  check("Giant's Heave: a shoved foe lands 6 tiles away", s.ok && foe.pos.x === 9 && foe.pos.y === 3, s.error ?? JSON.stringify(foe.pos));
  const plain = hall(MAIN).g, k2 = hero(plain, "knife"), f2 = spawn(plain, "soldier", { x: 3, y: 3 }, 9000);
  beginCombat(plain);
  act(plain, k2, "shove", { targetUnit: f2.id });
  act(plain, k2, "echoPlace", { target: { x: 5, y: 5 } });
  check("...and without the boons it is 4 tiles, one surge, a 5 HP echo", f2.pos.x === 7 && k2.uses.surge === 1 && plain.units.find((u) => u.templ === "echo")?.hp === 5 && k2.mods === undefined);
}
// ---- Fahar
{
  const rate = (give: (m: Overworld) => void, ability: string) => {
    const { g } = hall(MAIN, give);
    const fahar = hero(g, "fahar");
    const foe = spawn(g, "soldier", { x: 8, y: 5 }, 1e9);
    foe.def = -50;
    beginCombat(g);
    let shots = 0;
    for (let i = 0; i < 2500; i++) { fahar.actions = 1; fahar.uses.maneuver = 9; if (act(g, fahar, ability, { targetUnit: foe.id }).ok) shots += ABILITIES[ability].param.hits; }
    return (g.ledger.heroStats.fahar?.crits ?? 0) / shots;
  };
  const deadeye = (m: Overworld) => boon(m, "fahar", "f_crit");
  const r1 = rate(deadeye, "rifle"), r0 = rate(() => {}, "rifle"), t1 = rate(deadeye, "tripShot"), v1 = rate(deadeye, "revolvers"), v0 = rate(() => {}, "revolvers");
  check("Deadeye: the rifle crits on 17+ (one shot in five)", r1 > 0.18 && r1 < 0.22 && r0 > 0.13 && r0 < 0.17, `${r1.toFixed(3)} with, ${r0.toFixed(3)} without`);
  check("...the maneuver shots too", t1 > 0.18 && t1 < 0.22, t1.toFixed(3));
  check("...and the revolvers are unchanged", Math.abs(v1 - v0) < 0.02 && v1 < 0.12, `${v1.toFixed(3)} with, ${v0.toFixed(3)} without`);
  const { g } = hall(MAIN, (m) => boon(m, "fahar", "f_dynamite", "f_maneuver"));
  check("Second Stick and Deep Bandolier: 2 sticks of dynamite, 6 maneuver dice", hero(g, "fahar").uses.dynamite === 2 && hero(g, "fahar").uses.maneuver === 6);
}
// ---- Zaxon
{
  const { g } = hall(MAIN, (m) => boon(m, "zaxon", "z_smite", "z_haste", "z_aura"));
  const zax = hero(g, "zaxon"), knife = hero(g, "knife");
  spawn(g, "soldier", { x: 22, y: 6 }, 9000);
  beginCombat(g);
  check("Deep Well: 5 smites a room", zax.uses.smite === 5);
  check("Long Hasten: Hasten lasts 5 rounds", act(g, zax, "haste").ok && zax.status.haste === 5);
  zax.pos = { x: 10, y: 5 }; knife.pos = { x: 13, y: 5 };
  check("Wide Aura: an ally 3 tiles away is inside it", auraProtected(g, knife));
  knife.pos = { x: 14, y: 5 };
  check("...and one 4 tiles away is not", !auraProtected(g, knife));
  const plain = hall(MAIN).g, z2 = hero(plain, "zaxon"), k2 = hero(plain, "knife");
  spawn(plain, "soldier", { x: 22, y: 6 }, 9000);
  beginCombat(plain);
  z2.pos = { x: 10, y: 5 }; k2.pos = { x: 13, y: 5 };
  check("...without the boons: 3 smites, 3 rounds, 2 tiles", z2.uses.smite === 3 && act(plain, z2, "haste").ok && z2.status.haste === 3 && !auraProtected(plain, k2));
}
// ---- Zidrani
{
  const burn = (give: (m: Overworld) => void) => {
    const { g } = hall(MAIN, give);
    const zid = hero(g, "zidrani"), knife = hero(g, "knife");
    const foe = spawn(g, "soldier", { x: 12, y: 6 }, 9000);
    knife.pos = { x: 12, y: 5 };
    zid.pos = { x: 4, y: 6 };
    beginCombat(g);
    const r = act(g, zid, "fireball", { target: { x: 12, y: 6 } });
    return { ok: r.ok, friend: knife.maxHp - knife.hp, foe: foe.maxHp - foe.hp, zid };
  };
  const careful = burn((m) => boon(m, "zidrani", "zi_fire", "zi_mass", "zi_bolt")), plain = burn(() => {});
  check("Careful Fire: Tome-Fireball burns the Vir and spares the friend beside it", careful.ok && careful.friend === 0 && careful.foe > 0, `friend ${careful.friend}, foe ${careful.foe}`);
  check("...which it does not without the boon", plain.ok && plain.friend > 0 && plain.foe > 0);
  check("Second Chapter and Bright Pages: 2 Mass Healing Chapters, 5 Guiding Bolts", careful.zid.uses.massHeal === 2 && careful.zid.uses.guidingBolt === 5 && plain.zid.uses.massHeal === 1 && plain.zid.uses.guidingBolt === 3);
  // dynamite is somebody else's fire and stays dangerous
  const { g } = hall(MAIN, (m) => boon(m, "zidrani", "zi_fire"));
  const fahar = hero(g, "fahar"), knife = hero(g, "knife");
  spawn(g, "soldier", { x: 10, y: 6 }, 9000);
  knife.pos = { x: 10, y: 5 }; fahar.pos = { x: 5, y: 6 };
  beginCombat(g);
  act(g, fahar, "dynamite", { target: { x: 10, y: 6 } });
  check("Careful Fire is hers alone: Fahar's dynamite still hurts friends", knife.hp < knife.maxHp);
  // Fahar's own hiding is untouched by the cloak rule: he stays hidden through a bonus-action trick
  fahar.pos = { x: 20, y: 9 }; fahar.bonus = 1;
  act(g, fahar, "hide"); fahar.bonus = 1;
  act(g, fahar, "dash");
  check("Fahar's own Slip Away is as it was", fahar.hidden === true);
}
// ---- Muddle
{
  const PARTY = ["knife", "fahar", "zidrani", "muddle"];
  // The dice are seeded, so the bite can be told exactly: the soldier's save is rolled, then the pack's dice.
  const bites = (give: (m: Overworld) => void, dice: string) => {
    const { g } = hall(PARTY, give);
    const mud = hero(g, "muddle");
    const foe = spawn(g, "soldier", { x: 10, y: 6 }, 1e9);
    foe.save = -99; // never saves, so the bite is the full roll
    mud.pos = { x: 5, y: 6 };
    beginCombat(g);
    const seed = g.rngState, hpWas = foe.hp;
    act(g, mud, "conjurePack", { target: { x: 9, y: 6 } });
    const bit = hpWas - foe.hp, pack = packsOf(g, mud)[0];
    g.rngState = seed; d20(g);
    return { bit, want: rollDice(g, dice), pack, mud, g };
  };
  const big = bites((m) => boon(m, "muddle", "m_pack", "m_elemental", "m_dive"), "5d10"), plain = bites(() => {}, "4d10");
  check("Bigger Pack: the pack bites for 5d10", big.bit === big.want && big.bit >= 5, `${big.bit} against ${big.want}`);
  check("...and has 60 health", big.pack.maxHp === 60 && big.pack.hp === 60, big.pack.maxHp);
  check("...4d10 and 45 health without the boon", plain.bit === plain.want && plain.pack.maxHp === 45, `${plain.bit} against ${plain.want}, ${plain.pack.maxHp}`);
  check("Bill's Stoop: 3 Falcon Dives", big.mud.uses.falconDive === 3 && plain.mud.uses.falconDive === 2);
  // two earth spirits
  const els = (g: Game) => g.units.filter((u) => u.templ === "earthspirit");
  for (const [who, want] of [[big, 2], [plain, 1]] as const) {
    const { g, mud } = who;
    mud.actions = 1;
    const a = act(g, mud, "conjureElemental", { target: { x: 7, y: 4 } });
    mud.actions = 1;
    const b = act(g, mud, "conjureElemental", { target: { x: 7, y: 8 } });
    if (want === 2) check("Second Spirit: Conjure Elemental twice a room, and both spirits walk", a.ok && b.ok && els(g).length === 2 && mud.uses.conjureElemental === 0, b.error);
    else check("...without the boon it is once a room and one spirit", a.ok && !b.ok && els(g).length === 1);
  }
  const oldest = els(big.g)[0];
  big.mud.uses.conjureElemental = 1; big.mud.actions = 1;
  act(big.g, big.mud, "conjureElemental", { target: { x: 6, y: 6 } });
  check("...a third calling sends the oldest spirit back", els(big.g).length === 2 && !els(big.g).includes(oldest));
}
// ---- Borc
{
  const PARTY = ["knife", "fahar", "zaxon", "borc"];
  const { g } = hall(PARTY, (m) => boon(m, "borc", "b_rejuv", "b_tree", "b_sun"), 2);
  const borc = hero(g, "borc"), knife = hero(g, "knife");
  spawn(g, "soldier", { x: 22, y: 6 }, 9000);
  beginCombat(g);
  act(g, borc, "lifebloom", { targetUnit: knife.id });
  check("Long Bloom: Lifebloom waits 6 rounds", knife.status.lifebloom === 6, knife.status.lifebloom);
  knife.hp = 20;
  const seed = g.rngState, more = rollDice(g, "4d8+10");
  g.rngState = seed;
  damage(g, null, knife, 1, "force");
  check("...and heals 1d8 more when it bursts: 4d8+10", knife.hp === 19 + more && !knife.status.lifebloom, `${knife.hp - 19} against ${more}`);
  knife.hp = 50;
  act(g, borc, "regrowth", { targetUnit: knife.id });
  check("...and Regrowth's trickle is as it was", knife.hots?.find((h) => h.id === "regrowth")?.turns === ABILITIES.regrowth.param.hot.turns);
  check("Second Sunrise: two Sunbeams", borc.uses.sunbeam === 2);
  borc.bonus = 1;
  act(g, borc, "treeForm");
  check("Walking Tree: as a tree he moves at speed 5", borc.form === "tree" && borc.speed === 5, borc.speed);
  borc.bonus = 1;
  act(g, borc, "borcRevert");
  check("...and at his own speed as himself", !borc.form && borc.speed === TEMPLATES.borc.speed);
  // a Sunbeam spent stays spent in the next room of the same fight; the second is still there
  borc.uses.sunbeam = 1;
  for (const e of enemies(g)) e.hp = 0;
  g.units = g.units.filter((u) => u.side === "hero");
  checkEnd(g);
  nextRoom(g);
  check("a spent Sunbeam stays spent in the next room, and the second one is kept", hero(g, "borc").uses.sunbeam === 1, hero(g, "borc").uses.sunbeam);
}
// ---- the boons anyone can take, through every change of shape
{
  const PARTY = ["knife", "fahar", "muddle", "borc"];
  const { g, m } = hall(PARTY, (m) => { for (const h of PARTY) boon(m, h, "g_hp", "g_def", "g_speed", "g_save"); });
  const ok = PARTY.every((id) => { const u = hero(g, id), t = TEMPLATES[id]; return u.maxHp === t.hp + 20 && u.hp === u.maxHp && u.def === t.def + 1 && u.speed === t.speed + 1 && u.save === t.save + 1; });
  check("Hardy, Tough Hide, Fleet and Steady: +20 HP, +1 defense, +1 speed, +1 saves", ok);
  const mud = hero(g, "muddle"), borc = hero(g, "borc");
  spawn(g, "soldier", { x: 22, y: 6 }, 9000);
  beginCombat(g);
  act(g, mud, "gnomeMonkey");
  const monkey = TEMPLATES.muddle.forms!.monkey;
  check("a shape keeps what was gained: the monkey is +1 defense and +1 speed too", mud.form === "monkey" && mud.def === monkey.def! + 1 && mud.speed === monkey.speed! + 1, `${mud.def}/${mud.speed}`);
  mud.bonus = 1;
  act(g, mud, "monkeyGnome");
  check("...and so is the gnome when he changes back", !mud.form && mud.def === TEMPLATES.muddle.def + 1 && mud.speed === TEMPLATES.muddle.speed + 1);
  act(g, borc, "treeForm");
  check("...and the tree", borc.def === TEMPLATES.borc.forms!.tree.def! + 1 && borc.speed === TEMPLATES.borc.forms!.tree.speed! + 1);
  check("the map knows the higher maximum", mapMaxHp(m, "knife") === TEMPLATES.knife.hp + 20);
}

// ================================================================ 2b. each relic
{
  const PARTY = ["knife", "zidrani", "muddle", "borc"];
  const { g } = hall(PARTY, (m) => {
    relic(m, "knife", "r_def", "r_speed", "r_save");
    relic(m, "zidrani", "r_traps", "r_acid", "r_necrotic");
    relic(m, "borc", "r_climb", "r_hide", "r_warden");
    relic(m, "muddle", "r_climb");
  });
  const knife = hero(g, "knife"), zid = hero(g, "zidrani"), borc = hero(g, "borc"), mud = hero(g, "muddle");
  const foe = spawn(g, "soldier", { x: 22, y: 6 }, 9000);
  beginCombat(g);
  check("the three charms: +1 defense, +1 speed, +1 saves", knife.def === TEMPLATES.knife.def + 1 && knife.speed === TEMPLATES.knife.speed + 1 && knife.save === TEMPLATES.knife.save + 1);
  check("Trapfinder's Lens lends Fahar's eye for traps", zid.tags.includes("trapsense") && !knife.tags.includes("trapsense"));
  const hp = zid.hp;
  damage(g, foe, zid, 40, "acid");
  const acid = hp - zid.hp;
  damage(g, foe, zid, 40, "necrotic");
  check("the two mantles halve acid and necrotic", acid === 20 && hp - zid.hp === 40, `${acid}, ${hp - zid.hp - acid}`);
  damage(g, foe, zid, 40, "fire");
  check("...and nothing else", hp - zid.hp === 80);
  check("Rung-Hook Boots make a climber", borc.tags.includes("climber") && mud.tags.includes("climber"));
  act(g, borc, "treeForm");
  act(g, mud, "gnomeMonkey"); mud.bonus = 1; act(g, mud, "monkeyGnome");
  check("...in every shape, and after changing back", borc.form === "tree" && borc.tags.includes("climber") && !mud.form && mud.tags.includes("climber"));
  check("what a relic adds is on the bar in every shape", kitOf(borc).abilities.includes("relicHide") && kitOf(borc).abilities.includes("relicStride") && kitOf(borc).abilities.includes("tranquility"));
  check("...and on nobody else's", !kitOf(knife).abilities.includes("relicHide"));
  borc.bonus = 1;
  const h1 = act(g, borc, "relicHide");
  check("Dusk Cloak: a bonus action, hidden, once a room", h1.ok && borc.hidden === true && borc.bonus === 0 && borc.uses.relicHide === 0 && !act(g, borc, "relicHide").ok, h1.error);
  const mv = borc.moveLeft;
  const s1 = act(g, borc, "relicStride");
  check("Warden's Mainspring: a free move up to your speed, once a room", s1.ok && borc.moveLeft === mv + borc.speed && borc.uses.relicStride === 0 && !act(g, borc, "relicStride").ok, s1.error);
  // a cloak is not Fahar's craft: doing anything but moving gives the wearer away
  borc.hidden = true; borc.bonus = 1; knife.hp = 50;
  act(g, borc, "lifebloom", { targetUnit: knife.id });
  check("a cloaked healer is seen again the moment they cast", !hero(g, "borc").hidden);
  borc.hidden = true; borc.actions = 1;
  applyAction(g, "borc", { type: "ability", unit: "borc", ability: "dashAll" } as any);
  check("...but moving and dashing do not give them away", !!hero(g, "borc").hidden);
  borc.hidden = false;
  const pv = makeView(g, "player", "borc").units.find((u) => u.id === "borc")!;
  check("the player's view carries the granted abilities and what the hero has", pv.granted?.join() === "relicHide,relicStride" && pv.gear?.length === 3 && pv.gear.every((x) => x.kind === "relic" && x.text.length > 5), JSON.stringify(pv.gear?.map((x) => x.name)));
}
// ---- the lich's shard
{
  const { g, m } = hall(MAIN, (m) => relic(m, "fahar", "r_lich"));
  const fahar = hero(g, "fahar"), knife = hero(g, "knife");
  const foe = spawn(g, "soldier", { x: 22, y: 6 }, 9000);
  beginCombat(g);
  damage(g, foe, fahar, 9999, "slashing");
  check("Shard of the Phylactery: the wearer falls and gets straight back up at 30%", !fahar.down && fahar.hp === Math.ceil(fahar.maxHp * GROWTH_RULES.riseHp) && g.delve!.spent?.join() === "rise", fahar.hp);
  damage(g, foe, fahar, 9999, "slashing");
  check("...once: the second time they stay down", fahar.down === true);
  check("Knife Handle's own gift is untouched by it", (damage(g, foe, knife, 9999, "slashing"), !knife.down && g.delve!.resurrectUsed));
  // it comes back with a camp, not with the next fight
  for (const e of enemies(g)) e.hp = 0;
  g.units = g.units.filter((u) => u.side === "hero");
  g.delve!.index = g.delve!.rooms - 1;
  checkEnd(g);
  leaveDelve(g);
  check("the spent shard is written back to the map", g.phase === "map" && m.spent?.join() === "rise");
  startDelve(g, 1, MAIN, 12, { hex: m.at, kinds: ["skirmish"] });
  check("...and stays spent in the next fight", g.delve!.spent?.join() === "rise");
  leaveDelve(g);
  for (const id of MAIN) m.heroes[id] = { hp: mapMaxHp(m, id) };
  m.resurrectUsed = false;
  check("a camp is worth making for the shard alone, and brings it back", mapCamp(g).ok && (m.spent ?? []).length === 0);
  check("...and with nothing to mend there is no camp", !mapCamp(g).ok);
}

// ================================================================ 3. the map
{
  const g = newGame();
  newMap(g, 4242, DEFAULT_LORE, true);
  const m = g.campaign.map!;
  const withRelic = () => m.hexes.filter((h) => h.loot?.relic);
  check("a map charted with boons and relics says so", m.growth === true);
  check("three caches hold a minor relic, each a different one", withRelic().length === GROWTH_RULES.cacheRelics && withRelic().every((h) => h.kind === "cache" && relicById(h.loot!.relic!)?.tier === "minor") && new Set(withRelic().map((h) => h.loot!.relic)).size === 3);
  check("the DM sees which, the players do not", JSON.stringify(makeView(g, "dm").map).includes('"relic"') && !JSON.stringify(makeView(g, "player", "knife").map).includes('"relic"'));
  check("the DM's view says growth is on, and so does a player's", makeView(g, "dm").map!.growth?.on === true && makeView(g, "player", "knife").map!.growth?.on === true);
  // arranging
  const a = withRelic()[0], other = m.hexes.find((h) => h.kind === "fight")!;
  const rid = a.loot!.relic;
  mapSwap(g, a.id, other.id);
  check("swapping a cache moves its relic with it", m.hexes[other.id].kind === "cache" && m.hexes[other.id].loot?.relic === rid && withRelic().length === 3);
  mapSetKind(g, other.id, "fight", DEFAULT_LORE);
  check("turning a relic cache into something else puts a relic in another cache", withRelic().length === 3 && !m.hexes[other.id].loot);
  check("the DM can switch it off before the start: the relics go", mapSetGrowth(g, false).ok && !m.growth && withRelic().length === 0 && makeView(g, "dm").map!.growth === undefined);
  check("...and on again: they are dealt again", mapSetGrowth(g, true).ok && m.growth === true && withRelic().length === 3);
  mapBegin(g, MAIN);
  check("once the expedition has begun the switch is fixed", !mapSetGrowth(g, false).ok && m.growth === true);
  check("the journal says boons and relics are in play", g.log.some((l) => /Boons and relics are in play/.test(l)));

  // finding one
  const ent = m.at;
  const cache = withRelic()[0];
  const want = relicById(cache.loot!.relic!)!;
  m.paths.push({ a: ent, b: cache.id, kind: "open", open: true });
  const mv = mapMove(g, cache.id);
  check("walking into that cache finds the relic: it goes in the pack, and the journal says what it does", mv.ok && m.relics?.length === 1 && m.relics[0].id === want.id && !m.relics[0].holder && g.log.some((l) => l.includes(want.name) && l.includes(want.text)));
  check("...and the cache no longer holds it", !cache.loot?.relic && mv.events.some((e) => e.what === "relic"));
  // carrying
  check("a hero takes it", mapRelic(g, 0, "zaxon").ok && m.relics![0].holder === "zaxon" && g.log.some((l) => /Zaxon takes the/.test(l)));
  check("...and hands it on", mapRelic(g, 0, "fahar").ok && m.relics![0].holder === "fahar" && g.log.some((l) => /Fahar takes the .* from Zaxon/.test(l)));
  check("...or puts it back in the pack", mapRelic(g, 0, null).ok && !m.relics![0].holder);
  check("nobody outside the party can carry one", !mapRelic(g, 0, "borc").ok && !mapRelic(g, 5, "knife").ok);
  relic(m, "knife", "r_acid", "r_necrotic", "r_climb");
  check("three to a hero", !mapRelic(g, 0, "knife").ok && mapRelic(g, 0, "zaxon").ok);
  check("the list for the table names each relic, its rarity and who has it", relicSummary(m).length === 4 && relicSummary(m)[0].includes(want.name) && relicSummary(m)[0].includes(want.rarity) && relicSummary(m)[0].includes("Zaxon"));
  const view = makeView(g, "player", "knife").map!.growth!;
  check("everyone's view lists the relics and who carries them", view.relics.length === 4 && view.relics[0].holder === "zaxon" && view.relics[0].name === want.name && view.cap === 3);

  // a node: a relic in the hoard, and a boon each
  const node = m.hexes.find((h) => h.kind === "delve")!;
  m.at = node.id; node.revealed = true;
  const budget0 = encounterFor(m, node)!.bonus;
  check("nobody is owed a boon before a node falls", Object.keys(m.owed ?? {}).length === 0 && !mapBoon(g, "knife", "k_surge").ok);
  mapEnter(g, MAIN);
  g.delve!.boss = "lich";
  const winHere = () => {
    g.delve!.index = g.delve!.rooms - 1;
    g.units = g.units.filter((u) => u.side === "hero");
    g.phase = "players" as Game["phase"];
    checkEnd(g);
  };
  winHere();
  check("claiming a node: the lich's hoard holds the lich's own relic", g.phase === "delveEnd" && m.relics!.length === 5 && m.relics![4].id === "r_lich" && m.relics![4].from === TEMPLATES.lich.name);
  check("...the delve's report says so, and says a boon is owed", g.ledger.lines.some((l) => /hoard lies a relic: Shard of the Phylactery/.test(l)) && g.ledger.lines.some((l) => /chooses a boon/.test(l)));
  check("...and every hero of the party is owed one pick", MAIN.every((id) => m.owed?.[id] === 1) && m.boonRounds === 1);
  leaveDelve(g);
  check("the hive answers: +2 budget in every later room", growthBudget(m) === GROWTH_RULES.boonBudget && encounterFor(m, m.hexes.find((h) => h.kind === "fight" && h.ring === node.ring) ?? node)!.bonus >= GROWTH_RULES.boonBudget && budget0 === encounterFor(m, node)!.bonus - GROWTH_RULES.boonBudget);
  const offer = boonOffer(m, "knife");
  check("an offer is three: two of the hero's own and one anyone can take", offer.length === 3 && offer.filter((b) => b.hero === "knife").length === 2 && offer.filter((b) => !b.hero).length === 1, offer.map((b) => b.id).join());
  check("the offer stays the same until they pick", boonOffer(m, "knife").map((b) => b.id).join() === offer.map((b) => b.id).join());
  const pv = makeView(g, "player", "knife").map!.growth!;
  check("the view carries each hero's offer and what they are owed", pv.owed.knife === 1 && pv.offers.knife.length === 3 && pv.offers.knife[0].text.length > 5 && pv.rounds === 1);
  const notOffered = BOONS.find((b) => b.hero === "knife" && !offer.includes(b))!;
  check("a boon that is not on offer cannot be taken", !mapBoon(g, "knife", notOffered.id).ok && !mapBoon(g, "knife", "f_crit").ok);
  const pick = offer.find((b) => b.hero === "knife")!;
  check("taking one: it is theirs, the journal says what it does, nothing more is owed", mapBoon(g, "knife", pick.id).ok && m.boons!.knife.join() === pick.id && m.owed!.knife === 0 && g.log.some((l) => l.includes("Knife Handle takes a boon: " + pick.name)) && !mapBoon(g, "knife", offer[1].id).ok);
  // Hardy is felt at once
  m.heroes.fahar = { hp: 50 };
  m.owed!.fahar = 4;
  m.boons = { ...m.boons, fahar: [] };
  let took = 0;
  while (took++ < 6 && !m.boons.fahar.includes("g_hp")) { const o = boonOffer(m, "fahar"); mapBoon(g, "fahar", (o.find((b) => b.id === "g_hp") ?? o.find((b) => !b.hero) ?? o[0]).id); if (!m.owed!.fahar) m.owed!.fahar = 1; }
  check("Hardy raises the hero's health at once, hurt or not", m.boons.fahar.includes("g_hp") && mapMaxHp(m, "fahar") === TEMPLATES.fahar.hp + 20 && mapHp(m, "fahar") === 70, mapHp(m, "fahar"));
  g.campaign.inventory.reagents = 9;
  m.heroes.fahar = { hp: mapMaxHp(m, "fahar") - 5 };
  check("a tonic and a camp both fill to the new maximum", mapTonic(g, "fahar").ok && mapHp(m, "fahar") === TEMPLATES.fahar.hp + 20 && (m.heroes.fahar = { hp: 9 }) && mapCamp(g).ok && mapHp(m, "fahar") === TEMPLATES.fahar.hp + 20);
  // in the fight
  const fight = m.hexes.find((h) => h.kind === "fight" && !h.cleared)!;
  m.at = fight.id;
  mapEnter(g, MAIN);
  const k = hero(g, "knife"), f = hero(g, "fahar"), z = hero(g, "zaxon");
  check("the next fight has it all: Knife Handle's boon, Fahar's health, Zaxon's relic, Knife Handle's three", (pick.uses ? k.uses[Object.keys(pick.uses)[0]] === 2 : (k.mods?.[Object.keys(pick.mods!)[0]] ?? 0) > 0) && f.maxHp === TEMPLATES.fahar.hp + 20 && f.hp === f.maxHp && z.mods !== undefined && k.tags.includes("climber") && k.resist.acid === 0.5);
  const fv = makeView(g, "player", "zaxon").units.find((u) => u.id === "knife")!;
  check("anyone can read what a hero has in a fight", fv.gear?.some((x) => x.kind === "boon" && x.name === pick.name) === true && fv.gear!.filter((x) => x.kind === "relic").length === 3);
  winHere();
  check("an ordinary nest hands out nothing", m.relics!.length === 5 && m.boonRounds === 1);
  leaveDelve(g);
  // a second and a third node
  for (const n of [2, 3]) {
    const nd = m.hexes.find((h) => h.kind === "delve" && !h.cleared)!;
    m.at = nd.id;
    mapEnter(g, MAIN);
    g.delve!.boss = n === 2 ? "lich" : "pitfiend";
    winHere();
    leaveDelve(g);
  }
  check("a second lich has no second shard: his hoard holds a strong relic instead", relicById(m.relics![5].id)?.tier === "strong" && relicById(m.relics![6].id)?.tier === "strong" && m.relics![5].id !== m.relics![6].id, m.relics!.slice(5).map((r) => r.id).join());
  check("picks pile up for a hero who has not chosen", m.owed!.zaxon === 3 && m.boonRounds === 3 && growthBudget(m) === 6);
  let n = 0;
  while ((m.owed!.zaxon ?? 0) > 0 && n++ < 9) mapBoon(g, "zaxon", boonOffer(m, "zaxon")[0].id);
  check("three picks are three different boons", new Set(m.boons!.zaxon).size === 3 && m.owed!.zaxon === 0);
  const z3 = boonOffer(m, "zaxon");
  check("a fourth offer never repeats one already taken", z3.every((b) => !m.boons!.zaxon.includes(b.id)) && z3.length === 3);
  // the Heart
  m.at = 0;
  mapEnter(g, MAIN);
  winHere();
  check("the Heart's hoard holds a relic too, and no boon (the hive is dead)", m.won && m.relics!.length === 8 && m.boonRounds === 3);
}

// ================================================================ 4. switched off, nothing changes
{
  const strip = (m: Overworld) => JSON.stringify({ ...m, growth: undefined, hexes: m.hexes.map((h) => (h.loot ? { ...h, loot: { ...h.loot, relic: undefined } } : h)) });
  let same = true;
  for (const seed of [1, 42, 4242, 99991, 123456789]) {
    const a = newGame(), b = newGame();
    newMap(a, seed, DEFAULT_LORE, false); newMap(b, seed, DEFAULT_LORE, true);
    if (strip(a.campaign.map!) !== strip(b.campaign.map!) || JSON.stringify(a.campaign.map) !== JSON.stringify(generateMap(seed, DEFAULT_LORE))) same = false;
  }
  check("the same seed charts the same map with the switch on or off (relics aside)", same);
  const g = newGame();
  newMap(g, 4242, DEFAULT_LORE);
  const m = g.campaign.map!;
  mapBegin(g, MAIN);
  check("a map charted without it holds no relics and offers no growth", !m.growth && !m.hexes.some((h) => h.loot?.relic) && makeView(g, "dm").map!.growth === undefined);
  const node = m.hexes.find((h) => h.kind === "delve")!;
  m.at = node.id;
  const bonus = encounterFor(m, node)!.bonus;
  mapEnter(g, MAIN);
  g.delve!.index = g.delve!.rooms - 1;
  g.units = g.units.filter((u) => u.side === "hero");
  g.phase = "players" as Game["phase"];
  checkEnd(g);
  leaveDelve(g);
  check("...a claimed node gives no relic, no boon and no extra budget", m.nodes === 1 && !m.relics && !m.owed && !m.boonRounds && encounterFor(m, node)!.bonus === bonus && !mapBoon(g, "knife", "k_surge").ok && !mapRelic(g, 0, "knife").ok);
  // stale data on a map with the switch off does nothing either
  m.boons = { knife: ["k_surge", "g_hp"] }; m.relics = [{ id: "r_def", holder: "knife", from: "x" }];
  check("...and boons left on a map with the switch off count for nothing", gearOf(m, "knife") === null && mapMaxHp(m, "knife") === TEMPLATES.knife.hp);
  // a delve from the lobby never has them, whatever the map holds
  const { g: g2, m: m2 } = grownMap(MAIN, (mm) => { boon(mm, "knife", "k_surge", "g_hp"); relic(mm, "knife", "r_def"); });
  g2.phase = "lobby" as Game["phase"];
  startDelve(g2, 4, MAIN, 5);
  const k = hero(g2, "knife");
  check("a delve started from the lobby is untouched by a map's boons and relics", !!m2.growth && k.mods === undefined && k.uses.surge === 1 && k.maxHp === TEMPLATES.knife.hp && k.def === TEMPLATES.knife.def && !makeView(g2, "player", "knife").units.find((u) => u.id === "knife")!.gear);
  void concedeRoom; void endPlayersPhase; void endDmPhase; void pathBetween; void neighboursOf;
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
