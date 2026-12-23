// The hive's rooms, each built to its name. mapgen.ts turns what is drawn here into a Room.
//
// Until 2026-12-16 every hive room was the same random cave with pools of acid, quicksand and pits dropped anywhere in
// it, and the name was dealt afterwards: "Larval Pits" had no more pits than "Chitin Cathedral" had a nave. Now the
// name comes first and picks a layout, and the layout places its own hazards where its shape gives them a point.
// What every layout is held to (checked in mapgen.ts, and the next seed is tried when one fails):
//   - two ways round: the party and the hive can both flank, and nobody queues down one corridor;
//   - a dry way to every tunnel mouth: acid and quicksand lie beside the way or across one of two, never across the only one;
//   - hazards in shapes that read at a glance (a pool, a row of pits, a runnel), with open floor to fight on between them;
//   - a mix of long lanes and broken ones, so a rifle and a sword both have somewhere to be;
//   - pockets off the main way, where what is worth finding lies (Room.nooks).
// The party always starts in the same chamber on the west side, and no hazard lies within a few tiles of it.

import type { Pos, Terrain } from "./types";

export const RW = 30;
export const RH = 19;
const TAU = Math.PI * 2;

export class Board {
  t: Terrain[] = new Array(RW * RH).fill("wall");
  /** Where the layout wants its tunnel mouths, best first. More are dealt at random if these run out. */
  mouths: Pos[] = [];
  /** A boss room: where the boss stands (it becomes the last mouth). */
  boss?: Pos;
  /** Pockets off the main way: where treasure likes to lie. */
  nooks: Pos[] = [];
  /** Mouths over the usual count (a place named for them). */
  extraMouths = 0;

  constructor(readonly rnd: () => number) { this.rect(1, 6, 5, 12); } // the chamber the party starts in

  ri(a: number, b: number) { return a + Math.floor(this.rnd() * (b - a + 1)); }
  chance(p: number) { return this.rnd() < p; }
  get(x: number, y: number): Terrain { return x < 0 || y < 0 || x >= RW || y >= RH ? "wall" : this.t[y * RW + x]; }
  set(x: number, y: number, t: Terrain) { x = Math.round(x); y = Math.round(y); if (x >= 1 && y >= 1 && x <= RW - 2 && y <= RH - 2) this.t[y * RW + x] = t; }
  rect(x0: number, y0: number, x1: number, y1: number, t: Terrain = "sand") { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, t); }
  oval(cx: number, cy: number, rx: number, ry: number, t: Terrain = "sand") {
    for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++)
      for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.set(x, y, t);
  }
  brush(x: number, y: number, w: number, t: Terrain = "sand") {
    const a = -Math.floor((w - 1) / 2), z = Math.floor(w / 2);
    for (let dy = a; dy <= z; dy++) for (let dx = a; dx <= z; dx++) this.set(x + dx, y + dy, t);
  }
  /** A passage `w` wide from one point to another, wandering up to `amp` tiles off the straight line on the way. */
  worm(x0: number, y0: number, x1: number, y1: number, w = 2, amp = 0, t: Terrain = "sand") {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const k = this.chance(0.5) ? 1 : 2, s = (this.chance(0.5) ? 1 : -1) * amp;
    const n = Math.max(1, Math.ceil(len * 2));
    let px = Math.round(x0), py = Math.round(y0);
    for (let i = 0; i <= n; i++) {
      const f = i / n, o = s * Math.sin(Math.PI * f * k);
      const x = Math.round(x0 + (x1 - x0) * f + nx * o), y = Math.round(y0 + (y1 - y0) * f + ny * o);
      if (x !== px && y !== py) this.brush(px, y, w, t); // (no squeezing through a corner)
      this.brush(x, y, w, t);
      px = x; py = y;
    }
  }
  /** Hazards only ever take open floor, and never near where the party starts. */
  paint(x: number, y: number, t: Terrain) { x = Math.round(x); y = Math.round(y); if (x >= 8 && this.get(x, y) === "sand") this.t[y * RW + x] = t; }
  /** A ragged round patch. r 0 is a tile and perhaps a neighbour or two; r 1 about six tiles; r 2 about fourteen. */
  pool(cx: number, cy: number, r: number, t: Terrain) {
    cx = Math.round(cx); cy = Math.round(cy);
    for (let y = cy - r - 1; y <= cy + r + 1; y++) for (let x = cx - r - 1; x <= cx + r + 1; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.5 + this.rnd()) this.paint(x, y, t);
  }
  /** A broken line of a hazard: a runnel, a row of pews, a fallen rib. `fill`: how much of it is there. */
  strip(x0: number, y0: number, x1: number, y1: number, t: Terrain, fill = 0.7) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) if (this.chance(fill)) this.paint(x0 + ((x1 - x0) * i) / (n || 1), y0 + ((y1 - y0) * i) / (n || 1), t);
  }
  /** Something standing on the floor: a pillar, a tooth, a boulder. */
  block(x: number, y: number, w = 1, h = 1) { for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) if (x + dx >= 7) this.set(x + dx, y + dy, "wall"); }
  /**
   * Wear the walls: corners rounded off, a notch here and there. Never eats through a wall one tile thick, so it opens
   * no new way. Anything meant to stand crisp (pillars, teeth, an inner room) is built after this.
   */
  gnaw(p: number) {
    const eat: number[] = [];
    const f = (x: number, y: number) => (this.get(x, y) === "sand" ? 1 : 0);
    for (let y = 1; y < RH - 1; y++)
      for (let x = 1; x < RW - 1; x++) {
        if (this.get(x, y) !== "wall") continue;
        const n = f(x, y - 1), s = f(x, y + 1), w = f(x - 1, y), e = f(x + 1, y), c = n + s + w + e;
        if (!c || (n && s) || (w && e)) continue;
        if (this.rnd() < (c >= 2 ? p : p / 3)) eat.push(y * RW + x);
      }
    for (const i of eat) this.t[i] = "sand";
  }
  /** The same thing done above and below the room's middle line (a built place is built evenly). */
  both(fn: (m: (y: number) => number) => void) { fn((y) => y); fn((y) => RH - 1 - y); }
}

type Layout = (b: Board) => void;

// ------------------------------------------------------------------ the Sand Warrens

