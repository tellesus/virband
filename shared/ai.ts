import type { Game, GameEvent, Pos, Unit } from "./types";
import { ABILITIES, TEMPLATES, kitOf } from "./data";
import {
  adaptationBonus, alive, applyAction, autoProgram, bestGunLine, breathTiles, canEndAt, dist, enemies, gridOf, hasTag, los, partyUnits, phylacteryOf, reachable, stepCost, tileAt,
} from "./engine";
import { DIRS, GLITCH_ACT, laneTiles } from "./program";

// Simple but not-stupid autopilot for ordinary Vir. The DM drives bosses by hand.

function distField(g: Game, u: Unit, from: Pos): Float32Array {
  const r = g.room!;
  const f = new Float32Array(r.w * r.h).fill(Infinity);
  const start = from.y * r.w + from.x;
  f[start] = 0;
  const open: [number, number][] = [[0, start]];
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [c, cur] = open.shift()!;
    if (f[cur] < c) continue;
    const cx = cur % r.w, cy = (cur / r.w) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= r.w || ny >= r.h) continue;
        let sc = stepCost(g, u, nx, ny);
        if (!isFinite(sc)) continue;
        const ni = ny * r.w + nx;
        // Quicksand ends a walker's move, so each tile of it costs about a whole turn. Counting it that way lets a
        // minion tell a short dry way round from a band it simply has to wade through.
        if (sc > 1 && !u.burrowed && r.tiles[ni].t === "quicksand") sc = Math.max(sc, u.speed);
        if (f[ni] <= c + sc) continue;
        f[ni] = c + sc;
        open.push([c + sc, ni]);
      }
  }
  return f;
}

function targetable(g: Game, u: Unit): Unit[] {
  const detect = adaptationBonus(g).detect;
  return partyUnits(g).filter((h) => !h.hidden || dist(h.pos, u.pos) <= detect);
}

function chooseTarget(g: Game, u: Unit, pool: Unit[]): Unit | null {
  if (!pool.length) return null;
  if (u.taunt) {
    const t = pool.find((h) => h.id === u.taunt);
    if (t && u.status.challenged) return t;
  }
  let best: Unit | null = null;
  let bs = Infinity;
  for (const h of pool) {
    const d = dist(u.pos, h.pos);
    const s = d + (h.hp / h.maxHp) * 5 + (kitOf(h).form?.threat ?? TEMPLATES[h.templ]?.threat ?? 0); // the hive goes for healers and gunmen first
    if (s < bs) { bs = s; best = h; }
  }
  return best;
}

/**
 * A small minion (challenge 3 or less, nothing elite) goes for Knife Handle's echo when it can get at it this turn: it
 * takes the phantom for the real thing. That is what the echo is for (2026-12-15: the DM asked for it). A challenge
 * from Zaxon still comes first.
 */
function echoBait(g: Game, u: Unit, attacks: string[]): Unit | null {
  const t = TEMPLATES[u.templ];
  if ((t?.cr ?? 99) > 3 || u.manual || ["elite", "boss", "heavy"].some((x) => hasTag(u, x))) return null;
  if (u.taunt && u.status.challenged) return null;
  const reach = Math.max(0, ...attacks.map((id) => ABILITIES[id].range));
  if (!reach) return null;
  const echoes = g.units.filter((e) => e.templ === "echo" && e.side !== u.side && e.hp > 0 && dist(u.pos, e.pos) <= u.moveLeft + reach);
  return echoes.sort((a, b) => dist(u.pos, a.pos) - dist(u.pos, b.pos))[0] ?? null;
}

function attackAbilityFor(u: Unit, maxRange?: number): string[] {
  // (a blow with a limited number of uses, like a boss's Backhand, is not its plain attack: see the boss's own branch)
  return TEMPLATES[u.templ].abilities.filter((id) => ABILITIES[id].kind === "attack" && !ABILITIES[id].param?.push);
}

