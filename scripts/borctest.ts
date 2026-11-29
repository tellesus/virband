// Rule checks for Borc, the firbolg druid mercenary added on 2026-11-27: heals over time, the Tree of Life, Entangling
// Roots, Sunbeam, Recycle, and what "once a delve" means. Run:  npx tsx scripts/borctest.ts
import {
  applyAction, beginCombat, damage, endDmPhase, endPlayersPhase, enemies, heroes, liveHeroes, newGame, startDelve,
  spawnUnit, nextRoom, concedeRoom, dmAction, retreatDelve, leaveDelve,
} from "../shared/engine";
import { ABILITIES, MERCENARIES, ROSTER, TEMPLATES, kitOf } from "../shared/data";
import { laneTiles } from "../shared/program";
import { makeView } from "../shared/view";
import { autoActAll, autoActUnit } from "../shared/ai";
import { mapBegin, mapEnter, mapMove, neighboursOf, newMap, pathBetween } from "../shared/overworld";
import { DEFAULT_LORE } from "../shared/lore";
import { pathOpeners } from "../shared/mapinfo";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const who = (u: Unit) => (u.side === "hero" ? u.id : "dm");
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, who(u), { type: "ability", unit: u.id, ability, ...extra } as any);
const lost = (u: Unit) => u.maxHp - u.hp;
const PARTY = ["knife", "fahar", "zaxon", "borc"];
/** A bare hall, x 2..24 by y 3..9, the party down the left wall. `rooms` rooms, so per-delve rules can be walked through. */
function hall(rooms = 1, rng = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startDelve(g, rooms, PARTY, 11, { hex: 0, kinds: Array(rooms).fill("skirmish") });
  clear(g);
  return g;
}
function clear(g: Game) {
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
}
function spawn(g: Game, templ: string, pos: Pos) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  return u;
}
const nextRound = (g: Game) => { endPlayersPhase(g); endDmPhase(g); };

// ================================================================ who he is
{
  const t = TEMPLATES.borc;
  check("Borc is a mercenary on the roster", MERCENARIES.includes("borc") && ROSTER.includes("borc") && t.side === "hero");
  check("every ability on his two bars exists and has a written card", [...t.abilities, ...t.forms!.tree.abilities].every((id) => !!ABILITIES[id] && ABILITIES[id].desc.length > 30));
  check("the tree's bar has the heals, Roots, Tranquility and Recycle, and neither beam", ["rejuvenation", "regrowth", "tranquility", "entanglingRoots", "recycle"].every((id) => t.forms!.tree.abilities.includes(id)) && !t.forms!.tree.abilities.includes("silverBeam") && !t.forms!.tree.abilities.includes("sunbeam"));
  check("he lights the lightless way, like Zidrani", pathOpeners("dark", ["knife", "fahar", "zaxon", "borc"]).join() === "borc" && pathOpeners("dark").join() === "zidrani,borc");
}