/** Wormwalk: round bores a great worm left, crossing and recrossing. Chambers where it turned; loose sand where it churned. */
const wormwalk: Layout = (b) => {
  const j = () => b.ri(-1, 1);
  const nw = { x: 10 + j(), y: 4 + b.ri(0, 1) }, sw = { x: 10 + j(), y: 14 - b.ri(0, 1) }, mid = { x: 15 + j(), y: 9 + j() };
  const ne = { x: 21 + j(), y: 4 + b.ri(0, 1) }, se = { x: 21 + j(), y: 14 - b.ri(0, 1) }, e = { x: 26, y: 9 + j() };
  for (const n of [nw, sw, mid, ne, se, e]) b.oval(n.x, n.y, 2 + b.rnd() * 0.7, 1.6 + b.rnd() * 0.7);
  const bore = (p: Pos, q: Pos, w = 2) => b.worm(p.x, p.y, q.x, q.y, w, 1.2);
  bore({ x: 5, y: 7 }, nw); bore({ x: 5, y: 11 }, sw);
  bore(nw, mid); bore(sw, mid); bore(nw, ne); bore(sw, se);
  bore(mid, b.chance(0.5) ? ne : se); bore(ne, e); bore(se, e);
  if (b.chance(0.6)) bore(mid, e, 1); // a younger worm's bore: one at a time
  // two blind bores, where something might have been left
  const blind = [{ from: sw, to: { x: 15 + j(), y: 16 } }, { from: ne, to: { x: 26, y: 2 } }];
  for (const s of blind) { bore(s.from, s.to, 1); b.oval(s.to.x, s.to.y, 1.3, 1); b.nooks.push(s.to); }
  b.gnaw(0.3);
  const rooms = [nw, sw, mid, ne, se, e];
  for (const n of [mid, b.chance(0.5) ? ne : se, b.chance(0.5) ? nw : sw]) b.pool(n.x + j(), n.y + j(), 1, "quicksand"); // churned sand
  b.pool((nw.x + ne.x) / 2, (nw.y + ne.y) / 2, 1, "rubble"); b.pool((sw.x + se.x) / 2, (sw.y + se.y) / 2, 1, "rubble"); // falls in the long bores
  b.pool((mid.x + e.x) / 2, (mid.y + e.y) / 2, 0, "rubble");
  const wet = rooms[b.ri(3, 5)]; b.pool(wet.x, wet.y + j(), 1, "acid");
  b.mouths.push(e, ne, se, mid);
};

/** Larval Pits: one great cave, its floor sunk in pit after pit where the grubs are reared. Walkways run between. */
const larvalPits: Layout = (b) => {
  b.oval(17, 9, 11.5, 7.6); b.rect(5, 7, 8, 11);
  b.rect(12, 1, 13, 2); b.rect(21, 16, 22, 17); b.nooks.push({ x: 12, y: 1 }, { x: 22, y: 17 });
  b.gnaw(0.4);
  for (let i = 0; i < 7; i++) { const x = b.ri(10, 25), y = b.ri(3, 14); b.block(x, y, 1, b.chance(0.5) ? 2 : 1); } // stalagmites: the only cover there is
  // the pits: a staggered lattice, each two to four tiles of drop, with walkways between neighbours
  const cols = [11, 15, 19, 23];
  cols.forEach((cx, i) => {
    for (const cy of i % 2 ? [6, 12] : [4, 9, 14]) {
      if (!b.chance(0.85)) continue;
      const x = cx + b.ri(0, 1), y = cy + b.ri(-1, 0);
      b.paint(x, y, "pit"); b.paint(x + 1, y, "pit");
      if (b.chance(0.7)) { b.paint(x, y + 1, "pit"); if (b.chance(0.7)) b.paint(x + 1, y + 1, "pit"); }
    }
  });
  b.pool(b.ri(13, 22), b.ri(7, 11), 1, "acid"); // what the grubs are fed
  b.pool(b.ri(10, 14), b.ri(3, 5), 0, "rubble"); b.pool(b.ri(17, 24), b.ri(13, 15), 1, "rubble");
  b.mouths.push({ x: 26, y: 9 }, { x: 21, y: 3 }, { x: 17, y: 15 }, { x: 25, y: 13 });
};

/** Weeping Warrens: a knot of small burrows, and acid running down the walls of them. */
const weepingWarrens: Layout = (b) => {
  const cols = [9, 14, 19, 24], rows = [4, 9, 14];
  type Cell = { x: number; y: number; c: number; r: number; links: number; knot: number; gone?: boolean };
  const cells: Cell[] = [];
  cols.forEach((x, c) => rows.forEach((y, r) => cells.push({ x: x + b.ri(-1, 1) + (c === 3 ? 1 : 0), y: y + b.ri(-1, 1), c, r, links: 0, knot: cells.length })));
  const at = (c: number, r: number) => cells.find((k) => k.c === c && k.r === r && !k.gone);
  for (let n = 0; n < 2; n++) cells[b.ri(3, 8)].gone = true; // (a burrow or two fallen in, never in the first or last column)
  const live = cells.filter((k) => !k.gone);
  for (const k of live) b.oval(k.x, k.y, 1.7 + b.rnd() * 0.8, 1.4 + b.rnd() * 0.5);
  const link = (p: Cell, q: Cell, w: number) => {
    b.worm(p.x, p.y, q.x, q.y, w, 0.8); p.links++; q.links++;
    const from = q.knot; for (const k of cells) if (k.knot === from) k.knot = p.knot;
  };
  const first = at(0, 1)!;
  b.worm(5, 9, first.x, first.y, 2, 0.5);
  for (const k of live) {
    const right = at(k.c + 1, k.r), down = at(k.c, k.r + 1);
    if (right && b.chance(0.8)) link(k, right, 2);
    if (down && b.chance(0.75)) link(k, down, b.chance(0.3) ? 1 : 2);
  }
  // whatever is not yet joined to the first burrow is joined by the shortest bore that will do it
  for (let guard = 0; guard < 12; guard++) {
    const out = live.filter((k) => k.knot !== first.knot);
    if (!out.length) break;
    let best: [Cell, Cell] | undefined, bd = 1e9;
    for (const o of out) for (const i of live) if (i.knot === first.knot) { const d = Math.hypot(o.x - i.x, o.y - i.y); if (d < bd) { bd = d; best = [i, o]; } }
    link(best![0], best![1], 2);
  }
  b.gnaw(0.25);
  for (const k of cells) if (!k.gone && k.links === 1 && k.c > 0) b.nooks.push({ x: k.x, y: k.y });
  // the weeping: runnels down from the roof, each ending in a pool
  for (const x0 of [b.ri(11, 13), b.ri(16, 18), b.ri(21, 23), b.ri(25, 26)]) {
    let x = x0, wet = 0;
    const from = b.ri(1, 6), reach = b.ri(5, 8);
    for (let y = from; y < RH - 1 && wet < reach; y++) {
      if (b.get(x, y) === "sand") { if (b.chance(0.75)) b.paint(x, y, "acid"); wet++; }
      if (b.chance(0.25)) x += b.ri(-1, 1);
    }
  }
  b.pool(b.ri(12, 25), b.ri(12, 15), 1, "acid");
  b.pool(b.ri(12, 20), b.ri(3, 15), 1, "quicksand");
  b.pool(b.ri(10, 16), b.ri(3, 15), 0, "rubble"); b.pool(b.ri(18, 26), b.ri(3, 15), 1, "rubble");
  const east = cells.filter((k) => !k.gone && k.c === 3), inner = cells.filter((k) => !k.gone && k.c === 2);
  b.mouths.push(...east.map((k) => ({ x: k.x, y: k.y })), ...inner.map((k) => ({ x: k.x, y: k.y })));
};

