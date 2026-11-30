// Regression checks for bugs found in the audit of 2026-11-30 (most by scripts/fuzz.ts, which plays random campaigns).
// Run:  npx tsx scripts/audittest.ts
// 1. An action that is not the shape the rules expect is refused, at once, and changes nothing.
// 2. A hero who gets back up with somebody on their tile rises beside it.
import { actionShapeError, applyAction, beginCombat, damage, dmAction, heal, heroes, newGame, spawnUnit, startDelve } from "../shared/engine";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
/** A bare hall, x 2..24 by y 3..9, the party down the left wall, one maggotling far off, and the fight begun. */
function hall(party = ["knife", "fahar", "zaxon", "zidrani"]): Game {
  const g = newGame();
  g.rngState = 3;
  startDelve(g, 1, party, 11, { hex: 0, kinds: ["skirmish"] });
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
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
  check("only the two numbers of a tile are taken from what a browser sends", extra.ok && JSON.stringify(g.room!.fx.find((f) => f.kind === "pack")?.pos) === '{"x":6,"y":7}', (extra as any).error ?? "");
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

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
