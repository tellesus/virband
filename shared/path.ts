// Where a unit can walk this move, and by which way. The server (engine.ts `reachable`) and the board's preview
// (client/main.ts `reachC`) both run this, so the path drawn under the mouse is the path the unit then walks.
//
// A diagonal step costs what a straight one does, so most tiles can be reached by many equally short ways. Which one
// a unit takes is chosen in this order (2026-12-15: units zigzagged on diagonals for no reason, and walked through
// acid with dry ground beside it):
//   1. no harm on the way: acid, magma (to what it burns) and a trap the party knows about are gone round whenever the
//      move allows it, even the long way round. Stepping into one on purpose (the tile clicked) and out of the one the
//      unit stands in are fine;
//   2. the least movement;
//   3. the fewest diagonal steps, then the fewest turns: a straight line where there is one.

export interface PathNode {
  /** Movement spent to get here. */
  cost: number;
  /** The tile before this one (index y*w+x), -1 at the start. */
  prev: number;
  /** The map the `prev` chain is to be followed in (see pathSteps): the safe way and the short way are kept apart. */
  via?: Map<number, PathNode>;
}

export interface PathRules {
  w: number;
  h: number;
  /** Where the unit stands (index y*w+x). */
  start: number;
  /** Movement it has. */
  budget: number;
  /** Movement to step onto this tile; Infinity when it cannot. */
  step(x: number, y: number): number;
  /** A foe or an object stands there: no way through. */
  blocked(x: number, y: number): boolean;
  /** Stepping onto it hurts (acid, magma, a known trap). */
  hazard(i: number): boolean;
  /** Movement ends there (quicksand). */
  stops(i: number): boolean;
}

interface Label { k: number[]; prev: number; dir: number; cost: number }

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

/** `safe`: harm only on the last step (the tile clicked), never on the way. Otherwise anything goes, least movement first. */
function search(R: PathRules, safe: boolean): Map<number, Label> {
  const best = new Map<number, Label>();
  const k0 = safe ? [0, 0, 0] : [0, 0, 0, 0];
  best.set(R.start, { k: k0, prev: -1, dir: -1, cost: 0 });
  const open: [number[], number][] = [[k0, R.start]];
  while (open.length) {
    open.sort((a, b) => cmp(a[0], b[0]));
    const [k, cur] = open.shift()!;
    const here = best.get(cur)!;
    if (cmp(here.k, k) < 0) continue; // (a better way here was found since this one was queued)
    if (cur !== R.start && (R.stops(cur) || (safe && R.hazard(cur)))) continue; // the way ends here
    const cx = cur % R.w, cy = (cur / R.w) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= R.w || ny >= R.h) continue;
        const sc = R.step(nx, ny);
        if (!isFinite(sc) || R.blocked(nx, ny)) continue;
        const cost = here.cost + sc;
        if (cost > R.budget) continue;
        const ni = ny * R.w + nx;
        const dir = (dy + 1) * 3 + (dx + 1);
        const diag = dx && dy ? 1 : 0;
        const turn = here.dir !== -1 && here.dir !== dir ? 1 : 0;
        const nk = safe
          ? [cost, here.k[1] + diag, here.k[2] + turn]
          : [cost, here.k[1] + (R.hazard(ni) ? 1 : 0), here.k[2] + diag, here.k[3] + turn];
        const ex = best.get(ni);
        if (ex && cmp(ex.k, nk) <= 0) continue;
        best.set(ni, { k: nk, prev: cur, dir, cost });
        open.push([nk, ni]);
      }
  }
  return best;
}

/** Every tile the unit can get to this move, each by the way it would take (see the top of this file). */
export function findReach(R: PathRules): Map<number, PathNode> {
  const nodes = (m: Map<number, Label>) => {
    const out = new Map<number, PathNode>();
    for (const [i, l] of m) out.set(i, { cost: l.cost, prev: l.prev });
    return out;
  };
  const short = nodes(search(R, false));
  const safe = nodes(search(R, true));
  const out = new Map<number, PathNode>();
  for (const [i, n] of short) {
    const s = safe.get(i);
    out.set(i, s ? { cost: s.cost, prev: s.prev, via: safe } : { cost: n.cost, prev: n.prev, via: short });
  }
  return out;
}

/** The way to tile `to`, from where the unit stands to there, with the movement spent by each tile. Empty if it can't get there. */
export function pathSteps(map: Map<number, PathNode>, to: number, w: number): { x: number; y: number; cost: number }[] {
  const n = map.get(to);
  if (!n) return [];
  const src = n.via ?? map;
  const out: { x: number; y: number; cost: number }[] = [];
  let cur = to;
  while (cur !== -1) {
    const node = src.get(cur);
    if (!node) break;
    out.push({ x: cur % w, y: (cur / w) | 0, cost: node.cost });
    cur = node.prev;
  }
  return out.reverse();
}
