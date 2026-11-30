// Rule checks for the stranded ship (the DM's rule of 2026-11-29: a 1 on the roll to outrun breaks the boiler, and the
// party holds the deck against three waves of progressively harder attackers while it is mended).
// Run:  npx tsx scripts/strandedtest.ts [fights]
// 1. The place and the first wave.  2. How a wave arrives.  3. Over the rail.  4. Winning, losing, and what the
// players are told.  5. The other fights are as they were.  6. Whole fights played by bots.
import {
  atRail, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, liveHeroes, newGame,
  spawnUnit, startDelve, startSurface, waveIn, wavesOf,
} from "../shared/engine";
import { MAIN_HEROES, SITES, SURFACE_UNITS, TEMPLATES, siteRoster } from "../shared/data";
import { autoActAll } from "../shared/ai";
import { makeView } from "../shared/view";
import { pick, rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
const S = SITES.stranded;
const W = S.waves!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const free = (g: Game, p: Pos) => !g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y);
const deckTiles = (g: Game) => { const out: Pos[] = []; for (let y = 0; y < g.room!.h; y++) for (let x = 0; x < g.room!.w; x++) if (["sand", "rubble"].includes(tile(g, { x, y }).t)) out.push({ x, y }); return out; };
const railTiles = (g: Game) => deckTiles(g).filter((p) => atRail(g, p));
const inner = (g: Game) => deckTiles(g).filter((p) => !atRail(g, p));
function fight(seed = 7, rng = 5): Game {
  const g = newGame();
  g.rngState = rng;
  startSurface(g, "stranded", MAIN, seed);
  return g;
}
function put(g: Game, templ: string, pos: Pos) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  return u;
}
const killAll = (g: Game) => { for (const e of [...enemies(g)]) damage(g, null, e, 9999, "force"); checkEnd(g); };
/** A fight begun with one deckhand of the first wave on the foredeck. */
function begun(seed = 7): Game {
  const g = fight(seed);
  dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 18, y: 9 } } as any);
  beginCombat(g);
  return g;
}

// ================================================================ 1. the place and the first wave
{
  const g = fight();
  const r = g.room!;
  check("the stranded ship is a place of its own on the surface", r.site === "stranded" && r.name === "The Felis Margarita, Stranded" && !!r.open);
  check("she lies alone: no second ship, no hatches, open sand all round", r.mouths.length === 0 && deckTiles(g).every((p) => p.x <= 23) && r.tiles.some((t) => t.t === "dune"));
  check("three waves, each with more to spend than the last", W.length === 3 && W[0].budget < W[1].budget && W[1].budget < W[2].budget, W.map((w) => w.budget).join(" / "));
  check("each wave's list holds the one before and adds to it", W.every((w, i) => !i || (W[i - 1].roster.every((t) => w.roster.includes(t)) && w.roster.length > W[i - 1].roster.length)));
  check("the place's own list is all of them together, and all are surface creatures", S.roster.every((t) => W[2].roster.includes(t)) && W[2].roster.every((t) => S.roster.includes(t) && SURFACE_UNITS.includes(t)));
  check("the captain comes only with the last wave", !W[0].roster.includes("captain") && !W[1].roster.includes("captain") && W[2].roster.includes("captain"));
  check("the DM starts with the first wave's budget and nothing trickles in", g.budget === W[0].budget && g.income === 0 && g.phase === "setup", g.budget + " +" + g.income);
  check("the first wave is placed anywhere on her deck", dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 12, y: 9 } } as any).ok);
  const later = dmAction(g, { type: "spawn", templ: "harpooner", pos: { x: 13, y: 9 } } as any);
  check("...but nothing of a later wave can be bought yet, and the DM is told why", !later.ok && /later wave/.test(later.error ?? ""), later.error);
  check("...nor anything of the hive", !dmAction(g, { type: "spawn", templ: "maggotling", pos: { x: 13, y: 9 } } as any).ok);
  check("siteRoster is the wave's list here and the whole list anywhere else", siteRoster("stranded", 0).length === 2 && siteRoster("stranded", 2).length === 5 && siteRoster("deck").length === 5 && siteRoster("deck", 2).length === 5);
  check("the journal opens with the boiler", g.log.some((l) => /boiler lets go/.test(l)));
}

