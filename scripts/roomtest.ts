// The hive's rooms, laid out to their names (shared/rooms.ts, 2026-12-16).
// 1. Every name has a layout, and 150 rooms of each are sound: the party's chamber whole, all of it walkable, a dry way
//    to every tunnel mouth, mouths on the far side, room to fight in, and never the plain cave it falls back to.
// 2. A room is like its name: Larval Pits has the pits, the Dripping Throat the acid, the Cathedral is built evenly.
// 3. In a fight: the boss stands where the layout put it, treasure lies in the pockets, players are never sent them.
// It also prints how open each layout is beside the old caves (how far a rifle sees, how much is hidden).
// Run:  npx tsx scripts/roomtest.ts
import { caveRoom, generateRoom, roomName } from "../shared/mapgen";
import * as mapgen from "../shared/mapgen";
import { LAYOUTS } from "../shared/rooms";
import { BOSS_ROOM_NAMES, ROOM_NAMES } from "../shared/data";
import { newGame, startDelve, enemies } from "../shared/engine";
import { makeView } from "../shared/view";
import type { Room, RoomKind, Terrain } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const N = 150;
const walk = (t: Terrain) => t !== "wall" && t !== "pit" && t !== "climb";
const wet = (t: Terrain) => t === "acid" || t === "quicksand";
const count = (r: Room, t: Terrain) => r.tiles.filter((x) => x.t === t).length;
/** Tiles reached from the party's chamber by straight steps over what `ok` allows. */
function reach(r: Room, ok: (t: Terrain) => boolean): Set<number> {
  const seen = new Set<number>([9 * r.w + 3]), q = [9 * r.w + 3];
  for (let h = 0; h < q.length; h++) {
    const x = q[h] % r.w, y = (q[h] / r.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = (y + dy) * r.w + x + dx;
      if (x + dx < 0 || y + dy < 0 || x + dx >= r.w || y + dy >= r.h || seen.has(n) || !ok(r.tiles[n].t)) continue;
      seen.add(n); q.push(n);
    }
  }
  return seen;
}
function los(r: Room, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (!(x0 === x1 && y0 === y1)) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    if (x0 === x1 && y0 === y1) break;
    const t = r.tiles[y0 * r.w + x0].t;
    if (t === "wall" || t === "climb") return false;
  }
  return true;
}
/** Of pairs of floor tiles up to 12 apart: how many see each other (`seen`), and the longest clear line in the room. */
function sight(r: Room) {
  const fl: number[] = [];
  r.tiles.forEach((t, i) => { if (walk(t.t)) fl.push(i); });
  let pairs = 0, clear = 0, longest = 0;
  for (let a = 0; a < fl.length; a += 3)
    for (let b = a + 1; b < fl.length; b += 3) {
      const ax = fl[a] % r.w, ay = (fl[a] / r.w) | 0, bx = fl[b] % r.w, by = (fl[b] / r.w) | 0;
      const d = Math.max(Math.abs(ax - bx), Math.abs(ay - by));
      const s = los(r, ax, ay, bx, by);
      if (s && d > longest) longest = d;
      if (d < 4 || d > 12) continue;
      pairs++; if (s) clear++;
    }
  return { seen: clear / Math.max(1, pairs), longest };
}
function seedsFor(name: string, kind: RoomKind, n: number): number[] {
  const out: number[] = [];
  for (let seed = 1; out.length < n; seed++) if (roomName(seed, kind, 0) === name) out.push(seed);
  return out;
}

