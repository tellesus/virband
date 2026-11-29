// Small seeded RNG (mulberry32) whose state lives in the game so everything is replayable.

export interface HasRng {
  rngState: number;
}

export function rand(g: HasRng): number {
  let t = (g.rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randInt(g: HasRng, lo: number, hi: number): number {
  return lo + Math.floor(rand(g) * (hi - lo + 1));
}

export function pick<T>(g: HasRng, arr: T[]): T {
  return arr[Math.floor(rand(g) * arr.length)];
}

export function d20(g: HasRng): number {
  return randInt(g, 1, 20);
}

const DICE = /^(\d+)d(\d+)([+-]\d+)?$/;

/** Roll an expression like "2d8+9". `mult` multiplies the number of dice (crits). */
export function rollDice(g: HasRng, expr: string, mult = 1): number {
  const m = DICE.exec(expr.replace(/\s/g, ""));
  if (!m) return parseInt(expr, 10) || 0;
  const n = parseInt(m[1], 10) * mult;
  const sides = parseInt(m[2], 10);
  const flat = m[3] ? parseInt(m[3], 10) : 0;
  let total = flat;
  for (let i = 0; i < n; i++) total += randInt(g, 1, sides);
  return total;
}

export function avgDice(expr: string): number {
  const m = DICE.exec(expr.replace(/\s/g, ""));
  if (!m) return parseInt(expr, 10) || 0;
  return parseInt(m[1], 10) * (parseInt(m[2], 10) + 1) / 2 + (m[3] ? parseInt(m[3], 10) : 0);
}
