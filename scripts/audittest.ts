// Regression checks for bugs found in the audit of 2026-11-30 (most by scripts/fuzz.ts, which plays random campaigns).
// Run:  npx tsx scripts/audittest.ts
// 1. An action that is not the shape the rules expect is refused, at once, and changes nothing.
// 2. A hero who gets back up with somebody on their tile rises beside it.
// 3. Knocked flat.  4. Held fast.  5. Reagents after a lost fight.  6. Waves on the timer.  7. The echo over a pit,
// an ambusher aimed at by its tile, a hidden creature's refund, a burrower surfacing under somebody.
// 8. The campaign layer: a hive's nodes, a lore hex's gifts, taking back a hidden ambusher.
import { actionShapeError, applyAction, atRail, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heal, heroes, newGame, spawnUnit, startDelve, startSurface } from "../shared/engine";
import { TEMPLATES } from "../shared/data";
import { autoActUnit } from "../shared/ai";
import { mapBegin, mapLoreOutcome, mapSetKind, newMap } from "../shared/overworld";
import { DEFAULT_LORE } from "../shared/lore";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
/** A bare hall, x 2..24 by y 3..9, the party down the left wall, one maggotling far off, and the fight begun. */
function hall(party = ["knife", "fahar", "zaxon", "zidrani"], begin = true): Game {
  const g = newGame();
  g.rngState = 3;
  startDelve(g, 1, party, 11, { hex: 0, kinds: ["skirmish"] });
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  if (!begin) return g;
  if (!spawnUnit(g, "maggotling", { x: 24, y: 9 })) throw new Error("no maggotling");
  const b = beginCombat(g);
  if (!b.ok) throw new Error(b.error);
  return g;
}
const shared = (g: Game) => {
  const at = new Map<string, string>();
  for (const u of g.units) {
    if (u.down || u.hp <= 0) continue;
    const k = u.pos.x + "," + u.pos.y;
    if (at.has(k)) return at.get(k) + " and " + u.templ + " at " + k;
    at.set(k, u.templ);
  }
  return "";
};

// ================================================================ 1. malformed actions
{
  const g = hall(["knife", "fahar", "muddle", "zidrani"]);
  const md = hero(g, "muddle"), zi = hero(g, "zidrani"), kn = hero(g, "knife");
  const tiles: any[] = ["__proto__", "x", 5, true, [], {}, { x: 1 }, { x: "1", y: "2" }, { x: 0.5, y: 3 }, { x: 3, y: NaN }, { x: Infinity, y: 3 }, { x: 1e9, y: 3 }, { x: -1e9, y: -1e9 }, { x: null, y: null }];
  const before = JSON.stringify([g.units, g.room, g.campaign, g.rngState]);
  const t0 = Date.now();
  let refused = 0, n = 0;
  for (const bad of tiles) {
    // (each of these has a line of sight or a line walked to its target: the first one hung the server before the fix)
    for (const [u, ab] of [[md, "conjurePack"], [md, "plantGrowth"], [zi, "fireball"], [kn, "echoPlace"]] as [Unit, string][]) {
      n++;
      if (!applyAction(g, u.id, { type: "ability", unit: u.id, ability: ab, target: bad } as any).ok) refused++;
    }
    n++;
    if (!applyAction(g, kn.id, { type: "move", unit: kn.id, to: bad } as any).ok) refused++;
  }
  check("an ability or a move aimed at something that is not a tile is refused, every time", refused === n, refused + " of " + n);
  check("...at once (the line-of-sight walk used to go round for ever)", Date.now() - t0 < 2000, Date.now() - t0 + " ms");
  check("...and changes nothing", JSON.stringify([g.units, g.room, g.campaign, g.rngState]) === before);
  const junk: any[] = [null, undefined, 5, "move", [], {}, { type: "move" }, { type: 5, unit: kn.id }, { type: "ability", unit: kn.id }, { type: "ability", unit: kn.id, ability: {} },
    { type: "ability", unit: kn.id, ability: "mimic", targetUnit: {} }, { type: "ability", unit: kn.id, ability: "feed", opt: ["ruby"] }, { type: "harvest", unit: kn.id, item: {} },
    { type: "useReagent", unit: kn.id, target: {} }, { type: "freeAlly", unit: kn.id }, { type: "dance", unit: kn.id }, { type: "ability", unit: kn.id, ability: "x".repeat(5000) }];
  check("anything else that is not an action is refused too, and nothing throws", junk.every((a) => { try { return !applyAction(g, kn.id, a).ok; } catch { return false; } }) && JSON.stringify([g.units, g.room, g.campaign, g.rngState]) === before);
  check("an action of no known kind used to be accepted as done: it is refused", !applyAction(g, kn.id, { type: "dance", unit: kn.id } as any).ok && actionShapeError({ type: "dance", unit: kn.id }) !== null);
  check("a proper action still passes: a move, an ability on a tile, an ability on a unit, ending a turn",
    actionShapeError({ type: "move", unit: "knife", to: { x: 3, y: 3 } }) === null && actionShapeError({ type: "ability", unit: "muddle", ability: "conjurePack", target: { x: 5, y: 5 } }) === null
    && actionShapeError({ type: "ability", unit: "knife", ability: "mimic", targetUnit: "e1" }) === null && actionShapeError({ type: "endTurn", unit: "knife" }) === null
    && actionShapeError({ type: "ability", unit: "knife", ability: "feed", opt: "ruby" }) === null && actionShapeError({ type: "ability", unit: "zaxon", ability: "haste", target: null }) === null);
  const r = applyAction(g, kn.id, { type: "move", unit: kn.id, to: { x: 3, y: 3 } });
  check("...and is played as before", r.ok && kn.pos.x === 3 && kn.pos.y === 3, (r as any).error ?? "");
  const extra = applyAction(g, md.id, { type: "ability", unit: md.id, ability: "conjurePack", target: { x: 6, y: 7, z: "boo", toString: 1 } } as any);
  const spirit = g.units.find((u) => u.templ === "spiritpack");
  check("only the two numbers of a tile are taken from what a browser sends", extra.ok && !!spirit && Object.keys(spirit.pos).sort().join() === "x,y" && JSON.stringify((extra.events.find((e) => e.t === "cast") as any)?.to) === '{"x":6,"y":7}', (extra as any).error ?? "");
}