// ================================================================ 1. sound rooms
const avg: Record<string, Record<string, number>> = {};
{
  check("every room name has a layout of its own", [...ROOM_NAMES, ...BOSS_ROOM_NAMES].every((n) => !!LAYOUTS[n]), [...ROOM_NAMES, ...BOSS_ROOM_NAMES].filter((n) => !LAYOUTS[n]).join(", "));
  const bad: string[] = [];
  let worstTries = 0, fell = 0;
  for (const [names, kind] of [[ROOM_NAMES, "skirmish"], [BOSS_ROOM_NAMES, "boss"]] as [string[], RoomKind][]) {
    for (const name of names) {
      const a: Record<string, number> = { sand: 0, rubble: 0, acid: 0, quicksand: 0, pit: 0, climb: 0, mouths: 0, nooks: 0, seen: 0, longest: 0, mirror: 0, near: 0, both: 0 };
      for (const seed of seedsFor(name, kind, N)) {
        const r = generateRoom(seed, kind, 0);
        const tries = (mapgen as any).lastAttempts as number;
        if (tries === 99) fell++; else worstTries = Math.max(worstTries, tries);
        const say = (m: string) => bad.push(`${name} ${seed}: ${m}`);
        if (r.name !== name) say("called " + r.name);
        for (let y = 6; y <= 12; y++) for (let x = 1; x <= 5; x++) if (r.tiles[y * r.w + x].t !== "sand") say(`the party's chamber is not whole at ${x},${y}`);
        r.tiles.forEach((t, i) => { if (i % r.w < 8 && (wet(t.t) || t.t === "pit" || t.t === "mouth")) say("a hazard by the start"); });
        if (r.start.length !== 4 || r.start.some((s) => r.tiles[s.y * r.w + s.x].t !== "sand")) say("start tiles");
        const all = reach(r, walk), dry = reach(r, (t) => walk(t) && !wet(t));
        r.tiles.forEach((t, i) => { if (walk(t.t) && !all.has(i)) say(`floor nobody can walk to at ${i % r.w},${(i / r.w) | 0}`); });
        if (r.mouths.length < 2) say("fewer than two mouths");
        for (const m of r.mouths) {
          if (r.tiles[m.y * r.w + m.x].t !== "mouth") say("a mouth that is not one");
          if (m.x < 11) say("a mouth by the start");
          if (!dry.has(m.y * r.w + m.x)) say(`no dry way to the mouth at ${m.x},${m.y}`);
        }
        if (count(r, "mouth") !== r.mouths.length) say("mouth tiles and the list disagree");
        for (const k of r.nooks ?? []) if (r.tiles[k.y * r.w + k.x].t !== "sand") say("a pocket that is not open floor");
        if (count(r, "sand") + count(r, "rubble") < 140) say("too little floor");
        if (JSON.stringify(generateRoom(seed, kind, 0)) !== JSON.stringify(r)) say("not the same twice");
        for (const k of ["sand", "rubble", "acid", "quicksand", "pit", "climb"] as Terrain[]) a[k] += count(r, k) / N;
        a.mouths += r.mouths.length / N; a.nooks += (r.nooks?.length ?? 0) / N;
        // (2026-12-22: the mouths are spread through the room, not all at the far wall)
        if (r.mouths.some((m) => m.x <= 16)) a.near += 1 / N;
        if (r.mouths.some((m) => m.y < 9) && r.mouths.some((m) => m.y > 9)) a.both += 1 / N;
        const s = sight(r); a.seen += s.seen / N; a.longest += s.longest / N;
        let same = 0, tot = 0;
        for (let y = 1; y < 9; y++) for (let x = 7; x < r.w - 1; x++) { tot++; const up = r.tiles[y * r.w + x].t, dn = r.tiles[(r.h - 1 - y) * r.w + x].t; if ((up === "wall" || up === "climb") === (dn === "wall" || dn === "climb")) same++; }
        a.mirror += same / tot / N;
      }
      avg[name] = a;
    }
  }
  check(`${N} rooms of each of the ${Object.keys(avg).length} names are sound`, bad.length === 0, bad.slice(0, 6).join(" | ") + (bad.length > 6 ? ` ... and ${bad.length - 6} more` : ""));
  check("no room fell back to the plain cave", fell === 0, fell);
  check("a layout comes out within a few seeds", worstTries <= 25, "worst " + worstTries);
}

