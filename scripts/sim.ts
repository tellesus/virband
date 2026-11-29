// Headless smoke test: bots play full delves against the auto-DM. Run: npx tsx scripts/sim.ts [runs]
import {
  applyAction, beginCombat, dist, dmAction, endDmPhase, endPlayersPhase, enemies, isHero, liveHeroes, newGame, nextRoom,
  reachable, startDelve, tileAt, canEndAt, los, unitAt, heroes, concedeRoom,
} from "../shared/engine";
import { autoActAll, autoActUnit } from "../shared/ai";
import { ABILITIES, SPAWNABLE, TEMPLATES, kitOf } from "../shared/data";
import { rand, pick } from "../shared/rng";
import { makeView } from "../shared/view";
import { heroTurn } from "./botlib";
import type { Game, Unit } from "../shared/types";

const runs = parseInt(process.argv[2] ?? "5", 10);

function dmSetup(g: Game) {
  const r = g.room!;
  let guard = 0;
  const keep = Math.floor(g.budget * parseFloat(process.env.KEEPF ?? "0"));
  while (g.budget > keep && guard++ < 60) {
    const templ = pick(g, SPAWNABLE);
    const x = 8 + Math.floor(rand(g) * (r.w - 10));
    const y = 1 + Math.floor(rand(g) * (r.h - 2));
    const res = dmAction(g, { type: "spawn", templ, pos: { x, y } });
    if (!res.ok && guard > 30) break;
  }
  if (rand(g) < 0.5) dmAction(g, { type: "trap", kind: "barbs", pos: { x: 14, y: 9 } });
  dmAction(g, { type: "treasure", kind: "gem", pos: { x: 20, y: 9 } });
}

function heroBot(g: Game, h: Unit) {
  for (let i = 0; i < 6; i++) {
    if (h.down || h.hp <= 0) return;
    const foes = enemies(g).filter((e) => !e.burrowed && !e.hidden);
    if (!foes.length) return;
    foes.sort((a, b) => dist(h.pos, a.pos) - dist(h.pos, b.pos));
    const tgt = foes[0];
    const abil = kitOf(h).abilities.map((id) => ABILITIES[id]);
    // heal if someone hurt
    if (h.templ === "zidrani") {
      const hurt = heroes(g).find((x) => x.hp / x.maxHp < 0.5 && dist(x.pos, h.pos) <= 10);
      if (hurt && h.bonus > 0 && (h.uses.healWord ?? 0) > 0) {
        applyAction(g, h.id, { type: "ability", unit: h.id, ability: "healWord", targetUnit: hurt.id });
        continue;
      }
      if (h.bonus > 0) applyAction(g, h.id, { type: "ability", unit: h.id, ability: "lore" });
      if (h.actions > 0 && (h.uses.fireball ?? 0) > 0 && dist(h.pos, tgt.pos) <= 14) {
        const r = applyAction(g, h.id, { type: "ability", unit: h.id, ability: "fireball", target: tgt.pos });
        if (r.ok) continue;
      }
    }
    if (h.templ === "zaxon") {
      if (h.bonus > 0 && (h.uses.haste ?? 0) > 0) applyAction(g, h.id, { type: "ability", unit: h.id, ability: "haste" });
      if (h.bonus > 0 && (h.uses.smite ?? 0) > 0) applyAction(g, h.id, { type: "ability", unit: h.id, ability: "smite" });
    }
    if (h.templ === "knife") {
      if (h.bonus > 0 && !h.imbue && g.campaign.inventory.gems.ruby > 0) applyAction(g, h.id, { type: "ability", unit: h.id, ability: "feed", opt: "ruby" });
      if (h.bonus > 0 && !g.units.some((u) => u.templ === "echo")) applyAction(g, h.id, { type: "ability", unit: h.id, ability: "echoPlace", target: { x: h.pos.x + 1, y: h.pos.y } });
    }
    const attackIds = abil.filter((a) => a.kind === "attack" && !a.param?.allActions).sort((a, b) => b.range - a.range);
    const pickAtk = (attackIds.find((a) => dist(h.pos, tgt.pos) <= a.range && (!a.needsLos || los(g, h.pos, tgt.pos))) ?? null);
    if (pickAtk && h.actions > 0) {
      const r = applyAction(g, h.id, { type: "ability", unit: h.id, ability: pickAtk.id, targetUnit: tgt.id });
      if (r.ok) continue;
    }
    // move closer
    if (h.moveLeft > 0) {
      const map = reachable(g, h);
      let best: any = null, bd = Infinity;
      for (const [idx] of map) {
        const p = { x: idx % g.room!.w, y: (idx / g.room!.w) | 0 };
        if (!canEndAt(g, h, p)) continue;
        const d = dist(p, tgt.pos);
        if (d < bd) { bd = d; best = p; }
      }
      if (best && (best.x !== h.pos.x || best.y !== h.pos.y)) {
        const r = applyAction(g, h.id, { type: "move", unit: h.id, to: best });
        if (r.ok) continue;
      }
    }
    break;
  }
}

let totalErrors = 0;
for (let n = 0; n < runs; n++) {
  const g = newGame();
  g.rngState = 1000 + n;
  g.campaign.inventory.gems.ruby = 2;
  startDelve(g, 4 + (n % 4), ["knife", "fahar", "zaxon", "zidrani"], 77 + n);
  let rounds = 0;
  let guard = 0;
  while (g.phase !== "delveEnd" && guard++ < 4000) {
    if (g.phase === "setup") { dmSetup(g); beginCombat(g); }
    else if (g.phase === "players") {
      for (const h of liveHeroes(g)) heroTurn(g, h);
      endPlayersPhase(g);
    } else if (g.phase === "dm") {
      autoActAll(g);
      if (process.env.BOSSAUTO) for (const e of enemies(g)) if (e.manual) autoActUnit(g, e, true);
      // random extra spawns
      if (!process.env.LITE && g.budget >= 3 && rand(g) < 0.6) dmAction(g, { type: "spawn", templ: pick(g, ["soldier", "burrower", "spitter"]), pos: { x: g.room!.mouths[0]?.x ?? 20, y: g.room!.mouths[0]?.y ?? 9 } });
      endDmPhase(g);
      rounds++;
      if (rounds > 400) break;
    } else if (g.phase === "cleared") { console.log("  room", g.delve.index+1, "cleared round", g.round, "hp", heroes(g).map(h=>h.templ+":"+h.hp).join(" "), "budget", g.budget); nextRoom(g); }
    // validate views never throw & hide info
    const dv = makeView(g, "dm");
    const pv = makeView(g, "player", "knife");
    if (pv.room && JSON.stringify(pv).includes('"budget"')) { console.log("LEAK budget"); totalErrors++; }
    if (pv.units.some((u) => u.side === "enemy" && u.hidden)) { console.log("LEAK hidden"); totalErrors++; }
    if (pv.room && pv.room.traps.some((t) => !t.revealed)) { console.log("LEAK trap"); totalErrors++; }
  }
  console.log(`run ${n}: result=${g.delve?.result} rounds=${rounds} roomsCleared=${g.ledger.roomsCleared}/${g.delve?.rooms} gold=${g.ledger.gold} reag=${g.ledger.reagents} pending=${g.delve?.pending}`);
  if (g.phase !== "delveEnd") { console.log("  did not finish; phase", g.phase, "round", g.round, "enemies", enemies(g).length, "heroes", liveHeroes(g).length); totalErrors++; }
}
console.log("errors:", totalErrors);