// ================================================================ 2. getting up from under somebody
{
  let g = hall();
  let fa = hero(g, "fahar"), za = hero(g, "zaxon"), zi = hero(g, "zidrani");
  fa.pos = { x: 10, y: 6 };
  damage(g, null, fa, 99999, "force");
  check("(a hero is down, and a friend may stop on the tile they lie on)", !!fa.down && applyAction(g, za.id, { type: "move", unit: za.id, to: { x: 10, y: 6 } }).ok || (za.pos = { x: 10, y: 6 }, true));
  za.pos = { x: 10, y: 6 };
  heal(g, zi, fa, 20);
  check("healed back up with a friend standing over them, the hero rises on a tile of their own", !fa.down && fa.hp === 20 && !(fa.pos.x === 10 && fa.pos.y === 6) && shared(g) === "", JSON.stringify(fa.pos) + " " + shared(g));
  check("...the nearest one, and the friend has not moved", Math.max(Math.abs(fa.pos.x - 10), Math.abs(fa.pos.y - 6)) === 1 && za.pos.x === 10 && za.pos.y === 6);

  g = hall();
  fa = hero(g, "fahar"); zi = hero(g, "zidrani");
  fa.pos = { x: 10, y: 6 };
  damage(g, null, fa, 99999, "force");
  const mag = spawnUnit(g, "maggotling", { x: 10, y: 6 });
  check("(a monster may stand over a fallen hero)", !!mag && !!fa.down);
  heal(g, zi, fa, 20);
  check("healed back up from under a monster, the hero rises beside it", !fa.down && shared(g) === "" && mag!.pos.x === 10 && mag!.pos.y === 6, JSON.stringify(fa.pos));

  g = hall();
  fa = hero(g, "fahar"); za = hero(g, "zaxon");
  fa.pos = { x: 10, y: 6 };
  damage(g, null, fa, 99999, "force");
  za.pos = { x: 10, y: 6 };
  const sh = dmAction(g, { type: "setHp", id: fa.id, hp: 30 } as any);
  check("the DM setting a fallen hero's health stands them clear as well", sh.ok && !fa.down && shared(g) === "", (sh as any).error ?? shared(g));
  damage(g, null, fa, 99999, "force");
  za.pos = { ...fa.pos };
  const ha = dmAction(g, { type: "healAll" } as any);
  check("...and so does the DM healing everyone", ha.ok && !fa.down && shared(g) === "", (ha as any).error ?? shared(g));

  // boxed in: the fallen hero lies in a one-tile nook with a friend on it, the nearest free tile is two away
  g = hall();
  fa = hero(g, "fahar"); za = hero(g, "zaxon"); zi = hero(g, "zidrani");
  for (let y = 3; y <= 9; y++) for (let x = 13; x <= 15; x++) tile(g, { x, y }).t = "wall";
  tile(g, { x: 14, y: 6 }).t = "sand"; tile(g, { x: 13, y: 6 }).t = "sand";
  fa.pos = { x: 14, y: 6 };
  damage(g, null, fa, 99999, "force");
  za.pos = { x: 14, y: 6 };
  hero(g, "knife").pos = { x: 13, y: 6 };
  heal(g, zi, fa, 20);
  check("with every tile beside them taken or rock, they rise on the nearest open one further off", !fa.down && shared(g) === "" && tile(g, fa.pos).t === "sand", JSON.stringify(fa.pos));

  g = hall();
  fa = hero(g, "fahar"); zi = hero(g, "zidrani");
  fa.pos = { x: 10, y: 6 };
  damage(g, null, fa, 99999, "force");
  heal(g, zi, fa, 20);
  check("a hero healed up with nobody over them gets up where they lay", !fa.down && fa.pos.x === 10 && fa.pos.y === 6);
}

