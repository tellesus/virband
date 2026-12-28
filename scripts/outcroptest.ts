// Rule checks for an outcropping in the Dune Sea and the things of earth and fire met there, built 2026-11-29.
// Run:  npx tsx scripts/outcroptest.ts [fights]
// 1. The place.  2. Who can be brought, and where.  3. Each creature.  4. How it ends.  5. Whole fights played by bots.
import {
  SCALD, applyAction, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, hitBonus, liveHeroes, newGame,
  spawnUnit, startDelve, startSurface, stepCost,
} from "../shared/engine";
import { ABILITIES, BOSSES, MAIN_HEROES, SITES, SPAWNABLE, SURFACE_UNITS, TEMPLATES } from "../shared/data";
import { generateSite } from "../shared/mapgen";
import { autoActAll, autoActUnit } from "../shared/ai";
import { pick, rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
const ROSTER = SITES.outcrop.roster;
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
function fight(party = MAIN, rng = 5, seed = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startSurface(g, "outcrop", party, seed);
  return g;
}
function put(g: Game, templ: string, pos: Pos, purse = false) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  u.purse = purse;
  return u;
}
const floor = (g: Game, p: Pos) => ["sand", "rubble", "mouth"].includes(tile(g, p)?.t);
/** Three tiles in a row: rock, rock, open sand (H stands on the first, shoves whoever is on the second into the third). */
function rail(g: Game): { H: Pos; F: Pos; S: Pos } {
  const r = g.room!;
  for (let y = 2; y < r.h - 2; y++) for (let x = 6; x < r.w - 2; x++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const H = { x, y }, F = { x: x + dx, y: y + dy }, S = { x: x + 2 * dx, y: y + 2 * dy }, S2 = { x: x + 3 * dx, y: y + 3 * dy };
    if (tile(g, H)?.t === "sand" && tile(g, F)?.t === "sand" && tile(g, S)?.t === "dune" && tile(g, S2)?.t === "dune" && !g.units.some((u) => (u.pos.x === H.x && u.pos.y === H.y) || (u.pos.x === F.x && u.pos.y === F.y))) return { H, F, S };
  }
  throw new Error("no rock-rock-sand row");
}
/** An open patch of rock: a tile with all eight neighbours walkable, away from the landing. */
function clearing(g: Game): Pos {
  const r = g.room!;
  for (let y = 3; y < r.h - 3; y++) for (let x = 10; x < r.w - 4; x++) {
    let ok = true;
    for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2 && ok; dx++) if (tile(g, { x: x + dx, y: y + dy })?.t !== "sand" || g.units.some((u) => u.pos.x === x + dx && u.pos.y === y + dy)) ok = false;
    if (ok) return { x, y };
  }
  throw new Error("no clearing");
}