// ================================================================ 2. how a wave arrives
{
  const g = begun();
  check("the fight begins on wave 1 of 3", g.delve!.wave === 0 && g.phase === "players" && wavesOf(g)!.length === 3);
  check("the next wave is four rounds off at the start", waveIn(g) === 4, waveIn(g));
  // clear the deck in the heroes' turn
  const b0 = g.budget;
  killAll(g);
  check("clearing the deck does not end the fight: the second wave comes at once", g.phase === "players" && g.delve!.wave === 1 && !g.delve!.result);
  check("...with its budget, on top of whatever the DM had left", g.budget === b0 + W[1].budget, g.budget);
  check("...and the journal and a banner say so", g.log.some((l) => /^Wave 2 of 3: A second sail/.test(l)));
  check("its wider list opens with it", dmAction(g, { type: "spawn", templ: "harpooner", pos: railTiles(g).find((p) => free(g, p))! } as any).ok && !dmAction(g, { type: "spawn", templ: "captain", pos: railTiles(g).find((p) => free(g, p))! } as any).ok);
}
{
  // a DM who holds his budget back cannot stall the fight, and cannot be skipped either
  const g = begun();
  killAll(g); // wave 2 arrives in the heroes' turn; nothing of it is on the deck yet
  check("an empty deck with a wave only just arrived is not a win and not the next wave", g.delve!.wave === 1 && g.delve!.waveFresh === 1);
  checkEnd(g);
  check("...however often the game looks", g.delve!.wave === 1 && g.phase === "players");
  endPlayersPhase(g);
  check("the DM gets his turn to bring it over the rail", g.phase === "dm" && g.delve!.wave === 1);
  endDmPhase(g); // he brings nobody
  check("if he brings nobody, the third wave comes when his turn ends", g.delve!.wave === 2 && g.phase === "players", "wave " + g.delve!.wave);
  endPlayersPhase(g);
  endDmPhase(g); // nobody again
  check("...and if he brings nobody of the last wave either, the fight is won", g.phase === "delveEnd" && g.delve!.result === "victory", g.phase);
}
{
  // the last of a wave dies while the DM is moving: what is left of that turn is not the new wave's turn
  const g = begun();
  endPlayersPhase(g);
  killAll(g); // (a spirit pack, an aura, a bomb of their own: it happens in his turn)
  check("a wave that arrives in the middle of the DM's turn is owed his next whole turn", g.phase === "dm" && g.delve!.wave === 1 && g.delve!.waveFresh === 2);
  endDmPhase(g); // he had already moved everything, and ends the turn
  check("...so ending that turn with the deck empty skips nothing", g.delve!.wave === 1 && g.phase === "players" && g.delve!.waveFresh === 1, "wave " + g.delve!.wave);
  endPlayersPhase(g);
  check("he brings it over the rail in the turn after", dmAction(g, { type: "spawn", templ: "harpooner", pos: railTiles(g).find((p) => free(g, p))! } as any).ok);
  endDmPhase(g);
  check("...and then the wave is on the deck like any other", g.delve!.wave === 1 && g.delve!.waveFresh === undefined && enemies(g).length === 1);
}
{
  // the timer: a wave that is still standing does not hold the next one back
  const g = begun();
  const first = enemies(g)[0];
  first.hp = first.maxHp = 99999;
  for (const h of heroes(g)) { h.hp = h.maxHp = 99999; }
  let arrivedFor = 0;
  for (let i = 0; i < 6 && g.delve!.wave === 0; i++) { endPlayersPhase(g); endDmPhase(g); if ((g.delve!.wave as number) === 1) arrivedFor = g.round; }
  check("with the first wave still standing, the second comes by itself for round 5", arrivedFor === 5 && enemies(g).includes(first), "round " + arrivedFor);
  check("the journal counted it down", g.log.some((l) => /The next sail is 1 round off/.test(l)) && g.log.some((l) => /The next sail is 3 rounds off/.test(l)));
  check("...and then the count starts again for the third", waveIn(g) === 4, waveIn(g));
  for (let i = 0; i < 6 && g.delve!.wave === 1; i++) { endPlayersPhase(g); endDmPhase(g); }
  check("the third comes for round 9", g.delve!.wave === 2 && g.round === 9, "round " + g.round);
  check("after the last wave there is no count", waveIn(g) === null);
  for (let i = 0; i < 6; i++) { endPlayersPhase(g); endDmPhase(g); }
  check("no fourth wave ever comes", g.delve!.wave === 2 && g.budget === W[0].budget - 3 + W[1].budget + W[2].budget, g.budget);
  check("the last rounds say this is the last of them", g.log.some((l) => /this is the last of them/.test(l)));
  first.hp = first.maxHp = 10;
  killAll(g);
  check("beating whatever stands once the last wave is in wins the fight", g.phase === "delveEnd" && g.delve!.result === "victory");
}

