import type { Pos, Room, RoomKind, Tile, Terrain } from "./types";
import { BOSS_ROOM_NAMES, ROOM_NAMES, SITES } from "./data";
import { Board, LAYOUTS } from "./rooms";

// The rooms fights happen in. Deterministic from the seed. A room of the hive is laid out to its name (rooms.ts); a
// place on the surface has its own builder below.

function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 30;
const H = 19;

export function idx(room: { w: number }, x: number, y: number) {
  return y * room.w + x;
}

const passable = (t: Terrain) => t !== "wall" && t !== "pit" && t !== "climb" && t !== "dune";

function flood(tiles: Tile[], w: number, h: number, sx: number, sy: number): Set<number> {
  const seen = new Set<number>();
  const stack = [sy * w + sx];
  seen.add(sy * w + sx);
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % w;
    const y = (c / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (seen.has(i) || !passable(tiles[i].t)) continue;
      seen.add(i);
      stack.push(i);
    }
  }
  return seen;
}

/**
 * A place on the surface. Every one so far has the Felis Margarita lying bow to the east with open sand all round her,
 * and the party starting at her stern.
 * "deck": a sailing sandship is grappled alongside, joined to her by two boarding planks. The pirates' hatches are the
 * room's "mouths": the only places anything can arrive once the fight has begun. The seed picks which side the pirates
 * lie on and where the planks land.
 * "hydra": she lies alone. The hydra's lair is the sand off her bow; there are no mouths (what swims comes up anywhere).
 * "flagship": as "deck", but the ship alongside is the Commodore's: she stands amidships on it (the lair), and her
 * two gun crews at their guns on its near rail (the posts).
 * "wrecks": a wrecked sandship lies where the pirates' would, broken and half under, joined to her by what is left of
 * its rigging; no hatches (what swims comes up anywhere). The yearling's lair is the sand off her bow.
 */