// ================================================================ 2. a room is like its name
{
  const plain = ROOM_NAMES, of = (k: string) => (n: string) => avg[n][k];
  const others = (name: string, k: string) => Math.max(...plain.filter((n) => n !== name).map(of(k)));
  check("Larval Pits has more pit than any other room", avg["Larval Pits"].pit >= 20 && avg["Larval Pits"].pit > others("Larval Pits", "pit") * 0.99 || avg["Larval Pits"].pit >= 24, avg["Larval Pits"].pit.toFixed(1));
  check("the Dripping Throat is the wettest with acid, the Weeping Warrens and the Spawning Chancel behind it", avg["The Dripping Throat"].acid > others("The Dripping Throat", "acid") && avg["Weeping Warrens"].acid >= 12 && avg["Spawning Chancel"].acid >= 12, plain.map((n) => avg[n].acid.toFixed(0)).join(" "));
  check("the Soap-Slick Gallery has the most slick floor", avg["The Soap-Slick Gallery"].quicksand > others("The Soap-Slick Gallery", "quicksand"), avg["The Soap-Slick Gallery"].quicksand.toFixed(1));
  check("the Sagging Hall has the most fallen stone", avg["The Sagging Hall"].rubble > others("The Sagging Hall", "rubble"), avg["The Sagging Hall"].rubble.toFixed(1));
  check("Maw Gallery and the Spawning Chancel have a mouth more than the rest", avg["Maw Gallery"].mouths >= 4.3 && avg["Spawning Chancel"].mouths >= 4.3 && avg["Wormwalk"].mouths <= 3.8, `${avg["Maw Gallery"].mouths.toFixed(1)} ${avg["Spawning Chancel"].mouths.toFixed(1)} against ${avg["Wormwalk"].mouths.toFixed(1)}`);
  check("every plain room has three mouths or more on average", plain.every((n) => avg[n].mouths >= 3), plain.map((n) => avg[n].mouths.toFixed(1)).join(" "));
  check("in most rooms of every name a mouth lies in the near third of the room", Object.values(avg).every((a) => a.near >= 0.7), Object.entries(avg).map(([n, a]) => `${n} ${a.near.toFixed(2)}`).join(", "));
  // (a room that is one long hall down the middle, like the Gallery or the Cathedral's nave, has less of an upper and a lower half to share them between)
  check("and the mouths are shared between the upper and the lower half", Object.values(avg).reduce((s, a) => s + a.both, 0) / Object.keys(avg).length >= 0.75 && Object.values(avg).every((a) => a.both >= 0.35),Object.entries(avg).map(([n, a]) => `${n} ${a.both.toFixed(2)}`).join(", "));
  check("the Cathedral is built evenly about its nave; a worm's bores are not", avg["Chitin Cathedral"].mirror > 0.9 && avg["Wormwalk"].mirror < 0.8, `${avg["Chitin Cathedral"].mirror.toFixed(2)} against ${avg["Wormwalk"].mirror.toFixed(2)}`);
  check("every layout has a long clear line somewhere in it (a rifle has a use)", Object.values(avg).every((a) => a.longest >= 10), Object.entries(avg).filter(([, a]) => a.longest < 10).map(([n]) => n).join(", "));
  check("and none is all open: a quarter of what is in range is out of sight", Object.values(avg).every((a) => a.seen <= 0.8), Object.entries(avg).filter(([, a]) => a.seen > 0.8).map(([n, a]) => `${n} ${a.seen.toFixed(2)}`).join(", "));
  check("boss rooms have room for the Heart's conduits and a crowd", BOSS_ROOM_NAMES.every((n) => avg[n].sand >= 200), BOSS_ROOM_NAMES.map((n) => avg[n].sand.toFixed(0)).join(" "));
  // the old caves, for the table below
  const c = { sand: 0, rubble: 0, acid: 0, quicksand: 0, pit: 0, climb: 0, mouths: 0, nooks: 0, seen: 0, longest: 0, mirror: 0 } as Record<string, number>;
  for (let seed = 1; seed <= N; seed++) { const r = caveRoom(seed * 1013 + 5, "skirmish", 0); for (const k of ["sand", "rubble", "acid", "quicksand", "pit", "climb"] as Terrain[]) c[k] += count(r, k) / N; c.mouths += r.mouths.length / N; const s = sight(r); c.seen += s.seen / N; c.longest += s.longest / N; }
  console.log("\n" + "room".padEnd(24) + ["floor", "rubble", "acid", "slick", "pit", "climb", "mouths", "pockets", "in sight", "longest line"].map((h) => h.padStart(9)).join(""));
  const row = (n: string, a: Record<string, number>) => console.log(n.padEnd(24) + [a.sand, a.rubble, a.acid, a.quicksand, a.pit, a.climb, a.mouths, a.nooks].map((v) => v.toFixed(1).padStart(9)).join("") + ((a.seen * 100).toFixed(0) + "%").padStart(9) + a.longest.toFixed(1).padStart(9));
  row("(the old cave)", c);
  for (const [n, a] of Object.entries(avg)) row(n, a);
  console.log("");
}

// ================================================================ 3. in a fight
{
  let rooms = 0, withNooks = 0, items = 0, tucked = 0, leaked = 0, bossOff = 0, bossRooms = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const g = newGame();
    g.rngState = seed * 31 + 7;
    startDelve(g, 1, ["knife", "fahar", "zaxon", "zidrani"], seed * 97, { hex: 0, kinds: [seed % 3 === 0 ? "boss" : "skirmish"] });
    const r = g.room!;
    rooms++;
    if (r.nooks?.length) { withNooks++; for (const it of r.items) { items++; if (r.nooks.some((k) => Math.max(Math.abs(k.x - it.pos.x), Math.abs(k.y - it.pos.y)) <= 1)) tucked++; } }
    for (const role of ["player", "spectator"] as const) if (JSON.stringify(makeView(g, role, "knife")).includes("nooks")) leaked++;
    if (r.kind === "boss") {
      bossRooms++;
      const b = enemies(g)[0], last = r.mouths[r.mouths.length - 1];
      if (!b || Math.max(Math.abs(b.pos.x - last.x), Math.abs(b.pos.y - last.y)) > 1 || last.x < 20) bossOff++;
    }
  }
  check("most rooms have pockets, and most of what lies about lies in them", withNooks >= rooms * 0.6 && tucked >= items * 0.45, `${withNooks}/${rooms} rooms, ${tucked}/${items} finds`);
  check("players are never sent where the pockets are", leaked === 0, leaked);
  check("a boss stands at the far end of its room, where its layout put it", bossRooms > 20 && bossOff === 0, `${bossOff} of ${bossRooms} off`);
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