// ================================================================ 3. over the rail
{
  const g = begun();
  killAll(g); // wave 2
  endPlayersPhase(g);
  const rail = railTiles(g).filter((p) => free(g, p));
  const mid = inner(g).filter((p) => free(g, p));
  check("her deck has a long rail and a middle", rail.length >= 30 && mid.length >= 30, rail.length + " rail, " + mid.length + " inside");
  const no = dmAction(g, { type: "spawn", templ: "pirate", pos: mid[0] } as any);
  check("mid-fight nobody can simply appear in the middle of the deck", !no.ok && /the rail/.test(no.error ?? ""), no.error);
  check("...but they come over the rail in plain sight", dmAction(g, { type: "spawn", templ: "pirate", pos: rail[0] } as any).ok);
  check("...not into the open sand", !dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 26, y: 1 } } as any).ok && tile(g, { x: 26, y: 1 }).t === "dune");
  // the party cannot wall the rail off: four heroes, more than thirty tiles of rail
  const hs = heroes(g);
  const start = g.room!.start;
  check("four heroes cannot stand on every way aboard", railTiles(g).length > hs.length * 5);
  // ...and a hero standing at the rail does not stop one coming over beside them
  const beside = rail.find((p) => free(g, p) && hs.every((h) => Math.max(Math.abs(h.pos.x - p.x), Math.abs(h.pos.y - p.y)) > 1))!;
  hs[0].pos = { ...beside };
  const next = railTiles(g).find((p) => free(g, p) && Math.max(Math.abs(p.x - beside.x), Math.abs(p.y - beside.y)) === 1)!;
  check("a hero at the rail blocks only the tile they stand on", !dmAction(g, { type: "spawn", templ: "pirate", pos: beside } as any).ok && dmAction(g, { type: "spawn", templ: "pirate", pos: next } as any).ok);
  void start;
}
{
  // the deck fight alongside the pirates' ship keeps its hatches: the rail rule is this place's only
  const g = newGame();
  g.rngState = 5;
  startSurface(g, "deck", MAIN, 3);
  dmAction(g, { type: "spawn", templ: "pirate", pos: g.room!.mouths[0] } as any);
  beginCombat(g);
  endPlayersPhase(g);
  const rail = railTiles(g).find((p) => free(g, p) && !g.room!.mouths.some((m) => m.x === p.x && m.y === p.y))!;
  check("in the fight alongside, more still come only at the pirates' hatches", !dmAction(g, { type: "spawn", templ: "pirate", pos: rail } as any).ok);
}

// ================================================================ 4. winning, losing, and what the players are told
{
  const g = begun();
  const v = makeView(g, "player", "knife");
  check("players see which wave it is and when the next comes, by name", v.delve?.wave?.n === 1 && v.delve.wave.of === 3 && v.delve.wave.name === "Scavengers" && v.delve.wave.next === 4, JSON.stringify(v.delve?.wave));
  check("...and nothing about what the DM has to spend", !JSON.stringify(v.delve).includes("budget") && (v as any).budget === undefined);
  const dmv = makeView(g, "dm", null as any);
  check("the DM sees the same count", dmv.delve?.wave?.n === 1 && dmv.delve.wave.next === 4);
  killAll(g); killAll(g);
  check("a wave that has just come cannot be killed off before it lands", g.delve!.wave === 1);
  endPlayersPhase(g);
  dmAction(g, { type: "spawn", templ: "grenadier", pos: railTiles(g).find((p) => free(g, p))! } as any);
  endDmPhase(g);
  killAll(g);
  check("the third wave comes when the second is beaten", g.delve!.wave === 2 && makeView(g, "player", "knife").delve?.wave?.next === null);
  endPlayersPhase(g);
  check("the captain can be bought now", dmAction(g, { type: "spawn", templ: "captain", pos: railTiles(g).find((p) => free(g, p))! } as any).ok);
  endDmPhase(g);
  const gold0 = g.campaign.inventory.gold;
  killAll(g);
  check("beating the third wave wins it, in the place's own words", g.phase === "delveEnd" && g.delve!.result === "victory" && g.log.some((l) => /paddlewheels begin to turn/.test(l)));
  check("it is not counted as a delve into the hive", g.campaign.delvesCompleted === 0 && g.delve!.pending.length === 0);
  void gold0;
}
{
  const g = begun();
  for (const h of heroes(g)) damage(g, null, h, 9999, "force");
  for (const h of heroes(g)) if (!h.down) damage(g, null, h, 9999, "force"); // (Knife Handle gets up once)
  checkEnd(g);
  check("the party falling loses it, in the place's own words", g.phase === "delveEnd" && g.delve!.result === "defeat" && g.log.some((l) => /taken where she lies/.test(l)));
}
{
  // a saved fight comes back on the same wave
  const g = begun();
  killAll(g);
  const back: Game = JSON.parse(JSON.stringify(g));
  check("the wave is part of the saved fight", back.delve!.wave === 1 && back.delve!.waveFresh === 1 && wavesOf(back)!.length === 3 && waveIn(back) === 4);
}