// ================================================================ healing
{
  const g = hall();
  const borc = hero(g, "borc"), knife = hero(g, "knife"), zax = hero(g, "zaxon"), fahar = hero(g, "fahar");
  const far = spawn(g, "soldier", { x: 22, y: 6 });
  far.hp = far.maxHp = 9000;
  beginCombat(g);
  knife.hp = 60; zax.hp = 60;

  // Rejuvenation: all trickle
  const rj = act(g, borc, "rejuvenation", { targetUnit: knife.id });
  check("Rejuvenation is a bonus action that heals nothing at once", rj.ok && knife.hp === 60 && borc.bonus === 0 && borc.actions === 1 && borc.uses.rejuvenation === 3, rj.error);
  check("...and leaves 12 a round for 3 rounds on the ally", knife.hots?.length === 1 && knife.hots[0].amt === 12 && knife.hots[0].turns === 3);
  check("the party can see it on the hero", makeView(g, "player", "knife").units.find((u) => u.id === "knife")!.hots?.[0]?.name === "Rejuvenation");
  // Regrowth: a heal now, and a smaller trickle
  const rg = act(g, borc, "regrowth", { targetUnit: knife.id });
  const now = knife.hp - 60;
  check("Regrowth heals 4d8+12 at once, for his action", rg.ok && now >= 16 && now <= 44 && borc.actions === 0, rg.error ?? now);
  check("...and its 6 a round stacks with Rejuvenation", knife.hots?.length === 2 && knife.hots.some((h) => h.id === "regrowth" && h.amt === 6 && h.turns === 3));
  const h1 = knife.hp;
  endPlayersPhase(g);
  check("nothing ticks when the hive's turn begins", knife.hp === h1);
  endDmPhase(g);
  check("at the end of the round both tick: 12 + 6", knife.hp === h1 + 18, knife.hp - h1);
  check("...and the healing is counted as Borc's", g.ledger.heroStats.borc.heals === now + 18, g.ledger.heroStats.borc.heals);
  act(g, borc, "rejuvenation", { targetUnit: knife.id });
  check("casting Rejuvenation again refreshes it instead of stacking a second one", knife.hots!.filter((h) => h.id === "rejuvenation").length === 1 && knife.hots!.find((h) => h.id === "rejuvenation")!.turns === 3 && knife.hots!.find((h) => h.id === "regrowth")!.turns === 2);
  knife.hp = knife.maxHp;
  const heals0 = g.ledger.heroStats.borc.heals;
  nextRound(g);
  check("a tick on a hero at full health does nothing (and still runs down)", knife.hp === knife.maxHp && g.ledger.heroStats.borc.heals === heals0 && knife.hots!.find((h) => h.id === "regrowth")!.turns === 1);
  nextRound(g);
  check("Regrowth's trickle is gone after its three rounds; Rejuvenation, recast, has one left", !knife.hots!.some((h) => h.id === "regrowth") && knife.hots!.find((h) => h.id === "rejuvenation")!.turns === 1);
  nextRound(g);
  check("...and then nothing is left on the hero", !knife.hots);

  // a hero who goes down loses it; it cannot raise them
  act(g, borc, "rejuvenation", { targetUnit: zax.id });
  damage(g, null, zax, 9999, "slashing");
  check("a trickle ends when its hero goes down", zax.down === true && !zax.hots);
  borc.bonus = 1;
  const onDown = act(g, borc, "rejuvenation", { targetUnit: zax.id });
  check("Rejuvenation is refused on a downed ally, and nothing is spent", !onDown.ok && /cannot get anyone up/.test(onDown.error ?? "") && borc.bonus === 1 && borc.uses.rejuvenation === 1, onDown.error);
  borc.actions = 1;
  const up = act(g, borc, "regrowth", { targetUnit: zax.id });
  check("Regrowth gets a freshly downed ally up, with its trickle on them", up.ok && !zax.down && zax.hp >= 16 && zax.hots?.[0]?.id === "regrowth", up.error);
  check("he cannot raise the long fallen: he has no revive", !TEMPLATES.borc.abilities.concat(TEMPLATES.borc.forms!.tree.abilities).some((id) => ABILITIES[id].kind === "revive"));

  // ---- the Tree of Life
  nextRound(g);
  const sp0 = borc.speed, df0 = borc.def;
  const tf = act(g, borc, "treeForm");
  check("Tree of Life: a bonus action; slower, tougher, and a different bar", tf.ok && borc.form === "tree" && borc.speed === 3 && sp0 === 6 && borc.def === 17 && df0 === 15 && borc.bonus === 0 && borc.uses.treeForm === 1, tf.error);
  check("...the beams are off the bar", !act(g, borc, "silverBeam", { targetUnit: far.id }).ok && !act(g, borc, "sunbeam", { target: { x: 10, y: borc.pos.y } }).ok && borc.actions === 1 && borc.uses.sunbeam === 1);
  fahar.hp = 20; fahar.pos = { x: borc.pos.x + 1, y: borc.pos.y };
  const tr = act(g, borc, "regrowth", { targetUnit: fahar.id });
  const got = fahar.hp - 20;
  check("as a tree Regrowth heals half as much again (24 to 66) and trickles 9", tr.ok && got >= 24 && got <= 66 && fahar.hots!.find((h) => h.id === "regrowth")!.amt === 9, tr.error ?? got);
  nextRound(g);
  act(g, borc, "rejuvenation", { targetUnit: fahar.id });
  check("...and Rejuvenation trickles 18", fahar.hots!.find((h) => h.id === "rejuvenation")!.amt === 18);
  // tranquility
  knife.hp = 40; zax.hp = 40; fahar.hp = 40; borc.hp = 40;
  knife.pos = { x: borc.pos.x + 4, y: borc.pos.y }; zax.pos = { x: borc.pos.x + 5, y: borc.pos.y };
  fahar.hots = undefined;
  const tq = act(g, borc, "tranquility");
  const gain = (u: Unit) => u.hp - 40;
  check("Tranquility: he and every ally within 4 heal 3d8, half as much again (5 to 36)", tq.ok && [borc, knife, fahar].every((u) => gain(u) >= 5 && gain(u) <= 36) && borc.uses.tranquility === 0, tq.error ?? [borc, knife, fahar].map(gain).join());
  check("...an ally 5 tiles off gets nothing", gain(zax) === 0);
  // a tonic handed over by a tree is still a plain tonic
  g.campaign.inventory.reagents = 1;
  borc.bonus = 1; fahar.hp = 10;
  const ton = applyAction(g, "borc", { type: "useReagent", unit: "borc", target: "fahar" });
  check("a tonic from a tree's hand is still 35: the bonus is on his spells, not on everything that heals", ton.ok && fahar.hp === 45, fahar.hp);
  // back again: the trickle keeps the bonus it was cast with
  nextRound(g);
  borc.uses.rejuvenation = 1; knife.hp = 50;
  act(g, borc, "rejuvenation", { targetUnit: knife.id });
  nextRound(g);
  const rv = act(g, borc, "borcRevert");
  check("Walk Again: himself, with his speed, defense and beams back", rv.ok && !borc.form && borc.speed === 6 && borc.def === 15 && kitOf(borc).abilities.includes("sunbeam"), rv.error);
  check("...and a trickle he cast as a tree keeps its bonus", knife.hots!.find((h) => h.id === "rejuvenation")!.amt === 18);
}

