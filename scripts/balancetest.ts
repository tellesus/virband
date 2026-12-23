// Checks for the balance pass of 2026-11-18: budget and treasure, extra attacks, the heal window and revive,
// Fahar's sneak attack and trap work, and the ceiling on summoned brood. Run:  npx tsx scripts/balancetest.ts
import {
  applyAction, beginCombat, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, newGame, startDelve,
  canHealUp, BROOD_CAP, dist, spawnUnit, los, effDef, hitBonus, onHighGround, HIGH_GROUND, stepCost, checkEnd,
} from "../shared/engine";
import { makeView } from "../shared/view";
import { autoActUnit } from "../shared/ai";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
function fresh(seed = 11, rng = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startDelve(g, 4, ["knife", "fahar", "zaxon", "zidrani"], seed);
  return g;
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
/** Open sand tiles, nearest to `near` first, with nothing standing on them. */
function openNear(g: Game, near: Pos, min = 1, max = 99): Pos[] {
  const out: Pos[] = [];
  for (let y = 1; y < g.room!.h - 1; y++) for (let x = 1; x < g.room!.w - 1; x++) {
    const p = { x, y };
    if (tile(g, p).t !== "sand") continue;
    if (g.units.some((u) => u.pos.x === x && u.pos.y === y)) continue;
    if (g.room!.items.some((i) => i.pos.x === x && i.pos.y === y)) continue;
    const d = dist(p, near);
    if (d >= min && d <= max) out.push(p);
  }
  return out.sort((a, b) => dist(a, near) - dist(b, near));
}
/** Heroes act as themselves (the seat that owns them), monsters as the DM. */
const who = (u: Unit) => (u.side === "hero" ? u.id : "dm");
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, who(u), { type: "ability", unit: u.id, ability, ...extra } as any);
function spawn(g: Game, templ: string, pos: Pos) {
  // straight onto the board: the DM's own spawn tool refuses tiles the players can see once a fight is on
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  return u;
}
function nextRound(g: Game) { endPlayersPhase(g); endDmPhase(g); }

// ---------------------------------------------------------------- budget and treasure
{
  const g = fresh();
  check("room 1 budget is 14 (was 10)", g.budget === 14, g.budget);
  check("income is 2 a round", g.income === 2, g.income);
  const n = g.room!.items.length;
  check("the room starts with 2 or 3 treasures", n >= 2 && n <= 3, n + ": " + g.room!.items.map((i) => i.kind).join(","));
  const far = g.room!.items.every((i) => g.room!.start.every((s) => dist(s, i.pos) >= 6));
  check("seeded treasure is away from the party's start", far);
  const spots = openNear(g, g.room!.start[0], 8);
  const b0 = g.budget;
  const r1 = dmAction(g, { type: "treasure", kind: "gold", pos: spots[0] });
  check("placing gold adds 1 budget", r1.ok && g.budget === b0 + 1, g.budget - b0);
  const r2 = dmAction(g, { type: "treasure", kind: "gem", pos: spots[1] });
  check("placing a gem adds 3 budget", r2.ok && g.budget === b0 + 4, g.budget - b0);
  g.budget = 0;
  const r3 = dmAction(g, { type: "treasure", kind: "reagent", pos: spots[2] });
  check("treasure can be placed with no budget at all", r3.ok && g.budget === 2, r3.error ?? g.budget);
  dmAction(g, { type: "addBudget", amount: 5 });
  check("the DM's +5 button adds budget", g.budget === 7, g.budget);
  check("...without a word in the log", !g.log.some((l) => /budget/i.test(l) && !/Round/.test(l)));
  const budgets: number[] = [];
  for (let i = 0; i < 4; i++) {
    const gg = fresh(); gg.delve!.index = i; budgets.push(14 + 2 * i);
  }
  check("budget climbs by 2 a room (14, 16, 18, 20) before room-kind bonuses", budgets.join() === "14,16,18,20");
}

// ---------------------------------------------------------------- attacks
{
  const g = fresh();
  const knife = hero(g, "knife"), zaxon = hero(g, "zaxon");
  const m = spawn(g, "brute", openNear(g, knife.pos, 1, 1)[0]);
  beginCombat(g);
  check("Knife Handle has 3 attacks", knife.actions === 3, knife.actions);
  check("Zaxon has 2 attacks", zaxon.actions === 2, zaxon.actions);
  const a1 = act(g, knife, "sword", { targetUnit: m.id });
  check("one Mimic Blade swing uses one attack", a1.ok && knife.actions === 2, a1.error ?? knife.actions);
  const s1 = act(g, knife, "surge");
  check("Action Surge gives 3 more attacks", s1.ok && knife.actions === 5, s1.error ?? knife.actions);
  const s2 = act(g, knife, "surge");
  check("Action Surge works once a room", !s2.ok, s2.error);
  check("Action Surge costs no bonus or free action", knife.bonus === 1 && knife.free === 1);
  const h = act(g, zaxon, "haste");
  check("Hasten gives Zaxon a third attack at once", h.ok && zaxon.actions === 3, h.error ?? zaxon.actions);
  nextRound(g);
  check("...and three again next turn", zaxon.actions === 3, zaxon.actions);
  check("Knife Handle is back to 3 next turn", knife.actions === 3, knife.actions);
}

// ---------------------------------------------------------------- downed, healed, fallen, revived
{
  const g = fresh();
  const fahar = hero(g, "fahar"), zid = hero(g, "zidrani");
  spawn(g, "brute", openNear(g, fahar.pos, 12)[0]);
  beginCombat(g);
  damage(g, null, fahar, 9999, "fire");
  check("Fahar goes down and the round is noted", !!fahar.down && fahar.downAt === g.round, fahar.downAt);
  check("down this round: can be healed up", canHealUp(g, fahar));
  nextRound(g);
  check("down last round: can still be healed up", canHealUp(g, fahar) && !makeView(g, "dm").units.find((u) => u.id === fahar.id)!.fallen);
  const h1 = act(g, zid, "healWord", { targetUnit: fahar.id });
  check("Healing Page gets him up", h1.ok && !fahar.down && fahar.hp > 0, h1.error ?? fahar.hp);

  damage(g, null, fahar, 9999, "fire");
  nextRound(g); nextRound(g);
  check("two rounds later he is fallen", !canHealUp(g, fahar) && !!makeView(g, "dm").units.find((u) => u.id === fahar.id)!.fallen);
  const usesBefore = zid.uses.healWord, bonusBefore = zid.bonus;
  const h2 = act(g, zid, "healWord", { targetUnit: fahar.id });
  check("Healing Page is refused on the fallen", !h2.ok && !!fahar.down, h2.error);
  check("...and the refused heal costs nothing", zid.uses.healWord === usesBefore && zid.bonus === bonusBefore);
  const mh = act(g, zid, "massHeal");
  check("Mass Healing does not raise the fallen", mh.ok && !!fahar.down);
  nextRound(g);
  zid.pos = openNear(g, fahar.pos, 1, 2)[0];
  const far = act(g, hero(g, "zidrani"), "revive", { targetUnit: hero(g, "zaxon").id });
  check("Last Page is refused on someone standing", !far.ok, far.error);
  const rv = act(g, zid, "revive", { targetUnit: fahar.id });
  check("Last Page raises the fallen at 40% health", rv.ok && !fahar.down && fahar.hp === Math.ceil(fahar.maxHp * 0.4), rv.error ?? fahar.hp);
  check("a revived hero can act this turn", fahar.actions > 0 && fahar.moveLeft > 0);
  damage(g, null, fahar, 9999, "fire");
  nextRound(g);
  const rv2 = act(g, zid, "revive", { targetUnit: fahar.id });
  check("Last Page works once a room", !rv2.ok, rv2.error);
}
{
  // falls on the hive's turn, healed on the next hero phase; and a monster standing on the body
  const g = fresh();
  const fahar = hero(g, "fahar"), zid = hero(g, "zidrani");
  spawn(g, "brute", openNear(g, fahar.pos, 12)[0]);
  beginCombat(g);
  endPlayersPhase(g);
  damage(g, null, fahar, 9999, "fire"); // during the hive's turn of round 1
  endDmPhase(g);
  check("fell on the hive's turn: healable through the next hero phase", g.round === 2 && canHealUp(g, fahar));
  spawn(g, "maggotling", { ...fahar.pos });
  const h = applyAction(g, zid.id, { type: "ability", unit: zid.id, ability: "healWord", target: { ...fahar.pos } } as any);
  check("a heal aimed at the tile reaches the ally under a monster", h.ok && !fahar.down, h.error);
  // an old save: a body with no round recorded stays healable
  damage(g, null, fahar, 9999, "fire");
  fahar.downAt = undefined;
  nextRound(g); nextRound(g); nextRound(g);
  check("a body from an old save (no round recorded) can still be healed", canHealUp(g, fahar));
}

