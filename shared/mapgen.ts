import type { Pos, Room, RoomKind, Tile, Terrain } from "./types";
import { BOSS_ROOM_NAMES, ROOM_NAMES } from "./data";

// Procedural cave rooms. Deterministic from the seed.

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

const passable = (t: Terrain) => t !== "wall" && t !== "pit" && t !== "climb";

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

export function generateRoom(seed: number, kind: RoomKind, index: number): Room {
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = tryGenerate(seed + attempt * 7919, kind, index);
    if (r) return r;
  }
  // Fallback: open arena.
  const tiles: Tile[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      tiles.push({ t: x === 0 || y === 0 || x === W - 1 || y === H - 1 ? "wall" : "sand", v: (x * 31 + y * 17) & 255 });
  return finish(tiles, seed, kind, index, mulberry(seed));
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