// ================================================================ 3. knocked flat costs the next turn half its movement
{
  // the hive knocks a hero down in its own turn (Tremor), which is when every knock-down a hero suffers happens
  const g = hall();
  const kn = hero(g, "knife");
  kn.pos = { x: 8, y: 6 };
  const el = spawnUnit(g, "earthel", { x: 9, y: 6 })!;
  endPlayersPhase(g);
  let tries = 0;
  do { el.uses.tremor = 1; el.actions = 1; kn.hp = kn.maxHp; delete kn.status.prone; applyAction(g, "dm", { type: "ability", unit: el.id, ability: "tremor" } as any); tries++; } while (!kn.status.prone && tries < 60);
  check("(Tremor knocks Knife Handle flat in the hive's turn)", kn.status.prone === 1, "tries " + tries);
  el.actions = 0; el.moveLeft = 0;
  for (const e of enemies(g)) { e.actions = 0; e.moveLeft = 0; }
  endDmPhase(g);
  check("a hero knocked flat in the hive's turn starts their own with half their movement, and is up again", kn.moveLeft === Math.floor(kn.speed / 2) && kn.status.prone === undefined, `moveLeft ${kn.moveLeft} of ${kn.speed}, status ${JSON.stringify(kn.status)}`);
  endPlayersPhase(g);
  for (const e of enemies(g)) { e.actions = 0; e.moveLeft = 0; }
  endDmPhase(g);
  check("...and the turn after that they move as usual", kn.moveLeft === kn.speed, kn.moveLeft);
  // the other way round always worked: a Vir tripped in the heroes' turn
  const g2 = hall();
  const fa = hero(g2, "fahar");
  const br = spawnUnit(g2, "brute", { x: 9, y: 5 })!;
  let n = 0;
  do { fa.actions = 1; fa.uses.maneuver = 4; br.hp = br.maxHp; applyAction(g2, fa.id, { type: "ability", unit: fa.id, ability: "tripShot", targetUnit: br.id } as any); n++; } while (!br.status.prone && n < 40);
  endPlayersPhase(g2);
  check("a Vir tripped in the heroes' turn still starts the hive's turn with half its movement", br.moveLeft === Math.floor(br.speed / 2) && br.status.prone === undefined, `moveLeft ${br.moveLeft} of ${br.speed}`);
  // other statuses are still counted down as they were
  const g3 = hall();
  const za = hero(g3, "zaxon");
  za.status.restrained = 1; za.status.prone = 1;
  endPlayersPhase(g3);
  for (const e of enemies(g3)) { e.actions = 0; e.moveLeft = 0; }
  endDmPhase(g3);
  check("anything else that lasts a round is still over when the round ends", za.status.restrained === undefined && za.moveLeft === Math.floor(za.speed / 2));
}