// ================================================================ Silver Beam and Entangling Roots
{
  const g = hall();
  const borc = hero(g, "borc");
  borc.pos = { x: 4, y: 6 };
  const sol = spawn(g, "soldier", { x: 12, y: 6 }), brute = spawn(g, "brute", { x: 12, y: 8 }), sac = spawn(g, "eggsac", { x: 10, y: 4 }), slip = spawn(g, "soldier", { x: 12, y: 4 });
  for (const e of [sol, brute, slip]) { e.hp = e.maxHp = 900; }
  sol.def = -50; sol.save = -99; slip.save = 99;
  beginCombat(g);
  const sb = act(g, borc, "silverBeam", { targetUnit: sol.id });
  check("Silver Beam: 2d8 force and 2d8 radiant on a hit, as often as he likes", sb.ok && lost(sol) >= 4 && lost(sol) <= 32 && g.ledger.dmgByType.force > 0 && g.ledger.dmgByType.radiant > 0 && borc.uses.silverBeam === undefined, sb.error ?? lost(sol));
  nextRound(g);
  const s0 = lost(sol);
  const rt = act(g, borc, "entanglingRoots", { targetUnit: sol.id });
  const first = lost(sol) - s0;
  check("Entangling Roots: 3d8 and restrained for 2 rounds on a failed save", rt.ok && first >= 3 && first <= 24 && sol.status.restrained === 2 && sol.status.rooted === 2 && sol.moveLeft === 0 && borc.uses.entanglingRoots === 2, rt.error ?? first);
  check("the party sees it marked on the Vir", makeView(g, "player", "knife").units.find((u) => u.id === sol.id)!.status.rooted === 2);
  endPlayersPhase(g);
  const second = lost(sol) - s0 - first;
  check("it is crushed for 3d8 when the hive's turn begins, and cannot walk away", second >= 3 && second <= 24 && sol.moveLeft === 0 && !applyAction(g, "dm", { type: "move", unit: sol.id, to: { x: 13, y: 6 } } as any).ok, second);
  endDmPhase(g); endPlayersPhase(g);
  const third = lost(sol) - s0 - first - second;
  check("...and again the round after, still held", third >= 3 && third <= 24 && sol.moveLeft === 0 && !!sol.status.rooted, third);
  endDmPhase(g); endPlayersPhase(g);
  check("after two rounds it is loose, and the crushing stops", lost(sol) === s0 + first + second + third && sol.moveLeft > 0 && !sol.status.rooted && !sol.status.restrained);
  endDmPhase(g);
  const sl0 = lost(slip);
  const rs = act(g, borc, "entanglingRoots", { targetUnit: slip.id });
  check("a Vir that saves takes half and is not held", rs.ok && lost(slip) - sl0 >= 1 && lost(slip) - sl0 <= 12 && !slip.status.restrained && !slip.status.rooted, lost(slip) - sl0);
  borc.actions = 1;
  check("roots cannot hold an egg sac, and the casting is not spent", !act(g, borc, "entanglingRoots", { targetUnit: sac.id }).ok && borc.uses.entanglingRoots === 1 && borc.actions === 1);
  // as a tree
  act(g, borc, "treeForm");
  brute.save = -99;
  check("Roots work as a tree", act(g, borc, "entanglingRoots", { targetUnit: brute.id }).ok && !!brute.status.rooted);
}