/** The Sagging Hall: a long hall whose roof is coming down. Two falls half block it, and the floor has sunk in the middle. */
const saggingHall: Layout = (b) => {
  b.rect(7, 3, 27, 15); b.rect(5, 7, 7, 11);
  const top = b.chance(0.5); // which fall comes first: from above or from below
  const f1 = { x: b.ri(12, 14), deep: b.ri(4, 6) }, f2 = { x: b.ri(20, 23), deep: b.ri(4, 6) };
  const fall = (f: { x: number; deep: number }, fromTop: boolean) => {
    const y0 = fromTop ? 3 : 15;
    b.oval(f.x, y0, 2.3, f.deep, "wall");
    const tip = fromTop ? 3 + f.deep : 15 - f.deep;
    return { x: f.x, tip, skirt: fromTop ? 1 : -1 };
  };
  const a = fall(f1, top), c = fall(f2, !top);
  b.gnaw(0.3);
  for (const p of [{ x: 10, y: 6 }, { x: 10, y: 12 }, { x: 17, y: top ? 13 : 5 }, { x: 25, y: 6 }, { x: 25, y: 12 }]) if (b.chance(0.8)) b.block(p.x, p.y); // props under what is left
  for (const f of [a, c]) { b.pool(f.x - 3, f.tip - 2 * f.skirt, 1, "rubble"); b.pool(f.x + 3, f.tip - 2 * f.skirt, 1, "rubble"); b.pool(f.x, f.tip + f.skirt, 1, "rubble"); }
  b.pool(b.ri(16, 18), 9 + b.ri(-1, 1), 2, "quicksand"); // the sag
  b.pool(b.ri(9, 11), top ? 13 : 5, 0, "quicksand");
  if (b.chance(0.7)) b.pool(b.ri(24, 26), b.ri(8, 10), 1, "pit"); // the floor went with the roof
  if (b.chance(0.5)) b.pool(b.ri(14, 20), top ? 4 : 14, 1, "acid");
  b.nooks.push({ x: 27, y: 4 }, { x: 27, y: 14 }, { x: a.x, y: top ? 15 : 3 });
  b.mouths.push({ x: 26, y: top ? 13 : 5 }, { x: 26, y: top ? 5 : 13 }, { x: 18, y: top ? 14 : 4 }, { x: 22, y: 9 });
};

// ------------------------------------------------------------------ the Living Hive

/** The Gaping Larder: a round store with a wide way in, and cells let into its walls where the kept things hang. */
const gapingLarder: Layout = (b) => {
  const cx = 17, cy = 9;
  b.oval(cx, cy, 8.5, 5.6); b.rect(5, 7, 10, 11); // the gape
  const cells: Pos[] = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * TAU + (b.rnd() - 0.5) * 0.3;
    if (Math.cos(ang) < -0.8) continue; // (the gape is there)
    const p = { x: Math.round(Math.min(26.4, Math.max(8.5, cx + Math.cos(ang) * 10.6))), y: Math.round(Math.min(16, Math.max(2, cy + Math.sin(ang) * 7.2))) };
    b.oval(p.x, p.y, 1.6, 1.3);
    b.worm(p.x, p.y, cx + Math.cos(ang) * 7, cy + Math.sin(ang) * 4.4, b.chance(0.5) ? 2 : 1, 0);
    cells.push(p);
  }
  b.gnaw(0.3);
  for (let i = 0; i < 3; i++) b.block(b.ri(13, 21), b.ri(6, 12)); // what hangs from the roof
  for (let i = 0; i < 4; i++) b.pool(b.ri(11, 23), b.ri(6, 12), i < 2 ? 1 : 0, "rubble"); // heaps of what is kept
  b.pool(b.ri(17, 22), b.ri(7, 11), 1, "acid");
  b.pool(b.ri(12, 16), b.ri(6, 12), 0, "quicksand");
  const far = cells.filter((p) => p.x >= 14).sort(() => b.rnd() - 0.5);
  b.mouths.push(...far.slice(0, 3), { x: 23, y: 9 });
  b.nooks.push(...far.slice(3), ...cells.filter((p) => p.x < 14));
};

