// Rule checks for the fire hydra (the Dune Sea), built 2026-11-29. Run:  npx tsx scripts/hydratest.ts [fights]
// 1. Its place.  2. Heads and bites.  3. Growing back, and cold.  4. The sand and the dive.  5. What arrives, and
// that it stays out of the hive.  6. How it ends.  7. Whole fights played by bots.
import {
  applyAction, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, liveHeroes, newGame,
  spawnUnit, startDelve, startSurface, stepCost,
} from "../shared/engine";
import { ABILITIES, BOSSES, HYDRA, MAIN_HEROES, SITES, SPAWNABLE, SURFACE_UNITS, TEMPLATES, headsOf } from "../shared/data";
import { generateSite } from "../shared/mapgen";
import { autoActAll, autoActUnit } from "../shared/ai";
import { makeView } from "../shared/view";
import { rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
const hydraOf = (g: Game) => enemies(g).find((e) => e.templ === "hydra")!;
const HP = TEMPLATES.hydra.hp, PART = HP / HYDRA.heads;
function fight(party = MAIN, rng = 5, seed = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startSurface(g, "hydra", party, seed);
  return g;
}
/** Into the hive's turn: the hydra's turn has begun (it has mended, and has its bites). */
function toDm(g: Game) { if (g.phase === "setup") beginCombat(g); if (g.phase === "players") endPlayersPhase(g); }
/** Round the clock: back to the start of the hydra's next turn. */
function nextDm(g: Game) { endDmPhase(g); endPlayersPhase(g); }

// ================================================================ 1. its place
{
  const bad: string[] = [];
  const sides = new Set<number>();
  for (let seed = 1; seed <= 300; seed++) {
    const r = generateSite("hydra", seed, "elite");
    const at = (x: number, y: number) => r.tiles[y * r.w + x].t;
    if (r.mouths.length) bad.push(seed + ": has hatches");
    if (!r.lair || at(r.lair.x, r.lair.y) !== "dune") bad.push(seed + ": lair is not open sand");
    if (r.start.some((s) => at(s.x, s.y) !== "sand")) bad.push(seed + ": a hero starts off the deck");
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (at(x, y) !== "dune" && (y < 5 || y > 13 || x < 1 || x > 23)) bad.push(seed + `: something solid away from the ship at ${x},${y}`);
    if (!r.open || r.site !== "hydra") bad.push(seed + ": not an open-sky hydra room");
    if (r.lair) sides.add(r.lair.y);
  }
  check("300 generated rooms: the Felis Margarita alone in open sand, no hatches, the lair in the sand off her bow", bad.length === 0, bad.slice(0, 3).join("; "));
  check("it comes up off the port bow on some seeds and the starboard bow on others", sides.size === 2, [...sides].join());
  const g = fight();
  const h = hydraOf(g);
  check("the fight is built with one fire hydra already in its lair, free, with coin in it", !!h && enemies(g).length === 1 && h.pos.x === g.room!.lair!.x && h.pos.y === g.room!.lair!.y && !!h.purse && g.phase === "setup");
  check("the DM's budget is an elite room's less 6 (the hydra is most of the fight)", g.budget === 14 + 4 + SITES.hydra.budget, g.budget);
  check("it is a boss the DM plays by hand, and is not for sale here", !!h.manual && h.tags.includes("boss") && !SITES.hydra.roster.includes("hydra") && !dmAction(g, { type: "spawn", templ: "hydra", pos: { x: 26, y: 15 } } as any).ok);
  check("its young can be placed on the deck or in the open sand; a pirate cannot be brought", dmAction(g, { type: "spawn", templ: "hatchling", pos: { x: 15, y: 9 } } as any).ok && dmAction(g, { type: "spawn", templ: "hatchling", pos: { x: 15, y: 2 } } as any).ok && !dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 16, y: 9 } } as any).ok);
  check("the journal opens with the place's own line", g.log.some((l) => /five heads come up/.test(l)) && g.log.some((l) => l.includes(SITES.hydra.room)));
  const pv = makeView(g, "player", "knife");
  check("the players see it at once (open sky) and can count its heads", pv.units.some((u) => u.templ === "hydra" && u.heads === 5), JSON.stringify(pv.units.find((u) => u.templ === "hydra")?.heads));
}