// ================================================================ Sunbeam
{
  const g = hall();
  const borc = hero(g, "borc"), knife = hero(g, "knife"), fahar = hero(g, "fahar");
  borc.pos = { x: 4, y: 6 };
  knife.pos = { x: 8, y: 6 }; fahar.pos = { x: 9, y: 7 }; // friends standing in the lanes
  const mid = spawn(g, "soldier", { x: 14, y: 6 }), upper = spawn(g, "soldier", { x: 18, y: 5 }), lower = spawn(g, "soldier", { x: 20, y: 7 });
  const out = spawn(g, "soldier", { x: 14, y: 8 }), behind = spawn(g, "soldier", { x: 3, y: 8 }), sac = spawn(g, "eggsac", { x: 11, y: 6 });
  const all = [mid, upper, lower, out, behind];
  for (const e of all) { e.hp = e.maxHp = 900; e.save = -99; }
  beginCombat(g);
  const lanes = laneTiles(borc.pos, 0, { solid: (x, y) => tile(g, { x, y })?.t === "wall" || x < 0 || y < 0 || x >= g.room!.w || y >= g.room!.h, tall: () => false, pit: () => false });
  check("the beam is three lanes from him to the far wall", lanes.length === 60 && lanes.every((t) => t.x > 4 && t.x <= 24 && t.y >= 5 && t.y <= 7), lanes.length);
  const k0 = knife.hp, f0 = fahar.hp, n0 = enemies(g).length;
  const sun = act(g, borc, "sunbeam", { target: { x: 12, y: 6 } });
  check("Sunbeam: 5d8 radiant and 5d8 fire to every Vir in its three lanes", sun.ok && [mid, upper, lower].every((e) => lost(e) >= 10 && lost(e) <= 80) && g.ledger.dmgByType.radiant > 0 && g.ledger.dmgByType.fire > 0, sun.error ?? [mid, upper, lower].map(lost).join());
  check("...the same roll for each of them", lost(mid) === lost(upper) && lost(mid) === lost(lower));
  check("...a Vir a lane outside it, and one behind him, are untouched", lost(out) === 0 && lost(behind) === 0);
  check("...and it passes over the party without harm", knife.hp === k0 && fahar.hp === f0);
  check("an egg sac in it is burned to ash: nothing hatches", !g.units.includes(sac) && enemies(g).length === n0 - 1 && !enemies(g).some((e) => e.templ === "maggotling"));
  check("it is his action, and it is spent", borc.actions === 0 && borc.uses.sunbeam === 0);
  borc.actions = 1;
  check("a second Sunbeam in the same delve is refused", !act(g, borc, "sunbeam", { target: { x: 12, y: 6 } }).ok);
  // a tall wall, and a save
  const g2 = hall();
  const b2 = hero(g2, "borc");
  b2.pos = { x: 4, y: 6 };
  tile(g2, { x: 10, y: 6 }).t = "wall"; tile(g2, { x: 12, y: 5 }).t = "climb";
  const shadow = spawn(g2, "soldier", { x: 14, y: 6 }), past = spawn(g2, "soldier", { x: 14, y: 5 }), open = spawn(g2, "soldier", { x: 14, y: 7 });
  for (const e of [shadow, past, open]) { e.hp = e.maxHp = 900; e.save = 99; }
  beginCombat(g2);
  act(g2, b2, "sunbeam", { target: { x: 12, y: 6 } });
  check("each lane stops at its own rock: behind a wall, or past a tall wall, a Vir is in shadow", lost(shadow) === 0 && lost(past) === 0 && lost(open) > 0, [shadow, past, open].map(lost).join());
  check("a Vir that saves takes half of each", lost(open) >= 4 && lost(open) <= 40, lost(open));
  const g3 = hall();
  const b3 = hero(g3, "borc");
  b3.pos = { x: 24, y: 6 };
  spawn(g3, "soldier", { x: 10, y: 6 });
  beginCombat(g3);
  const blocked = act(g3, b3, "sunbeam", { target: { x: 26, y: 6 } });
  check("aimed straight into rock it is refused and not spent", !blocked.ok && b3.uses.sunbeam === 1 && b3.actions === 1, blocked.error);
}