/** Brood Nursery: a straight walk with brood cells opening off it on both sides, like comb. */
const broodNursery: Layout = (b) => {
  b.rect(6, 8, 27, 10); // the walk
  type Cell = { x0: number; y0: number; top: boolean; k: number };
  const cells: Cell[] = [];
  for (let k = 0; k < 4; k++) for (const top of [true, false]) cells.push({ x0: 7 + 5 * k, y0: top ? 2 : 12, top, k });
  for (const c of cells) {
    b.rect(c.x0, c.y0, c.x0 + 3, c.y0 + 4);
    for (const [dx, dy] of [[0, 0], [3, 0], [0, 4], [3, 4]]) if (b.chance(0.8)) b.set(c.x0 + dx, c.y0 + dy, "wall"); // six-sided, near enough
    const door = c.x0 + b.ri(1, 2), wall = c.top ? 7 : 11; // (never under a cut corner)
    b.set(door, wall, "sand"); if (b.chance(0.7)) b.set(door + 1, wall, "sand");
    if (c.k < 3 && b.chance(0.65)) b.set(c.x0 + 4, c.y0 + b.ri(1, 3), "sand"); // a way through to the next cell
  }
  b.rect(26, 7, 27, 11); b.oval(26.5, 9, 1.5, 3.2);
  b.gnaw(0.12);
  for (const c of cells) {
    const mx = c.x0 + b.ri(1, 2), my = c.y0 + (c.top ? b.ri(1, 2) : b.ri(2, 3));
    const r = b.rnd();
    if (r < 0.5) b.pool(mx, my, b.chance(0.5) ? 1 : 0, "rubble"); // egg clusters
    else if (r < 0.7) b.pool(mx, my, 0, "acid"); // a cell gone bad
    b.nooks.push({ x: c.x0 + 1, y: c.top ? c.y0 : c.y0 + 4 });
  }
  b.pool(b.ri(12, 22), b.chance(0.5) ? 8 : 10, 0, "rubble");
  if (b.chance(0.5)) b.pool(b.ri(14, 24), 9, 0, "quicksand");
  const back = (k: number, top: boolean) => ({ x: 8 + 5 * k + b.ri(0, 1), y: top ? 3 : 15 });
  const side = b.chance(0.5);
  b.mouths.push(back(3, side), { x: 27, y: 9 }, back(2, !side), back(3, !side), back(1, side));
};

/** Maw Gallery: a long gallery set with teeth above and below, and the mouths of the hive opening between them. */
const mawGallery: Layout = (b) => {
  b.rect(6, 5, 27, 13);
  const upper = [9, 13, 17, 21, 25].map((x) => x + b.ri(0, 1)), lower = [11, 15, 19, 23].map((x) => x + b.ri(0, 1));
  // the sockets between the teeth, cut back into the wall
  const sockets: Pos[] = [];
  for (let i = 0; i + 1 < upper.length; i++) if (b.chance(0.7)) { const x = upper[i] + 1; b.rect(x, 3, x + 1, 4); sockets.push({ x: x + b.ri(0, 1), y: 3 }); }
  for (let i = 0; i + 1 < lower.length; i++) if (b.chance(0.7)) { const x = lower[i] + 1; b.rect(x, 14, x + 1, 15); sockets.push({ x: x + b.ri(0, 1), y: 15 }); }
  b.gnaw(0.25);
  for (const x of upper) { b.block(x, 5, 1, b.ri(2, 3)); if (b.chance(0.4)) b.block(x - 1, 5); }
  for (const x of lower) { const h = b.ri(2, 3); b.block(x, 14 - h, 1, h); if (b.chance(0.4)) b.block(x + 1, 13); }
  // the gullet: a broken line of drop down the middle of the floor
  for (const x of [b.ri(12, 14), b.ri(18, 20), b.ri(23, 24)]) if (b.chance(0.8)) { b.paint(x, 9, "pit"); b.paint(x + 1, 9, "pit"); if (b.chance(0.4)) b.paint(x, 9 + (b.chance(0.5) ? 1 : -1), "pit"); }
  b.pool(upper[b.ri(1, 3)], 8, 0, "acid"); b.pool(lower[b.ri(0, 3)], 10, 0, "acid"); // what drips from the teeth
  b.pool(b.ri(9, 12), b.ri(8, 10), 1, "rubble"); b.pool(b.ri(20, 26), b.ri(7, 11), 0, "rubble");
  sockets.sort((p, q) => q.x - p.x);
  const picked = sockets.filter((_, i) => i % 2 === 0), rest = sockets.filter((_, i) => i % 2 === 1);
  b.mouths.push({ x: 27, y: 9 }, ...picked, ...rest);
  b.nooks.push(...rest);
  b.extraMouths = 1;
};

/** The Dripping Throat: a gullet that winds from side to side, wet at every bend, with thin ways cut across the folds. */
const drippingThroat: Layout = (b) => {
  const up = b.chance(0.5);
  const hi = (v: number) => (up ? v : RH - 1 - v);
  const p = [{ x: 5, y: 9 }, { x: 10 + b.ri(-1, 0), y: hi(4) }, { x: 15 + b.ri(-1, 1), y: hi(13) }, { x: 21 + b.ri(-1, 1), y: hi(5) }, { x: 26, y: hi(11) }];
  for (let i = 0; i + 1 < p.length; i++) b.worm(p[i].x, p[i].y, p[i + 1].x, p[i + 1].y, 3, 0.4);
  for (const q of p.slice(1)) b.oval(q.x, q.y, 2.3, 1.8);
  // the thin ways, one at a time: along the roof between the two high bends, along the floor from the start and on to the end
  b.worm(p[1].x + 2, p[1].y - (up ? 1 : -1), p[3].x - 2, p[3].y - (up ? 1 : -1), 1, 0);
  b.worm(5, hi(11) > 9 ? 11 : 7, p[2].x - 2, p[2].y + (up ? 1 : -1), 1, 0.6);
  b.worm(p[2].x + 2, p[2].y + (up ? 1 : -1), p[4].x, p[4].y + (up ? 2 : -2), 1, 0.6);
  const pocket = { x: p[1].x - 1, y: hi(2) }, pocket2 = { x: 27, y: hi(15) };
  b.oval(pocket.x, pocket.y, 1.5, 1); b.oval(pocket2.x, pocket2.y, 1.2, 1.2); b.worm(p[4].x, p[4].y, pocket2.x, pocket2.y, 1, 0);
  b.gnaw(0.2);
  b.pool(p[2].x + b.ri(-1, 1), p[2].y + (up ? 1 : -1), 2, "acid"); // it gathers at the low bend
  b.pool(p[1].x + 1, p[1].y, 1, "acid"); b.pool(p[4].x - 1, p[4].y, 1, "acid");
  for (let i = 0; i < 6; i++) b.pool(b.ri(9, 26), b.ri(3, 15), 0, "acid"); // and drips everywhere
  b.pool((p[1].x + p[3].x) / 2, (p[1].y + p[3].y) / 2, 1, "rubble");
  b.pool(b.ri(17, 19), 9, 0, "rubble");
  if (b.chance(0.5)) b.pool(p[3].x, p[3].y, 0, "quicksand");
  b.nooks.push(pocket, pocket2);
  b.mouths.push(p[4], p[3], { x: p[2].x + 2, y: p[2].y }, { x: 18, y: 9 });
};