// ================================================================ 4. held fast means no moving, however the movement was come by
{
  const g = hall();
  const fa = hero(g, "fahar"), za = hero(g, "zaxon");
  fa.status.restrained = 2; fa.moveLeft = 0;
  const at = { ...fa.pos };
  const cd = applyAction(g, fa.id, { type: "ability", unit: fa.id, ability: "dash" } as any);
  check("a restrained hero cannot Cunning Dash (the bonus action and the use are kept)", !cd.ok && fa.bonus === 1 && fa.moveLeft === 0, (cd as any).error ?? "accepted");
  za.status.restrained = 2; za.moveLeft = 0;
  const hs = applyAction(g, za.id, { type: "ability", unit: za.id, ability: "haste" } as any);
  const mv = applyAction(g, za.id, { type: "move", unit: za.id, to: { x: za.pos.x + 1, y: za.pos.y } });
  check("a restrained hero may still Hasten, but cannot walk on the movement it gives", hs.ok && !mv.ok && za.pos.x === 2, (mv as any).error ?? "moved");
  fa.moveLeft = 5;
  check("...nor on any other movement", !applyAction(g, fa.id, { type: "move", unit: fa.id, to: { x: at.x + 1, y: at.y } }).ok && fa.pos.x === at.x);
  delete fa.status.restrained;
  check("...and once free they walk again", applyAction(g, fa.id, { type: "move", unit: fa.id, to: { x: at.x + 1, y: at.y } }).ok);
  const worm = spawnUnit(g, "burrower", { x: 20, y: 4 })!;
  endPlayersPhase(g);
  worm.status.restrained = 2; worm.status.rooted = 2; worm.bonus = 1;
  const bu = applyAction(g, "dm", { type: "ability", unit: worm.id, ability: "burrow" } as any);
  check("a worm held by roots cannot burrow out of them", !bu.ok && !worm.burrowed, (bu as any).error ?? "burrowed");
  delete worm.status.restrained; delete worm.status.rooted;
  check("...and can once it is free", applyAction(g, "dm", { type: "ability", unit: worm.id, ability: "burrow" } as any).ok && !!worm.burrowed);
}

// ================================================================ 5. a lost fight cannot take reagents the party no longer has
{
  for (const start of [0, 3]) {
    const g = hall();
    const kn = hero(g, "knife");
    g.campaign.inventory.reagents = start;
    g.room!.items.push({ id: "rem1", kind: "remains", pos: { x: kn.pos.x + 1, y: kn.pos.y }, amount: 4 } as any);
    const hv = applyAction(g, kn.id, { type: "harvest", unit: kn.id, item: "rem1" });
    let drunk = 0;
    for (const h of heroes(g)) { h.bonus = 1; h.hp = 10; if (applyAction(g, h.id, { type: "useReagent", unit: h.id }).ok) drunk++; }
    check(`(starting with ${start}: four reagents harvested and four tonics drunk)`, hv.ok && drunk === 4 && g.campaign.inventory.reagents === start, `harvest ${hv.ok}, drunk ${drunk}, pack ${g.campaign.inventory.reagents}`);
    for (let k = 0; k < 3; k++) for (const h of heroes(g)) if (!h.down) damage(g, null, h, 99999, "force");
    checkEnd(g);
    check(`...then the fight is lost: the pack still holds ${start}, since everything gained was already drunk`, g.delve!.result === "defeat" && g.campaign.inventory.reagents === start, "pack " + g.campaign.inventory.reagents);
  }
  const g = hall();
  const kn = hero(g, "knife");
  g.campaign.inventory.reagents = 2;
  g.room!.items.push({ id: "rem1", kind: "remains", pos: { x: kn.pos.x + 1, y: kn.pos.y }, amount: 6 } as any);
  applyAction(g, kn.id, { type: "harvest", unit: kn.id, item: "rem1" });
  for (let k = 0; k < 3; k++) for (const h of heroes(g)) if (!h.down) damage(g, null, h, 99999, "force");
  checkEnd(g);
  check("a lost fight still costs half of what was gained in it and is still carried", g.campaign.inventory.reagents === 5, "pack " + g.campaign.inventory.reagents);
}