// ================================================================ Recycle, and "once a delve"
{
  const g = hall(3);
  const borc = hero(g, "borc");
  spawn(g, "soldier", { x: 22, y: 6 });
  beginCombat(g);
  g.campaign.inventory.reagents = 0;
  const none = act(g, borc, "recycle");
  check("Recycle needs a reagent in the pack: refused, and not spent", !none.ok && borc.uses.recycle === 1 && borc.bonus === 1, none.error);
  g.campaign.inventory.reagents = 2;
  const led0 = g.ledger.reagents;
  const rc = act(g, borc, "recycle");
  const gained = g.campaign.inventory.reagents - 2;
  check("Recycle: 1d6 of the held reagents each make one more, never more than are held", rc.ok && gained >= 1 && gained <= 2 && borc.bonus === 0 && borc.actions === 1 && borc.uses.recycle === 0, rc.error ?? gained);
  check("...and the new ones go on the delve's report as reagents", g.ledger.reagents - led0 === gained);
  const rolls = new Set<number>();
  for (let i = 0; i < 60; i++) {
    const t = hall(1, 100 + i);
    spawn(t, "soldier", { x: 22, y: 6 });
    beginCombat(t);
    t.campaign.inventory.reagents = 20;
    act(t, hero(t, "borc"), "recycle");
    rolls.add(t.campaign.inventory.reagents - 20);
  }
  check("with plenty in the pack it yields 1 to 6", Math.min(...rolls) === 1 && Math.max(...rolls) === 6 && rolls.size === 6, [...rolls].sort().join());

  // once a delve: spent in room one, still spent in rooms two and three; the once-a-room spells come back
  act(g, borc, "sunbeam", { target: { x: 12, y: borc.pos.y } });
  act(g, borc, "treeForm"); // (bonus already spent on Recycle: refused, which is fine)
  borc.uses.regrowth = 0;
  concedeRoom(g);
  nextRoom(g);
  const b2 = hero(g, "borc");
  check("in the next room Sunbeam and Recycle are still spent", b2.uses.sunbeam === 0 && b2.uses.recycle === 0, JSON.stringify(b2.uses));
  check("...while the once-a-room spells are back", b2.uses.regrowth === 3 && b2.uses.rejuvenation === 4 && b2.uses.entanglingRoots === 3 && b2.uses.treeForm === 2 && b2.uses.tranquility === 1);
  concedeRoom(g); nextRoom(g);
  check("...and in the room after that", hero(g, "borc").uses.sunbeam === 0 && hero(g, "borc").uses.recycle === 0);
  const fresh = hall();
  check("a new delve brings both back", hero(fresh, "borc").uses.sunbeam === 1 && hero(fresh, "borc").uses.recycle === 1);

  // on the hive map each hex is its own delve
  const mg = newGame();
  mg.rngState = 7;
  newMap(mg, 7, DEFAULT_LORE);
  const m = mg.campaign.map!;
  mapBegin(mg, PARTY);
  const [h1] = neighboursOf(m, m.at);
  Object.assign(m.hexes[h1], { kind: "delve", cleared: false, revealed: false });
  delete m.hexes[h1].loot; delete m.hexes[h1].lore;
  pathBetween(m, m.at, h1)!.open = true;
  mapMove(mg, h1);
  const e1 = mapEnter(mg, PARTY);
  const mb = () => hero(mg, "borc");
  check("on the hive map he goes into a hex's fight with both ready", e1.ok && mb().uses.sunbeam === 1 && mb().uses.recycle === 1, e1.error);
  mb().uses.sunbeam = 0; mb().uses.recycle = 0;
  retreatDelve(mg); leaveDelve(mg);
  const e2 = mapEnter(mg, PARTY);
  check("...and each hex's fight is a delve of its own: both are back the next time he goes in, without camping", e2.ok && mb().uses.sunbeam === 1 && mb().uses.recycle === 1, e2.error);
}