export function generateSite(site: string, seed: number, kind: RoomKind, opts: { gun?: boolean } = {}): Room {
  if (SITES[site]?.look === "rock") {
    for (let attempt = 0; attempt < 40; attempt++) {
      const r = tryOutcrop(site, seed + attempt * 7919, kind);
      if (r) return { ...r, seed };
    }
  }
  const rnd = mulberry(seed);
  const tiles: Tile[] = [];
  for (let i = 0; i < W * H; i++) tiles.push({ t: "dune", v: Math.floor(rnd() * 256) });
  const south = rnd() < 0.5; // the pirates lie to the south instead of the north
  const fy = (y: number) => (south ? H - 1 - y : y);
  const set = (x: number, y: number, t: Terrain) => { if (x >= 0 && y >= 0 && x < W && y < H) tiles[fy(y) * W + x].t = t; };
  // her hull: seven tiles in the beam, tapering to the bow
  for (let x = 1; x <= 23; x++) {
    const half = x <= 1 ? 2 : x <= 20 ? 3 : x === 21 ? 2 : x === 22 ? 1 : 0;
    for (let y = 9 - half; y <= 9 + half; y++) set(x, y, "sand");
  }
  // what stands on her deck: the boiler tanks aft, the wheelhouse amidships, and a paddlewheel housing on each side
  for (let x = 5; x <= 6; x++) set(x, 9, "wall");
  for (let x = 10; x <= 11; x++) for (let y = 8; y <= 10; y++) set(x, y, "wall");
  for (let x = 8; x <= 10; x++) { set(x, 5, "wall"); set(x, 13, "wall"); }
  const pirates = site === "deck" || site === "flagship", wreck = site === "wrecks";
  const alone = !pirates && !wreck; // no second ship
  if (!alone) {
    // the pirates' ship (or the wreck), three tiles in the beam, lying two tiles off
    for (let x = 7; x <= 27; x++) for (let y = 1; y <= 3; y++) set(x, y, "sand");
    set(7, 1, "dune"); set(7, 3, "dune"); set(27, 1, "dune"); set(27, 3, "dune");
    set(22, 2, "wall"); // her mast
    // two boarding planks, two tiles wide
    const a = 13 + Math.floor(rnd() * 2), b = 18 + Math.floor(rnd() * 3);
    for (const px of [a, a + 1, b, b + 1]) { set(px, 4, "sand"); set(px, 5, "sand"); }
    if (wreck) {
      // broken: her stern gone under, holes stove in her deck, her mast down across it as wreckage
      for (let x = 7; x <= 10; x++) for (let y = 1; y <= 3; y++) set(x, y, "dune");
      for (let i = 0; i < 4; i++) { const x = 11 + Math.floor(rnd() * 15), y = 1 + Math.floor(rnd() * 3); if (x !== a && x !== a + 1 && x !== b && x !== b + 1) set(x, y, "dune"); }
      set(22, 2, "rubble");
      for (let i = 0; i < 4; i++) set(11 + Math.floor(rnd() * 16), 1 + Math.floor(rnd() * 3), "rubble");
      for (const px of [a, a + 1, b, b + 1]) set(px, 3, "sand"); // (the planks still land on deck)
    }
  }
  // a little cargo lashed to her deck (costs 2 to cross, like rubble)
  const cargo: Pos[] = [{ x: 14, y: 11 }, { x: 16, y: 7 }, { x: 18, y: 10 }, { x: 8, y: 7 }, { x: 13, y: 9 }];
  for (const c of cargo) if (rnd() < 0.6) set(c.x, c.y, "rubble");
  // hatches on the pirates' deck
  const mouths: Pos[] = !pirates ? [] : [{ x: 9, y: 2 }, { x: 17, y: 2 }, { x: 25, y: 2 }].map((p) => ({ x: p.x, y: fy(p.y) }));
  for (const m of mouths) tiles[m.y * W + m.x].t = "mouth";
  // the boss: the Commodore amidships on her own deck; anything that swims, in the sand off the Felis Margarita's bow
  const lair: Pos | undefined = !SITES[site]?.boss ? undefined : site === "flagship" ? { x: 20, y: fy(2) } : { x: 26, y: fy(6) };
  // the flagship's two guns, on her near rail, either side of the planks
  const posts: Pos[] | undefined = site === "flagship" ? [{ x: 11, y: fy(3) }, { x: 24, y: fy(3) }] : undefined;
  if (posts) for (const p of posts) tiles[p.y * W + p.x].t = "sand";
  const start: Pos[] = [{ x: 3, y: 9 }, { x: 2, y: 8 }, { x: 2, y: 10 }, { x: 3, y: 7 }].map((p) => ({ x: p.x, y: fy(p.y) }));
  return {
    w: W, h: H, tiles,
    explored: new Array(W * H).fill(true),
    items: [], traps: [], fx: [], start, mouths, kind,
    name: SITES[site]?.room ?? "The Dune Sea",
    seed, open: true, site, ...(lair ? { lair } : {}), ...(posts ? { posts } : {}),
    // her swivel gun, when she carries one: at the rail on the side the trouble comes from
    ...(opts.gun ? { gun: { x: 12, y: fy(6) } } : {}),
  };
}

/**
 * A rocky outcropping in the Dune Sea: a rough oval of bare rock with open sand all round it and two or three pools of
 * open sand inside it, boulders for cover, loose scree, and three fissures (the room's "mouths": where more can come
 * up once the fight is on). The party lands on its west side, off the ship's gangway. Returns null when the shape
 * came out wrong (a fissure cut off, too little rock), and the caller tries the next seed.
 */