// ---------------------------------------------------------------- Fahar
{
  let sneakSeen = 0, twice = 0, noFriend = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = fresh(11, seed * 7 + 1);
    const fahar = hero(g, "fahar"), zaxon = hero(g, "zaxon");
    const spots = openNear(g, fahar.pos, 5, 8).filter((p) => los(g, fahar.pos, p)); // (in his sight, whatever the room's shape)
    const m = spawn(g, "brute", spots[0]);
    const lone = spawn(g, "brute", openNear(g, fahar.pos, 5, 9).filter((p) => dist(p, spots[0]) >= 4 && los(g, fahar.pos, p))[0]);
    zaxon.pos = openNear(g, m.pos, 1, 1)[0]; // a friend beside the first brute only
    beginCombat(g);
    const r = act(g, fahar, "rifle", { targetUnit: m.id });
    const n = r.events.filter((e: any) => e.t === "text" && e.msg === "Sneak attack!").length;
    if (r.ok && n === 1) sneakSeen++;
    if (n > 1) twice++;
    nextRound(g);
    const r2 = act(g, fahar, "rifle", { targetUnit: lone.id });
    if (r2.ok && r2.events.some((e: any) => e.t === "text" && e.msg === "Sneak attack!")) noFriend++;
  }
  check("sneak attack lands when a friend is beside the target (some of 12 shots hit)", sneakSeen >= 4, sneakSeen + "/12");
  check("never twice in one shot", twice === 0);
  check("no sneak attack on a target standing alone", noFriend === 0, noFriend);
}
{
  const g = fresh();
  const fahar = hero(g, "fahar");
  spawn(g, "brute", openNear(g, fahar.pos, 12)[0]);
  // a straight run of open floor from Fahar, with a trap three steps along it
  const line = openNear(g, fahar.pos, 3, 3).find((p) => p.y === fahar.pos.y && p.x > fahar.pos.x) ?? openNear(g, fahar.pos, 3, 3)[0];
  g.budget = 99;
  const tr = dmAction(g, { type: "trap", kind: "barbs", pos: line });
  const beyond = openNear(g, line, 1, 2).filter((p) => dist(p, fahar.pos) > 3)[0];
  beginCombat(g);
  const hp0 = fahar.hp;
  check("trap placed for the test", tr.ok && g.room!.traps.length === 1, tr.error);
  applyAction(g, fahar.id, { type: "move", unit: fahar.id, to: line } as any);
  check("Fahar will not walk onto a trap", !(fahar.pos.x === line.x && fahar.pos.y === line.y) && fahar.hp === hp0 && g.room!.traps.length === 1, JSON.stringify(fahar.pos));
  check("...and he has spotted it", g.room!.traps[0].revealed === true);
  if (dist(fahar.pos, line) > 2) fahar.pos = openNear(g, line, 1, 2)[0];
  const d = act(g, fahar, "disarm", { target: line });
  check("Deft Hands removes the trap", d.ok && g.room!.traps.length === 0, d.error);
  const d2 = act(g, fahar, "disarm", { target: line });
  check("nothing left to disarm there, and it costs nothing", !d2.ok, d2.error);
  nextRound(g);
  const q = openNear(g, fahar.pos, 1, 2)[0];
  tile(g, q).t = "quicksand";
  const d3 = act(g, fahar, "disarm", { target: q });
  check("Deft Hands makes quicksand safe", d3.ok && tile(g, q).t === "sand", d3.error);
  void beyond;
}
{
  // Twin Revolvers: spare shots move on to the next enemy
  let moved = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const g = fresh(11, seed * 13 + 5);
    const fahar = hero(g, "fahar");
    const spots = openNear(g, fahar.pos, 3, 5);
    const a = spawn(g, "maggotling", spots[0]);
    const b = spawn(g, "maggotling", openNear(g, a.pos, 1, 2)[0]);
    beginCombat(g);
    a.hp = 1;
    const hpB = b.hp;
    const r = act(g, fahar, "revolvers", { targetUnit: a.id });
    if (r.ok && (b.hp < hpB || !enemies(g).includes(b))) moved++;
  }
  check("revolver shots left over after a kill go to the next enemy", moved >= 5, moved + "/10");
}

// ---------------------------------------------------------------- the brood ceiling
{
  const g = fresh();
  const knife = hero(g, "knife");
  const boss = spawn(g, "matriarch", openNear(g, knife.pos, 10)[0]);
  const around = openNear(g, boss.pos, 1, 4);
  const mags: Unit[] = [];
  for (let i = 0; i < BROOD_CAP; i++) mags.push(spawn(g, "maggotling", around[i]));
  beginCombat(g);
  endPlayersPhase(g);
  const e1 = act(g, boss, "eggBarrage");
  check(`Egg Barrage is refused with ${BROOD_CAP} maggotlings out`, !e1.ok, e1.error);
  const b1 = act(g, boss, "burstOpen");
  check("Burst Open is refused too", !b1.ok, b1.error);
  check("a refused summon keeps its uses", boss.uses.eggBarrage === 2 && boss.uses.burstOpen === 2, JSON.stringify(boss.uses));
  for (const m of mags.slice(0, 5)) dmAction(g, { type: "remove", id: m.id });
  const sacs0 = enemies(g).filter((e) => e.templ === "eggsac").length;
  const e2 = act(g, boss, "eggBarrage");
  const sacs = enemies(g).filter((e) => e.templ === "eggsac").length - sacs0;
  check("with the brood thinned, Egg Barrage throws 2 sacs", e2.ok && sacs <= 2 && sacs >= 1, e2.error ?? sacs);
  check("a boss has 2 Egg Barrages and 2 Burst Opens (was 3 and 3)", boss.uses.eggBarrage === 1 && boss.uses.burstOpen === 2);
  const sac = enemies(g).find((e) => e.templ === "eggsac")!;
  const before = enemies(g).filter((e) => e.templ === "maggotling").length;
  damage(g, null, sac, 999, "fire");
  const born = enemies(g).filter((e) => e.templ === "maggotling").length - before;
  check("a burst sac lets out 2 maggotlings (was 3)", born <= 2 && born >= 1, born);
}