/** The Soap-Slick Gallery: a gallery running all the way round a block of resin, its floor slick in long runs. */
const soapSlickGallery: Layout = (b) => {
  b.rect(7, 2, 27, 16); b.rect(5, 7, 7, 11);
  b.gnaw(0.2);
  b.rect(11, 6, 23, 12, "wall"); // the block
  const cut = b.ri(15, 19); // a way cut through it, with a hollow at its heart
  b.rect(cut, 6, cut + 1, 12); b.oval(cut + 0.5, 9, 2.6, 1.6);
  b.nooks.push({ x: cut - 1, y: 9 }, { x: cut + 2, y: 9 });
  for (const [x, y] of [[11, 6], [23, 6], [11, 12], [23, 12]]) if (b.chance(0.6)) b.set(x, y, "climb");
  // the slick: long runs down the middle of the top and bottom galleries, and a patch at each far corner
  b.strip(12, b.ri(3, 4), 22, b.ri(3, 4), "quicksand", 0.6); b.strip(12, b.ri(14, 15), 22, b.ri(14, 15), "quicksand", 0.6);
  b.pool(25 + b.ri(0, 1), 3 + b.ri(0, 1), 1, "quicksand"); if (b.chance(0.6)) b.pool(25 + b.ri(0, 1), 15 - b.ri(0, 1), 1, "quicksand");
  b.pool(9, b.chance(0.5) ? 4 : 14, 0, "quicksand");
  for (const y of [b.ri(6, 8), b.ri(10, 12)]) if (b.chance(0.75)) b.block(25 + b.ri(0, 1), y);
  b.pool(b.ri(24, 26), b.ri(8, 10), 1, "rubble"); b.pool(b.ri(8, 9), b.ri(3, 15), 0, "rubble");
  if (b.chance(0.6)) b.pool(cut + b.ri(-1, 2), b.chance(0.5) ? 5 : 13, 0, "acid");
  if (b.chance(0.5)) { const y = b.chance(0.5) ? 2 : 16; b.paint(b.ri(13, 21), y, "pit"); }
  b.mouths.push({ x: 27, y: 9 }, { x: 24, y: 3 }, { x: 24, y: 15 }, { x: cut, y: 9 });
};

// ------------------------------------------------------------------ the Bone Vaults

/** Bone-Salt Vault: a built vault on rows of columns. Long lanes run between the rows; the middle row stands in the way. */
const boneSaltVault: Layout = (b) => {
  b.rect(8, 2, 27, 16); b.rect(5, 8, 8, 10);
  const niches: Pos[] = [];
  for (const x of [b.ri(10, 13), b.ri(16, 20), b.ri(23, 26)]) { const y = b.chance(0.5) ? 1 : 17; b.rect(x, y, x + 1, y); niches.push({ x, y }); }
  b.gnaw(0.06);
  for (const x of [11, 15, 19, 23])
    for (const y of [5, 9, 13]) {
      const r = b.rnd();
      if (r < 0.12) continue; // gone
      if (r < 0.3) { b.pool(x, y, 1, "rubble"); continue; } // down
      b.block(x, y, r > 0.82 ? 2 : 1, r > 0.82 ? 2 : 1);
    }
  b.pool(b.ri(12, 18), b.chance(0.5) ? 7 : 11, 1, "quicksand"); b.pool(b.ri(20, 26), b.chance(0.5) ? 3 : 15, 1, "quicksand"); // salt pans
  for (let i = 0; i < 3; i++) b.pool(b.chance(0.5) ? 27 : b.ri(10, 26), b.chance(0.5) ? 2 : 16, 1, "rubble"); // bone drifted against the walls
  if (b.chance(0.6)) b.pool(b.ri(13, 25), b.chance(0.5) ? 7 : 11, 1, "pit"); // a shaft
  if (b.chance(0.5)) b.pool(b.ri(12, 26), b.ri(3, 15), 0, "acid");
  b.nooks.push(...niches);
  b.mouths.push({ x: 26, y: 7 }, { x: 25, y: 14 }, { x: 25, y: 3 }, { x: 17, y: 3 }, { x: 21, y: 11 });
};

/** The Gnawed Crypt: an aisle and a transept crossing, four burial chambers in the corners, and holes chewed through the walls. */
const gnawedCrypt: Layout = (b) => {
  b.rect(6, 8, 27, 10); b.rect(16, 2, 18, 16);
  const rooms = [{ x0: 8, y0: 2 }, { x0: 20, y0: 2 }, { x0: 8, y0: 12 }, { x0: 20, y0: 12 }];
  for (const r of rooms) b.rect(r.x0, r.y0, r.x0 + 6, r.y0 + 4);
  b.oval(27, 9, 1.6, 2.6);
  b.gnaw(0.1);
  for (const r of rooms) {
    const top = r.y0 < 9, west = r.x0 < 16;
    const dx = r.x0 + b.ri(1, 4), wy = top ? 7 : 11;
    b.set(dx, wy, "sand"); b.set(dx + 1, wy, "sand"); // onto the aisle
    const dy = r.y0 + b.ri(1, 3), wx = west ? 15 : 19;
    b.set(wx, dy, "sand"); if (b.chance(0.5)) b.set(wx, dy + (dy < r.y0 + 3 ? 1 : -1), "sand"); // onto the transept
    // the dead: a sarcophagus or two, whole or broken open
    const cy = r.y0 + 2;
    for (const sx of [r.x0 + 1, r.x0 + 4]) {
      if (!b.chance(0.8)) continue;
      const r2 = b.rnd();
      if (r2 < 0.45) b.block(sx, cy, 2, 1);
      else if (r2 < 0.8) { b.paint(sx, cy, "rubble"); b.paint(sx + 1, cy, "rubble"); }
      else { b.paint(sx, cy, "pit"); b.paint(sx + 1, cy, "pit"); } // an open grave
    }
    b.nooks.push({ x: west ? r.x0 : r.x0 + 6, y: top ? r.y0 : r.y0 + 4 });
  }
  // gnawed through: holes in the walls, with what was chewed out lying by them
  for (let i = 0; i < 3; i++) {
    const x = b.ri(9, 25), y = b.chance(0.5) ? 7 : 11;
    if (b.get(x, y) !== "wall" || x === 15 || x === 19) continue;
    b.set(x, y, "rubble"); b.pool(x, y + (y === 7 ? 1 : -1), 0, "rubble");
  }
  b.pool(b.chance(0.5) ? 11 : 23, b.chance(0.5) ? 4 : 14, 1, "acid"); // grave rot
  if (b.chance(0.6)) b.pool(17, b.chance(0.5) ? 3 : 15, 0, "quicksand");
  b.pool(b.ri(21, 25), 9, 0, "rubble");
  const side = b.chance(0.5);
  b.mouths.push({ x: 25, y: side ? 3 : 15 }, { x: 27, y: 9 }, { x: 25, y: side ? 15 : 3 }, { x: 17, y: side ? 16 : 2 }, { x: 12, y: side ? 3 : 15 });
  b.nooks.push({ x: 17, y: side ? 2 : 16 });
};