/**
 * Which way to send something that goes out in a band (the efreet's Wave of Fire, the Auditor's Rotting Gaze): the
 * direction with the most of the party in it. Returns a tile on that side to aim at, and how many it would catch.
 */
function bestBand(g: Game, u: Unit, abilityId: string): { at: Pos; n: number } | null {
  const p = ABILITIES[abilityId].param;
  let best: { at: Pos; n: number } | null = null;
  for (let dir = 0; dir < 4; dir++) {
    const tiles = laneTiles(u.pos, dir, gridOf(g), p.half ?? 1, p.len);
    const n = partyUnits(g).filter((h) => !h.hidden && !h.burrowed && tiles.some((q) => q.x === h.pos.x && q.y === h.pos.y)).length;
    if (n && (!best || n > best.n)) best = { at: { x: u.pos.x + DIRS[dir].x, y: u.pos.y + DIRS[dir].y }, n };
  }
  return best;
}

/**
 * The Vir Auditor on its own: its stare first, then three different rays at whoever it can see, each ray on
 * the hero it suits best, and then it floats back out of reach. It bites only when cornered with no ray left to fire.
 */
function auditorTurn(g: Game, u: Unit, run: Runner) {
  const seen = () => targetable(g, u).filter((h) => dist(h.pos, u.pos) <= 12 && los(g, u.pos, h.pos));
  const nearest = chooseTarget(g, u, targetable(g, u)) ?? chooseTarget(g, u, partyUnits(g));
  if (!nearest) return;
  if (!seen().length && u.moveLeft > 0) approach(run, nearest, 9, true, 3);
  if (u.bonus > 0) { const band = bestBand(g, u, "rotGaze"); if (band) run.act({ type: "ability", ability: "rotGaze", target: band.at }); }
  const hitOn = new Map<string, number>();
  for (let guard = 0; guard < 6 && u.actions > 0 && alive(u) && g.phase === "dm"; guard++) {
    const pool = seen();
    if (!pool.length) break;
    let best: { id: string; h: Unit; s: number } | null = null;
    for (const id of TEMPLATES[u.templ].abilities) {
      const def = ABILITIES[id];
      if (def.kind !== "eyeRay" || u.raysUsed?.includes(id)) continue;
      for (const h of pool) {
        const held = !!(h.status.restrained || h.status.asleep);
        const friendNear = partyUnits(g).some((o) => o !== h && dist(o.pos, h.pos) <= 2);
        let s = 0;
        switch (def.param.ray) {
          case "dissolve": s = 9 + h.hp / h.maxHp * 2; break; // the big one, at whoever has the most left
          case "hatch": s = 8 + (h.hp <= 70 ? 6 : 0); break; // at whoever it might finish
          case "wither": s = 5 + (u.hp < u.maxHp * 0.7 ? 7 : 0); break;
          case "torpor": s = held ? 0 : 7.5; break;
          case "cocoon": s = held ? 0 : 7; break;
          case "whisper": s = h.status.charmed ? 0 : friendNear ? 7 : 2; break;
          case "fling": s = 4 + (dist(h.pos, u.pos) <= 3 ? 6 : 0); break; // to get them off it
          case "dread": s = h.status.frightened ? 1 : 5.5; break;
          case "chitin": s = h.status.corroded ? 1 : 5; break;
          case "mire": s = h.status.sunk ? 1 : 4.5; break;
        }
        s -= (hitOn.get(h.id) ?? 0) * 2.5; // (spread over the party, not all three on one hero)
        if (s > 0 && (!best || s > best.s)) best = { id, h, s };
      }
    }
    if (!best) break;
    if (!run.act({ type: "ability", ability: best.id, targetUnit: best.h.id })) { u.raysUsed = [...(u.raysUsed ?? []), best.id]; continue; }
    hitOn.set(best.h.id, (hitOn.get(best.h.id) ?? 0) + 1);
  }
  const beside = partyUnits(g).find((h) => dist(h.pos, u.pos) <= 1);
  if (beside && u.actions > 0) run.act({ type: "ability", ability: "auditorBite", targetUnit: beside.id });
  if (u.moveLeft > 0 && partyUnits(g).some((h) => dist(h.pos, u.pos) <= 3) && !u.status.restrained) approach(run, nearest, 9, true, 4);
}

