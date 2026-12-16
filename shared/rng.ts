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

// ---- the dice tape: every roll since the last line of the log, written out, so the detailed chronicle can show the
// dice behind each line ("the dice tape" is taken by log() in engine.ts). It is not saved: only what reached the log is.
let tape: string[] = [];
const onTape = (s: string) => { if (tape.length < 40) tape.push(s); };
/** The rolls since the last call, and a fresh tape. */
export function takeTape(): string[] { const t = tape; tape = []; return t; }
/** Rolls made for nothing the log will tell (a fresh action starts with a clean tape). */
export function clearTape() { tape = []; }
/** Write a line of your own: an attack's sum, a save. `replaceLast` swaps it for the bare roll just made. */
export function tapeNote(s: string, replaceLast = false) { if (replaceLast && tape.length) tape[tape.length - 1] = s; else onTape(s); }

export function d20(g: HasRng): number {
  const n = randInt(g, 1, 20);
  onTape(`d20: ${n}`);
  return n;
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
  const each: number[] = [];
  for (let i = 0; i < n; i++) { const r = randInt(g, 1, sides); each.push(r); total += r; }
  if (n > 0) onTape(`${n}d${sides}${flat ? (flat > 0 ? "+" : "") + flat : ""}${mult > 1 ? ` (${m[1]}d${sides} ${mult === 2 ? "doubled" : `×${mult}`} for a critical)` : ""}: ${each.join(" + ")}${flat ? ` ${flat > 0 ? "+" : "−"} ${Math.abs(flat)}` : ""} = ${total}`);
  return total;
}

export function avgDice(expr: string): number {
  const m = DICE.exec(expr.replace(/\s/g, ""));
  if (!m) return parseInt(expr, 10) || 0;
  return parseInt(m[1], 10) * (parseInt(m[2], 10) + 1) / 2 + (m[3] ? parseInt(m[3], 10) : 0);
}