function tryOutcrop(site: string, seed: number, kind: RoomKind): Room | null {
  const rnd = mulberry(seed);
  const tiles: Tile[] = [];
  for (let i = 0; i < W * H; i++) tiles.push({ t: "dune", v: Math.floor(rnd() * 256) });
  const at = (x: number, y: number) => tiles[y * W + x];
  const ph = [rnd() * 6.283, rnd() * 6.283, rnd() * 6.283];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const dx = (x - 14.5) / 13.5, dy = (y - 9) / 8;
      const ang = Math.atan2(dy, dx);
      const edge = 0.97 + 0.1 * Math.sin(ang * 3 + ph[0]) + 0.07 * Math.sin(ang * 5 + ph[1]) + 0.05 * Math.sin(ang * 9 + ph[2]);
      if (Math.hypot(dx, dy) < edge) at(x, y).t = "sand";
    }
  // the landing, where the gangway comes down
  for (let x = 1; x <= 3; x++) for (let y = 8; y <= 10; y++) at(x, y).t = "sand";
  const start: Pos[] = [{ x: 2, y: 9 }, { x: 1, y: 8 }, { x: 1, y: 10 }, { x: 3, y: 8 }];
  const far = (x: number, y: number, n: number) => start.every((s) => Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) >= n);
  // pools of open sand in the rock
  const dealt = 2 + Math.floor(rnd() * 2);
  const pools = SITES[site]?.pools ?? dealt; // (Entheranax's hoard has more: the sand is air to him)
  for (let i = 0; i < pools; i++) {
    const cx = 8 + rnd() * 15, cy = 4 + rnd() * 10, rad = 1.2 + rnd() * 0.9;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (Math.hypot(x - cx, (y - cy) * 1.15) < rad && far(x, y, 5)) at(x, y).t = "dune";
  }
  const rock = () => { for (let i = 0; i < 60; i++) { const x = 5 + Math.floor(rnd() * 23), y = 1 + Math.floor(rnd() * (H - 2)); if (at(x, y).t === "sand" && far(x, y, 4)) return { x, y }; } return null; };
  // boulders, sometimes two tiles of them
  for (let i = 0; i < 7; i++) {
    const p = rock();
    if (!p) continue;
    at(p.x, p.y).t = "wall";
    if (rnd() < 0.5) { const q = { x: p.x + (rnd() < 0.5 ? 1 : 0), y: p.y + 1 }; if (q.y < H - 1 && at(q.x, q.y).t === "sand" && far(q.x, q.y, 4)) at(q.x, q.y).t = "wall"; }
  }
  for (let i = 0; i < 9; i++) { const p = rock(); if (p) at(p.x, p.y).t = "rubble"; }
  // three fissures, well apart, in the far two thirds of the rock
  const mouths: Pos[] = [];
  for (let i = 0; i < 300 && mouths.length < 3; i++) {
    const x = 11 + Math.floor(rnd() * 16), y = 2 + Math.floor(rnd() * (H - 4));
    if (at(x, y).t !== "sand") continue;
    if (mouths.some((m) => Math.max(Math.abs(m.x - x), Math.abs(m.y - y)) < 6)) continue;
    mouths.push({ x, y });
  }
  if (mouths.length < 3) return null;
  for (const m of mouths) at(m.x, m.y).t = "mouth";
  // whatever rock the party cannot walk to is not part of this outcropping
  const seen = flood(tiles, W, H, start[0].x, start[0].y);
  for (let i = 0; i < W * H; i++) if (!seen.has(i) && tiles[i].t !== "dune" && tiles[i].t !== "wall") tiles[i].t = "dune";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (at(x, y).t !== "wall") continue;
    let touches = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < H && seen.has(ny * W + nx)) touches = true; }
    if (!touches) at(x, y).t = "dune";
  }
  if (mouths.some((m) => !seen.has(m.y * W + m.x)) || start.some((s) => !seen.has(s.y * W + s.x)) || seen.size < 170) return null;
  return {
    w: W, h: H, tiles,
    explored: new Array(W * H).fill(true),
    items: [], traps: [], fx: [], start, mouths, kind,
    name: SITES[site]?.room ?? "An Outcropping",
    seed, open: true, site,
  };
}

/** What a room of the hive is called: dealt from the seed, and it decides how the room is laid out (rooms.ts). */
export function roomName(seed: number, kind: RoomKind, index: number): string {
  const names = kind === "boss" ? BOSS_ROOM_NAMES : ROOM_NAMES;
  return names[(seed + index * 3) % names.length];
}

/** How many seeds the last room built had to go through (for the tests: a layout that keeps failing its checks shows here). */
export let lastAttempts = 0;

