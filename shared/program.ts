import type { Pos } from "./types";

// The Clockwork Warden's program: the shapes its instructions lock to. The server works them out when an instruction is
// queued; the DM's screen uses the same code to preview one before it is committed, so the two can never disagree.

/** How many instructions the Warden queues a round. */
export const PROGRAM_SLOTS = 2;
/** Below this share of its health one queued instruction is unreadable to the players. */
export const GLITCH_HIDE = 2 / 3;
/** Below this share of its health it also gets one unannounced Vir action a turn. */
export const GLITCH_ACT = 1 / 3;

export const DIRS: Pos[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
export const DIR_NAMES = ["east", "south", "west", "north"];

/**
 * What the shapes need to know about the room. `solid` is rock nobody can stand in (or off the map); `tall` is a tall
 * wall, which a climber can be standing on; `pit` is a hole in the floor; `sand` is the open sand round a ship or an
 * outcropping, which holds nothing up (left out, a room has none).
 */
export interface Grid {
  solid: (x: number, y: number) => boolean;
  tall: (x: number, y: number) => boolean;
  pit: (x: number, y: number) => boolean;
  sand?: (x: number, y: number) => boolean;
}

/** Which of the four directions a tile lies in, as seen from `from` (the longer axis wins). */
export function dirToward(from: Pos, to: Pos): number {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 0 : 2;
  return dy > 0 ? 1 : 3;
}

export interface Shape {
  tiles: Pos[];
  dir?: number;
  end?: Pos; // March: where it means to stop
  target?: Pos;
}

/**
 * The tiles an instruction locks to when queued from `from`. `op` and `p` are the instruction's `param.op` and `param`.
 * Returns a sentence instead when it cannot be queued like that.
 */
export function programShape(op: string, p: any, from: Pos, target: Pos | undefined, grid: Grid): Shape | string {
  const tiles: Pos[] = [];
  switch (op) {
    case "beam":
    case "march": {
      if (!target || (target.x === from.x && target.y === from.y)) return "Click a tile in the direction it should go.";
      const dir = dirToward(from, target), d = DIRS[dir];
      const max = op === "march" ? p.tiles ?? 6 : 99;
      let edge = false;
      for (let i = 1; i <= max; i++) {
        const x = from.x + d.x * i, y = from.y + d.y * i;
        if (grid.solid(x, y)) break;
        // it cannot walk into a hole or up a wall, and it stops at the edge of the open sand (2026-12-28: it marched
        // off an outcropping and stood on the sand that swallows everything else)
        if (op === "march" && (grid.pit(x, y) || grid.tall(x, y) || grid.sand?.(x, y))) { edge = !!grid.sand?.(x, y); break; }
        tiles.push({ x, y });
        if (grid.tall(x, y)) break; // a Beam strikes the tall wall it meets (and whoever is perched on it) and goes no further
      }
      if (!tiles.length) return edge ? "Open sand lies that way: it will not march off the edge." : "Rock is in the way.";
      return { tiles, dir, end: op === "march" ? tiles[tiles.length - 1] : undefined };
    }
    case "slam":
    case "clamp": {
      const r = op === "slam" ? p.radius ?? 2 : p.reach ?? 2;
      for (let y = from.y - r; y <= from.y + r; y++)
        for (let x = from.x - r; x <= from.x + r; x++) {
          if (x === from.x && y === from.y) continue;
          if (grid.solid(x, y)) continue;
          if (op === "slam" && (x - from.x) ** 2 + (y - from.y) ** 2 > (r + 0.5) ** 2) continue;
          tiles.push({ x, y });
        }
      return { tiles };
    }
    case "assemble": {
      if (!target) return "Click the tile the drone should be built on.";
      if (Math.max(Math.abs(target.x - from.x), Math.abs(target.y - from.y)) > (p.range ?? 3)) return "Too far: within 3 tiles of it.";
      if (target.x === from.x && target.y === from.y) return "Not on its own tile.";
      if (grid.solid(target.x, target.y) || grid.tall(target.x, target.y) || grid.pit(target.x, target.y) || grid.sand?.(target.x, target.y)) return "Needs open floor.";
      return { tiles: [{ ...target }], target: { ...target } };
    }
    case "repair":
      return { tiles: [] };
  }
  return "Unknown instruction.";
}

/**
 * A beam several lanes wide (Borc's Sunbeam): from `from` in direction `dir`, the middle lane and `half` lanes on either
 * side of it, each running to its own first rock. A lane that meets a tall wall strikes it (and whoever is up on it)
 * and stops there. Nothing at all if the middle lane is blocked at once. The server and the aiming preview both use this.
 */
export function laneTiles(from: Pos, dir: number, grid: Grid, half = 1, len = 98): Pos[] {
  const d = DIRS[dir], side = { x: -d.y, y: d.x };
  const lane = (k: number): Pos[] => {
    const ox = from.x + side.x * k, oy = from.y + side.y * k, out: Pos[] = [];
    if (k !== 0 && (grid.solid(ox, oy) || grid.tall(ox, oy))) return out; // no room beside him for that lane to start
    for (let i = 1; i <= len; i++) { // (`len`: a wave that runs so far and no farther; a beam runs to the rock)
      const x = ox + d.x * i, y = oy + d.y * i;
      if (grid.solid(x, y)) break;
      out.push({ x, y });
      if (grid.tall(x, y)) break;
    }
    return out;
  };
  const mid = lane(0);
  if (!mid.length) return [];
  const out = [...mid];
  for (let k = 1; k <= half; k++) out.push(...lane(k), ...lane(-k));
  return out;
}

/** Where the Warden will be standing once what is already queued has run: the end of its last March, else where it is. */
export function programOrigin(pos: Pos, program: { end?: Pos }[] | undefined): Pos {
  for (let i = (program?.length ?? 0) - 1; i >= 0; i--) if (program![i].end) return program![i].end!;
  return pos;
}