/** Hollow Reliquary: a walled sanctum in the middle of a hall, a walk all round it, and the corners of the floor fallen away. */
const hollowReliquary: Layout = (b) => {
  b.rect(8, 2, 27, 16); b.rect(5, 8, 8, 10);
  b.gnaw(0.08);
  b.rect(14, 6, 22, 12, "wall"); b.rect(15, 7, 21, 11); // the sanctum
  b.set(22, 9, "sand"); if (b.chance(0.6)) b.set(22, b.chance(0.5) ? 8 : 10, "sand"); // its door faces away from the way in
  const side = b.chance(0.5), sx = b.ri(16, 20);
  b.set(sx, side ? 6 : 12, "sand"); // and a postern
  if (b.chance(0.35)) b.set(sx + b.ri(-1, 1), side ? 12 : 6, "sand");
  b.block(18, 9); // what the relic stood on
  b.nooks.push({ x: 17, y: 9 }, { x: 19, y: 8 }, { x: 16, y: 10 });
  const corners = [{ x: 9, y: 3 }, { x: 26, y: 3 }, { x: 9, y: 15 }, { x: 26, y: 15 }].sort(() => b.rnd() - 0.5);
  for (const c of corners.slice(0, b.ri(2, 3))) b.pool(c.x + (c.x < 15 ? 1 : 0), c.y, b.chance(0.3) ? 2 : 1, "pit"); // hollow underfoot
  for (const [x, y] of [[11, 5], [11, 13], [25, 5], [25, 13]]) if (b.chance(0.75)) b.block(x, y);
  b.pool(b.ri(10, 12), b.ri(8, 10), 0, "rubble"); b.pool(b.ri(23, 26), b.ri(7, 11), 1, "rubble");
  b.pool(b.ri(14, 22), side ? 14 : 4, 1, "quicksand");
  if (b.chance(0.5)) b.pool(b.ri(14, 22), side ? 4 : 14, 0, "acid");
  b.mouths.push({ x: 25, y: 9 }, { x: 18, y: side ? 15 : 3 }, { x: 24, y: side ? 3 : 15 }, { x: 18, y: side ? 3 : 15 });
};

// ------------------------------------------------------------------ the Buried Cathedral

/** Chitin Cathedral: a nave with an aisle each side behind a row of columns, pews, a crossing, and an apse at the east end. */
const chitinCathedral: Layout = (b) => {
  b.rect(7, 3, 24, 15); b.rect(5, 7, 7, 11);
  b.oval(25, 9, 3, 3.7);
  const crossing = b.chance(0.6);
  if (crossing) b.rect(19, 2, 21, 16);
  b.gnaw(0.05);
  b.both((m) => {
    for (let x = 8; x <= 23; x += 3) if (!(crossing && x >= 19 && x <= 21)) b.block(x, m(5)); // the arcade
    b.block(23, m(7)); // the altar rail's posts
  });
  for (const x of [10, 12, 14, 16]) b.both((m) => { if (b.chance(0.8)) { b.paint(x, m(7), "rubble"); b.paint(x, m(8), "rubble"); } }); // pews
  const font = b.ri(12, 17);
  b.both((m) => { b.pool(font, m(3), 0, "acid"); b.pool(b.ri(21, 23), m(4), 0, "quicksand"); }); // fonts gone sour, and sand through the roof
  if (crossing) b.both((m) => { if (b.chance(0.6)) { b.paint(20, m(2), "pit"); b.paint(21, m(2), "pit"); } });
  b.nooks.push({ x: 8, y: 3 }, { x: 8, y: 15 }, { x: 27, y: 9 });
  b.mouths.push({ x: 26, y: 9 }, { x: 24, y: 3 }, { x: 24, y: 15 }, { x: 19, y: 4 }, { x: 19, y: 14 });
};

/** Spawning Chancel: a short nave into a round chancel where the hive spawns: pools ringed round the altar, mouths round the wall. */
const spawningChancel: Layout = (b) => {
  b.rect(6, 7, 13, 11); b.oval(20, 9, 7.4, 7.2);
  b.both((m) => { b.rect(4, Math.min(m(3), m(4)), 15, Math.max(m(3), m(4))); b.rect(4, m(5), 5, m(5)); }); // a walk round each side
  b.gnaw(0.08);
  b.block(20, 9); b.set(20, 9, "climb"); // the altar
  const n = 6, turn = b.rnd() * TAU;
  for (let k = 0; k < n; k++) { const a = turn + (k / n) * TAU; if (b.chance(0.85)) b.pool(20 + Math.cos(a) * 3.6, 9 + Math.sin(a) * 3.4, b.chance(0.15) ? 1 : 0, "acid"); } // spawning pools
  for (const x of [8, 10, 12]) b.both((m) => { if (b.chance(0.7)) b.paint(x, m(7), "rubble"); });
  b.both((m) => { if (b.chance(0.7)) b.block(15, m(7)); });
  b.pool(b.ri(9, 13), b.chance(0.5) ? 3 : 15, 0, "rubble");
  b.nooks.push({ x: 20, y: 2 }, { x: 20, y: 16 }, { x: 27, y: 9 });
  b.mouths.push({ x: 26, y: 9 }, { x: 22, y: 3 }, { x: 22, y: 15 }, { x: 16, y: 5 }, { x: 16, y: 13 });
  b.extraMouths = 1;
};