// ================================================================ 5. the other fights are as they were
{
  const g = newGame();
  g.rngState = 5;
  startSurface(g, "deck", MAIN, 3);
  check("the fight alongside has no waves: its budget and trickle are unchanged", g.budget === 18 + SITES.deck.budget && g.income === 2 && g.delve!.wave === undefined && wavesOf(g) === undefined && makeView(g, "dm", null as any).delve?.wave === undefined);
  dmAction(g, { type: "spawn", templ: "pirate", pos: g.room!.mouths[0] } as any);
  beginCombat(g);
  killAll(g);
  check("...and clearing it wins it at once", g.phase === "delveEnd" && g.delve!.result === "victory");
  const h = newGame();
  h.rngState = 5;
  startDelve(h, 3, MAIN);
  check("a hive delve has no waves", wavesOf(h) === undefined && h.delve!.wave === undefined && h.income === 2);
  const e = spawnUnit(h, "maggotling", h.room!.mouths[0] ?? { x: 20, y: 9 })!;
  beginCombat(h);
  damage(h, null, e, 9999, "force");
  checkEnd(h);
  check("...and clearing a hive room clears it", h.phase === "cleared" || h.phase === "delveEnd", h.phase);
  endPlayersPhase; // (kept imported for the bots below)
  check("no pirate is a Vir", S.roster.every((t) => !TEMPLATES[t].tags.includes("vir")));
}

// ================================================================ 6. whole fights, played by bots
{
  const runs = parseInt(process.argv[2] ?? "30", 10);
  /** The DM lands a whole wave at once: the captain first if she can be had, then whatever the budget buys. */
  const land = (g: Game, where: () => Pos[]) => {
    const list = siteRoster("stranded", g.delve!.wave);
    let guard = 0;
    if (list.includes("captain") && g.budget >= TEMPLATES.captain.cost && !enemies(g).some((e) => e.templ === "captain")) {
      const spots = where().filter((p) => free(g, p));
      if (spots.length) dmAction(g, { type: "spawn", templ: "captain", pos: pick(g, spots) } as any);
    }
    while (g.budget >= 3 && guard++ < 80) {
      const spots = where().filter((p) => free(g, p));
      if (!spots.length) break;
      const afford = list.filter((t) => t !== "captain" && TEMPLATES[t].cost <= g.budget);
      if (!afford.length) break;
      dmAction(g, { type: "spawn", templ: pick(g, afford), pos: pick(g, spots) } as any);
    }
  };
  for (const party of [MAIN, ["knife", "fahar", "zaxon", "borc"], ["fahar", "zaxon", "zidrani", "muddle"]]) {
    let won = 0, rounds = 0, stuck = 0, downs = 0, over = 0, hpLeft = 0, overlap = 0;
    for (let n = 0; n < runs; n++) {
      const g = newGame();
      g.rngState = 4100 + n * 17;
      startSurface(g, "stranded", party, 300 + n);
      land(g, () => deckTiles(g).filter((p) => p.x >= 12));
      beginCombat(g);
      let t = 0, lastWave = 0;
      while (g.phase !== "delveEnd" && t++ < 600) {
        if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
        else if (g.phase === "dm") {
          if (g.delve!.wave !== lastWave) { if (enemies(g).length) overlap++; lastWave = g.delve!.wave!; }
          land(g, () => railTiles(g));
          autoActAll(g); endDmPhase(g);
        } else break;
      }
      if (g.phase !== "delveEnd") { stuck++; continue; }
      if (g.delve!.result === "victory") { won++; hpLeft += heroes(g).reduce((a, h) => a + Math.max(0, h.hp) / h.maxHp, 0) / heroes(g).length; }
      rounds += g.round;
      over += g.log.filter((l) => /hauled back on the line/.test(l)).length;
      downs += Object.values(g.ledger.heroStats).reduce((a, s) => a + s.downs, 0);
    }
    console.log(`bots, ${party.join(" ")}: won ${won}/${runs}, ${(rounds / Math.max(1, runs - stuck)).toFixed(1)} rounds, winners end at ${Math.round((100 * hpLeft) / Math.max(1, won))}% health, heroes downed ${(downs / runs).toFixed(1)} a fight, overboard ${(over / runs).toFixed(1)}, waves that overlapped ${(overlap / runs).toFixed(1)}`);
    check(`every bot fight comes to an end (${party.join(" ")})`, stuck === 0, stuck + " stuck");
  }
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