// ================================================================ whole fights with Borc in the party
{
  let done = 0, wins = 0, heals = 0, sun = 0;
  const N = 8;
  for (let n = 0; n < N; n++) {
    const g = newGame();
    g.rngState = 700 + n;
    g.campaign.inventory.reagents = 3;
    startDelve(g, 2, ["knife", "fahar", "zaxon", "borc"], 80 + n, { hex: 0, kinds: ["skirmish", "elite"] });
    let guard = 0;
    while (g.phase !== "delveEnd" && guard++ < 200) {
      if (g.phase === "setup") {
        for (let i = 0; i < 40 && g.budget > 0; i++) dmAction(g, { type: "spawn", templ: ["maggotling", "soldier", "spitter", "archer", "brute", "mage"][(n + i * 5) % 6], pos: { x: 9 + ((n * 5 + i * 7) % (g.room!.w - 11)), y: 1 + ((n * 3 + i * 5) % (g.room!.h - 2)) } });
        beginCombat(g);
      } else if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); if (g.phase === "players") endPlayersPhase(g); }
      else if (g.phase === "dm") { autoActAll(g); for (const e of enemies(g)) if (e.manual) autoActUnit(g, e, true); if (g.phase === "dm") endDmPhase(g); }
      else if (g.phase === "cleared") { if (hero(g, "borc").uses.sunbeam === 0) sun++; nextRoom(g); }
      else break;
    }
    if (g.phase === "delveEnd") done++;
    if (g.delve?.result === "victory") wins++;
    heals += g.ledger.heroStats.borc?.heals ?? 0;
  }
  check("bots with Borc in Zidrani's seat: every delve ends", done === N, `${done}/${N} ended, ${wins} won, Borc healed ${Math.round(heals / N)} a delve, Sunbeam fired in ${sun} first rooms`);
  check("...and the bot does use his heals", heals > 0, heals);
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