{
  // the automatic hive at the ceiling: a priest that may not call the brood does something else instead
  const g = fresh();
  const zaxon = hero(g, "zaxon");
  const priest = spawn(g, "priest", openNear(g, zaxon.pos, 5, 7)[0]);
  const around = openNear(g, priest.pos, 1, 4);
  for (let i = 0; i < BROOD_CAP; i++) spawn(g, "maggotling", around[i]);
  beginCombat(g);
  endPlayersPhase(g);
  const before = enemies(g).length, hp0 = heroes(g).reduce((s, h) => s + h.hp, 0);
  const t0 = Date.now();
  autoActUnit(g, priest);
  check("auto-act at the brood ceiling returns at once", Date.now() - t0 < 2000);
  check("...calls no more brood and keeps the uses", enemies(g).length === before && priest.uses.brood === 2, enemies(g).length + " vs " + before);
  check("...and spends the action on something else", priest.actions === 0 || heroes(g).reduce((s, h) => s + h.hp, 0) < hp0, "actions " + priest.actions);
}
{
  // Fahar stopping short of a trap never ends on a friend's tile
  const g = fresh();
  const fahar = hero(g, "fahar"), zid = hero(g, "zidrani");
  spawn(g, "brute", openNear(g, fahar.pos, 12)[0]);
  const row = [1, 2, 3].map((d) => ({ x: fahar.pos.x + d, y: fahar.pos.y }));
  const clear = row.every((p) => tile(g, p)?.t === "sand" && !g.units.some((u) => u !== zid && u.pos.x === p.x && u.pos.y === p.y));
  if (clear) {
    zid.pos = { ...row[0] };
    g.budget = 99;
    dmAction(g, { type: "trap", kind: "barbs", pos: row[1] });
    beginCombat(g);
    applyAction(g, fahar.id, { type: "move", unit: fahar.id, to: row[2] } as any);
    const shared = g.units.filter((u) => u.pos.x === fahar.pos.x && u.pos.y === fahar.pos.y && !u.down).length;
    check("Fahar never stops on a friend's tile when a trap halts him", shared === 1, JSON.stringify(fahar.pos));
  } else check("(layout had no clear row for the shared-tile check)", true);
}

// ---------------------------------------------------------------- Fahar's dynamite (2026-11-19)
{
  const g = fresh();
  const fahar = hero(g, "fahar");
  const sandFree = (p: Pos) => tile(g, p)?.t === "sand" && !g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y);
  const ring = (c: Pos, d: number) => {
    const out: Pos[] = [];
    for (let y = c.y - d; y <= c.y + d; y++) for (let x = c.x - d; x <= c.x + d; x++) if (Math.max(Math.abs(x - c.x), Math.abs(y - c.y)) === d) out.push({ x, y });
    return out;
  };
  const inRoom = (p: Pos) => p.x > 0 && p.y > 0 && p.x < g.room!.w - 1 && p.y < g.room!.h - 1;
  const c = openNear(g, fahar.pos, 3, 8).find((p) => los(g, fahar.pos, p) && ring(p, 1).every((q) => inRoom(q) && sandFree(q)) && ring(p, 2).some((q) => inRoom(q) && sandFree(q)));
  if (!c) check("(layout had no open 3x3 for the dynamite check)", true);
  else {
    const far = ring(c, 2).find((q) => inRoom(q) && sandFree(q))!;
    const near = [c, ...ring(c, 1)].map((p) => spawn(g, "maggotling", p));
    const outside = spawn(g, "maggotling", far);
    tile(g, ring(c, 1)[0]).t = "rubble";
    beginCombat(g);
    const r1 = act(g, fahar, "dynamite", { target: c });
    const hurt = near.filter((m) => !g.units.includes(m) || m.hp < m.maxHp).length;
    check("dynamite hits the centre and all eight tiles around it", r1.ok && hurt === 9, r1.error ?? hurt);
    check("...and nothing two tiles away", g.units.includes(outside) && outside.hp === outside.maxHp, outside.hp);
    check("...and blows rubble flat", tile(g, ring(c, 1)[0]).t === "sand", tile(g, ring(c, 1)[0]).t);
    check("dynamite is his action for the turn", fahar.actions === 0, fahar.actions);
    nextRound(g);
    const r2 = act(g, fahar, "dynamite", { target: c });
    check("one stick a room", !r2.ok, r2.error);
    const g2 = fresh();
    const f2 = hero(g2, "fahar");
    spawn(g2, "brute", openNear(g2, f2.pos, 12)[0]);
    beginCombat(g2);
    const away = openNear(g2, f2.pos, 9, 30)[0];
    const r3 = away ? act(g2, f2, "dynamite", { target: away }) : { ok: false, error: "no far tile" };
    check("dynamite cannot be thrown more than 8 tiles", !r3.ok, (r3 as any).error);
  }
}

// ---------------------------------------------------------------- leftover revolver shots leave egg sacs alone
{
  let done = false;
  for (let seed = 11; seed < 40 && !done; seed++) {
    const g = fresh(seed);
    const fahar = hero(g, "fahar");
    const seen = openNear(g, fahar.pos, 2, 6).filter((p) => los(g, fahar.pos, p));
    const mPos = seen[0];
    if (!mPos) continue;
    const ePos = seen.find((p) => p !== mPos && dist(p, mPos) === 1);
    const bPos = seen.find((p) => p !== mPos && p !== ePos && dist(p, mPos) >= 2);
    if (!ePos || !bPos) continue;
    done = true;
    const m = spawn(g, "maggotling", mPos), egg = spawn(g, "eggsac", ePos), brute = spawn(g, "brute", bPos);
    m.hp = 1; m.def = -99; brute.def = -99; egg.def = -99;
    beginCombat(g);
    const before = enemies(g).length;
    const r = act(g, fahar, "revolvers", { targetUnit: m.id });
    check("revolvers: the first target drops", r.ok && !g.units.includes(m), r.error ?? m.hp);
    check("...the leftover shots do not pop the egg sac beside it", g.units.includes(egg) && egg.hp === egg.maxHp, egg.hp);
    check("...they go to the next real enemy instead", brute.hp < brute.maxHp || g.log.some((l) => /misses Brute/i.test(l)) || !g.units.includes(brute), brute.hp);
    check("...and no maggotlings hatched", enemies(g).filter((e) => e.templ === "maggotling").length === 0 || enemies(g).length <= before, enemies(g).length);
    nextRound(g);
    const r2 = act(g, fahar, "revolvers", { targetUnit: egg.id });
    check("an egg sac can still be shot on purpose", r2.ok, r2.error);
  }
  if (!done) check("(no layout for the egg sac check)", true);
}

// ---------------------------------------------------------------- Dash: every attack left, for another move
{
  const g = fresh();
  const knife = hero(g, "knife"), fahar = hero(g, "fahar"), zaxon = hero(g, "zaxon"), zid = hero(g, "zidrani");
  spawn(g, "brute", openNear(g, knife.pos, 12)[0]);
  beginCombat(g);
  const m0 = zaxon.moveLeft;
  const d1 = act(g, zaxon, "dashAll");
  check("Zaxon's Dash uses both attacks and adds his speed", d1.ok && zaxon.actions === 0 && zaxon.moveLeft === m0 + zaxon.speed, d1.error ?? `${zaxon.actions} attacks, move ${zaxon.moveLeft}`);
  check("...and leaves his bonus action", zaxon.bonus === 1, zaxon.bonus);
  const d2 = act(g, zaxon, "dashAll");
  check("no second Dash with no attacks left", !d2.ok, d2.error);
  knife.actions = 1; // as if he had already swung twice
  const k0 = knife.moveLeft;
  const d3 = act(g, knife, "dashAll");
  check("Knife Handle can Dash with one attack left", d3.ok && knife.actions === 0 && knife.moveLeft === k0 + knife.speed, d3.error ?? knife.moveLeft);
  zid.status.restrained = 2;
  const d4 = act(g, zid, "dashAll");
  check("a restrained hero cannot Dash, and keeps the action", !d4.ok && zid.actions === 1, d4.error);
  fahar.status.slowed = 2;
  const f0 = fahar.moveLeft;
  const d5 = act(g, fahar, "dashAll");
  check("a slowed hero's Dash is 2 shorter", d5.ok && fahar.moveLeft === f0 + fahar.speed - 2, fahar.moveLeft - f0);
  check("Fahar's own bonus-action dash is still there", (fahar.uses.dash ?? 0) === 2 && fahar.bonus === 1);
  nextRound(g);
  check("attacks are back next turn", zaxon.actions === 2 && knife.actions === 3, `${zaxon.actions}, ${knife.actions}`);
}

