// Slightly smarter hero bot used by the balance simulations (real pathfinding, uses kit abilities).
import { applyAction, canEndAt, dist, enemies, heroes, los, packsOf, pathFromMap, reachable, stepCost } from "../shared/engine";
import { ABILITIES, kitOf } from "../shared/data";
import type { Game, Unit } from "../shared/types";

function advance(g: Game, h: Unit, want: number): boolean {
  if (h.moveLeft <= 0) return false;
  const foes = enemies(g).filter((e) => !e.burrowed && !e.hidden);
  if (!foes.length) return false;
  const map = reachable(g, h, 80);
  const r = g.room!;
  // best goal: tile within `want` range of some foe, minimal cost
  let goal: { x: number; y: number } | null = null;
  let gc = Infinity;
  for (const [idx, node] of map) {
    const p = { x: idx % r.w, y: (idx / r.w) | 0 };
    if (!canEndAt(g, h, p)) continue;
    if (!foes.some((f) => dist(p, f.pos) <= want && (want <= 2 || los(g, p, f.pos)))) continue;
    if (node.cost < gc) { gc = node.cost; goal = p; }
  }
  if (!goal) {
    // No whole route (a band of quicksand stops every step, so the planner sees nothing beyond it): wade one stride
    // along the real way round instead of standing still for ever. Walking distance to the nearest foe is worked out
    // over the floor itself, with quicksand as ordinary slow ground.
    const field = new Map<number, number>();
    const open: [number, number][] = foes.map((f) => [0, f.pos.y * r.w + f.pos.x]);
    for (const [, i] of open) field.set(i, 0);
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [c, cur] = open.shift()!;
      if ((field.get(cur) ?? Infinity) < c) continue;
      const cx = cur % r.w, cy = (cur / r.w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const sc = stepCost(g, h, cx + dx, cy + dy);
        if (!isFinite(sc)) continue;
        const ni = (cy + dy) * r.w + cx + dx;
        if ((field.get(ni) ?? Infinity) <= c + sc) continue;
        field.set(ni, c + sc);
        open.push([c + sc, ni]);
      }
    }
    let step: { x: number; y: number } | null = null, sd = field.get(h.pos.y * r.w + h.pos.x) ?? Infinity;
    for (const [idx, node] of map) {
      if (node.cost > h.moveLeft || node.cost === 0) continue;
      const p = { x: idx % r.w, y: (idx / r.w) | 0 };
      if (!canEndAt(g, h, p)) continue;
      const d = field.get(idx) ?? Infinity;
      if (d < sd) { sd = d; step = p; }
    }
    return !!step && applyAction(g, h.id, { type: "move", unit: h.id, to: step }).ok;
  }
  const path = pathFromMap(g, map, goal);
  let best = null as any;
  for (const p of path.slice(1)) {
    const c = map.get(p.y * r.w + p.x)!.cost;
    if (c > h.moveLeft) break;
    if (canEndAt(g, h, p)) best = p;
  }
  if (!best) return false;
  return applyAction(g, h.id, { type: "move", unit: h.id, to: best }).ok;
}