/** `moreMouths`: tunnel mouths on top of the room's own (a hive boon: Riddled Rock). */
export function generateRoom(seed: number, kind: RoomKind, index: number, moreMouths = 0): Room {
  const name = roomName(seed, kind, index);
  const layout = LAYOUTS[name];
  if (layout)
    for (let attempt = 0; attempt < 60; attempt++) {
      const r = tryLayout(layout, seed + attempt * 7919, kind, name, moreMouths);
      if (r) { lastAttempts = attempt + 1; return { ...r, seed }; }
    }
  lastAttempts = 99;
  // A name with no layout of its own, or one whose layout would not come out: a plain cave, as every room once was.
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = tryGenerate(seed + attempt * 7919, kind, index);
    if (r) return { ...r, name, seed };
  }
  // Fallback: open arena.
  const tiles: Tile[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      tiles.push({ t: x === 0 || y === 0 || x === W - 1 || y === H - 1 ? "wall" : "sand", v: (x * 31 + y * 17) & 255 });
  return { ...finish(tiles, seed, kind, index, mulberry(seed)), name };
}

const DRY = (t: Terrain) => t === "sand" || t === "rubble" || t === "mouth";
const WET = (t: Terrain) => t === "acid" || t === "quicksand";

/**
 * A room drawn by its layout (rooms.ts), then held to what every room must be: all of it walkable from the start, a dry
 * way to every tunnel mouth, a second way round the middle of the main one, and room enough to fight in. Null when it
 * is not, and the caller tries the next seed.
 */