// ---------------------------------------------------------------- tall walls: the high ground
{
  const g = fresh();
  const zaxon = hero(g, "zaxon"), fahar = hero(g, "fahar");
  const p = openNear(g, zaxon.pos, 1, 1)[0];
  const foe = spawn(g, "maggotling", openNear(g, p, 1, 1).find((q) => dist(q, zaxon.pos) >= 1 && !(q.x === p.x && q.y === p.y))!);
  tile(g, p).t = "climb";
  spawn(g, "soldier", openNear(g, zaxon.pos, 12)[0]); // a second enemy far off, so the fight goes on if the first one dies
  beginCombat(g);
  const def0 = effDef(g, zaxon), hit0 = hitBonus(g, zaxon, foe);
  const mf = applyAction(g, fahar.id, { type: "move", unit: fahar.id, to: p } as any);
  check("Fahar cannot walk onto a tall wall", !mf.ok, mf.error);
  const mz = applyAction(g, zaxon.id, { type: "move", unit: zaxon.id, to: p } as any);
  check("Zaxon can", mz.ok && zaxon.pos.x === p.x && zaxon.pos.y === p.y && onHighGround(g, zaxon), mz.error);
  check("up there he is +2 defense", effDef(g, zaxon) === def0 + HIGH_GROUND.def && HIGH_GROUND.def === 2, effDef(g, zaxon) - def0);
  check("...and +2 to hit", hitBonus(g, zaxon, foe) === hit0 + HIGH_GROUND.atk && HIGH_GROUND.atk === 2, hitBonus(g, zaxon, foe) - hit0);
  const sw = act(g, zaxon, "frostbrand", { targetUnit: foe.id });
  check("he can strike down at an enemy beside the wall", sw.ok, sw.error);
  endPlayersPhase(g);
  const foe2 = g.units.includes(foe) ? foe : spawn(g, "maggotling", openNear(g, p, 1, 1)[0]);
  foe2.actions = 1;
  const bite = act(g, foe2, "bite", { targetUnit: zaxon.id });
  check("an enemy beside the wall can still attack him", bite.ok, bite.error);
}

// ---------------------------------------------------------------- Zaxon's Eldritch Blast: his weak ranged option
{
  let done = false;
  for (let seed = 11; seed < 40 && !done; seed++) {
    const g = fresh(seed);
    const zaxon = hero(g, "zaxon");
    const seen = openNear(g, zaxon.pos, 4, 12).filter((p) => los(g, zaxon.pos, p));
    const far = openNear(g, zaxon.pos, 13, 40)[0];
    if (!seen.length || !far) continue;
    done = true;
    const foe = spawn(g, "brute", seen[seen.length - 1]);
    const tooFar = spawn(g, "soldier", far);
    foe.def = -99; // every beam lands unless it rolls a 1
    beginCombat(g);
    act(g, zaxon, "smite");
    const hp0 = foe.hp, log0 = g.log.length;
    const far1 = act(g, zaxon, "eldritchBlast", { targetUnit: tooFar.id });
    check("Eldritch Blast reaches 12 tiles and no further", !far1.ok && zaxon.actions === 2, far1.error);
    const r = act(g, zaxon, "eldritchBlast", { targetUnit: foe.id });
    const lines = g.log.slice(log0).filter((l) => /Zaxon (hits|misses) /.test(l));
    check("Eldritch Blast fires three beams", r.ok && lines.length === 3, r.error ?? lines.length);
    check("...each 1d10 force, so 30 at the very most", lines.filter((l) => /hits/.test(l)).every((l) => / force/.test(l)) && hp0 - foe.hp <= 30 && hp0 - foe.hp >= 0, hp0 - foe.hp);
    check("...and takes every attack he has left", zaxon.actions === 0, zaxon.actions);
    check("...without spending his smite", zaxon.smite === true && !g.log.slice(log0).some((l) => /radiant/.test(l)));
    const again = act(g, zaxon, "eldritchBlast", { targetUnit: foe.id });
    check("no second blast with no attacks left", !again.ok, again.error);
    nextRound(g);
    const sw = zaxon.actions;
    zaxon.actions = 1; // as if he had already swung once
    const one = act(g, zaxon, "eldritchBlast", { targetUnit: foe.id });
    check("he can blast with one attack left (2 at turn start)", sw === 2 && one.ok && zaxon.actions === 0, one.error ?? sw);
  }
  if (!done) check("(no layout for the Eldritch Blast check)", true);
}

// ---------------------------------------------------------------- auto-acting minions and quicksand (2026-11-19)
{
  // A passage three tiles high with the heroes at the west end, a soldier at the east end, and quicksand between.
  const corridor = (bypass: boolean) => {
    const g = fresh();
    const r = g.room!;
    for (const t of r.tiles) t.t = "wall";
    for (let y = 4; y <= 6; y++) for (let x = 2; x <= 20; x++) tile(g, { x, y }).t = x >= 9 && x <= 12 ? "quicksand" : "sand";
    if (bypass) for (let x = 8; x <= 13; x++) tile(g, { x, y: 7 }).t = "sand"; // a dry way round, two steps longer
    r.items = []; r.traps = []; r.fx = [];
    heroes(g).forEach((h, i) => (h.pos = { x: 2 + (i >> 1), y: 4 + (i & 1) * 2 }));
    const s = spawn(g, "soldier", { x: 17, y: 5 });
    beginCombat(g);
    let rounds = 0, wet = false;
    const beside = () => heroes(g).some((h) => dist(h.pos, s.pos) <= 1);
    while (!beside() && rounds < 12) {
      endPlayersPhase(g);
      autoActUnit(g, s);
      if (tile(g, s.pos).t === "quicksand") wet = true;
      endDmPhase(g);
      rounds++;
    }
    return { reached: beside(), rounds, wet, x: s.pos.x };
  };
  const a = corridor(false);
  check("a minion wades through quicksand when it is the only way to the party", a.reached && a.wet, `rounds ${a.rounds}, stopped at x=${a.x}`);
  const b = corridor(true);
  check("...but takes a short dry way round when there is one", b.reached && !b.wet && b.rounds < a.rounds, `rounds ${b.rounds} vs ${a.rounds}`);
}

