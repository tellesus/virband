// Rule checks for the DM's list after the first night of the run (2026-12-15): straight paths that go round acid,
// small minions after Knife Handle's echo, gems that are a mystery until tasted, the party placing itself in the start
// box, the natural 1 said out loud, and the dice behind each line of the chronicle.
// Run:  npx tsx scripts/tablefixtest.ts
import { applyAction, beginCombat, endPlayersPhase, heroes, newGame, startDelve, spawnUnit, reachable, pathFromMap, DICE_MARK, partyReady } from "../shared/engine";
import { autoActUnit } from "../shared/ai";
import { makeView } from "../shared/view";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const key = (p: Pos) => `${p.x},${p.y}`;
/** A bare lit hall, x 2..24 by y 3..9, the party down the left wall, and a tough soldier far off so the fight goes on. */
function hall(fight = true): Game {
  const g = newGame();
  g.rngState = 3;
  startDelve(g, 1, ["knife", "fahar", "zaxon", "zidrani"], 11, { hex: 0, kinds: ["skirmish"] });
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  const far = spawnUnit(g, "soldier", { x: 24, y: 9 })!;
  far.hp = far.maxHp = 9000;
  if (fight) beginCombat(g);
  return g;
}
const pathTo = (g: Game, u: Unit, to: Pos) => pathFromMap(g, reachable(g, u), to);
const diagonals = (p: Pos[]) => p.slice(1).filter((q, i) => q.x !== p[i].x && q.y !== p[i].y).length;

// ================================================================ paths: straight where they can be
{
  const g = hall();
  const z = hero(g, "fahar");
  z.pos = { x: 5, y: 6 }; z.moveLeft = 7;
  const p = pathTo(g, z, { x: 10, y: 6 });
  check("five tiles east is five straight steps", p.length === 6 && p.every((q) => q.y === 6), p.map(key).join(" "));
  const p2 = pathTo(g, z, { x: 10, y: 7 });
  check("five east and one down takes one diagonal, not a zigzag", diagonals(p2) === 1 && p2.length === 6, p2.map(key).join(" "));
  const p3 = pathTo(g, z, { x: 9, y: 9 });
  check("a true diagonal is still a diagonal (3 down, 4 east: three diagonals)", diagonals(p3) === 3 && p3.length === 5, p3.map(key).join(" "));
}
// ================================================================ paths: round acid, not through it
{
  const g = hall();
  const z = hero(g, "fahar");
  z.pos = { x: 5, y: 6 }; z.moveLeft = 7;
  tile(g, { x: 7, y: 6 }).t = "acid";
  const p = pathTo(g, z, { x: 9, y: 6 });
  check("acid in the way: the path steps round it", !p.some((q) => q.x === 7 && q.y === 6) && p[p.length - 1].x === 9, p.map(key).join(" "));
  check("...for no more movement than straight through (a diagonal costs 1)", reachable(g, z).get(6 * g.room!.w + 9)!.cost === 4);
  const hpBefore = z.hp;
  const r = applyAction(g, z.id, { type: "move", unit: z.id, to: { x: 9, y: 6 } });
  check("...and walking it costs no health", r.ok && z.hp === hpBefore && z.pos.x === 9, r.error);
}
{
  // a band of acid right across the hall: no dry way, so it wades through (once)
  const g = hall();
  const z = hero(g, "fahar");
  z.pos = { x: 5, y: 6 }; z.moveLeft = 7;
  for (let y = 3; y <= 9; y++) tile(g, { x: 7, y }).t = "acid";
  const p = pathTo(g, z, { x: 9, y: 6 });
  check("acid across the whole way: it still gets there, through one tile of it", p[p.length - 1].x === 9 && p.filter((q) => tile(g, q).t === "acid").length === 1, p.map(key).join(" "));
}
{
  // clicking the acid itself: in you go, straight
  const g = hall();
  const z = hero(g, "fahar");
  z.pos = { x: 5, y: 6 }; z.moveLeft = 7;
  tile(g, { x: 8, y: 6 }).t = "acid";
  const p = pathTo(g, z, { x: 8, y: 6 });
  check("the acid tile clicked on purpose is walked onto", p.length === 4 && p[3].x === 8, p.map(key).join(" "));
  // standing in it: out of it, and not through more of it
  tile(g, { x: 5, y: 6 }).t = "acid"; tile(g, { x: 6, y: 6 }).t = "acid";
  const p2 = pathTo(g, z, { x: 7, y: 6 });
  check("standing in acid: the way out goes round the next acid tile", !p2.slice(1).some((q) => tile(g, q).t === "acid"), p2.map(key).join(" "));
}
{
  // a spitter's pool (an fx, not a tile) is gone round as well, and so is a trap the party has found
  const g = hall();
  const z = hero(g, "fahar");
  z.pos = { x: 5, y: 6 }; z.moveLeft = 7;
  g.room!.fx.push({ id: "fx1", kind: "acidpool", pos: { x: 7, y: 6 }, turns: 2 });
  g.room!.traps.push({ id: "tr1", pos: { x: 9, y: 6 }, kind: Object.keys((require("../shared/data") as any).TRAP_COSTS)[0], revealed: true } as any);
  const p = pathTo(g, z, { x: 11, y: 6 });
  check("a pool of spit and a known trap on the line are both gone round", !p.some((q) => (q.x === 7 || q.x === 9) && q.y === 6) && p[p.length - 1].x === 11, p.map(key).join(" "));
}
{
  // the player's screen draws the same way (client/main.ts reachC runs the same search on what the view shows)
  const g = hall();
  const z = hero(g, "fahar");
  z.pos = { x: 5, y: 6 }; z.moveLeft = 7;
  tile(g, { x: 7, y: 6 }).t = "acid";
  const v = makeView(g, "player", z.id);
  check("the view carries acid as 'a' for the preview", v.room!.tiles[6 * v.room!.w + 7] === "a");
}