// ================================================================ 1. the place
{
  const bad: string[] = [];
  let pools = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = generateSite("outcrop", seed, "elite");
    const at = (x: number, y: number) => r.tiles[y * r.w + x].t;
    const walk = (t: string) => t === "sand" || t === "rubble" || t === "mouth";
    const seen = new Set<number>();
    const todo = [r.start[0]];
    seen.add(r.start[0].y * r.w + r.start[0].x);
    while (todo.length) {
      const p = todo.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = p.x + dx, y = p.y + dy;
        if (x < 0 || y < 0 || x >= r.w || y >= r.h || seen.has(y * r.w + x) || !walk(at(x, y))) continue;
        seen.add(y * r.w + x); todo.push({ x, y });
      }
    }
    let rockN = 0, inner = false;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      if (walk(at(x, y))) { rockN++; if (!seen.has(y * r.w + x)) bad.push(seed + `: rock the party cannot reach at ${x},${y}`); }
      if ((x === 0 || y === 0 || x === r.w - 1 || y === r.h - 1) && at(x, y) !== "dune") bad.push(seed + ": rock at the edge of the board");
      if (at(x, y) === "dune" && x > 6 && x < 23 && y > 5 && y < 13) inner = true;
    }
    if (inner) pools++;
    if (rockN < 170) bad.push(seed + ": too little rock (" + rockN + ")");
    if (r.mouths.length !== 3 || r.mouths.some((m) => at(m.x, m.y) !== "mouth")) bad.push(seed + ": not three fissures");
    if (r.mouths.some((m, i) => r.mouths.some((o, j) => i !== j && Math.max(Math.abs(m.x - o.x), Math.abs(m.y - o.y)) < 6))) bad.push(seed + ": fissures too close together");
    if (r.start.length !== 4 || r.start.some((s) => at(s.x, s.y) !== "sand")) bad.push(seed + ": the landing is not rock");
    if (r.start.some((s) => r.mouths.some((m) => Math.max(Math.abs(m.x - s.x), Math.abs(m.y - s.y)) < 7))) bad.push(seed + ": a fissure beside the landing");
    if (!r.open || r.site !== "outcrop" || r.lair) bad.push(seed + ": not an open-sky outcropping");
    if (r.name !== SITES.outcrop.room) bad.push(seed + ": wrong name");
  }
  check("300 generated outcroppings: one piece of rock in open sand, three fissures well apart, a landing on the west side", bad.length === 0, bad.slice(0, 3).join("; "));
  check("most of them have open sand inside the rock as well as round it", pools > 200, pools + " of 300");
  const g = fight();
  const gems = g.room!.items.filter((i) => i.kind === "gem");
  check("the fight is built with nothing on the rock but three gemstones, away from the landing", enemies(g).length === 0 && gems.length === 3 && g.room!.items.length === 3 && gems.every((i) => tile(g, i.pos).t === "sand" && g.room!.start.every((s) => Math.max(Math.abs(s.x - i.pos.x), Math.abs(s.y - i.pos.y)) >= 8)));
  check("the DM's budget is an elite room's and 12", g.budget === 14 + 4 + SITES.outcrop.budget && g.phase === "setup", g.budget);
  check("the journal opens ashore", g.log.some((l) => /goes down the gangway/.test(l)) && g.log.some((l) => l.includes("A Nameless Outcropping")));
}

// ================================================================ 2. who can be brought, and where
{
  const g = fight();
  g.budget = 99;
  const c = clearing(g);
  check("the DM can bring all six: three of earth, three of fire", ROSTER.length === 6 && ROSTER.every((t, i) => dmAction(g, { type: "spawn", templ: t, pos: { x: c.x - 2 + (i % 3) * 2, y: c.y - 1 + Math.floor(i / 3) * 2 } } as any).ok));
  // (a boss is another matter since 2026-12-22: the DM may stand one on an outcropping for free, see scripts/newrulestest.ts)
  check("nothing of the hive's rank and file, of the pirates or of the hydra's brood", ["maggotling", "champion", "pirate", "captain", "hatchling"].every((t) => !dmAction(g, { type: "spawn", templ: t, pos: { x: c.x, y: c.y } } as any).ok));
  check("nor the hive's traps and ground", !dmAction(g, { type: "trap", kind: "barbs", pos: c } as any).ok && !dmAction(g, { type: "terrain", kind: "quicksand", pos: c } as any).ok);
  const sandAt = { x: 0, y: 0 };
  check("in setup, what flies or wades can be stood in the open sand; nothing else can", dmAction(g, { type: "spawn", templ: "dustmephit", pos: { x: 0, y: 0 } } as any).ok && dmAction(g, { type: "spawn", templ: "earthel", pos: { x: 1, y: 0 } } as any).ok && ["xorn", "magmin", "fireel", "salamander"].every((t) => !dmAction(g, { type: "spawn", templ: t, pos: { x: 2, y: 0 } } as any).ok) && tile(g, sandAt).t === "dune");
  beginCombat(g);
  g.budget = 99;
  const m = g.room!.mouths.find((p) => !g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y))!;
  const no = dmAction(g, { type: "spawn", templ: "earthel", pos: { x: 3, y: 0 } } as any);
  check("once the fight is on, more come up only at a fissure: not out of the open sand, even what wades it", !no.ok && /fissure in the rock/.test(no.error ?? "") && dmAction(g, { type: "spawn", templ: "magmin", pos: m } as any).ok, no.error);
  check("all six are surface creatures: on none of the hive's lists", ROSTER.every((t) => SURFACE_UNITS.includes(t) && !SPAWNABLE.includes(t) && !BOSSES.includes(t)));
  const hv = newGame();
  startDelve(hv, 4, MAIN, 9);
  check("the DM cannot bring any of them into the hive", ROSTER.every((t) => !dmAction(hv, { type: "spawn", templ: t, pos: { x: 15, y: 9 } } as any).ok));
  check("no template is called 'elemental' (that name is Muddle's earth spirit: its picture and its sound)", !TEMPLATES.elemental && !!TEMPLATES.earthel && !!TEMPLATES.fireel);
}