/** The nearest a tunnel mouth comes to the party's chamber (which ends at x 5): a short run, not a step. */
const MOUTH_NEAR = 11;
function tryLayout(layout: (b: Board) => void, seed: number, kind: RoomKind, name: string, moreMouths = 0): Room | null {
  const rnd = mulberry(seed);
  const b = new Board(rnd);
  layout(b);
  const t = b.t;
  const at = (x: number, y: number): Terrain => (x < 0 || y < 0 || x >= W || y >= H ? "wall" : t[y * W + x]);
  for (let y = 6; y <= 12; y++) for (let x = 1; x <= 5; x++) t[y * W + x] = "sand"; // the party's chamber is always whole
  for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) t[i] = "wall"; }
  const START = 9 * W + 3;
  // what cannot be walked to is not part of the room, and a pit nobody can stand beside is just rock
  const tiles: Tile[] = t.map((tt) => ({ t: tt, v: Math.floor(rnd() * 256) }));
  const seen = flood(tiles, W, H, 3, 9);
  for (let i = 0; i < W * H; i++) if (passable(t[i]) && !seen.has(i)) t[i] = tiles[i].t = "wall";
  const edge: number[] = [];
  for (const i of seen) edge.push(i);
  const pitOk = new Set<number>();
  while (edge.length) {
    const c = edge.pop()!, x = c % W, y = (c / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const n = (y + dy) * W + x + dx; if (at(x + dx, y + dy) === "pit" && !pitOk.has(n)) { pitOk.add(n); edge.push(n); } }
  }
  for (let i = 0; i < W * H; i++) if (t[i] === "pit" && !pitOk.has(i)) t[i] = tiles[i].t = "wall";
  // tunnel mouths: where the layout wants them first, then wherever there is room, well apart
  const mouths: Pos[] = [];
  const free = (p: Pos, gap: number) => p.x >= 11 && at(p.x, p.y) === "sand" && !mouths.some((m) => Math.abs(m.x - p.x) + Math.abs(m.y - p.y) < gap) && !(boss && Math.abs(boss.x - p.x) + Math.abs(boss.y - p.y) < gap);
  // (a spot the layout asked for that came out as something else: the nearest open floor to it will do)
  const settle = (p: Pos): Pos | undefined => {
    for (let r = 0; r <= 2; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const q = { x: Math.round(p.x) + dx, y: Math.round(p.y) + dy }; if (at(q.x, q.y) === "sand" && q.x >= 11) return q; }
    return undefined;
  };
  let boss: Pos | undefined;
  if (kind === "boss" && b.boss) { boss = settle(b.boss); if (!boss) return null; }
  // Three or four of them (it was two to four, all wherever the far floor happened to be: whole fights went by with
  // every mouth at the back wall, and the DM asked on 2026-12-22 for them to be more of a threat). Now there is one in
  // each third of the room's length, the nearest of them a short run from where the party comes in, and they are
  // shared between the upper and lower halves, so wherever the party stands a mouth is never far off.
  const want = 3 + Math.floor(rnd() * 2) + (kind === "boss" ? 1 : 0) + b.extraMouths + moreMouths - (boss ? 1 : 0);
  const BANDS: [number, number][] = [[MOUTH_NEAR, 16], [17, 22], [23, W - 2]];
  const inBand = (p: Pos, k: number) => p.x >= BANDS[k][0] && p.x <= BANDS[k][1];
  const floorIn = (x0: number, x1: number) => { const out: Pos[] = []; for (let y = 1; y < H - 1; y++) for (let x = x0; x <= x1; x++) if (at(x, y) === "sand") out.push({ x, y }); return out; };
  const nearOk = (p: Pos, gap: number) => at(p.x, p.y) === "sand" && !mouths.some((m) => Math.abs(m.x - p.x) + Math.abs(m.y - p.y) < gap) && !(boss && Math.abs(boss.x - p.x) + Math.abs(boss.y - p.y) < gap);
  // (from the half of the room, upper or lower, that has fewer mouths so far, when that half has room for one)
  const pickFrom = (cands: Pos[], gap: number): Pos | undefined => {
    const ok = cands.filter((p) => nearOk(p, gap));
    if (!ok.length) return undefined;
    const top = mouths.filter((m) => m.y < 9).length, low = mouths.filter((m) => m.y > 9).length;
    const half = top === low ? ok : ok.filter((p) => (top < low ? p.y < 9 : p.y > 9));
    const pool = half.length ? half : ok;
    return pool[Math.floor(rnd() * pool.length)];
  };
  // one for a third of the room that has none yet: where the layout wanted a mouth if it wanted one there, else any open floor in it
  const own = b.mouths.map(settle).filter((p): p is Pos => !!p);
  const bandMouth = (k: number) => {
    if (mouths.length >= want || [...mouths, ...(boss ? [boss] : [])].some((m) => inBand(m, k))) return;
    const p = own.find((q) => inBand(q, k) && free(q, 5)) ?? pickFrom(floorIn(BANDS[k][0], BANDS[k][1]), 6) ?? pickFrom(floorIn(BANDS[k][0], BANDS[k][1]), 4);
    if (p) mouths.push(p);
  };
  bandMouth(0); // (the near third first: it is the one the old rooms never had)
  bandMouth(2);
  bandMouth(1);
  for (const p of own) { if (mouths.length >= want) break; if (free(p, 5)) mouths.push(p); }
  const farFloor = floorIn(11, W - 2);
  for (const gap of [7, 5]) while (mouths.length < want) { const p = pickFrom(farFloor, gap); if (!p) break; mouths.push(p); }
  if (boss) mouths.push(boss); // (the boss stands on the last mouth: see buildRoom)
  if (mouths.length < 2) return null;
  // a dry way to every mouth: where acid or quicksand lies across the only way, it gives
  const cost = new Array<number>(W * H).fill(1e9), prev = new Array<number>(W * H).fill(-1);
  const deque: number[] = [START];
  cost[START] = 0;
  while (deque.length) {
    const c = deque.shift()!, x = c % W, y = (c / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = (y + dy) * W + x + dx, tt = at(x + dx, y + dy);
      if (!passable(tt)) continue;
      const nc = cost[c] + (WET(tt) ? 1 : 0);
      if (nc >= cost[n]) continue;
      cost[n] = nc; prev[n] = c;
      if (WET(tt)) deque.push(n); else deque.unshift(n);
    }
  }
  for (const m of mouths) for (let c = m.y * W + m.x; c !== -1; c = prev[c]) if (WET(t[c])) t[c] = "sand";
  for (const m of mouths) t[m.y * W + m.x] = "mouth";
  // a second way round: with the middle of the shortest way to the furthest mouth shut, the party can still get there
  const walk = (blocked: Set<number> | null, from: number) => {
    const d = new Map<number, number>([[from, -1]]);
    const q = [from];
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % W, y = (c / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = (y + dy) * W + x + dx;
        if ((!dx && !dy) || d.has(n) || !passable(at(x + dx, y + dy)) || blocked?.has(n)) continue;
        d.set(n, c); q.push(n);
      }
    }
    return d;
  };
  const open = walk(null, START);
  const steps = (i: number) => { let n = 0; for (let c = i; c !== START && c !== undefined; c = open.get(c)!) n++; return n; };
  if (mouths.some((m) => !open.has(m.y * W + m.x))) return null;
  const far = mouths.map((m) => m.y * W + m.x).sort((p, q) => steps(q) - steps(p))[0];
  const way: number[] = [];
  for (let c = far; c !== START; c = open.get(c)!) way.push(c);
  const shut = new Set<number>();
  for (let i = Math.floor(way.length * 0.4); i <= Math.ceil(way.length * 0.6) && i < way.length; i++) {
    const x = way[i] % W, y = (way[i] / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) shut.add((y + dy) * W + x + dx);
  }
  if (!walk(shut, START).has(far)) return null;
  // room enough to fight in, and some of it on the far side
  let floor = 0, right = 0;
  for (const i of open.keys()) { if (DRY(t[i])) floor++; if (i % W > W - 9) right++; }
  if (floor < 140 || right < 12) return null;
  // Climb-walls: tall walls next to the floor that only Zaxon can scale.
  for (let y = 1; y < H - 1; y++)
    for (let x = 6; x < W - 1; x++) {
      if (at(x, y) !== "wall") continue;
      let adj = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (passable(at(x + dx, y + dy))) adj++;
      if (adj >= 1 && rnd() < 0.2) t[y * W + x] = "climb";
    }
  for (let i = 0; i < W * H; i++) tiles[i].t = t[i];
  const start: Pos[] = [{ x: 3, y: 9 }, { x: 3, y: 8 }, { x: 2, y: 9 }, { x: 4, y: 9 }];
  const nooks = b.nooks.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })).filter((p) => p.x >= 9 && at(p.x, p.y) === "sand" && open.has(p.y * W + p.x));
  return {
    w: W, h: H, tiles,
    explored: new Array(W * H).fill(false),
    items: [], traps: [], fx: [], start, mouths, kind, name, seed,
    ...(nooks.length ? { nooks } : {}),
  };
}