class Runner {
  events: GameEvent[] = [];
  constructor(public g: Game, public u: Unit) {}
  act(a: any): boolean {
    const r = applyAction(this.g, "dm", { unit: this.u.id, ...a });
    this.events.push(...r.events);
    return r.ok;
  }
  moveTo(p: Pos): boolean {
    if (p.x === this.u.pos.x && p.y === this.u.pos.y) return false;
    return this.act({ type: "move", to: p });
  }
}

function approach(run: Runner, target: Unit, wantRange: number, needLos: boolean, keepAway = 0): void {
  const { g, u } = run;
  if (u.moveLeft <= 0) return;
  const map = reachable(g, u);
  const r = g.room!;
  const field = distField(g, u, target.pos);
  const hazardTile = (p: Pos) => { const tt = tileAt(g, p)!.t; return tt === "acid" || tt === "quicksand" || (tt === "magma" && !u.tags.includes("fireborn") && !u.tags.includes("flying")); };
  // Hazards are worth avoiding only while there is safe ground that gets the minion closer. When the one way on runs
  // through quicksand or acid (a band across the whole passage), it wades in instead of waiting on the bank for ever.
  const hereField = field[u.pos.y * r.w + u.pos.x];
  let dryProgress = false;
  for (const [idx] of map) {
    const p = { x: idx % r.w, y: (idx / r.w) | 0 };
    if (field[idx] < hereField - 0.5 && !hazardTile(p) && canEndAt(g, u, p)) { dryProgress = true; break; }
  }
  let best: Pos | null = null;
  let bestScore = Infinity;
  for (const [idx, node] of map) {
    const p = { x: idx % r.w, y: (idx / r.w) | 0 };
    if (!canEndAt(g, u, p)) continue;
    const d = dist(p, target.pos);
    let score = field[idx] * 1.0 + node.cost * 0.05;
    if (d <= wantRange && (!needLos || los(g, p, target.pos))) {
      score = -100 + node.cost * 0.1 + (keepAway && d < wantRange - 1 ? 2 : 0);
      if (keepAway) {
        // prefer standing far from every hero
        let md = 99;
        for (const h of partyUnits(g)) md = Math.min(md, dist(h.pos, p));
        score -= md * 0.8;
      }
    }
    // avoid hazards
    if (hazardTile(p)) score += dryProgress ? 8 : 0.5;
    // (the hive's own clouds and pools; a hero's plants and spirits are not something its minions steer round)
    if (g.room!.fx.some((f) => f.pos.x === p.x && f.pos.y === p.y && !f.by)) score += 6;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  if (best) run.moveTo(best);
}

/**
 * The best line for a breath of lightning: toward one of the party, the line with the most of them on it. Its own side
 * counts against it, except what lightning mends (a sentinel). Null unless it would catch at least `min` of the party.
 */
function bestBreath(g: Game, u: Unit, abilityId: string, min: number): Pos | null {
  const def = ABILITIES[abilityId];
  let best: { at: Pos; score: number; n: number } | null = null;
  for (const h of partyUnits(g)) {
    if (h.hidden || h.burrowed || Math.max(Math.abs(h.pos.x - u.pos.x), Math.abs(h.pos.y - u.pos.y)) > def.param.len) continue;
    const tiles = breathTiles(g, u.pos, h.pos, def.param.len);
    let n = 0, score = 0;
    for (const v of g.units) {
      if (v === u || !alive(v) || v.burrowed || v.templ === "echo" || !tiles.some((q) => q.x === v.pos.x && q.y === v.pos.y)) continue;
      if (v.side !== u.side) { n++; score += 3; }
      else if (v.tags.includes("lightningfed")) score += 1;
      else if ((v.resist.lightning ?? 1) > 0) score -= 2;
    }
    if (n >= min && (!best || score > best.score)) best = { at: { ...h.pos }, score, n };
  }
  return best && best.score > 0 ? best.at : null;
}

/** Can it get, under the sand, to somewhere within `reach` of the target this turn? */
function sandRoute(g: Game, u: Unit, target: Unit, reach: number): boolean {
  const was = u.burrowed;
  u.burrowed = true;
  const map = reachable(g, u);
  u.burrowed = was;
  const r = g.room!;
  for (const [idx] of map) if (dist({ x: idx % r.w, y: (idx / r.w) | 0 }, target.pos) <= reach) return true;
  return false;
}

function inRangeLos(g: Game, u: Unit, t: Unit, abilityId: string) {
  const def = ABILITIES[abilityId];
  if (dist(u.pos, t.pos) > def.range) return false;
  if (def.needsLos && !los(g, u.pos, t.pos)) return false;
  return true;
}

function bestAoeCenter(g: Game, u: Unit, abilityId: string): { pos: Pos; n: number } | null {
  const def = ABILITIES[abilityId];
  const rad = def.radius ?? 2;
  let best: { pos: Pos; n: number } | null = null;
  for (const h of partyUnits(g)) {
    if (h.hidden) continue;
    if (dist(u.pos, h.pos) > def.range || !los(g, u.pos, h.pos)) continue;
    let n = 0;
    for (const o of partyUnits(g)) if ((o.pos.x - h.pos.x) ** 2 + (o.pos.y - h.pos.y) ** 2 <= (rad + 0.5) ** 2) n++;
    if (!best || n > best.n) best = { pos: { ...h.pos }, n };
  }
  return best;
}

export function autoActUnit(g: Game, u: Unit, force = false): GameEvent[] {
  const run = new Runner(g, u);
  if (!alive(u) || u.isObject) return run.events;
  if (u.manual && !force) return run.events;
  const ai = TEMPLATES[u.templ].ai;
  const attacks = attackAbilityFor(u);
  let guard = 0;
  let usedAoe = false;
  let grasped = false;
  let waved = false, hurled = false;
  if (ai === "warden") {
    // The Warden on its own: a step toward the party (only while nothing is queued, since its shapes are measured from
    // where it stands), its glitch if the hive has its gears, and then it writes its own program.
    const target = chooseTarget(g, u, partyUnits(g));
    if (!target) return run.events;
    if (u.moveLeft > 0 && !(u.program?.length) && dist(u.pos, target.pos) > 1) approach(run, target, 1, false);
    if (u.bonus > 0 && u.hp <= u.maxHp * GLITCH_ACT) {
      const c = bestAoeCenter(g, u, "glitchSpray");
      if (!(c && run.act({ type: "ability", ability: "glitchSpray", target: c.pos }))) run.act({ type: "ability", ability: "glitchBurst" });
    }
    autoProgram(g, u);
    u.actions = 0; u.moveLeft = 0;
    return run.events;
  }
  if (ai === "auditor") { auditorTurn(g, u, run); return run.events; }
  if (ai === "gunner") {
    // a gun crew does not leave its gun: it lays it on the line across the deck with the most of the party on it
    if (!u.program?.length && u.actions > 0) { const at = bestGunLine(g, u); if (at) run.act({ type: "ability", ability: "broadside", target: at }); }
    u.actions = 0; u.moveLeft = 0;
    return run.events;
  }
  const turns = ai === "hydra" ? 14 : 6; // (a hydra has a bite for every head, and moves between them)
  while (guard++ < turns) {
    if (!alive(u)) break;
    if (u.actions <= 0 && u.bonus <= 0 && u.moveLeft <= 0) break;
    const pool = targetable(g, u);
    const target = echoBait(g, u, attacks) ?? chooseTarget(g, u, pool) ?? chooseTarget(g, u, partyUnits(g));
    if (!target) break;

    // --- a blue dragon (or a wyrmling) goes through the open sand to whoever it is after, and comes up biting.
    // Under the sand with nowhere to come up within reach, it comes up where it is and fights in the open.
    const flight = TEMPLATES[u.templ].abilities.includes("sandflight");
    if (flight && u.burrowed && !sandRoute(g, u, target, ABILITIES[attacks[0]]?.range ?? 1)) run.act({ type: "ability", ability: "sandflight" });
    if (flight && !u.burrowed && u.actions >= (TEMPLATES[u.templ].actions ?? 1) && tileAt(g, u.pos)?.t === "dune"
      && dist(u.pos, target.pos) > (ABILITIES[attacks[0]]?.range ?? 1) + 1 && sandRoute(g, u, target, ABILITIES[attacks[0]]?.range ?? 1)) {
      run.act({ type: "ability", ability: "sandflight" });
    }

    // --- a kobold of the Scale lays its snare when the party is close
    if (ai === "kobold" && u.bonus > 0 && (u.uses.koboldSnare ?? 0) > 0 && dist(u.pos, target.pos) <= 6) run.act({ type: "ability", ability: "koboldSnare" });

    // --- lightning: a straight line through as many of the party as it can catch (a dragon wants two at least)
    const breath = TEMPLATES[u.templ].abilities.find((id) => ABILITIES[id].kind === "breathLine" && (u.uses[id] ?? 0) > 0);
    if (breath && u.actions > 0) {
      const at = bestBreath(g, u, breath, ai === "dragon" ? 2 : 1);
      if (at && run.act({ type: "ability", ability: breath, target: at })) continue;
    }

    // --- bonus actions first
    if (ai === "burrower") {
      if (!u.burrowed && u.bonus > 0 && !u.status.restrained && !u.status.rooted && dist(u.pos, target.pos) > 2) run.act({ type: "ability", ability: "burrow" });
    }
    if (ai === "boss") {
      if (u.bonus > 0 && (u.uses["burstOpen"] ?? 0) > 0 && enemies(g).filter((e) => !hasTag(e, "device")).length < 8 && dist(u.pos, target.pos) <= 9 && TEMPLATES[u.templ].abilities.includes("burstOpen")) {
        run.act({ type: "ability", ability: "burstOpen" });
      }
    }

    // --- the hydra breathes on a knot of heroes (once a turn, on top of its bites)
    if (ai === "hydra" && u.bonus > 0 && (u.uses.fireBreath ?? 0) > 0 && !u.burrowed) {
      const c = bestAoeCenter(g, u, "fireBreath");
      if (c && c.n >= 2 && run.act({ type: "ability", ability: "fireBreath", target: c.pos })) continue;
    }

    // --- a captain rallies her crew once two or more of them are near enough to hear it
    if (ai === "captain" && u.bonus > 0 && (u.uses.rally ?? 0) > 0 && !u.status.rallied) {
      const near = enemies(g).filter((e) => e !== u && !e.isObject && dist(e.pos, u.pos) <= ABILITIES.rally.range).length;
      if (near >= 2 && dist(u.pos, target.pos) <= 10) run.act({ type: "ability", ability: "rally" });
    }

    // --- the Commodore puts a price on the head of whoever she is after
    if (ai === "commodore" && u.bonus > 0 && (u.uses.priceOnHead ?? 0) > 0 && !target.status.bounty && inRangeLos(g, u, target, "priceOnHead")) {
      run.act({ type: "ability", ability: "priceOnHead", targetUnit: target.id });
    }

    // --- a captain closes with the sabre whenever she can get there; the pistols are for whoever she cannot reach
    if ((ai === "captain" || ai === "commodore") && u.actions > 0 && u.moveLeft > 0 && dist(u.pos, target.pos) > 1 && !u.status.restrained) approach(run, target, 1, false);

    // --- support: heal wounded ally
    if (ai === "support" && u.actions > 0) {
      const hurt = enemies(g).filter((e) => e !== u && !e.isObject && e.hp / e.maxHp < 0.55 && inRangeLos(g, u, e, "rotBlessing"));
      if (hurt.length) {
        hurt.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
        if (run.act({ type: "ability", ability: "rotBlessing", targetUnit: hurt[0].id })) continue;
      }
      if ((u.uses["brood"] ?? 0) > 0 && enemies(g).filter((e) => !hasTag(e, "device")).length < 10 && dist(u.pos, target.pos) <= 10) {
        if (run.act({ type: "ability", ability: "brood" })) continue;
      }
    }

    // --- the lich: back to his phylactery when the blades close in, then the spells that are not plain damage
    if (ai === "lich") {
      const ph = phylacteryOf(g, u);
      const pressed = partyUnits(g).filter((h) => dist(h.pos, u.pos) <= 1).length;
      if (u.bonus > 0 && ph && (u.uses.phylacteryCall ?? 0) > 0 && dist(u.pos, ph.pos) > 3 && (pressed >= 2 || (pressed && u.hp < u.maxHp * 0.4))) {
        if (run.act({ type: "ability", ability: "phylacteryCall" })) continue;
      }
      if (u.actions > 0 && (u.uses.raiseHollow ?? 0) > 0 && enemies(g).filter((e) => !e.isObject).length < 7 && dist(u.pos, target.pos) <= 12) {
        if (run.act({ type: "ability", ability: "raiseHollow" })) continue;
      }
      if (u.actions > 0 && (u.uses.lifeDrain ?? 0) > 0 && u.hp < u.maxHp * 0.75 && inRangeLos(g, u, target, "lifeDrain")) {
        if (run.act({ type: "ability", ability: "lifeDrain", targetUnit: target.id })) continue;
      }
      if (u.actions > 0 && !grasped && (u.uses.graspingDead ?? 0) > 0 && !target.status.restrained && inRangeLos(g, u, target, "graspingDead")) {
        grasped = true;
        if (run.act({ type: "ability", ability: "graspingDead", targetUnit: target.id })) continue;
      }
    }

    // --- a creature with a hold of its own (the salamander's tail): on whoever it is after, once a turn, when they are in reach and free
    if (ai === "bruiser" && u.actions > 0 && !grasped) {
      const gid = TEMPLATES[u.templ].abilities.find((id) => ABILITIES[id].kind === "grasp" && (u.uses[id] ?? 0) > 0);
      if (gid && !target.status.restrained && inRangeLos(g, u, target, gid)) {
        grasped = true;
        if (run.act({ type: "ability", ability: gid, targetUnit: target.id })) continue;
      }
    }

    // --- the efreet's Wave of Fire: down whichever side of him has two or more of the party in its path
    const wave = TEMPLATES[u.templ].abilities.find((id) => ABILITIES[id].kind === "wave" && (u.uses[id] ?? 0) > 0);
    if (wave && u.actions > 0 && !waved) {
      const band = bestBand(g, u, wave);
      if (band && band.n >= 2) { waved = true; if (run.act({ type: "ability", ability: wave, target: band.at })) continue; }
    }

    // --- a boss's throw (the Maw's Backhand): once a turn, at whoever it is after, when they are in reach
    const hurl = TEMPLATES[u.templ].abilities.find((id) => ABILITIES[id].kind === "attack" && ABILITIES[id].param?.push && (u.uses[id] ?? 0) > 0);
    if (hurl && u.actions > 0 && !hurled && inRangeLos(g, u, target, hurl)) {
      hurled = true;
      if (run.act({ type: "ability", ability: hurl, targetUnit: target.id })) continue;
    }

    // --- boss/caster area attacks
    if ((ai === "caster" || ai === "boss" || ai === "lich" || ai === "bruiser" || (ai === "dragon" && !u.burrowed)) && u.actions > 0 && !usedAoe) {
      const aoes = TEMPLATES[u.templ].abilities.filter((id) => ["aoe", "aoeSelf"].includes(ABILITIES[id].kind) && (u.uses[ABILITIES[id].param?.group ?? id] ?? 1) > 0);
      let done = false;
      for (const id of aoes) {
        const def = ABILITIES[id];
        if (def.kind === "aoeSelf") {
          const n = partyUnits(g).filter((h) => dist(h.pos, u.pos) <= (def.radius ?? 4)).length;
          if (n >= 2 && run.act({ type: "ability", ability: id })) { done = true; break; }
        } else {
          const c = bestAoeCenter(g, u, id);
          if (c && c.n >= (ai === "boss" ? 2 : 2) && run.act({ type: "ability", ability: id, target: c.pos })) { done = true; break; }
        }
      }
      if (done) { usedAoe = true; continue; }
      if (ai === "boss" && (u.uses["eggBarrage"] ?? 0) > 0 && TEMPLATES[u.templ].abilities.includes("eggBarrage")) {
        if (run.act({ type: "ability", ability: "eggBarrage" })) continue;
      }
    }

    // --- basic attack
    const ranged = ai === "ranged" || ai === "caster" || ai === "support" || ai === "lich";
    const useId = attacks.find((id) => inRangeLos(g, u, target, id)) ?? null;
    if (useId && u.actions > 0 && (!ranged || dist(u.pos, target.pos) > 1 || true)) {
      // Casters/archers step back if cornered but still shoot.
      const needSeparate = ranged && partyUnits(g).some((h) => dist(h.pos, u.pos) <= 1) && u.moveLeft > 0;
      if (needSeparate && !u.status.restrained) {
        const longest = attacks.reduce((a, b) => (ABILITIES[b].range > ABILITIES[a].range ? b : a));
        approach(run, target, ABILITIES[longest].range, true, 1);
      }
      const id = attacks.find((a) => inRangeLos(g, u, target, a)) ?? useId;
      if (run.act({ type: "ability", ability: id, targetUnit: target.id })) continue;
      if (u.burrowed) { /* fallthrough to move */ }
    }

    // --- move toward
    if (u.moveLeft > 0 && u.actions > 0) {
      // (a captain closes to use the sabre; the pistols are for whoever she cannot reach this turn)
      const wantId = ai === "captain" || ai === "commodore" ? attacks[0] : attacks.length ? attacks.reduce((a, b) => (ABILITIES[b].range > ABILITIES[a].range ? b : a)) : null;
      const want = wantId ? ABILITIES[wantId].range : 1;
      const wantRange = ranged ? Math.max(1, want - 1) : want;
      const before = `${u.pos.x},${u.pos.y}`;
      approach(run, target, wantRange, ranged || ai === "hydra", ranged ? 1 : 0); // (a hydra's necks need a clear line, like a shot)
      const moved = before !== `${u.pos.x},${u.pos.y}`;
      const id2 = attacks.find((a) => inRangeLos(g, u, target, a));
      if (id2 && u.actions > 0) {
        if (run.act({ type: "ability", ability: id2, targetUnit: target.id })) continue;
      }
      if (!moved) break;
      // loop again in case we can use the remaining action
      if (u.moveLeft <= 0 || u.actions <= 0) { /* will exit next iteration */ }
      continue;
    }
    break;
  }
  // If still burrowed with no attack made, stay burrowed; fine.
  return run.events;
}

export function autoActAll(g: Game): GameEvent[] {
  const out: GameEvent[] = [];
  const order = enemies(g).filter((e) => !e.isObject && !e.manual);
  for (const e of order) {
    if (g.phase !== "dm") break;
    if (!enemies(g).includes(e)) continue;
    out.push(...autoActUnit(g, e));
  }
  return out;
}