// ================================================================ small minions go for the echo
{
  const g = hall();
  const k = hero(g, "knife");
  k.pos = { x: 4, y: 6 };
  applyAction(g, k.id, { type: "ability", unit: k.id, ability: "echoPlace", target: { x: 10, y: 6 } });
  const echo = g.units.find((u) => u.templ === "echo")!;
  check("Knife Handle's echo stands at 10,6", !!echo && echo.pos.x === 10, JSON.stringify(echo?.pos));
  const mag = spawnUnit(g, "maggotling", { x: 14, y: 6 })!;
  endPlayersPhase(g);
  const before = echo.hp;
  autoActUnit(g, mag);
  check("a maggotling in reach goes for the echo, not the party", echo.hp < before || !g.units.includes(echo) || g.log.some((l) => /misses Echo|hits the echo/.test(l)), g.log.slice(-3).join(" | "));
  check("...and the chronicle says so", g.log.some((l) => /hits the echo for \d+|misses Echo/.test(l)), g.log.slice(-3).join(" | "));
}
{
  const g = hall();
  const k = hero(g, "knife");
  k.pos = { x: 4, y: 6 };
  applyAction(g, k.id, { type: "ability", unit: k.id, ability: "echoPlace", target: { x: 10, y: 6 } });
  const echo = g.units.find((u) => u.templ === "echo")!;
  const brute = spawnUnit(g, "brute", { x: 12, y: 6 })!;
  endPlayersPhase(g);
  const hp0 = echo.hp;
  autoActUnit(g, brute);
  check("a brute (no small fry) is not fooled by the echo", echo.hp === hp0 && g.units.includes(echo));
}

// ================================================================ gems: a mystery until tasted
{
  const g = hall();
  const k = hero(g, "knife");
  g.campaign.inventory.gems.sapphire = 1;
  g.campaign.inventory.gems.ruby = 1;
  check("a new campaign knows no gem", (makeView(g, "player", k.id).gemsKnown ?? []).length === 0);
  const r = applyAction(g, k.id, { type: "ability", unit: k.id, ability: "feed", opt: "sapphire" });
  check("feeding a sapphire works and says what it does, the first time", r.ok && r.events.some((e: any) => e.t === "gemLearned" && e.gem === "sapphire") && g.log.some((l) => l.startsWith("First taste of Sapphire")), r.error);
  check("...and the campaign remembers it", (g.campaign.gemsKnown ?? []).includes("sapphire") && makeView(g, "player", k.id).gemsKnown.includes("sapphire"));
  endPlayersPhase(g); (require("../shared/engine") as any).endDmPhase(g);
  g.campaign.inventory.gems.sapphire = 1;
  const r2 = applyAction(g, k.id, { type: "ability", unit: k.id, ability: "feed", opt: "sapphire" });
  check("a second sapphire is not news", r2.ok && !r2.events.some((e: any) => e.t === "gemLearned"));
}