// ================================================================ 6. a wave that comes on the timer
{
  const g = newGame();
  g.rngState = 5;
  startSurface(g, "stranded", ["knife", "fahar", "zaxon", "zidrani"], 3);
  dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 12, y: 9 } } as any);
  beginCombat(g);
  const p0 = enemies(g)[0];
  p0.hp = p0.maxHp = 99999;
  for (const h of heroes(g)) h.hp = h.maxHp = 99999;
  let seen: any[] = [];
  while (g.delve!.wave! < 2 && g.round < 30) { const w = g.delve!.wave; endPlayersPhase(g); for (const e of enemies(g)) { e.actions = 0; e.moveLeft = 0; } endDmPhase(g); if (g.delve!.wave !== w) seen.push(g.delve!.waveFresh); }
  check("a wave that comes because its time is up is owed one of the DM's turns, not two", seen.length === 2 && seen.every((x) => x === 1), JSON.stringify(seen));
  endPlayersPhase(g);
  const r = g.room!;
  let rail: any = null;
  for (let y = 0; y < r.h && !rail; y++) for (let x = 0; x < r.w && !rail; x++) { const p = { x, y }; if (tile(g, p).t === "sand" && atRail(g, p) && !g.units.some((u) => u.pos.x === x && u.pos.y === y)) rail = p; }
  const sp = dmAction(g, { type: "spawn", templ: "captain", pos: rail } as any);
  endDmPhase(g);
  for (const e of [...enemies(g)]) { e.hp = 1; damage(g, heroes(g)[0], e, 50, "slashing"); }
  checkEnd(g);
  check("...so when the DM has had that turn and the party then clears the deck of the last wave, the fight is won at once", sp.ok && g.delve!.result === "victory", `spawn ${sp.ok} ${(sp as any).error ?? ""}, phase ${g.phase}, fresh ${g.delve!.waveFresh}`);
}

// ================================================================ 7. smaller things
{
  let g = hall();
  const kn = hero(g, "knife");
  tile(g, { x: 5, y: 3 }).t = "pit";
  const ep = applyAction(g, kn.id, { type: "ability", unit: kn.id, ability: "echoPlace", target: { x: 5, y: 3 } } as any);
  check("the echo cannot be conjured over a pit (Swap Places then stood Knife Handle in it unharmed)", !ep.ok && !g.units.some((u) => u.templ === "echo"), (ep as any).error ?? "placed");
  check("...and still can on open floor", applyAction(g, kn.id, { type: "ability", unit: kn.id, ability: "echoPlace", target: { x: 5, y: 4 } } as any).ok);

  // an ambusher that has not shown itself
  g = hall(undefined, false);
  const b0 = g.budget = 20;
  const sp = dmAction(g, { type: "spawn", templ: "soldier", pos: { x: 10, y: 4 }, ambush: true } as any);
  const amb = enemies(g).find((e) => e.ambush)!;
  check("(the DM hides a soldier in ambush, which costs one more than the soldier)", sp.ok && !!amb && g.budget === b0 - TEMPLATES.soldier.cost - 1, (sp as any).error ?? g.budget);
  dmAction(g, { type: "remove", id: amb.id } as any);
  check("taking it back in setup gives back all of what it cost", g.budget === b0, g.budget);
  dmAction(g, { type: "spawn", templ: "soldier", pos: { x: 10, y: 4 }, ambush: true } as any);
  const amb2 = enemies(g).find((e) => e.ambush)!;
  beginCombat(g);
  const fa = hero(g, "fahar");
  fa.pos = { x: 6, y: 4 };
  const byTile = applyAction(g, fa.id, { type: "ability", unit: fa.id, ability: "revolvers", target: { ...amb2.pos } } as any);
  const byId = applyAction(g, fa.id, { type: "ability", unit: fa.id, ability: "revolvers", targetUnit: amb2.id } as any);
  const empty = applyAction(g, fa.id, { type: "ability", unit: fa.id, ability: "revolvers", target: { x: 12, y: 4 } } as any);
  check("a hero cannot shoot an ambusher that has not shown itself, by its tile or by its name", !byTile.ok && !byId.ok && amb2.hp === amb2.maxHp && amb2.ambush === true, (byTile as any).error + " | " + (byId as any).error);
  check("...and is told exactly what an empty tile would tell them", (byTile as any).error === (empty as any).error && (byId as any).error === (empty as any).error, (byTile as any).error + " | " + (empty as any).error);
  amb2.ambush = false; // (it has shown itself)
  const shot = applyAction(g, fa.id, { type: "ability", unit: fa.id, ability: "revolvers", target: { ...amb2.pos } } as any);
  check("...and once it has shown itself it can be shot like anything else", shot.ok, (shot as any).error ?? "");

  // a burrower surfacing under somebody
  g = hall();
  const kn2 = hero(g, "knife");
  const worm = spawnUnit(g, "burrower", { x: 6, y: 3 })!;
  worm.burrowed = true;
  kn2.pos = { x: 4, y: 3 };
  const on = applyAction(g, kn2.id, { type: "move", unit: kn2.id, to: { x: 6, y: 3 } });
  check("(a hero may walk onto the tile a burrowed worm lies under: they cannot see it)", on.ok && kn2.pos.x === 6);
  endPlayersPhase(g);
  for (const e of enemies(g)) if (e !== worm) { e.actions = 0; e.moveLeft = 0; }
  autoActUnit(g, worm);
  check("when it erupts it comes up beside them, not on their tile", !worm.burrowed && shared(g) === "" && kn2.pos.x === 6 && kn2.pos.y === 3, `burrowed ${worm.burrowed}, worm ${JSON.stringify(worm.pos)}, ${shared(g)}`);
}