/** A plain cave, as every room of the hive was before 2026-12-16 (kept for the tests to measure the new rooms against). */
export function caveRoom(seed: number, kind: RoomKind, index: number): Room {
  for (let attempt = 0; attempt < 30; attempt++) { const r = tryGenerate(seed + attempt * 7919, kind, index); if (r) return r; }
  throw new Error("no cave from seed " + seed);
}

function tryGenerate(seed: number, kind: RoomKind, index: number): Room | null {
  const rnd = mulberry(seed);
  let grid: boolean[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      grid.push(!edge && rnd() < 0.5);
    }
  // Carve a guaranteed starting chamber on the left.
  for (let y = 6; y < 13; y++) for (let x = 1; x < 6; x++) grid[y * W + x] = true;
  for (let it = 0; it < 4; it++) {
    const next = grid.slice();
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && grid[(y + dy) * W + x + dx]) n++;
        next[y * W + x] = grid[y * W + x] ? n >= 4 : n >= 5;
      }
    grid = next;
  }
  const tiles: Tile[] = grid.map((f, i) => ({ t: f ? "sand" : "wall", v: Math.floor(rnd() * 256) }) as Tile);
  const reach = flood(tiles, W, H, 3, 9);
  if (!reach.has(9 * W + 3) && tiles[9 * W + 3].t !== "sand") return null;
  // Remove unreachable floor.
  let floor = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].t === "sand") {
      if (reach.has(i)) floor++;
      else tiles[i].t = "wall";
    }
  }
  if (floor < W * H * 0.38) return null;
  // Need decent spread to the right.
  let right = 0;
  for (const i of reach) if (i % W > W - 9) right++;
  if (right < 14) return null;
  return finish(tiles, seed, kind, index, rnd);
}

