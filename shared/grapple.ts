import type { Pos } from "./types";

// The arcanomechanic grappling hook (the DM's item, 2026-11-30): "attach to a high place within 7 squares and swing to
// any spot within 7 squares of that high place". The server works out where a hero can land with this; the board's
// aiming outline uses the same code, so the two can never disagree.

export const GRAPPLE = {
  reach: 7, // how far off the high place can be
  swing: 7, // how far from the high place the hero can land
};

/** What the hook needs to know about the room, as the hero who carries it knows it. */
export interface GrappleGrid {
  w: number;
  h: number;
  /** A high place the hook can bite on (and that the party has seen). */
  high: (x: number, y: number) => boolean;
  /** A tile this hero could be standing on right now: known, solid underfoot, nobody there. */
  stand: (x: number, y: number) => boolean;
  /** Nothing solid between two tiles (the ends themselves do not count). */
  clear: (a: Pos, b: Pos) => boolean;
}

const far = (a: Pos, b: Pos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The tiles strictly between two tiles, along the same line the game's line of sight walks. */
export function between(a: Pos, b: Pos): Pos[] {
  const out: Pos[] = [];
  let x0 = a.x, y0 = a.y;
  const dx = Math.abs(b.x - x0), dy = Math.abs(b.y - y0), sx = x0 < b.x ? 1 : -1, sy = y0 < b.y ? 1 : -1;
  let err = dx - dy;
  while (!(x0 === b.x && y0 === b.y)) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    if (x0 === b.x && y0 === b.y) break;
    out.push({ x: x0, y: y0 });
  }
  return out;
}

/**
 * Every tile the hero can swing to from `from`, with the high place the line goes over. Where two high places serve,
 * the shorter rope is used.
 */
export function grappleSpots(from: Pos, G: GrappleGrid): Map<number, Pos> {
  const out = new Map<number, Pos>(), cost = new Map<number, number>();
  for (let ay = Math.max(0, from.y - GRAPPLE.reach); ay <= Math.min(G.h - 1, from.y + GRAPPLE.reach); ay++)
    for (let ax = Math.max(0, from.x - GRAPPLE.reach); ax <= Math.min(G.w - 1, from.x + GRAPPLE.reach); ax++) {
      if (!G.high(ax, ay)) continue;
      const a = { x: ax, y: ay };
      if (!G.clear(from, a)) continue; // the hook has to be thrown there
      for (let y = Math.max(0, ay - GRAPPLE.swing); y <= Math.min(G.h - 1, ay + GRAPPLE.swing); y++)
        for (let x = Math.max(0, ax - GRAPPLE.swing); x <= Math.min(G.w - 1, ax + GRAPPLE.swing); x++) {
          if ((x === from.x && y === from.y) || !G.stand(x, y)) continue;
          const to = { x, y };
          if (!(x === ax && y === ay) && !G.clear(a, to)) continue; // ...and the swing needs open air
          const i = y * G.w + x, c = far(from, a) + far(a, to);
          if (c < (cost.get(i) ?? Infinity)) { cost.set(i, c); out.set(i, a); }
        }
    }
  return out;
}

/**
 * The same grid read off what a client has been sent, for the board's outline. `unknown` is what the party has not
 * seen (the DM's screen shows those tiles; a hero the DM runs still cannot swing into them). Where the screen cannot
 * tell, it leans to the cautious side: a line through an unseen tile is not offered.
 */
export function viewGrappleGrid(
  room: { w: number; h: number; tiles: string; open?: boolean; unknown?: number[] },
  units: { pos: Pos }[],
  tags: string[],
): GrappleGrid {
  const dark = new Set(room.unknown ?? []);
  const code = (x: number, y: number) => (x < 0 || y < 0 || x >= room.w || y >= room.h ? "w" : dark.has(y * room.w + x) ? "?" : room.tiles[y * room.w + x]);
  const climber = tags.includes("climber"), flyer = tags.includes("flying"), swims = tags.includes("sandswim");
  return {
    w: room.w, h: room.h,
    high: (x, y) => { const c = code(x, y); return c === "c" || (!!room.open && c === "w"); },
    stand: (x, y) => {
      const c = code(x, y);
      if (c === "?" || c === "w" || (c === "c" && !climber) || (c === "p" && !flyer) || (c === "d" && !flyer && !swims)) return false;
      return !units.some((o) => o.pos.x === x && o.pos.y === y);
    },
    clear: (a, b) => between(a, b).every((p) => { const c = code(p.x, p.y); return c !== "w" && c !== "c" && c !== "?"; }),
  };
}

/** The high place a swing from `from` to `to` goes over, or null when no swing gets there. */
export function grappleAnchor(from: Pos, to: Pos, G: GrappleGrid): Pos | null {
  if (to.x < 0 || to.y < 0 || to.x >= G.w || to.y >= G.h) return null;
  return grappleSpots(from, G).get(to.y * G.w + to.x) ?? null;
}