export function heroTurn(g: Game, h: Unit) {
  const use = (ability: string, extra: any = {}) => applyAction(g, h.id, { type: "ability", unit: h.id, ability, ...extra } as any).ok;
  for (let i = 0; i < 10; i++) {
    if (h.down || h.hp <= 0) return;
    // (worked out afresh each step: a shapeshifter's kit changes in the middle of a turn)
    const kit = kitOf(h).abilities.map((id) => ABILITIES[id]);
    const attacks = kit.filter((a) => a.kind === "attack" && !a.param?.group && a.id !== "echoStrike" && !a.param?.allActions).sort((a, b) => b.range - a.range);
    const mainRange = h.templ === "fahar" ? 12 : h.templ === "zidrani" ? 9 : h.templ === "borc" ? 9 : h.templ === "muddle" && !h.form ? 5 : 1;
    const foes = enemies(g).filter((e) => !e.burrowed && !e.hidden);
    if (!foes.length) return;
    if (h.templ === "muddle") {
      // Muddle: patch up whoever is worst off, call his packs and the earth spirit (they hunt by themselves), set a pack
      // to guard whoever is hurt worst, and once the fight has closed in change shape: a bear when the Vir are on him
      // (hug the biggest), and the monkey on Bill to dive on something far off.
      const near = (p: { x: number; y: number }, r: number, list: Unit[]) => list.filter((o) => (o.pos.x - p.x) ** 2 + (o.pos.y - p.y) ** 2 <= (r + 0.5) ** 2);
      const hurt = heroes(g).filter((x) => (x.hp / x.maxHp < 0.5 || x.down) && dist(h.pos, x.pos) <= 8).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (hurt && h.bonus > 0 && (h.uses.remedy ?? 0) > 0 && use("remedy", { targetUnit: hurt.id })) continue;
      const shape = h.mounted ? "bill" : h.form || "gnome";
      const packs = packsOf(g, h);
      // a pack guards whoever is hurt worst (it costs nothing), unless one is on them already
      const weak = heroes(g).filter((x) => !x.down && x.hp / x.maxHp < 0.5).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (weak && packs.length && !packs.some((p) => p.ward === weak.id) && use("sendPack", { targetUnit: weak.id })) continue;
      const beside = foes.filter((f) => !f.isObject && !f.ambush && dist(f.pos, h.pos) <= 1);
      if (shape === "gnome") {
        if (h.bonus > 0 && h.actions > 0 && g.round >= 2 && beside.length && use("gnomeBear")) continue;
        if (h.actions > 0) {
          const seen = foes.filter((f) => !f.isObject && dist(h.pos, f.pos) <= 10 && los(g, h.pos, f.pos)).sort((x, y) => near(y.pos, 1, foes).length - near(x.pos, 1, foes).length)[0];
          if ((h.uses.conjurePack ?? 0) > 0 && seen && use("conjurePack", { target: seen.pos })) continue;
          // the earth spirit comes up beside the biggest Vir in sight
          const big = (h.uses.conjureElemental ?? 0) > 0 ? foes.filter((f) => !f.isObject && dist(h.pos, f.pos) <= 8 && los(g, h.pos, f.pos)).sort((x, y) => y.hp - x.hp)[0] : undefined;
          if (big && use("conjureElemental", { target: big.pos })) continue;
          const spot = (h.uses.plantGrowth ?? 0) > 0 ? foes.filter((f) => dist(h.pos, f.pos) <= 10 && los(g, h.pos, f.pos)).sort((x, y) => near(y.pos, 3, foes).length - near(x.pos, 3, foes).length)[0] : undefined;
          if (spot && near(spot.pos, 3, foes).length >= 2 && use("plantGrowth", { target: spot.pos })) continue;
        }
        // the castings are spent: up on Bill with the lance
        if (h.bonus > 0 && h.actions > 0 && g.round >= 2 && (h.uses.conjurePack ?? 0) === 0 && foes.some((f) => dist(f.pos, h.pos) <= 8) && use("gnomeBill")) continue;
      } else if (shape === "bear") {
        const held = foes.find((f) => f.grabBy === h.id);
        const big = beside.filter((f) => !f.status.grabbed).sort((a, b) => b.hp - a.hp)[0];
        if (h.actions > 0 && !held && big && big.hp >= 50 && use("bearHug", { targetUnit: big.id })) continue;
        if (h.bonus > 0 && !beside.length && !held && foes.some((f) => dist(f.pos, h.pos) <= 8) && use("bearBill")) continue;
      } else {
        const prey = foes.filter((f) => dist(f.pos, h.pos) > 2 && dist(f.pos, h.pos) <= 8 && los(g, h.pos, f.pos)).sort((a, b) => a.hp - b.hp)[0];
        if (shape === "bill" && h.actions > 0 && (h.uses.falconDive ?? 0) > 0 && prey && use("falconDive", { targetUnit: prey.id })) continue;
        if (shape === "monkey" && h.bonus > 0 && use("monkeyBill", { target: h.pos })) continue;
      }
    }
    if (h.templ === "borc") {
      // Borc: keep the party mended (the big heal on whoever is worst off, a trickle on anyone hurt who has none), turn
      // tree when several are hurt at once, root the biggest Vir, burn a lane when three stand in one, and recycle.
      const party = heroes(g).filter((x) => dist(h.pos, x.pos) <= 10 && los(g, h.pos, x.pos));
      const worst = party.filter((x) => x.down || x.hp / x.maxHp < 0.5).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      const hurtN = heroes(g).filter((x) => !x.down && x.hp / x.maxHp < 0.6).length;
      if (h.bonus > 0 && (h.uses.recycle ?? 0) > 0 && g.campaign.inventory.reagents >= 3 && use("recycle")) continue;
      if (h.bonus > 0 && !h.form && hurtN >= 2 && (h.uses.treeForm ?? 0) > 0 && use("treeForm")) continue;
      if (h.bonus > 0 && h.form && hurtN === 0 && !worst && use("borcRevert")) continue;
      if (h.actions > 0 && h.form && (h.uses.tranquility ?? 0) > 0 && heroes(g).filter((x) => dist(x.pos, h.pos) <= 4 && (x.down || x.hp / x.maxHp < 0.7)).length >= 2 && use("tranquility")) continue;
      if (h.actions > 0 && worst && (h.uses.regrowth ?? 0) > 0 && use("regrowth", { targetUnit: worst.id })) continue;
      // a flower on whoever is hurt and has none, and a living weapon on whoever swings most often
      const mend = party.filter((x) => !x.down && x.hp / x.maxHp < 0.8 && !x.status.lifebloom).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (h.bonus > 0 && mend && (h.uses.lifebloom ?? 0) > 0 && use("lifebloom", { targetUnit: mend.id })) continue;
      const arm = party.filter((x) => !x.down && x !== h && !x.status.livingWeapon && foes.some((f) => dist(f.pos, x.pos) <= 6)).sort((a, b) => kitOf(b).actions - kitOf(a).actions)[0];
      if (h.bonus > 0 && arm && (h.uses.livingWeapon ?? 0) > 0 && use("livingWeapon", { targetUnit: arm.id })) continue;
      if (h.actions > 0 && !h.form && (h.uses.sunbeam ?? 0) > 0) {
        // the direction with the most Vir in its three lanes
        let best: { x: number; y: number } | null = null, bn = 2;
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const n = foes.filter((f) => !f.isObject && (dx ? Math.sign(f.pos.x - h.pos.x) === dx && Math.abs(f.pos.y - h.pos.y) <= 1 : Math.sign(f.pos.y - h.pos.y) === dy && Math.abs(f.pos.x - h.pos.x) <= 1) && los(g, h.pos, f.pos)).length;
          if (n > bn) { bn = n; best = { x: h.pos.x + dx, y: h.pos.y + dy }; }
        }
        if (best && use("sunbeam", { target: best })) continue;
      }
      const big = (h.uses.entanglingRoots ?? 0) > 0 && h.actions > 0
        ? foes.filter((f) => !f.isObject && !f.status.restrained && dist(h.pos, f.pos) <= 10 && los(g, h.pos, f.pos)).sort((x, y) => y.hp - x.hp)[0] : undefined;
      if (big && big.hp >= 60 && use("entanglingRoots", { targetUnit: big.id })) continue;
    }
    if (h.templ === "sutha") {
      // Sutha: rage once the fight has closed in, and throw whatever stands beside her at the toughest other Vir in reach.
      if (h.bonus > 0 && (h.uses.rage ?? 0) > 0 && foes.some((f) => !f.isObject && dist(f.pos, h.pos) <= 3) && use("rage")) continue;
      const beside = foes.filter((f) => !f.isObject && !f.ambush && dist(f.pos, h.pos) <= 1);
      // heedless while the rage halves what comes back; a bellow into a crowd; the mark on the biggest thing that bleeds
      if (h.status.raging && !h.status.heedless && beside.length && h.actions > 0 && use("heedless")) continue;
      if (h.bonus > 0 && (h.uses.absolutelyNot ?? 0) > 0 && foes.filter((f) => !f.isObject && !f.ambush && !f.status.frightened && dist(f.pos, h.pos) <= 3).length >= 3 && use("absolutelyNot")) continue;
      if (h.bonus > 0 && (h.uses.bloodInWater ?? 0) > 0) {
        const prey = foes.filter((f) => !f.isObject && !f.ambush && !f.status.blooded && f.hp < f.maxHp && f.hp >= 80 && dist(f.pos, h.pos) <= 8 && los(g, h.pos, f.pos)).sort((a, b) => b.hp - a.hp)[0];
        if (prey && use("bloodInWater", { targetUnit: prey.id })) continue;
      }
      if (h.actions > 0 && (h.uses.whirlingTeeth ?? 0) > 0 && beside.length >= Math.max(3, h.actions + 1) && use("whirlingTeeth")) continue;
      if (h.actions > 0 && (h.uses.hurl ?? 0) > 0) {
        const grab = beside.filter((f) => !f.tags.includes("boss")).sort((a, b) => a.hp - b.hp)[0];
        const reach = grab && ["brute", "heavy"].some((t) => grab.tags.includes(t)) ? 2 : 5;
        const at = grab ? foes.filter((f) => f !== grab && !f.ambush && dist(f.pos, h.pos) <= reach && dist(f.pos, h.pos) > 1 && los(g, h.pos, f.pos)).sort((a, b) => b.hp - a.hp)[0] : undefined;
        if (grab && at && use("hurl", { targetUnit: grab.id, target: at.pos })) continue;
      }
    }
    // support first
    if (h.templ === "zidrani") {
      const hurt = heroes(g).filter((x) => x.hp / x.maxHp < 0.5 || x.down).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (hurt && h.bonus > 0 && (h.uses.healWord ?? 0) > 0 && dist(h.pos, hurt.pos) <= 10 && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "healWord", targetUnit: hurt.id }).ok) continue;
      if (h.bonus > 0 && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "lore" }).ok) continue;
      if (h.actions > 0 && (h.uses.bless ?? 0) > 0 && g.round <= 2 && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "bless" }).ok) continue;
      if (h.actions > 0 && (h.uses.fireball ?? 0) > 0) {
        // best cluster of enemies with no hero inside
        let best: any = null, bn = 1;
        for (const f of foes) {
          if (dist(h.pos, f.pos) > 14 || !los(g, h.pos, f.pos)) continue;
          const n = foes.filter((o) => (o.pos.x - f.pos.x) ** 2 + (o.pos.y - f.pos.y) ** 2 <= 6.25).length;
          const friendly = heroes(g).some((o) => (o.pos.x - f.pos.x) ** 2 + (o.pos.y - f.pos.y) ** 2 <= 6.25);
          if (n > bn && !friendly) { bn = n; best = f.pos; }
        }
        if (best && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "fireball", target: best }).ok) continue;
      }
    }
    if (h.templ === "zaxon") {
      if (h.bonus > 0 && (h.uses.haste ?? 0) > 0 && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "haste" }).ok) continue;
      if (h.bonus > 0 && (h.uses.challenge ?? 0) > 0 && foes.some((f) => dist(f.pos, h.pos) <= 5) && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "challenge" }).ok) continue;
      if (h.bonus > 0 && (h.uses.smite ?? 0) > 0 && foes.some((f) => dist(f.pos, h.pos) <= 2) && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "smite" }).ok) continue;
    }
    if (h.templ === "knife") {
      const inv = g.campaign.inventory.gems;
      const gem = (Object.keys(inv) as any[]).find((k) => inv[k] > 0);
      if (h.bonus > 0 && !h.imbue && gem && applyAction(g, h.id, { type: "ability", unit: h.id, ability: "feed", opt: gem }).ok) continue;
    }
    // a friend held fast beside you (the lich's dead hands, the Warden's clamp) is pulled loose before anything else
    const stuck = heroes(g).find((x) => x !== h && !x.down && x.hp > 0 && x.status.restrained && dist(x.pos, h.pos) <= 1);
    if (stuck && h.actions > 0 && applyAction(g, h.id, { type: "freeAlly", unit: h.id, target: stuck.id }).ok) continue;
    foes.sort((a, b) => dist(h.pos, a.pos) - dist(h.pos, b.pos));
    // attack: prefer the weakest foe in range
    const inRange = (a: any) => foes.filter((f) => dist(h.pos, f.pos) <= a.range && (!a.needsLos || los(g, h.pos, f.pos)));
    let attacked = false;
    if (h.actions > 0) {
      for (const a of attacks) {
        const cand = inRange(a).sort((x, y) => x.hp - y.hp);
        if (cand.length && applyAction(g, h.id, { type: "ability", unit: h.id, ability: a.id, targetUnit: cand[0].id }).ok) { attacked = true; break; }
      }
    }
    if (attacked) continue;
    if (advance(g, h, mainRange)) continue;
    break;
  }
}