/** The Buried Undercroft: low vaults on fat piers, half of them full of the sand that came through the roof. */
const buriedUndercroft: Layout = (b) => {
  b.rect(7, 2, 27, 16); b.rect(5, 8, 7, 10);
  b.gnaw(0.2);
  const px = [10, 15, 20, 25], py = [5, 11];
  for (const x of px) for (const y of py) b.block(x, y, 2, 2);
  // bays the sand has filled to the roof, and drifts spilling from them
  const bx = [8, 13, 18, 23], by = [3, 8.5, 14];
  const filled: Pos[] = [];
  for (let i = 0; i < 6 && filled.length < 4; i++) {
    const c = b.ri(1, 3), r = b.ri(0, 2);
    if (filled.some((f) => f.x === c && f.y === r)) continue;
    filled.push({ x: c, y: r });
    b.oval(bx[c], by[r], 1.7, r === 1 ? 2 : 1.5, "wall");
    if (b.chance(0.75)) b.pool(bx[c] + (b.chance(0.5) ? 3 : -3), by[r] + b.ri(-1, 1), 1, "quicksand");
  }
  for (let i = 0; i + 1 < px.length; i++) for (const y of py) if (b.chance(0.3)) b.strip(px[i] + 2, y + b.ri(0, 1), px[i + 1] - 1, y + b.ri(0, 1), "rubble", 0.8); // fallen ribs
  b.pool(b.ri(9, 26), b.ri(3, 15), 1, "rubble");
  if (b.chance(0.6)) b.pool(b.ri(12, 26), b.ri(3, 15), 0, "acid");
  b.nooks.push({ x: 27, y: 2 }, { x: 27, y: 16 }, { x: 8, y: 2 }, { x: 8, y: 16 });
  b.mouths.push({ x: 27, y: 9 }, { x: 23, y: 3 }, { x: 23, y: 15 }, { x: 18, y: 9 }, { x: 13, y: 14 });
};

// ------------------------------------------------------------------ the last rooms

/** The Primordium Heart: one great round chamber, a ring of standing stones, and nowhere to hide in the middle of it. */
const primordiumHeart: Layout = (b) => {
  b.oval(18, 9, 9.6, 7.4); b.rect(5, 7, 10, 11);
  b.gnaw(0.3);
  const turn = b.rnd() * TAU;
  for (let k = 0; k < 8; k++) {
    const a = turn + (k / 8) * TAU;
    if (Math.cos(a) < -0.85) continue; // (the way in stays open)
    const x = Math.round(18 + Math.cos(a) * 5.6), y = Math.round(9 + Math.sin(a) * 4.4);
    b.block(x, y); if (k % 2) b.set(x, y, "climb");
  }
  b.pool(b.ri(11, 13), b.chance(0.5) ? 6 : 12, 1, "rubble"); b.pool(b.ri(21, 25), b.chance(0.5) ? 5 : 13, 0, "rubble");
  b.pool(b.ri(14, 22), b.chance(0.5) ? 3 : 15, 1, "acid"); b.pool(b.ri(24, 26), b.ri(7, 11), 0, "acid");
  b.pool(b.ri(15, 21), b.ri(8, 10), 0, "quicksand");
  b.mouths.push({ x: 18, y: 3 }, { x: 18, y: 15 }, { x: 24, y: 5 }, { x: 24, y: 13 });
  b.boss = { x: 25, y: 9 };
};

/** Throne of Grubs: a pillared hall up to a dais, grub pits either side of the approach, and a gallery behind each wall. */
const throneOfGrubs: Layout = (b) => {
  b.rect(6, 5, 21, 13); b.rect(22, 6, 24, 12); b.oval(25, 9, 3.4, 5.4);
  b.both((m) => {
    b.rect(8, Math.min(m(2), m(3)), 25, Math.max(m(2), m(3))); // a gallery
    for (let x = 8; x <= 20; x++) if ((x - 8) % 4 < 2) b.set(x, m(4), "sand"); // its arches onto the hall
    b.rect(24, m(4), 25, m(4)); // and its way up onto the dais
  });
  b.gnaw(0.12);
  b.both((m) => {
    for (const x of [13, 19]) { b.block(x, m(7)); if (b.chance(0.5)) b.set(x, m(7), "climb"); }
    for (const x of [10, 16]) if (b.chance(0.85)) { b.paint(x, m(6), "pit"); b.paint(x + 1, m(6), "pit"); if (b.chance(0.4)) b.paint(x, m(5), "pit"); } // grub pits
  });
  b.strip(22, 6, 22, 12, "rubble", 0.7); // heaped at the foot of the dais
  b.pool(b.ri(23, 25), b.chance(0.5) ? 6 : 12, 0, "acid"); b.pool(b.ri(14, 18), 9, 0, "acid");
  b.pool(b.ri(9, 12), b.ri(8, 10), 0, "rubble");
  b.nooks.push({ x: 8, y: 2 }, { x: 8, y: 16 });
  b.mouths.push({ x: 20, y: 2 }, { x: 20, y: 16 }, { x: 26, y: 5 }, { x: 26, y: 13 });
  b.boss = { x: 26, y: 9 };
};

/** The Last Burrow: three bores into a den, boulders to fight round, and burrow holes all round its wall. */
const lastBurrow: Layout = (b) => {
  b.oval(20, 9, 7.6, 6.6);
  b.worm(5, 7, 14, 4, 2, 1); b.worm(5, 11, 14, 14, 2, 1); b.worm(5, 9, 13, 9, 1, 0.6);
  const holes: Pos[] = [];
  for (const deg of [-100, -58, -20, 20, 58, 100]) {
    if (!b.chance(0.85)) continue;
    const a = ((deg + b.ri(-8, 8)) * Math.PI) / 180;
    const p = { x: Math.round(Math.min(27, 20 + Math.cos(a) * 8.4)), y: Math.round(Math.min(16.4, Math.max(1.6, 9 + Math.sin(a) * 7.4))) };
    b.oval(p.x, p.y, 1.3, 1.2); b.worm(p.x, p.y, 20 + Math.cos(a) * 6, 9 + Math.sin(a) * 5, 1, 0);
    holes.push(p);
  }
  b.gnaw(0.4);
  for (let i = 0; i < 5; i++) { const x = b.ri(15, 24), y = b.ri(5, 13); if (Math.abs(x - 22) + Math.abs(y - 9) > 2) b.block(x, y, b.chance(0.3) ? 2 : 1, 1); } // boulders
  b.pool(9, 9, 1, "rubble"); // the middle bore is half choked
  b.pool(b.ri(15, 19), b.ri(5, 13), 1, "quicksand"); b.pool(b.ri(20, 25), b.ri(5, 13), 0, "quicksand"); // spoil
  b.pool(b.ri(15, 25), b.ri(5, 13), 1, "rubble"); b.pool(b.ri(15, 25), b.ri(5, 13), 0, "rubble");
  b.pool(b.ri(16, 24), b.chance(0.5) ? 5 : 13, 0, "acid");
  holes.sort(() => b.rnd() - 0.5);
  b.mouths.push(...holes.slice(0, 4));
  b.nooks.push(...holes.slice(4));
  b.boss = { x: 23, y: 9 };
  b.extraMouths = 1;
};