function finish(tiles: Tile[], seed: number, kind: RoomKind, index: number, rnd: () => number): Room {
  const w = W, h = H;
  const get = (x: number, y: number) => tiles[y * w + x];
  const inb = (x: number, y: number) => x > 0 && y > 0 && x < w - 1 && y < h - 1;
  const floorList: Pos[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (get(x, y).t === "sand") floorList.push({ x, y });
  const farFloor = floorList.filter((p) => p.x > 8);
  const sx = 3, sy = 9;
  const connectedOk = () => {
    const reach = flood(tiles, w, h, sx, sy);
    for (let i = 0; i < tiles.length; i++) if ((tiles[i].t === "sand" || tiles[i].t === "rubble" || tiles[i].t === "acid" || tiles[i].t === "quicksand" || tiles[i].t === "mouth") && !reach.has(i)) return false;
    return true;
  };
  const blob = (cx: number, cy: number, r: number, t: Terrain) => {
    const changed: [number, Tile, Terrain][] = [];
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++) {
        if (!inb(x, y)) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r + 0.5 + rnd()) continue;
        const tl = get(x, y);
        if (tl.t !== "sand") continue;
        if (x < 8) continue; // keep start chamber clear
        changed.push([y * w + x, tl, tl.t]);
        tl.t = t;
      }
    return changed;
  };
  const sprinkle = (t: Terrain, count: number, r: number, safe: boolean) => {
    for (let i = 0; i < count && farFloor.length; i++) {
      const p = farFloor[Math.floor(rnd() * farFloor.length)];
      const ch = blob(p.x, p.y, r, t);
      if (safe && !connectedOk()) for (const [, tl, old] of ch) tl.t = old;
    }
  };
  sprinkle("quicksand", 1 + Math.floor(rnd() * 3), 1 + (rnd() < 0.5 ? 1 : 0), false);
  sprinkle("acid", 1 + Math.floor(rnd() * 3), 1, false);
  sprinkle("rubble", 3 + Math.floor(rnd() * 4), 1, false);
  sprinkle("pit", 1 + Math.floor(rnd() * 2), 1, true);
  // Climb-walls: tall walls next to the floor that only Zaxon can scale.
  for (let y = 1; y < h - 1; y++)
    for (let x = 6; x < w - 1; x++) {
      const t = get(x, y);
      if (t.t !== "wall") continue;
      let adj = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (passable(get(x + dx, y + dy)?.t ?? "wall")) adj++;
      if (adj >= 1 && rnd() < 0.22) t.t = "climb";
    }
  // Tunnel mouths.
  const mouths: Pos[] = [];
  const mouthCount = 2 + Math.floor(rnd() * 3) + (kind === "boss" ? 1 : 0);
  let guard = 0;
  while (mouths.length < mouthCount && guard++ < 300) {
    const p = farFloor[Math.floor(rnd() * farFloor.length)];
    if (!p || get(p.x, p.y).t !== "sand") continue;
    if (p.x < 11) continue;
    if (mouths.some((m) => Math.abs(m.x - p.x) + Math.abs(m.y - p.y) < 7)) continue;
    get(p.x, p.y).t = "mouth";
    mouths.push(p);
  }
  // Hero starts: four floor tiles near the left chamber.
  const start: Pos[] = [];
  const cand: Pos[] = [];
  for (let y = 5; y < 14; y++) for (let x = 1; x < 7; x++) if (get(x, y).t === "sand") cand.push({ x, y });
  cand.sort((a, b) => Math.abs(a.x - 3) + Math.abs(a.y - 9) - (Math.abs(b.x - 3) + Math.abs(b.y - 9)));
  for (const c of cand) {
    if (start.length >= 4) break;
    start.push(c);
  }
  const names = kind === "boss" ? BOSS_ROOM_NAMES : ROOM_NAMES;
  return {
    w, h, tiles,
    explored: new Array(w * h).fill(false),
    items: [], traps: [], fx: [], start, mouths, kind,
    name: names[(seed + index * 3) % names.length],
    seed,
  };
}