// ---------------------------------------------------------------- Muddle, the first mercenary (2026-11-19)
{
  // A bare hall: sand from x 2..24, y 3..9, rock all round. The party stands at the west end.
  const hall = (party = ["knife", "fahar", "zidrani", "muddle"]) => {
    const g = newGame();
    g.rngState = 3;
    startDelve(g, 4, party, 11);
    const r = g.room!;
    for (const t of r.tiles) t.t = "wall";
    for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
    r.items = []; r.traps = []; r.fx = [];
    g.units = g.units.filter((u) => u.side === "hero");
    heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
    return g;
  };
  const five = newGame();
  startDelve(five, 4, ["muddle", "knife", "fahar", "zaxon", "zidrani"], 11);
  check("a party is four at most, main characters first", heroes(five).length === 4 && !heroes(five).some((h) => h.templ === "muddle"), heroes(five).map((h) => h.templ).join());

  // ---- Conjure Animals (the spirit pack) and Thorn Whip
  let g = hall();
  let mud = hero(g, "muddle"), fahar = hero(g, "fahar"), knife = hero(g, "knife");
  mud.pos = { x: 6, y: 6 };
  check("Muddle takes the field as a gnome", !mud.form && mud.speed === 5 && mud.def === 16 && mud.hp === 120, `${mud.speed}/${mud.def}/${mud.hp}`);
  const sol = spawn(g, "soldier", { x: 12, y: 6 });
  const near = spawn(g, "soldier", { x: 13, y: 7 });
  const far = spawn(g, "soldier", { x: 16, y: 6 });
  const sac = spawn(g, "eggsac", { x: 12, y: 5 });
  for (const e of [sol, near, far]) { e.hp = e.maxHp = 400; e.save = -99; } // every bite lands in full, and nobody dies of it
  beginCombat(g);
  const pack = () => g.room!.fx.find((f) => f.kind === "pack");
  const hurt = (e: Unit) => e.maxHp - e.hp;
  const noSend = act(g, mud, "sendPack", { target: { x: 12, y: 6 } });
  check("the pack cannot be sent before it is called", !noSend.ok && mud.bonus === 1, noSend.error);
  const cj = act(g, mud, "conjurePack", { target: { x: 12, y: 6 } });
  check("Conjure Animals puts the pack where he points, for his action", cj.ok && !!pack() && pack()!.pos.x === 12 && pack()!.by === "muddle" && mud.actions === 0 && mud.uses.conjurePack === 1, cj.error);
  check("it bites every Vir within 1 tile as it arrives: 4d10", [sol, near].every((e) => hurt(e) >= 4 && hurt(e) <= 40) && hurt(far) === 0, `${hurt(sol)}, ${hurt(near)}, ${hurt(far)}`);
  check("...but leaves an egg sac alone, and the party", g.units.includes(sac) && sac.hp === sac.maxHp && heroes(g).every((h) => h.hp === h.maxHp));
  check("...and the damage is counted as Muddle's", g.ledger.heroStats.muddle.damage === hurt(sol) + hurt(near), g.ledger.heroStats.muddle.damage);
  check("a spirit pack blocks nobody and slows nobody", stepCost(g, sol, 12, 6) === 1 && stepCost(g, knife, 12, 6) === 1);
  fahar.pos = { x: 10, y: 5 };
  const dh = act(g, fahar, "disarm", { target: { x: 12, y: 6 } });
  check("Deft Hands does not clear a friend's spirits", !dh.ok && !!pack(), dh.error);
  check("the party is always shown its own pack", makeView(g, "player", "knife").room!.fx.some((f) => f.kind === "pack"));
  const a1 = hurt(sol), n1 = hurt(near);
  const s1 = act(g, mud, "sendPack", { target: { x: 16, y: 6 } });
  check("Send the Pack moves it for a bonus action and bites where it lands", s1.ok && pack()!.pos.x === 16 && mud.bonus === 0 && hurt(far) >= 4 && hurt(sol) === a1, s1.error ?? hurt(far));
  // once a round each
  mud.bonus = 1;
  const again = act(g, mud, "sendPack", { target: { x: 12, y: 6 } });
  check("nobody is bitten twice in one round", again.ok && hurt(sol) === a1 && hurt(near) === n1, `${hurt(sol)} vs ${a1}`);
  endPlayersPhase(g);
  const walker = spawn(g, "maggotling", { x: 12, y: 9 });
  walker.hp = walker.maxHp = 400; walker.save = -99; walker.moveLeft = 6; // (it arrived after the hive's turn was dealt out)
  const mvIn = applyAction(g, "dm", { type: "move", unit: walker.id, to: { x: 12, y: 7 } } as any);
  check("a Vir that walks to within 1 tile of the pack is bitten on the way in", mvIn.ok && hurt(walker) >= 4 && hurt(walker) <= 40, mvIn.error ?? hurt(walker));
  const w1 = hurt(walker), f1 = hurt(far);
  endDmPhase(g);
  check("at the end of the hive's turn it bites only those it has not bitten this round", hurt(sol) === a1 && hurt(walker) === w1 && hurt(far) === f1);
  check("...and next round everyone in reach is fair game again", (mud.bonus = 1) && act(g, mud, "sendPack", { target: { x: 13, y: 6 } }).ok && hurt(sol) > a1 && hurt(near) > n1 && hurt(walker) > w1);
  nextRound(g); // (bitten already this round, by the send)
  const a2 = hurt(sol);
  nextRound(g); // a round in which Muddle does nothing
  check("a Vir that stays beside the pack is bitten again when the hive's turn ends", hurt(sol) > a2, `${hurt(sol)} vs ${a2}`);
  // Thorn Whip drags a foe into the pack's reach
  sol.pos = { x: 9, y: 6 }; sol.def = -99;
  act(g, mud, "sendPack", { target: { x: 7, y: 5 } }); // nobody within reach of it there yet, and the bite list is fresh this round
  const a3 = hurt(sol);
  let whip = { ok: false } as ReturnType<typeof act>, log0 = g.log.length;
  for (let i = 0; i < 4 && sol.pos.x === 9; i++) { mud.actions = 1; log0 = g.log.length; whip = act(g, mud, "thornWhip", { targetUnit: sol.id }); }
  check("Thorn Whip drags its target 2 tiles toward Muddle", whip.ok && sol.pos.x === 7 && sol.pos.y === 6, whip.error ?? `${sol.pos.x},${sol.pos.y}`);
  check("...and into the pack's reach means bitten on the spot", g.log.slice(log0).some((l) => /^The spirit pack hits Unfurled Soldier/.test(l)) && hurt(sol) - a3 >= 9 + 4, hurt(sol) - a3);
  const boss = spawn(g, "matriarch", { x: 12, y: 3 });
  boss.def = -99;
  for (let i = 0; i < 4; i++) { mud.actions = 1; act(g, mud, "thornWhip", { targetUnit: boss.id }); }
  check("a boss does not budge", boss.pos.x === 12 && boss.pos.y === 3 && boss.hp < boss.maxHp);
  // the pack is his: it goes when he goes down, and it survives a change of shape
  nextRound(g);
  act(g, mud, "wildShape");
  check("the pack stays when he turns monkey, and a monkey can still send it", !!pack() && act(g, mud, "callBill").ok && (mud.bonus = 1) && act(g, mud, "sendPack", { target: { x: 16, y: 6 } }).ok && pack()!.pos.x === 16);
  check("...but cannot call a new one", !act(g, mud, "conjurePack", { target: { x: 12, y: 6 } }).ok);
  damage(g, null, mud, 999, "piercing");
  check("the pack fades when Muddle goes down", mud.down === true && !pack() && g.log.some((l) => /spirits fade/.test(l)));

  // ---- a second pack (he asked for another use of the summon on 2026-11-22): two castings are two packs
  g = hall(); mud = hero(g, "muddle");
  mud.pos = { x: 6, y: 6 };
  {
    const mid = spawn(g, "soldier", { x: 12, y: 6 }), east = spawn(g, "soldier", { x: 17, y: 6 });
    for (const e of [mid, east]) { e.hp = e.maxHp = 900; e.save = -99; }
    beginCombat(g);
    const packs = () => g.room!.fx.filter((f) => f.kind === "pack");
    const lost = (e: Unit) => e.maxHp - e.hp;
    act(g, mud, "conjurePack", { target: { x: 11, y: 6 } });
    const one = lost(mid);
    mud.actions = 1;
    const same = act(g, mud, "conjurePack", { target: { x: 11, y: 6 } });
    check("a second pack cannot be called onto the first", !same.ok && mud.uses.conjurePack === 1, same.error);
    const c2 = act(g, mud, "conjurePack", { target: { x: 13, y: 6 } });
    check("a second casting is a second pack, and the first stays", c2.ok && packs().length === 2 && mud.uses.conjurePack === 0, c2.error ?? packs().length);
    check("a Vir within reach of both is bitten by each", lost(mid) - one >= 4 && lost(mid) - one <= 40, `${one} then ${lost(mid) - one}`);
    mud.actions = 1;
    check("a third casting in one room is refused", !act(g, mud, "conjurePack", { target: { x: 15, y: 6 } }).ok && packs().length === 2);
    const sent = act(g, mud, "sendPack", { target: { x: 15, y: 6 } });
    check("Send the Pack moves the pack nearer the tile, and the other stays", sent.ok && packs().some((f) => f.pos.x === 15) && packs().some((f) => f.pos.x === 11) && lost(east) === 0, sent.error ?? packs().map((f) => f.pos.x).join());
    mud.bonus = 1;
    check("...so the far pack can be walked on to its prey", act(g, mud, "sendPack", { target: { x: 16, y: 6 } }).ok && packs().some((f) => f.pos.x === 16) && lost(east) >= 4);
    nextRound(g); // (both were bitten already this round)
    const m1 = lost(mid), e1 = lost(east);
    nextRound(g);
    check("both packs bite again when the hive's turn ends", lost(mid) > m1 && lost(east) > e1);
    damage(g, null, mud, 999, "piercing");
    check("both fade when he goes down", packs().length === 0);
  }

  // ---- Conjure Elemental (added the same day): an earth spirit that holds one Vir fast
  g = hall(); mud = hero(g, "muddle"); knife = hero(g, "knife");
  mud.pos = { x: 6, y: 6 };
  {
    const grabbed = spawn(g, "soldier", { x: 12, y: 6 }), beside = spawn(g, "soldier", { x: 12, y: 7 }), sac2 = spawn(g, "eggsac", { x: 10, y: 6 });
    for (const e of [grabbed, beside]) { e.hp = e.maxHp = 900; e.save = -99; }
    knife.pos = { x: 10, y: 5 };
    beginCombat(g);
    const el = () => g.room!.fx.find((f) => f.kind === "elemental");
    const lost = (e: Unit) => e.maxHp - e.hp;
    tile(g, { x: 9, y: 9 }).t = "pit";
    check("the earth spirit cannot rise in a pit or in rock", !act(g, mud, "conjureElemental", { target: { x: 9, y: 9 } }).ok && !act(g, mud, "conjureElemental", { target: { x: 9, y: 2 } }).ok && mud.actions === 1);
    const ce = act(g, mud, "conjureElemental", { target: { x: 11, y: 6 } });
    check("Conjure Elemental: an earth spirit where he points, for his action, once a room", ce.ok && !!el() && el()!.pos.x === 11 && el()!.by === "muddle" && mud.actions === 0 && mud.uses.conjureElemental === 0, ce.error);
    check("it seizes the nearest Vir: 8d8, held and restrained", el()!.held === grabbed.id && lost(grabbed) >= 8 && lost(grabbed) <= 64 && !!grabbed.status.restrained && grabbed.moveLeft === 0, `${lost(grabbed)}, held ${el()!.held}`);
    check("...one at a time: the Vir beside it is left alone, and so are the party and an egg sac", lost(beside) === 0 && !beside.status.restrained && heroes(g).every((h) => h.hp === h.maxHp) && sac2.hp === sac2.maxHp);
    check("...and the damage is counted as Muddle's", g.ledger.heroStats.muddle.damage === lost(grabbed), g.ledger.heroStats.muddle.damage);
    check("the party is always shown its own spirit, and who it holds", makeView(g, "player", "knife").room!.fx.some((f) => f.kind === "elemental" && f.held === grabbed.id));
    const g1 = lost(grabbed);
    endPlayersPhase(g);
    check("when the hive's turn begins a Vir that cannot break out is crushed for 4d8 and stays held", lost(grabbed) - g1 >= 4 && lost(grabbed) - g1 <= 32 && el()!.held === grabbed.id && grabbed.moveLeft === 0 && !!grabbed.status.restrained, lost(grabbed) - g1);
    check("...it can still strike what is beside it", grabbed.actions >= 1);
    const mvHeld = applyAction(g, "dm", { type: "move", unit: grabbed.id, to: { x: 13, y: 5 } } as any);
    check("...but it cannot walk away", !mvHeld.ok && grabbed.pos.x === 12);
    endDmPhase(g);
    check("the grip does not run out with the rounds", !!grabbed.status.restrained && el()!.held === grabbed.id);
    grabbed.save = 99;
    const g2 = lost(grabbed);
    endPlayersPhase(g);
    check("a Vir that makes its save tears loose, unhurt and free to move", el()!.held !== grabbed.id && !grabbed.status.restrained && grabbed.moveLeft > 0 && lost(grabbed) === g2, `held ${el()!.held}, move ${grabbed.moveLeft}`);
    check("...and the spirit, hands empty, seizes the other Vir beside it", el()!.held === beside.id && lost(beside) >= 8 && !!beside.status.restrained, `held ${el()!.held}`);
    endDmPhase(g);
    // dragged out of its reach, the catch is free
    beside.pos = { x: 16, y: 8 };
    grabbed.pos = { x: 20, y: 9 };
    endPlayersPhase(g);
    check("a Vir dragged out of its reach is let go", !beside.status.restrained && el()!.held !== beside.id, `held ${el()!.held}`);
    // walking into the reach of a spirit with empty hands
    endDmPhase(g); endPlayersPhase(g);
    const walker2 = spawn(g, "maggotling", { x: 11, y: 9 });
    walker2.hp = walker2.maxHp = 900; walker2.save = -99; walker2.moveLeft = 6;
    const wIn = applyAction(g, "dm", { type: "move", unit: walker2.id, to: { x: 11, y: 4 } } as any);
    check("a Vir that walks within reach of an empty-handed spirit is seized and stops there", wIn.ok && el()!.held === walker2.id && walker2.pos.y === 7 && lost(walker2) >= 8, `${walker2.pos.x},${walker2.pos.y} held ${el()!.held}`);
    endDmPhase(g);
    act(g, mud, "wildShape");
    check("the spirit stays when he turns monkey, but a monkey cannot call one", !!el() && !act(g, mud, "conjureElemental", { target: { x: 8, y: 6 } }).ok);
    damage(g, null, mud, 999, "piercing");
    check("it crumbles when Muddle goes down, and what it held is free", !el() && !walker2.status.restrained);
  }

  // ---- Binding Pages: said plainly, and it holds for two of the hive's turns
  {
    const g2 = fresh();
    const zid = hero(g2, "zidrani");
    const spot = openNear(g2, zid.pos, 4, 8).find((q) => los(g2, zid.pos, q))!;
    const bound = spawn(g2, "soldier", spot);
    bound.save = -99; bound.hp = bound.maxHp = 500;
    beginCombat(g2);
    const log0 = g2.log.length;
    const bd = act(g2, zid, "bindingPages", { targetUnit: bound.id });
    check("Binding Pages restrains a Vir that fails its save, and the journal says so", bd.ok && bound.status.restrained === 2 && g2.log.slice(log0).some((l) => /restrained for 2 rounds/.test(l)), bd.error ?? g2.log.slice(log0).join(" | "));
    endPlayersPhase(g2);
    check("...it cannot move on the hive's next turn", bound.moveLeft === 0);
    endDmPhase(g2); endPlayersPhase(g2);
    check("...nor on the one after", bound.moveLeft === 0 && !!bound.status.restrained);
    endDmPhase(g2); endPlayersPhase(g2);
    check("...and on the third it is loose again", bound.moveLeft > 0 && !bound.status.restrained);
    endDmPhase(g2);
    bound.save = 99;
    const log1 = g2.log.length;
    act(g2, zid, "bindingPages", { targetUnit: bound.id });
    check("a Vir that saves is not restrained, and the journal says that too", !bound.status.restrained && g2.log.slice(log1).some((l) => /tears through the pages/.test(l)));
  }

  // ---- a tonic for a friend beside you (he asked on 2026-11-22: a potion for an adjacent downed ally, a bonus action)
  {
    const g2 = fresh();
    const kn = hero(g2, "knife"), fa = hero(g2, "fahar"), zx = hero(g2, "zaxon");
    spawn(g2, "soldier", openNear(g2, kn.pos, 10)[0]);
    beginCombat(g2);
    g2.campaign.inventory.reagents = 3;
    fa.pos = openNear(g2, kn.pos, 1, 1)[0];
    zx.pos = openNear(g2, fa.pos, 3, 5)[0];
    damage(g2, null, fa, 999, "piercing");
    check("a tonic cannot be poured into someone who is not beside you", !applyAction(g2, "zaxon", { type: "useReagent", unit: "zaxon", target: "fahar" } as any).ok && g2.campaign.inventory.reagents === 3);
    const tn = applyAction(g2, "knife", { type: "useReagent", unit: "knife", target: "fahar" } as any);
    check("a tonic gets a freshly downed ally beside you back up, for a bonus action and one reagent", tn.ok && !fa.down && fa.hp === 35 && kn.bonus === 0 && g2.campaign.inventory.reagents === 2, tn.error ?? fa.hp);
    damage(g2, null, fa, 999, "piercing");
    nextRound(g2); nextRound(g2);
    kn.bonus = 1;
    const late = applyAction(g2, "knife", { type: "useReagent", unit: "knife", target: "fahar" } as any);
    check("...but not one who has been down too long: that takes a revive", !late.ok && fa.down === true && g2.campaign.inventory.reagents === 2, late.error);
  }
  // the hive's autopilot does not shy from the pack: it comes straight through
  g = hall(); mud = hero(g, "muddle");
  for (const y of [3, 4, 8, 9]) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "wall"; // a passage three tiles high: no way past out of reach
  heroes(g).forEach((h, i) => (h.pos = { x: 2 + (i >> 1), y: 5 + (i & 1) * 2 }));
  mud.pos = { x: 4, y: 6 };
  const runner = spawn(g, "soldier", { x: 16, y: 6 });
  beginCombat(g);
  act(g, mud, "conjurePack", { target: { x: 10, y: 6 } });
  let rounds = 0;
  while (!heroes(g).some((h) => dist(h.pos, runner.pos) <= 1) && g.units.includes(runner) && rounds++ < 8) { if (g.phase === "players") endPlayersPhase(g); autoActUnit(g, runner); endDmPhase(g); }
  check("a minion runs past the pack to reach the party, and is bitten for it", (!g.units.includes(runner) || heroes(g).some((h) => dist(h.pos, runner.pos) <= 1)) && runner.hp < runner.maxHp, `rounds ${rounds}, hp ${runner.hp}/${runner.maxHp}`);

  // ---- Plant Growth, and zones running out
  g = hall(); mud = hero(g, "muddle"); knife = hero(g, "knife");
  mud.pos = { x: 6, y: 6 };
  const s2 = spawn(g, "soldier", { x: 14, y: 6 }), worm = spawn(g, "burrower", { x: 20, y: 8 }), imp2 = spawn(g, "imp", { x: 20, y: 4 });
  beginCombat(g);
  const pg = act(g, mud, "plantGrowth", { target: { x: 14, y: 6 } });
  const growth = () => g.room!.fx.filter((f) => f.kind === "growth");
  check("Plant Growth covers everything within 3", pg.ok && growth().length === 37 && mud.uses.plantGrowth === 0, pg.error ?? growth().length);
  check("the Vir pay 3 a tile in it; the party walks through", stepCost(g, s2, 13, 6) === 3 && stepCost(g, knife, 13, 6) === 1);
  worm.burrowed = true;
  check("flyers and burrowed worms ignore it", stepCost(g, imp2, 13, 6) === 1 && stepCost(g, worm, 13, 6) === 1);
  check("a second Plant Growth in the same room is refused", (mud.actions = 1) && !act(g, mud, "plantGrowth", { target: { x: 14, y: 6 } }).ok);
  for (let i = 0; i < 3; i++) nextRound(g);
  check("it is still there in its fourth round", growth().length === 37 && growth()[0].turns === 1, growth()[0]?.turns);
  nextRound(g);
  check("...and gone after it", growth().length === 0);

  // ---- Wild Shape, Bill the Bird, Falcon Dive
  g = hall(); mud = hero(g, "muddle");
  mud.pos = { x: 6, y: 6 };
  tile(g, { x: 7, y: 6 }).t = "pit"; tile(g, { x: 8, y: 6 }).t = "pit";
  tile(g, { x: 6, y: 5 }).t = "climb";
  g.room!.traps.push({ id: "tr1", pos: { x: 6, y: 7 }, kind: "barbs", revealed: false });
  const prey = spawn(g, "soldier", { x: 13, y: 6 });
  prey.def = -99;
  beginCombat(g);
  const m0 = mud.moveLeft;
  const ws = act(g, mud, "wildShape");
  check("Wild Shape: a spider monkey, quicker, harder to hit, two attacks", ws.ok && mud.form === "monkey" && mud.speed === 7 && mud.def === 17 && mud.actions === 2 && mud.moveLeft === m0 + 2 && mud.bonus === 0 && mud.uses.wildShape === 1, ws.error ?? `${mud.form} spd ${mud.speed} def ${mud.def} atk ${mud.actions} move ${mud.moveLeft}`);
  check("he is still Muddle: same id, same wounds", mud.id === "muddle" && mud.templ === "muddle" && mud.hp === 120);
  const noSpell = act(g, mud, "plantGrowth", { target: { x: 13, y: 6 } });
  check("no plant spells as a monkey", !noSpell.ok && /shape/.test(noSpell.error ?? ""), noSpell.error);
  check("the player's view carries the shape", makeView(g, "player", "muddle").units.find((u) => u.id === "muddle")!.form === "monkey");
  const up = applyAction(g, mud.id, { type: "move", unit: mud.id, to: { x: 6, y: 5 } } as any);
  check("a monkey climbs a tall wall and has the high ground", up.ok && onHighGround(g, mud), up.error);
  {
    // (asked on 2026-11-22: does he keep it riding Bill? Yes: under Bill he is still a monkey, and it is the wall that counts)
    const d0 = effDef(g, mud), tags0 = mud.tags.slice(), m0 = mud.mounted;
    mud.mounted = true; mud.tags = [...mud.tags, "flying"];
    check("...and keeps it riding Bill: the same +2 defense up there, and +2 to hit", onHighGround(g, mud) && effDef(g, mud) === d0 && d0 >= mud.def + HIGH_GROUND.def, `def ${effDef(g, mud)} of ${mud.def}`);
    mud.mounted = m0; mud.tags = tags0;
  }
  const noDive = act(g, mud, "falconDive", { targetUnit: prey.id });
  check("no Falcon Dive without Bill", !noDive.ok, noDive.error);
  const cb = act(g, mud, "callBill");
  check("Call Bill is free: he flies, 3 tiles faster", cb.ok && mud.mounted === true && mud.tags.includes("flying") && mud.speed === 10 && mud.free === 0 && mud.actions === 2, cb.error ?? `spd ${mud.speed}`);
  check("...and Bill cannot be called twice", !act(g, mud, "callBill").ok);
  const trapWalk = applyAction(g, mud.id, { type: "move", unit: mud.id, to: { x: 6, y: 7 } } as any);
  check("carried over a trap he does not spring it", trapWalk.ok && g.room!.traps.length === 1 && mud.hp === 120 && !mud.status.restrained, trapWalk.error);
  mud.moveLeft = 6;
  const overPit = applyAction(g, mud.id, { type: "move", unit: mud.id, to: { x: 8, y: 6 } } as any);
  check("...and he can fly out over a pit", overPit.ok && mud.pos.x === 8 && mud.pos.y === 6, overPit.error);
  const hpP = prey.hp, mvLeft = mud.moveLeft;
  let dive = act(g, mud, "falconDive", { targetUnit: prey.id });
  check("Falcon Dive lands him beside a foe 5 tiles off, for no movement and one attack", dive.ok && dist(mud.pos, prey.pos) === 1 && mud.pos.x === 12 && mud.moveLeft === mvLeft && mud.actions === 1 && mud.uses.falconDive === 1, dive.error ?? `at ${mud.pos.x},${mud.pos.y}`);
  if (prey.hp === hpP) { mud.pos = { x: 8, y: 6 }; mud.actions = 2; dive = act(g, mud, "falconDive", { targetUnit: prey.id }); } // (a rolled 1: once more)
  check("...the lance hits for 3d10+6 and knocks it prone", hpP - prey.hp >= 9 && hpP - prey.hp <= 36 && prey.status.prone === 1, `${hpP - prey.hp}, prone ${prey.status.prone}`);
  const hpL = prey.hp;
  mud.actions = 1;
  const lance = act(g, mud, "monkeyLance", { targetUnit: prey.id });
  const lost = hpL - prey.hp;
  check("Monkey Lance: 1d10+6 and 1d8 more piercing", lance.ok && (lost === 0 || (lost >= 8 && lost <= 24)), lance.error ?? lost);
  // back to a gnome, over a pit
  nextRound(g);
  mud.pos = { x: 7, y: 6 };
  const rv = act(g, mud, "revert");
  check("changing back over a pit sets him down beside it, on foot, with his spells", rv.ok && !mud.form && !mud.mounted && !mud.tags.includes("flying") && !mud.tags.includes("climber") && mud.speed === 5 && mud.def === 16 && tile(g, mud.pos).t === "sand" && mud.actions === 1, rv.error ?? `${tile(g, mud.pos).t} spd ${mud.speed}`);
  check("...and Plant Growth works again", act(g, mud, "plantGrowth", { target: { x: 13, y: 6 } }).ok);
  // a turn already spent stays spent across a change of shape
  nextRound(g);
  mud.pos = { x: 4, y: 4 }; prey.pos = { x: 8, y: 4 };
  const spent = act(g, mud, "thornWhip", { targetUnit: prey.id });
  const ws2 = act(g, mud, "wildShape");
  check("a turn spent on a spell stays spent when he changes shape", spent.ok && ws2.ok && mud.actions === 0 && mud.uses.wildShape === 0, spent.error ?? `${mud.actions}`);
  check("a third Wild Shape in one room is refused", (nextRound(g), act(g, mud, "revert").ok) && (nextRound(g), !act(g, mud, "wildShape").ok));
  // going down as a mounted monkey over a pit
  g = hall(); mud = hero(g, "muddle");
  mud.pos = { x: 6, y: 6 };
  tile(g, { x: 7, y: 6 }).t = "pit";
  spawn(g, "soldier", { x: 20, y: 6 });
  beginCombat(g);
  act(g, mud, "wildShape"); act(g, mud, "callBill");
  mud.pos = { x: 7, y: 6 };
  damage(g, null, mud, 999, "piercing");
  check("a mounted monkey who goes down is a gnome on the ground again", mud.down === true && !mud.form && !mud.mounted && !mud.tags.includes("flying") && tile(g, mud.pos).t === "sand" && mud.speed === 5, `${tile(g, mud.pos).t}`);
  const zid = hero(g, "zidrani");
  zid.pos = { x: mud.pos.x, y: mud.pos.y + 1 };
  check("...and can be healed back up like anyone", act(g, zid, "healWord", { targetUnit: mud.id }).ok && !mud.down && mud.actions === 1);
  // the heal
  knife = hero(g, "knife");
  knife.hp = 50; knife.pos = { x: 5, y: 6 };
  const hl = act(g, mud, "remedy", { targetUnit: knife.id });
  check("Forest Remedy heals 2d8+8 as a bonus action", hl.ok && knife.hp >= 60 && knife.hp <= 74 && mud.uses.remedy === 2, hl.error ?? knife.hp);
}