// ================================================================ the party places itself
{
  const g = newGame();
  g.rngState = 5;
  startDelve(g, 1, ["knife", "fahar", "zaxon", "zidrani"], 21, { hex: 0, kinds: ["skirmish"] });
  const box = g.room!.startBox ?? [];
  const inBox = (p: Pos) => box.some((q) => q.x === p.x && q.y === p.y);
  check("a room in setup has a start box of up to 9 squares, enough for the party", box.length >= 4 && box.length <= 9, box.length);
  check("...and the party starts inside it, one to a square", heroes(g).every((h) => inBox(h.pos)) && new Set(heroes(g).map((h) => key(h.pos))).size === 4);
  check("the players' view shows the box while in setup", (makeView(g, "player", heroes(g)[0].id).room!.startBox ?? []).length === box.length);
  const f = hero(g, "fahar"), z = hero(g, "zaxon");
  const free = box.find((q) => !heroes(g).some((h) => h.pos.x === q.x && h.pos.y === q.y));
  const r = free ? applyAction(g, f.id, { type: "place", unit: f.id, to: free }) : { ok: false, error: "no free square" } as any;
  check("a player moves their hero to a free square of the box", r.ok && f.pos.x === free!.x && f.pos.y === free!.y, r.error);
  check("...not onto a friend", !applyAction(g, f.id, { type: "place", unit: f.id, to: z.pos }).ok);
  check("...not outside the box", !applyAction(g, f.id, { type: "place", unit: f.id, to: { x: f.pos.x + 6, y: f.pos.y } }).ok);
  check("...and not someone else's hero (Fahar's player moving Zaxon)", !applyAction(g, f.id, { type: "place", unit: z.id, to: free! }).ok);
  applyAction(g, f.id, { type: "ready", unit: f.id, ready: true });
  check("ready: Fahar is fixed while the others choose", !applyAction(g, f.id, { type: "place", unit: f.id, to: box.find((q) => !heroes(g).some((h) => h.pos.x === q.x && h.pos.y === q.y)) ?? f.pos }).ok || box.length === 4);
  check("...until he says Not ready", applyAction(g, f.id, { type: "ready", unit: f.id, ready: false }).ok && !f.ready);
  for (const h of heroes(g)) applyAction(g, h.id, { type: "ready", unit: h.id, ready: true });
  check("everyone ready: the party is in position", partyReady(g) && g.log.includes("The party is in position."));
  check("...and then the places are fixed, Not ready included", !applyAction(g, f.id, { type: "ready", unit: f.id, ready: false }).ok);
  const dm = (require("../shared/engine") as any).dmAction(g, { type: "spawn", templ: "maggotling", pos: box[0] });
  check("the DM can't build in the party's square", !dm.ok && /party starts/.test(dm.error), dm.error);
  const far = g.room!.tiles.map((t, i) => ({ t, p: { x: i % g.room!.w, y: (i / g.room!.w) | 0 } })).filter((o) => o.t.t === "sand" && o.p.x > 12)[0].p;
  check("(a maggotling placed far off)", !!spawnUnit(g, "maggotling", far));
  const bc = beginCombat(g);
  check("the fight begins as usual", bc.ok && g.phase === "players", bc.error);
  check("...and the box is no longer sent", !makeView(g, "player", f.id).room!.startBox);
}

// ================================================================ the dice behind the chronicle
{
  const g = hall();
  const f = hero(g, "fahar");
  const t = spawnUnit(g, "brute", { x: 8, y: f.pos.y })!;
  t.hp = t.maxHp = 9000;
  let nat1 = false, hit = false;
  for (let i = 0; i < 200 && !(nat1 && hit); i++) {
    f.actions = 1; f.done = false; f.uses.maneuver = 4; f.uses.precision = 4;
    const n0 = g.log.length;
    applyAction(g, f.id, { type: "ability", unit: f.id, ability: "precision", targetUnit: t.id });
    const lines = g.log.slice(n0);
    if (lines.some((l) => l.includes("a natural 1 always misses"))) nat1 = true;
    if (lines.some((l) => l.includes(DICE_MARK) && /to hit: d20 \d+ \+ 13 Fahar \+ 8 Precision Shot/.test(l) && /\d+d10\+10: /.test(l))) hit = true;
  }
  check("a natural 1 says so in the miss line", nat1);
  check("a hit line carries its dice: the to-hit sum and the damage dice", hit);
  const v = makeView(g, "player", f.id);
  check("the view sends the lines clean and the dice beside them, line for line", v.log.every((l) => !l.includes(DICE_MARK)) && (v.logDice ?? []).length === v.log.length && v.logDice!.some((d) => d.startsWith("to hit:")));
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