// ================================================================ 3. each creature
{
  // ---- dust mephit
  let g = fight();
  const c = clearing(g);
  const mp = put(g, "dustmephit", c);
  beginCombat(g);
  check("a dust mephit flies: the open sand is nothing to it", isFinite(stepCost(g, mp, 0, 0)));
  const k = hero(g, "knife"), z = hero(g, "zaxon"), f = hero(g, "fahar");
  k.pos = { x: c.x + 1, y: c.y }; z.pos = { x: c.x - 1, y: c.y }; f.pos = { x: c.x + 2, y: c.y + 2 };
  k.save = -50; z.save = 50; f.save = -50;
  const before = hitBonus(g, k, mp);
  damage(g, k, mp, 999, "slashing");
  check("when it dies it bursts into grit: a hero beside it who fails the save is blinded, one who saves is not, one 2 tiles off is out of it", k.status.blinded > 0 && !z.status.blinded && !f.status.blinded && g.log.some((l) => /bursts into a cloud of grit/.test(l)));
  const other = put(g, "magmin", { x: c.x, y: c.y - 2 });
  check("blinded is 4 worse to hit", hitBonus(g, k, other) === before - 4, `${before} -> ${hitBonus(g, k, other)}`);
  endPlayersPhase(g); endDmPhase(g);
  check("it lasts through their next turn", k.status.blinded === 1);
  endPlayersPhase(g); endDmPhase(g);
  check("and then clears", !k.status.blinded);

  // ---- magmin
  g = fight();
  const c2 = clearing(g);
  const mg = put(g, "magmin", c2);
  beginCombat(g);
  const k2 = hero(g, "knife"), z2 = hero(g, "zaxon");
  check("a magmin is immune to fire and hurt half as much again by cold", damage(g, k2, mg, 20, "fire") === 0 && damage(g, k2, mg, 10, "cold") === 15);
  k2.pos = { x: c2.x + 1, y: c2.y }; z2.pos = { x: c2.x - 1, y: c2.y };
  endPlayersPhase(g);
  let lit = false;
  for (let rng = 1; rng <= 30 && !lit; rng++) { g.rngState = rng; mg.actions = 1; delete k2.status.burning; act(g, mg, "magminTouch", { targetUnit: "knife" }); lit = !!k2.status.burning; }
  check("its touch sets a hero alight: burning for two rounds", lit && k2.status.burning === 2);
  mg.hp = mg.maxHp;
  k2.save = -50; z2.save = 50;
  const kh = k2.hp, zh = z2.hp;
  damage(g, null, mg, 999, "slashing");
  const kLost = kh - k2.hp, zLost = zh - z2.hp;
  check("when it dies it goes up: 2d6 fire to heroes beside it, half for one who saves", kLost >= 2 && kLost <= 12 && zLost === Math.floor(kLost / 2) && g.log.some((l) => /goes up like a dropped lamp/.test(l)), `${kLost} / ${zLost}`);

  // ---- fire elemental
  g = fight();
  const c3 = clearing(g);
  const fe = put(g, "fireel", c3);
  beginCombat(g);
  const k3 = hero(g, "knife"), f3 = hero(g, "fahar");
  check("a fire elemental: fire does nothing to it, cold hurts it half as much again", damage(g, k3, fe, 40, "fire") === 0 && damage(g, k3, fe, 10, "cold") === 15 && TEMPLATES.fireel.resist!.fire === 0);
  k3.pos = { x: c3.x + 1, y: c3.y };
  let scalds = 0, landed = 0, okDice = true;
  for (let rng = 1; rng <= 12; rng++) {
    g.rngState = rng; fe.hp = fe.maxHp; k3.hp = k3.maxHp; k3.actions = 1;
    const n0 = g.log.length;
    act(g, k3, "sword", { targetUnit: fe.id });
    const lines = g.log.slice(n0);
    const hit = lines.filter((l) => /^Knife Handle hits Fire Elemental for \d+ (slashing|piercing)/.test(l)).length;
    const burn = lines.filter((l) => /Fire Elemental's heat hits Knife Handle for (\d+) fire/.test(l));
    landed += hit; scalds += burn.length;
    for (const b of burn) { const n = parseInt(/for (\d+) fire/.exec(b)![1], 10); if (n < 1 || n > 6) okDice = false; }
  }
  check("whoever strikes it hand to hand is burned for " + SCALD + ", once for each blow that lands", landed > 0 && scalds === landed && okDice, `${landed} blows, ${scalds} burns`);
  f3.pos = { x: c3.x - 4, y: c3.y };
  let shotHurt = false;
  for (let rng = 1; rng <= 8; rng++) { g.rngState = rng; fe.hp = fe.maxHp; f3.actions = 1; const h0 = f3.hp; act(g, f3, "rifle", { targetUnit: fe.id }); if (f3.hp < h0) shotHurt = true; }
  check("a shot from a distance costs the shooter nothing", !shotHurt);
  {
    const s = fight();
    const { H, F } = rail(s);
    const e = put(s, "fireel", F, true);
    beginCombat(s);
    const kk = hero(s, "knife");
    kk.pos = { ...H };
    const gold0 = s.ledger.gold;
    act(s, kk, "shove", { targetUnit: e.id });
    check("thrown into the open sand a fire elemental is smothered: gone, purse and all", !enemies(s).includes(e) && s.ledger.gold === gold0 && s.log.some((l) => /Fire Elemental goes into the open sand and is gone/.test(l)), JSON.stringify(e.pos));
  }

  // ---- earth elemental
  {
    const s = fight();
    const { H, F } = rail(s);
    const e = put(s, "earthel", F);
    beginCombat(s);
    const kk = hero(s, "knife");
    kk.pos = { ...H };
    act(s, kk, "shove", { targetUnit: e.id });
    check("an earth elemental thrown into the open sand just stands in it: it wades, and it is too heavy to go far", enemies(s).includes(e) && e.hp > 0 && Math.max(Math.abs(e.pos.x - F.x), Math.abs(e.pos.y - F.y)) <= 2, JSON.stringify([F, e.pos]));
    check("it walks the open sand as it likes; a salamander cannot", isFinite(stepCost(s, e, 0, 0)) && !isFinite(stepCost(s, put(s, "salamander", clearing(s)), 0, 0)));
  }
  g = fight();
  const c4 = clearing(g);
  const ee = put(g, "earthel", c4);
  beginCombat(g);
  const k4 = hero(g, "knife"), z4 = hero(g, "zaxon"), f4 = hero(g, "fahar");
  k4.pos = { x: c4.x + 1, y: c4.y }; z4.pos = { x: c4.x - 2, y: c4.y }; f4.pos = { x: c4.x, y: c4.y + 2 };
  k4.save = -50; z4.save = 50; f4.save = -50;
  endPlayersPhase(g);
  const hp4 = [k4.hp, z4.hp, f4.hp];
  const tr = act(g, ee, "tremor");
  check("Tremor: every hero within 2 is hurt, half on a save, and those who fail are on the ground", tr.ok && k4.hp < hp4[0] && f4.hp < hp4[2] && z4.hp < hp4[1] && hp4[1] - z4.hp === Math.floor((hp4[0] - k4.hp) / 2) && k4.status.prone > 0 && f4.status.prone > 0 && !z4.status.prone, tr.error);
  check("once a fight", !act(g, ee, "tremor").ok && ABILITIES.tremor.uses === 1);
  check("two slams a turn", ABILITIES.stoneSlam.param.hits === 2);

  // ---- xorn
  g = fight();
  const c5 = clearing(g);
  const xo = put(g, "xorn", c5, true);
  beginCombat(g);
  endPlayersPhase(g);
  check("on its feet a xorn cannot walk the open sand", !isFinite(stepCost(g, xo, 0, 0)));
  check("it sinks into the rock", act(g, xo, "burrow").ok && !!xo.burrowed);
  check("under the ground it keeps to the rock: no way through open sand", !isFinite(stepCost(g, xo, 0, 0)) && isFinite(stepCost(g, xo, c5.x + 1, c5.y)));
  endDmPhase(g);
  const k5 = hero(g, "knife");
  k5.pos = { x: c5.x + 1, y: c5.y };
  check("nothing can reach it down there", /underground/.test(act(g, k5, "sword", { targetUnit: xo.id }).error ?? ""));
  endPlayersPhase(g);
  const r5 = act(g, xo, "xornClaws", { targetUnit: "knife" });
  check("it comes up under someone with three blows", r5.ok && !xo.burrowed && ABILITIES.xornClaws.param.hits === 3, r5.error);
  const items0 = g.room!.items.length;
  damage(g, k5, xo, 999, "slashing");
  const gem = g.room!.items.find((i) => i.pos.x === c5.x && i.pos.y === c5.y);
  check("a xorn the DM placed leaves a gemstone where it dies", g.room!.items.length === items0 + 1 && gem?.kind === "gem" && !!gem.gem && g.log.some((l) => /A gemstone rolls out/.test(l)));
  const x2 = put(g, "xorn", { x: c5.x, y: c5.y - 2 });
  damage(g, k5, x2, 999, "slashing");
  check("one that carried nothing (not bought by the DM) leaves none", g.room!.items.length === items0 + 1);
  {
    const s = fight();
    const { H, F } = rail(s);
    const e = put(s, "xorn", F, true);
    beginCombat(s);
    const kk = hero(s, "knife");
    kk.pos = { ...H };
    act(s, kk, "shove", { targetUnit: e.id });
    check("thrown into the open sand a xorn is gone, and its gem with it", !enemies(s).includes(e) && s.log.some((l) => /Xorn goes into the open sand and is gone/.test(l)) && !s.log.some((l) => /A gemstone rolls out/.test(l)));
  }

  // ---- salamander
  g = fight();
  const c6 = clearing(g);
  const sa = put(g, "salamander", c6);
  beginCombat(g);
  const k6 = hero(g, "knife");
  k6.pos = { x: c6.x + 2, y: c6.y };
  endPlayersPhase(g);
  check("a salamander's spear reaches 2 tiles", act(g, sa, "hotSpear", { targetUnit: "knife" }).ok);
  sa.actions = 1;
  check("its tail does not: the coil needs a hero beside it", /range/i.test(act(g, sa, "tailCoil", { targetUnit: "knife" }).error ?? ""));
  k6.pos = { x: c6.x + 1, y: c6.y };
  k6.save = -50;
  sa.actions = 1;
  const h6 = k6.hp;
  const tc = act(g, sa, "tailCoil", { targetUnit: "knife" });
  check("Tail Coil: fire, and held fast; the journal says by what", tc.ok && k6.hp < h6 && k6.status.restrained > 0 && g.log.some((l) => /The salamander's coils hold Knife Handle fast/.test(l)), tc.error);
  check("twice a fight", ABILITIES.tailCoil.uses === 2 && sa.uses.tailCoil === 1);

  // ---- left to themselves
  g = fight();
  const c7 = clearing(g);
  const s7 = put(g, "salamander", c7);
  beginCombat(g);
  const k7 = hero(g, "knife");
  for (const h of heroes(g)) if (h !== k7) h.pos = { ...g.room!.start[heroes(g).indexOf(h)] };
  k7.pos = { x: c7.x + 1, y: c7.y };
  endPlayersPhase(g);
  autoActUnit(g, s7);
  check("left to itself a salamander coils the hero beside it", s7.uses.tailCoil === 1, JSON.stringify(s7.uses));
  g = fight();
  const c8 = clearing(g);
  const e8 = put(g, "earthel", c8);
  beginCombat(g);
  hero(g, "knife").pos = { x: c8.x + 1, y: c8.y }; hero(g, "zaxon").pos = { x: c8.x - 1, y: c8.y };
  endPlayersPhase(g);
  autoActUnit(g, e8);
  check("left to itself an earth elemental shakes the ground when two heroes are near, then slams", e8.uses.tremor === 0 && e8.actions === 0, JSON.stringify([e8.uses, e8.actions]));
}

// ================================================================ 4. how it ends
{
  const g = fight();
  const c = clearing(g);
  const e = put(g, "magmin", c, true);
  beginCombat(g);
  const reag = g.campaign.inventory.reagents, done = g.campaign.delvesCompleted;
  const gemsBefore = Object.values(g.campaign.inventory.gems).reduce((a: number, b: any) => a + b, 0);
  damage(g, hero(g, "fahar"), e, 999, "piercing");
  checkEnd(g);
  check("with the last of them dead the fight is won: not a delve, nothing for the hive to learn, no reagents", g.phase === "delveEnd" && g.delve!.result === "victory" && g.delve!.pending.length === 0 && g.campaign.delvesCompleted === done && g.campaign.inventory.reagents === reag);
  const gemsAfter = Object.values(g.campaign.inventory.gems).reduce((a: number, b: any) => a + b, 0);
  check("the party goes home with the three gemstones that lay in the rock", gemsAfter === gemsBefore + 3, `${gemsBefore} -> ${gemsAfter}`);
  check("the journal ends on the rock", g.log.some((l) => /rubble and cooling slag/.test(l)) && !g.log.some((l) => /delve is won|deck is yours/.test(l)));
  const l = fight();
  put(l, "magmin", clearing(l));
  beginCombat(l);
  for (const x of heroes(l)) damage(l, null, x, 9999, "bludgeoning");
  for (const x of heroes(l)) if (!x.down) damage(l, null, x, 9999, "bludgeoning");
  checkEnd(l);
  check("and a lost one ends there too", l.phase === "delveEnd" && l.delve!.result === "defeat" && l.log.some((x) => /The outcropping keeps what it has/.test(x)));
}

// ================================================================ 5. whole fights, played by bots
{
  const runs = parseInt(process.argv[2] ?? "30", 10);
  const earth = ["dustmephit", "xorn", "earthel"], fire = ["magmin", "salamander", "fireel"];
  for (const [label, party, pool] of [["all six", MAIN, ROSTER], ["earth only", MAIN, earth], ["fire only", MAIN, fire], ["all six, no Zaxon or Zidrani", ["knife", "fahar", "borc", "muddle"], ROSTER]] as [string, string[], string[]][]) {
    let won = 0, rounds = 0, stuck = 0, downs = 0, sunkN = 0;
    for (let n = 0; n < runs; n++) {
      const g = newGame();
      g.rngState = 500 + n * 19;
      startSurface(g, "outcrop", party, 300 + n);
      const r = g.room!;
      const spot = () => { for (let i = 0; i < 60; i++) { const p = { x: 10 + Math.floor(rand(g) * 18), y: 1 + Math.floor(rand(g) * 17) }; if (floor(g, p) && !g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y)) return p; } return null; };
      let guard = 0;
      while (g.budget >= 2 && guard++ < 60) { const p = spot(); if (p) dmAction(g, { type: "spawn", templ: pick(g, pool), pos: p } as any); }
      beginCombat(g);
      let t = 0;
      while (g.phase !== "delveEnd" && t++ < 400) {
        if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
        else if (g.phase === "dm") {
          const free = r.mouths.find((m) => !g.units.some((u) => u.pos.x === m.x && u.pos.y === m.y));
          if (free && g.budget >= 2) dmAction(g, { type: "spawn", templ: pool.includes("magmin") ? "magmin" : "dustmephit", pos: free } as any);
          autoActAll(g); endDmPhase(g);
        } else break;
      }
      if (g.phase !== "delveEnd") { stuck++; continue; }
      if (g.delve!.result === "victory") won++;
      rounds += g.round;
      downs += Object.values(g.ledger.heroStats).reduce((a, s) => a + s.downs, 0);
      sunkN += g.log.filter((l) => /goes into the open sand and is gone/.test(l)).length;
    }
    console.log(`bot outcropping fights (${label}): won ${won}/${runs}, ${(rounds / Math.max(1, runs - stuck)).toFixed(1)} rounds, heroes downed ${(downs / runs).toFixed(1)} a fight, creatures lost to the sand ${(sunkN / runs).toFixed(1)} a fight`);
    check(`every bot outcropping fight comes to an end (${label})`, stuck === 0, stuck + " stuck");
  }
}

// ================================================================ the Warden at the edge (the review of 2026-12-28)
{
  const g = fight(MAIN, 5, 7);
  const r = g.room!;
  // rock with open sand to its east, for the Warden to stand on
  let at: Pos | null = null;
  for (let y = 1; y < r.h - 1 && !at; y++) for (let x = r.w - 4; x > 8 && !at; x--) {
    if (tile(g, { x, y }).t === "sand" && tile(g, { x: x + 1, y }).t === "dune" && tile(g, { x: x + 2, y }).t === "dune" && tile(g, { x: x - 1, y }).t === "sand" && tile(g, { x: x - 2, y }).t === "sand"
      && !g.units.some((u) => u.pos.x >= x - 2 && u.pos.x <= x && u.pos.y === y)) at = { x, y };
  }
  const sp = at ? dmAction(g, { type: "spawn", templ: "warden", pos: at } as any) : { ok: false, error: "no such rock" };
  const w = enemies(g).find((e) => e.templ === "warden");
  check("(the Warden stands at the edge of an outcropping)", sp.ok && !!w, sp.error);
  if (w && at) {
    beginCombat(g);
    w.program = [];
    endPlayersPhase(g);
    const q = act(g, w, "progMarch", { target: { x: at.x + 3, y: at.y } });
    check("it will not be told to march off the edge", !q.ok && /sand/i.test(q.error ?? "") && !w.program?.length, q.error ?? "queued");
    // one step back from the edge, a march toward the sand stops at the last rock
    w.pos = { x: at.x - 2, y: at.y };
    const q2 = act(g, w, "progMarch", { target: { x: at.x + 3, y: at.y } });
    const line = w.program?.[0]?.tiles ?? [];
    check("a march toward the sand is locked to the rock, and stops at the edge", q2.ok && line.length === 2 && line.every((p) => tile(g, p).t !== "dune"), [q2.error, JSON.stringify(line)].join());
    // a line locked by an older save, running out over the sand
    w.program = [{ id: "progMarch", dir: 0, tiles: [1, 2, 3, 4].map((i) => ({ x: at!.x - 2 + i, y: at!.y })), end: { x: at.x + 2, y: at.y } } as any];
    endDmPhase(g);
    for (const h of liveHeroes(g)) applyAction(g, h.id, { type: "endTurn", unit: h.id } as any);
    if (g.phase === "players") endPlayersPhase(g);
    check("...and a line that does run out over the sand is walked only as far as the rock goes", enemies(g).includes(w) && tile(g, w.pos).t !== "dune" && w.pos.y === at.y && w.pos.x <= at.x, JSON.stringify(w.pos) + " " + tile(g, w.pos).t);
  }
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