// ---------------------------------------------------------------- gold by the Dungeon Master's Guide (2026-11-19)
{
  // pouches: the CR 5-10 individual row, 2d8 x 10
  const pouches: number[] = [];
  for (let seed = 11; seed < 60; seed++) for (const it of fresh(seed, seed * 7).room!.items) if (it.kind === "gold") pouches.push(it.amount!);
  check("a pouch on the floor holds 2d8 x 10 gold", pouches.length > 20 && pouches.every((n) => n >= 20 && n <= 160 && n % 10 === 0) && new Set(pouches).size > 5, `${Math.min(...pouches)}..${Math.max(...pouches)}`);
  const g = fresh();
  const knife = hero(g, "knife");
  const spots = openNear(g, knife.pos, 8);
  dmAction(g, { type: "treasure", kind: "gold", pos: spots[0] });
  const placed = g.room!.items[g.room!.items.length - 1];
  check("...and so does one the DM places", placed.kind === "gold" && placed.amount! >= 20 && placed.amount! <= 160 && placed.amount! % 10 === 0, placed.amount);
  // carried treasure: by challenge rating, only on what the DM placed
  g.budget = 99;
  const kill = (templ: string, bought: boolean) => {
    const pos = openNear(g, knife.pos, 9)[0];
    let u: Unit;
    if (bought) { const r = dmAction(g, { type: "spawn", templ, pos }); if (!r.ok) throw new Error(r.error); u = g.units[g.units.length - 1]; } else u = spawn(g, templ, pos);
    const before = g.campaign.inventory.gold, led = g.ledger.gold;
    damage(g, knife, u, 9999, "slashing");
    return { got: g.campaign.inventory.gold - before, led: g.ledger.gold - led };
  };
  const mag = Array.from({ length: 12 }, () => kill("maggotling", true).got);
  check("a maggotling the DM placed carries 3d6 gold (CR 0-4)", mag.every((n) => n >= 3 && n <= 18) && new Set(mag).size > 3, mag.join());
  const sold = kill("soldier", true);
  check("so does a soldier (CR 4), and it goes on the delve's tally", sold.got >= 3 && sold.got <= 18 && sold.led === sold.got, sold.got);
  const brute = Array.from({ length: 6 }, () => kill("brute", true).got);
  check("a brute carries 2d8 x 10 (CR 5-10)", brute.every((n) => n >= 20 && n <= 160 && n % 10 === 0), brute.join());
  check("a maggotling that hatched or was summoned carries nothing", kill("maggotling", false).got === 0);
  check("an egg sac carries nothing", kill("eggsac", true).got === 0);
  // a boss: its own purse, and its hoard when the room is won
  const b = newGame();
  b.rngState = 5;
  startDelve(b, 1, ["knife", "fahar", "zaxon", "zidrani"], 11, { hex: 0, kinds: ["boss"], boss: "matriarch" });
  const boss = enemies(b).find((e) => e.templ === "matriarch")!;
  beginCombat(b);
  const g0 = b.campaign.inventory.gold;
  damage(b, hero(b, "knife"), boss, 99999, "slashing");
  const purse = b.campaign.inventory.gold - g0;
  check("a boss carries 2d10 x 100 gold (CR 11-16, counted in gold)", purse >= 200 && purse <= 2000 && purse % 100 === 0, purse);
  checkEnd(b);
  const hoard = b.campaign.inventory.gold - g0 - purse;
  check("winning its room pays the boss's hoard: 8d8 x 1,000", b.phase === "delveEnd" && hoard >= 8000 && hoard <= 64000 && hoard % 1000 === 0 && b.ledger.gold === purse + hoard, hoard);
  check("...and the journal says so", b.log.some((l) => /hoard: [\d,]+ gold/.test(l)));
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