/** Maw of the Hive: a great mouth. Teeth stand in from the rim all the way round, and the gullet drops away in the middle. */
const mawOfTheHive: Layout = (b) => {
  const cx = 17.5, cy = 9;
  b.oval(cx, cy, 10.5, 7.5); b.rect(5, 7, 9, 11);
  b.gnaw(0.25);
  const turn = b.rnd() * 0.5;
  for (let k = 0; k < 11; k++) {
    const a = turn + (k / 11) * TAU;
    if (Math.cos(a) < -0.8) continue; // (the way in)
    const long = b.ri(2, 3);
    for (let s = 0; s < long; s++) {
      const f = 0.96 - s * 0.11, x = Math.round(cx + Math.cos(a) * 10.5 * f), y = Math.round(cy + Math.sin(a) * 7.5 * f);
      b.block(x, y); if (s === long - 1 && b.chance(0.3)) b.set(x, y, "climb");
    }
  }
  for (let i = 0; i < 4; i++) { const a = b.rnd() * TAU; b.block(Math.round(cx + Math.cos(a) * 6), Math.round(cy + Math.sin(a) * 4.4), 1, b.chance(0.5) ? 2 : 1); } // teeth it has shed
  b.pool(17, 9, 2, "pit"); // the gullet
  for (let k = 0; k < 6; k++) { const a = b.rnd() * TAU; b.pool(17.5 + Math.cos(a) * 3.6, 9 + Math.sin(a) * 3.3, 0, "acid"); }
  b.pool(b.ri(10, 12), b.ri(6, 12), 1, "rubble"); b.pool(b.ri(21, 24), b.chance(0.5) ? 5 : 13, 1, "rubble"); b.pool(b.ri(13, 21), b.chance(0.5) ? 4 : 14, 0, "rubble");
  b.mouths.push({ x: 17, y: 3 }, { x: 17, y: 15 }, { x: 23, y: 5 }, { x: 23, y: 13 });
  b.boss = { x: 25, y: 9 };
};

/** What each layout is, and what it asks of a fight, in a line (for the gallery: scripts/roomgallery.ts). */
export const LAYOUT_NOTES: Record<string, string> = {
  "Wormwalk": "Worm bores looping between small chambers, loose sand where it churned. Many ways round; nobody sees far.",
  "Larval Pits": "One open cave, its floor a lattice of rearing pits. Long sight, little cover, and a shove ends things.",
  "Weeping Warrens": "A knot of small burrows with acid running down the walls in runnels. Short fights round corners.",
  "The Sagging Hall": "A hall with two roof-falls biting into it from either side, rubble round them, and a sunk middle of loose sand.",
  "The Gaping Larder": "A round store with a wide way in and cells let into its walls. What is worth taking is in the cells; so are the mouths.",
  "Brood Nursery": "A straight walk with brood cells off both sides. A rifle's lane down the middle, an ambush behind every door.",
  "Maw Gallery": "A gallery set with teeth above and below, pits down the middle, and an extra mouth in the sockets between the teeth.",
  "The Dripping Throat": "A gullet winding side to side, acid gathered at every bend, with thin ways cut across the folds.",
  "The Soap-Slick Gallery": "A gallery all the way round a block of resin, long slick runs down its floor, and a hollow at the block's heart.",
  "Bone-Salt Vault": "A built vault on rows of columns. Clear lanes between the rows; the middle row stands in the way.",
  "The Gnawed Crypt": "An aisle and a transept crossing, four burial chambers in the corners, and holes chewed through their walls.",
  "Hollow Reliquary": "A walled sanctum in the middle of a hall, its door facing away, and the corners of the floor fallen in.",
  "Chitin Cathedral": "Nave, aisles behind columns, pews, an apse at the far end. Built evenly: what is on one side is on the other.",
  "Spawning Chancel": "A short nave into a round chancel: spawning pools ringed round the altar, an extra mouth, a walk round each side.",
  "The Buried Undercroft": "Low vaults on fat piers, some bays filled to the roof with sand and drifts of it spilling from them.",
  "The Primordium Heart": "One great round chamber and a ring of standing stones. Nowhere to hide in the middle.",
  "Throne of Grubs": "A pillared hall up to a dais, grub pits either side of the approach, and a gallery behind each wall to come round by.",
  "The Last Burrow": "Three bores into a den full of boulders, with burrow holes (and mouths) all round its wall.",
  "Maw of the Hive": "A great mouth: teeth standing in from the rim, and the gullet dropping away in the middle.",
};

export const LAYOUTS: Record<string, Layout> = {
  "Wormwalk": wormwalk, "Larval Pits": larvalPits, "Weeping Warrens": weepingWarrens, "The Sagging Hall": saggingHall,
  "The Gaping Larder": gapingLarder, "Brood Nursery": broodNursery, "Maw Gallery": mawGallery, "The Dripping Throat": drippingThroat, "The Soap-Slick Gallery": soapSlickGallery,
  "Bone-Salt Vault": boneSaltVault, "The Gnawed Crypt": gnawedCrypt, "Hollow Reliquary": hollowReliquary,
  "Chitin Cathedral": chitinCathedral, "Spawning Chancel": spawningChancel, "The Buried Undercroft": buriedUndercroft,
  "The Primordium Heart": primordiumHeart, "Throne of Grubs": throneOfGrubs, "The Last Burrow": lastBurrow, "Maw of the Hive": mawOfTheHive,
};