// ================================================================ 2. heads and bites
{
  const g = fight();
  const h = hydraOf(g);
  check("five heads at full health; a head is a fifth of its health", headsOf(h) === 5 && PART === 90);
  h.hp = 4 * PART + 1;
  check("one point above the line it still has all five", headsOf(h) === 5);
  beginCombat(g);
  damage(g, hero(g, "knife"), h, 1, "slashing");
  check("on the line a head is off, and the journal says how many bites are left", headsOf(h) === 4 && h.hp === 4 * PART && g.log.some((l) => /A head comes off the Fire Hydra: 4 of 5 left, so 4 bites a turn/.test(l)));
  damage(g, hero(g, "knife"), h, 3 * PART, "slashing");
  check("it never has fewer than one head while it lives", headsOf(h) === 1 && h.hp === PART);
  h.hp = 4 * PART; // (four heads, and nothing to grow back into a fifth yet: 360 + 45 = 405, which is over the line)
  h.hp = 3 * PART + 10;
  hero(g, "knife").pos = { x: 22, y: 9 };
  h.pos = { x: 23, y: 9 };
  endPlayersPhase(g);
  const bitesNow = headsOf(h);
  check("when its turn begins it has one bite for each head it has then", h.actions === bitesNow && bitesNow >= 4, `${h.actions} bites, ${bitesNow} heads`);
  let bites = 0;
  for (let i = 0; i < 8; i++) if (act(g, h, "hydraBite", { targetUnit: "knife" }).ok) bites++;
  check("it bites that many times and not once more", bites === bitesNow, bites);
  h.actions = 1;
  hero(g, "knife").pos = { x: 21, y: 9 };
  check("its reach is the tile beside it: two tiles off it cannot bite", /range/i.test(act(g, h, "hydraBite", { targetUnit: "knife" }).error ?? ""));
  // losing a head in the middle of its own turn takes a bite with it
  const g2 = fight();
  const h2 = hydraOf(g2);
  toDm(g2);
  damage(g2, null, h2, PART * 2, "slashing");
  check("a head lost while it still has bites in hand takes a bite with it", h2.actions === 3, h2.actions);
  check("the bite carries fire (1d6 on top of the teeth), reaches one tile, and needs a clear line", ABILITIES.hydraBite.range === 1 && ABILITIES.hydraBite.param.bonusType === "fire" && !!ABILITIES.hydraBite.needsLos);
}