// ================================================================ 8. the campaign layer
{
  // a hive map must keep the nodes the Heart needs
  const g = newGame();
  g.rngState = 4;
  newMap(g, 77, DEFAULT_LORE);
  const m = g.campaign.map!;
  const nodes = () => m.hexes.filter((h) => h.kind === "delve");
  const n0 = nodes().length;
  let refusedAt = -1, guard = 0;
  while (nodes().length > 0 && guard++ < 6) { const r = mapSetKind(g, nodes()[0].id, "cache", DEFAULT_LORE); if (!r.ok) { refusedAt = nodes().length; break; } }
  check("the DM cannot arrange away the nodes the Heart needs (a map with fewer could never be won)", n0 >= m.nodesNeeded && refusedAt === m.nodesNeeded, `began with ${n0}, refused at ${refusedAt}, needs ${m.nodesNeeded}`);
  const spare = m.hexes.find((h) => h.kind === "cache" || h.kind === "fight")!;
  check("...and may still add one, or change anything else", mapSetKind(g, spare.id, "delve", DEFAULT_LORE).ok && mapSetKind(g, nodes()[0].id, "fight", DEFAULT_LORE).ok);

  // a lore hex's gift is not the same every time once the journal is full
  const g2 = newGame();
  g2.rngState = 9;
  newMap(g2, 78, DEFAULT_LORE);
  const m2 = g2.campaign.map!;
  mapBegin(g2, ["knife", "fahar", "zaxon", "zidrani"]);
  for (let i = 0; i < 260; i++) g2.log.push("line " + i);
  g2.log = g2.log.slice(-200);
  const lore = m2.hexes.find((h) => h.kind === "lore")!;
  const gifts: number[] = [];
  for (let i = 0; i < 6; i++) { m2.lore = lore.id; const before = g2.campaign.inventory.gold; const r = mapLoreOutcome(g2, "gold"); if (r.ok) gifts.push(g2.campaign.inventory.gold - before); }
  check("with the journal full, gifts of gold on one lore hex still differ from one another", gifts.length === 6 && new Set(gifts).size > 1, gifts.join(", "));

  // the DM takes back an ambusher the party never saw: their screens get no sign of it
  const g3 = hall(undefined, false);
  g3.budget = 20;
  dmAction(g3, { type: "spawn", templ: "soldier", pos: { x: 10, y: 4 }, ambush: true } as any);
  const amb = enemies(g3).find((e) => e.ambush)!;
  const rm = dmAction(g3, { type: "remove", id: amb.id } as any);
  check("taking back a hidden ambusher is marked for the DM's eyes only", rm.ok && rm.events.filter((e) => e.t === "death").length === 1 && rm.events.filter((e) => e.t === "death").every((e) => e.dmOnly === true));
  dmAction(g3, { type: "spawn", templ: "soldier", pos: { x: 10, y: 4 } } as any);
  const open = enemies(g3).find((e) => e.templ === "soldier")!;
  const rm2 = dmAction(g3, { type: "remove", id: open.id } as any);
  check("...while one standing in the open goes as it always did", rm2.ok && rm2.events.some((e) => e.t === "death" && !e.dmOnly));
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