// ================================================================ 3. growing back, and cold
{
  const g = fight();
  const h = hydraOf(g);
  beginCombat(g);
  endPlayersPhase(g);
  check("unhurt, nothing grows", h.hp === HP);
  h.hp = 3 * PART + 20; // four heads, and one mend short of the line
  nextDm(g);
  check("when its turn begins it mends " + HYDRA.regrow + "; short of the line no head comes with it", h.hp === 3 * PART + 20 + HYDRA.regrow && headsOf(h) === 4 && g.log.some((l) => l.includes(`wounds close (+${HYDRA.regrow}). Cold damage would have stopped it`)), h.hp);
  h.hp = 4 * PART - 5;
  nextDm(g);
  check("across the line a head grows back, and the journal says so", headsOf(h) === 5 && h.hp === 4 * PART - 5 + HYDRA.regrow && g.log.some((l) => l.includes(`A head grows back on the Fire Hydra (+${HYDRA.regrow}): 5 of 5`)), h.hp);
  check("with five heads again it has five bites", h.actions === 5);
  // cold
  endDmPhase(g);
  h.hp = 200;
  damage(g, hero(g, "zaxon"), h, 6, "cold");
  check("cold damage freezes the stumps: marked on it, and said once", h.status.frostbitten > 0 && g.log.filter((l) => /Cold bites the Fire Hydra's wounds/.test(l)).length === 1);
  damage(g, hero(g, "zaxon"), h, 4, "cold");
  check("(a second cold hit does not say it again)", g.log.filter((l) => /Cold bites the Fire Hydra's wounds/.test(l)).length === 1);
  endPlayersPhase(g);
  check("then nothing grows back when its turn begins, and the mark is gone", h.hp === 190 && !h.status.frostbitten && g.log.some((l) => /stumps are frozen/.test(l)), h.hp);
  nextDm(g);
  check("a round without cold and it mends again", h.hp === 190 + HYDRA.regrow, h.hp);
  // a real Frostbrand hit does it
  let froze = false;
  for (let rng = 1; rng <= 40 && !froze; rng++) {
    const f = fight(MAIN, rng);
    const hy = hydraOf(f);
    beginCombat(f);
    hy.hp = 200;
      hy.pos = { x: 15, y: 5 }; // in the sand beside the rail
    hero(f, "zaxon").pos = { x: 15, y: 6 };
    hero(f, "zaxon").actions = 1;
    act(f, hero(f, "zaxon"), "frostbrand", { targetUnit: hy.id });
    froze = !!hy.status.frostbitten;
  }
  check("Zaxon's Frostbrand does it (its cold rider counts), struck from the rail at a hydra in the sand", froze);
  // fire
  const f = fight();
  const hy = hydraOf(f);
  beginCombat(f);
  const dealt = damage(f, hero(f, "zidrani"), hy, 40, "fire");
  check("fire only half hurts it (so Fireball and Dynamite still work, at half)", dealt === 20 && TEMPLATES.hydra.resist!.fire === 0.5);
  check("and radiant, cold and steel hurt it in full", damage(f, hero(f, "zidrani"), hy, 10, "radiant") === 10 && damage(f, hero(f, "zaxon"), hy, 10, "cold") === 10 && damage(f, hero(f, "knife"), hy, 10, "slashing") === 10);
}

// ================================================================ 4. the sand and the dive
{
  const g = fight();
  const h = hydraOf(g);
  check("it swims the open sand and can haul itself onto the deck", isFinite(stepCost(g, h, 26, 3)) && isFinite(stepCost(g, h, 15, 9)));
  check("a hero still cannot set foot in the sand", !isFinite(stepCost(g, hero(g, "knife"), 26, 3)));
  beginCombat(g);
  // thrown over the rail, it just swims
  h.pos = { x: 15, y: 7 };
  const k = hero(g, "knife");
  k.pos = { x: 15, y: 8 };
  act(g, k, "shove", { targetUnit: h.id });
  check("thrown over the rail it is not gone: it is a boss (thrown 2 at most) and the sand is its home", h.hp > 0 && enemies(g).includes(h) && h.pos.y <= 7 && tile(g, h.pos).t !== "wall", JSON.stringify(h.pos));
  // the dive
  h.pos = { x: 15, y: 9 };
  endPlayersPhase(g);
  check("it cannot dive from a deck", /open sand/.test(act(g, h, "sandDive").error ?? ""));
  h.pos = { x: 15, y: 5 };
  k.pos = { x: 15, y: 6 };
  act(g, h, "hydraBite", { targetUnit: "knife" });
  check("nor after it has bitten this turn", /already bitten/.test(act(g, h, "sandDive").error ?? ""));
  nextDm(g);
  h.status.rooted = 2;
  check("nor while roots hold it", /held fast/.test(act(g, h, "sandDive").error ?? ""));
  delete h.status.rooted;
  const diveRes = act(g, h, "sandDive");
  check("from open sand with every bite unspent it goes under, and that spends the turn's bites", diveRes.ok && !!h.burrowed && h.actions === 0 && h.uses.sandDive === 1, diveRes.error);
  check("under the sand it swims only through sand: the hull is in the way", isFinite(stepCost(g, h, 15, 3)) && !isFinite(stepCost(g, h, 15, 6)));
  check("it can still move that turn", h.moveLeft > 0 && applyAction(g, "dm", { type: "move", unit: h.id, to: { x: 18, y: 5 } } as any).ok);
  endDmPhase(g);
  k.pos = { x: 18, y: 6 };
  k.actions = 3;
  check("nothing can reach it down there", /underground/.test(act(g, k, "sword", { targetUnit: h.id }).error ?? ""));
  h.hp = 200;
  endPlayersPhase(g);
  check("and it grows nothing back while it is under", h.hp === 200, h.hp);
  check("a second dive on top of the first is refused", /already under/.test(act(g, h, "sandDive").error ?? ""));
  const bite = act(g, h, "hydraBite", { targetUnit: "knife" });
  check("it comes up where it is the moment it bites", bite.ok && !h.burrowed, bite.error);
  // fire breath from below
  const g2 = fight();
  const h2 = hydraOf(g2);
  beginCombat(g2);
  h2.pos = { x: 6, y: 3 };
  endPlayersPhase(g2);
  act(g2, h2, "sandDive");
  endDmPhase(g2); endPlayersPhase(g2);
  const hpBefore = heroes(g2).map((x) => x.hp).join();
  const br = act(g2, h2, "fireBreath", { target: { ...hero(g2, "knife").pos } });
  check("breathing brings it up too: no fire from somewhere it cannot be hit", br.ok && !h2.burrowed && heroes(g2).map((x) => x.hp).join() !== hpBefore, br.error);
  check("fire breath is once a turn (a bonus action) and three times a fight", ABILITIES.fireBreath.cost === "bonus" && ABILITIES.fireBreath.uses === 3 && !act(g2, h2, "fireBreath", { target: { ...hero(g2, "knife").pos } }).ok);
  check("two dives a fight", ABILITIES.sandDive.uses === 2);
}

// ================================================================ 5. what arrives, and the hive
{
  const g = fight();
  beginCombat(g);
  g.budget = 20;
  check("once the fight is on, a hatchling comes up on any tile of open sand, in plain sight", dmAction(g, { type: "spawn", templ: "hatchling", pos: { x: 12, y: 2 } } as any).ok);
  const refused = dmAction(g, { type: "spawn", templ: "hatchling", pos: { x: 14, y: 9 } } as any);
  check("but not on the deck, and the refusal says where", !refused.ok && /open sand/.test(refused.error ?? ""), refused.error);
  const hl = enemies(g).find((e) => e.templ === "hatchling")!;
  check("a hatchling swims and climbs aboard like its parent, and has one bite", isFinite(stepCost(g, hl, 12, 3)) && isFinite(stepCost(g, hl, 12, 7)) && headsOf(hl) === 0);
  check("the hydra and its young are surface creatures: on none of the hive's lists", ["hydra", "hatchling"].every((t) => SURFACE_UNITS.includes(t) && !SPAWNABLE.includes(t) && !BOSSES.includes(t)));
  const hv = newGame();
  startDelve(hv, 4, MAIN, 9);
  check("the DM cannot bring either into the hive", !dmAction(hv, { type: "spawn", templ: "hydra", pos: { x: 15, y: 9 } } as any).ok && !dmAction(hv, { type: "spawn", templ: "hatchling", pos: { x: 15, y: 9 } } as any).ok);
  const dk = newGame();
  startSurface(dk, "deck", MAIN, 4);
  check("a pirate fight has no hydra in it, and its DM cannot buy a hatchling", !enemies(dk).length && !dmAction(dk, { type: "spawn", templ: "hatchling", pos: { x: 15, y: 9 } } as any).ok);
  beginCombat(g);
  check("the banner and the turn's name are the place's own", SITES.hydra.banner === "THE SAND MOVES" && SITES.deck.banner === "THE PIRATES COME ON");
}

// ================================================================ 6. how it ends
{
  const g = fight();
  const h = hydraOf(g);
  beginCombat(g);
  const reag = g.campaign.inventory.reagents, done = g.campaign.delvesCompleted;
  damage(g, hero(g, "knife"), h, 9999, "slashing");
  checkEnd(g);
  check("with the hydra dead the fight is won at once: not a delve, nothing for the hive to learn", g.phase === "delveEnd" && g.delve!.result === "victory" && g.delve!.pending.length === 0 && g.campaign.delvesCompleted === done);
  check("it had coin in it, and leaves no reagents or vapour", g.ledger.gold > 0 && g.campaign.inventory.reagents === reag && g.room!.fx.length === 0, g.ledger.gold);
  check("the journal ends in the sand, not in the hive", g.log.some((l) => /The last head goes down/.test(l)) && !g.log.some((l) => /delve is won|deck is yours/.test(l)));
  const l = fight();
  beginCombat(l);
  for (const x of heroes(l)) damage(l, null, x, 9999, "fire");
  for (const x of heroes(l)) if (!x.down) damage(l, null, x, 9999, "fire"); // (Knife Handle gets up once)
  checkEnd(l);
  check("and a lost one ends with the ship", l.phase === "delveEnd" && l.delve!.result === "defeat" && l.log.some((x) => /The hydra has the ship/.test(x)));
}

// ================================================================ 7. whole fights, played by bots
{
  const runs = parseInt(process.argv[2] ?? "30", 10);
  for (const party of [MAIN, ["knife", "fahar", "zaxon", "borc"], ["knife", "fahar", "zidrani", "muddle"], ["knife", "fahar", "zidrani", "borc"]]) {
    let won = 0, rounds = 0, stuck = 0, downs = 0, grown = 0, frozen = 0, aboard = 0;
    for (let n = 0; n < runs; n++) {
      const g = newGame();
      g.rngState = 700 + n * 17;
      startSurface(g, "hydra", party, 200 + n);
      const sand = () => { for (let i = 0; i < 40; i++) { const p = { x: 2 + Math.floor(rand(g) * 26), y: Math.floor(rand(g) * 19) }; if (tile(g, p).t === "dune" && !g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y)) return p; } return null; };
      let guard = 0;
      while (g.budget >= 2 && guard++ < 40) { const p = sand(); if (p) dmAction(g, { type: "spawn", templ: "hatchling", pos: p } as any); }
      beginCombat(g);
      let t = 0;
      while (g.phase !== "delveEnd" && t++ < 400) {
        if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
        else if (g.phase === "dm") {
          const p = sand();
          if (p && g.budget >= 2) dmAction(g, { type: "spawn", templ: "hatchling", pos: p } as any);
          const hy = hydraOf(g);
          if (hy) { autoActUnit(g, hy, true); if (tile(g, hy.pos).t !== "dune") aboard++; }
          autoActAll(g); endDmPhase(g);
        } else break;
      }
      if (g.phase !== "delveEnd") { stuck++; continue; }
      if (g.delve!.result === "victory") won++;
      rounds += g.round;
      downs += Object.values(g.ledger.heroStats).reduce((a, s) => a + s.downs, 0);
      grown += g.log.filter((l) => /A head grows back/.test(l)).length;
      frozen += g.log.filter((l) => /stumps are frozen/.test(l)).length;
    }
    const per = (x: number) => (x / runs).toFixed(1);
    console.log(`bot hydra fights (${party.join(", ")}): won ${won}/${runs}, ${(rounds / Math.max(1, runs - stuck)).toFixed(1)} rounds, heroes downed ${per(downs)} a fight, turns the hydra ended aboard ${per(aboard)}`);
    check(`every bot hydra fight comes to an end (${party.join(", ")})`, stuck === 0, stuck + " stuck");
  }
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
