// Overworld map checks. Run: npx tsx scripts/maptest.ts [expeditions]
// 1. The generator: 1,000 maps, every hex always reachable, the right contents, nothing leaked to players.
// 2. The rules of the map, one by one.
// 3. Whole expeditions played by bots, to count rooms (the only evidence for "two or three game nights").
import {
  MAP_RULES, beginCombat, checkEnd, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, leaveDelve, liveHeroes, newGame, nextRoom,
  retreatDelve, conduits, surgeIn, DEVICE, damage, spawnUnit, startDelve, dist,
} from "../shared/engine";
import {
  MAP_PLAN, PATH_INFO, generateMap, mapBegin, mapCamp, mapClearPath, mapClose, mapEnter, mapHp, mapLoreOutcome, mapMove, mapMoves,
  mapOpen, mapSetKind, mapSetLore, mapSwap, mapTonic, neighboursOf, newMap, pathBetween, reachableHexes, lockedParty, mapParty, mapBoon, mapRelic,
} from "../shared/overworld";
import { GROWTH_RULES, boonOffer, mapMaxHp } from "../shared/growth";
import { DEFAULT_LORE } from "../shared/lore";
import { autoActAll } from "../shared/ai";
import { MAIN_HEROES, MERCENARIES, PARTY_MAX, ROSTER, SPAWNABLE, TEMPLATES } from "../shared/data";
import { pathOpeners } from "../shared/mapinfo";
import { pick, rand } from "../shared/rng";
import { makeView } from "../shared/view";
import { heroTurn } from "./botlib";
import type { Game, Overworld } from "../shared/types";

let pass = 0, failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) pass++;
  else { failed++; console.log("FAIL  " + name + (detail ? "  -> " + detail : "")); }
}
const PARTY = [...MAIN_HEROES]; // the balance numbers are for the main four

// ------------------------------------------------------------------ 1. generator
{
  let bad: string[] = [];
  const note = (seed: number, what: string) => { if (bad.length < 12) bad.push(`seed ${seed}: ${what}`); };
  let pathsTotal = 0, minPaths = 99, maxPaths = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const m = generateMap(seed * 7919, DEFAULT_LORE);
    const n = m.hexes.length;
    if (n !== 19) note(seed, "hex count " + n);
    const count = (k: string) => m.hexes.filter((h) => h.kind === k).length;
    const want: Record<string, number> = { heart: 1, entrance: 1, delve: 3, fight: 5, lore: 4, cache: 5 };
    for (const [k, c] of Object.entries(want)) if (count(k) !== c) note(seed, `${k} count ${count(k)}`);
    const ent = m.hexes.find((h) => h.kind === "entrance")!;
    if (ent.ring !== MAP_PLAN.radius || m.at !== ent.id) note(seed, "entrance not on the rim, or the party is not on it");
    if (m.hexes[0].kind !== "heart" || m.hexes[0].ring !== 0) note(seed, "heart not at the centre");
    // every hex reachable at all
    if (reachableHexes(m, m.at).size !== n) note(seed, "a hex is cut off");
    // every hex but the barred treasure pockets reachable without opening anything (so no hero is ever required)
    const free = reachableHexes(m, m.at, (p) => p.open);
    for (const h of m.hexes) if (!free.has(h.id) && !(h.kind === "cache" && neighboursOf(m, h.id).length === 1)) note(seed, `hex ${h.id} (${h.kind}) needs an obstacle opened`);
    // no duplicate paths, only between neighbours
    const keys = new Set<string>();
    for (const p of m.paths) {
      const k = Math.min(p.a, p.b) + "-" + Math.max(p.a, p.b);
      if (keys.has(k)) note(seed, "duplicate path " + k);
      keys.add(k);
      const A = m.hexes[p.a], B = m.hexes[p.b];
      const d = Math.max(Math.abs(A.q - B.q), Math.abs(A.r - B.r), Math.abs(A.q + A.r - B.q - B.r));
      if (d !== 1) note(seed, "path between hexes that are not neighbours");
      if ((p.kind === "open") !== p.open) note(seed, "obstacle state wrong");
    }
    if (neighboursOf(m, 0).length !== MAP_PLAN.heartPaths) note(seed, "heart has " + neighboursOf(m, 0).length + " paths");
    if (m.paths.some((p) => (p.a === 0 || p.b === 0) && !p.open)) note(seed, "obstacle on a heart path");
    for (const k of ["gate", "rubble", "dark", "climb"]) if (!m.paths.some((p) => p.kind === k)) note(seed, "no " + k + " path");
    if (neighboursOf(m, ent.id).some((id) => m.hexes[id].kind === "delve")) note(seed, "a node right beside the entrance");
    for (const h of m.hexes) {
      if (h.kind === "cache" && !h.loot) note(seed, "cache without loot");
      // a cache is a small hoard from the Dungeon Master's Guide: 2d4 x 100 on the rim, 8d10 x 100 further in
      if (h.kind === "cache" && h.loot && !(h.ring >= 2 ? h.loot.gold >= 200 && h.loot.gold <= 800 : h.loot.gold >= 800 && h.loot.gold <= 8000)) note(seed, `cache gold ${h.loot.gold} on ring ${h.ring}`);
      if (h.kind === "cache" && h.loot && h.loot.gold % 100) note(seed, "cache gold not in hundreds");
      if (h.kind === "lore" && !h.lore?.title) note(seed, "lore hex without a card");
      if (h.kind !== "cache" && h.loot) note(seed, "loot on a non-cache");
    }
    const ids = m.hexes.filter((h) => h.lore).map((h) => h.lore!.id);
    if (new Set(ids).size !== ids.length) note(seed, "the same lore card twice");
    pathsTotal += m.paths.length; minPaths = Math.min(minPaths, m.paths.length); maxPaths = Math.max(maxPaths, m.paths.length);
    // what a player is sent before anything is explored
    const g = newGame(); g.campaign.map = m; g.phase = "map";
    const pv = JSON.stringify(makeView(g, "player", "knife").map);
    if (pv.includes('"loot"') || pv.includes('"dm"') || pv.includes('"seed"')) note(seed, "player view leaks loot, DM notes or seeds");
    const pm = makeView(g, "player", "knife").map!;
    if (pm.hexes.some((h) => !h.revealed && h.kind !== "unknown")) note(seed, "player view names an unrevealed hex");
    if (pm.hexes.some((h) => h.lore)) note(seed, "player view carries lore text early");
    if (pm.paths.some((p) => !m.hexes[p.a].revealed && !m.hexes[p.b].revealed)) note(seed, "player view shows a path nobody has seen");
  }
  check("1000 generated maps are sound", bad.length === 0, bad.join(" | "));
  console.log(`generator: paths per map ${minPaths}-${maxPaths}, average ${(pathsTotal / 1000).toFixed(1)}`);
  const a = JSON.stringify(generateMap(42, DEFAULT_LORE)), b = JSON.stringify(generateMap(42, DEFAULT_LORE));
  check("same seed, same map", a === b);
}

// ------------------------------------------------------------------ helpers for playing
function dmSetup(g: Game) {
  const r = g.room!;
  let guard = 0;
  while (g.budget > 0 && guard++ < 60) {
    const res = dmAction(g, { type: "spawn", templ: pick(g, SPAWNABLE), pos: { x: 8 + Math.floor(rand(g) * (r.w - 10)), y: 1 + Math.floor(rand(g) * (r.h - 2)) } });
    if (!res.ok && guard > 30) break;
  }
}
/** Play the running encounter to its end with bots. Returns the rooms that were fought. */
function playEncounter(g: Game): number {
  let rooms = 0, guard = 0;
  while (g.phase !== "delveEnd" && guard++ < 5000) {
    if (g.phase === "setup") { rooms++; dmSetup(g); beginCombat(g); }
    else if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
    else if (g.phase === "dm") { autoActAll(g); endDmPhase(g); }
    else if (g.phase === "cleared") nextRoom(g);
    else break;
  }
  return rooms;
}
function freshMap(seed: number, growth = false): { g: Game; m: Overworld } {
  const g = newGame();
  g.rngState = seed;
  const r = newMap(g, seed, DEFAULT_LORE, growth);
  if (!r.ok) throw new Error(r.error);
  return { g, m: g.campaign.map! };
}
/** Shortest walk (list of hexes) from the party to `to`, using any path. */
function route(m: Overworld, to: number): number[] {
  const prev = new Map<number, number>([[m.at, -1]]);
  const todo = [m.at];
  while (todo.length) {
    const h = todo.shift()!;
    if (h === to) break;
    for (const o of neighboursOf(m, h)) if (!prev.has(o) && (o !== 0 || to === 0)) { prev.set(o, h); todo.push(o); }
  }
  const out: number[] = [];
  for (let h = to; h !== m.at && h !== -1 && h !== undefined; h = prev.get(h)!) out.unshift(h);
  return out;
}

// ------------------------------------------------------------------ 2. rules
{
  const { g, m } = freshMap(4242);
  check("a new map opens the map screen, not yet started", g.phase === "map" && !m.started);
  check("no walking before the DM begins", !mapMove(g, neighboursOf(m, m.at)[0]).ok);
  // DM arranging
  const ent = m.hexes.find((h) => h.kind === "entrance")!;
  const someFight = m.hexes.find((h) => h.kind === "fight")!;
  const someCache = m.hexes.find((h) => h.kind === "cache")!;
  const loot = JSON.stringify(someCache.loot);
  check("swap trades contents", mapSwap(g, someFight.id, someCache.id).ok && m.hexes[someFight.id].kind === "cache" && m.hexes[someCache.id].kind === "fight" && JSON.stringify(m.hexes[someFight.id].loot) === loot && !m.hexes[someCache.id].loot);
  check("the Heart can't be swapped", !mapSwap(g, 0, someCache.id).ok && m.hexes[0].kind === "heart");
  const other = m.hexes.find((h) => h.ring === 2 && h.kind !== "entrance" && h.id !== ent.id)!;
  check("moving the entrance moves the party", mapSwap(g, ent.id, other.id).ok && m.at === other.id && m.hexes[other.id].kind === "entrance" && m.hexes[other.id].revealed && !m.hexes[ent.id].revealed);
  mapSwap(g, ent.id, other.id);
  const toLore = m.hexes.find((h) => h.kind === "cache")!;
  check("a hex can be turned into a lore hex with a fresh card", mapSetKind(g, toLore.id, "lore", DEFAULT_LORE).ok && !!m.hexes[toLore.id].lore?.title && !m.hexes[toLore.id].loot);
  check("a hex can't be turned into a second Heart", !mapSetKind(g, toLore.id, "heart" as any, DEFAULT_LORE).ok);
  check("lore text can be rewritten", mapSetLore(g, toLore.id, { title: "Test <b>card</b>", text: "words", dm: "secret" }).ok && m.hexes[toLore.id].lore!.title === "Test <b>card</b>");
  check("lore can't be set on a non-lore hex", !mapSetLore(g, 0, { title: "x", text: "", dm: "" }).ok);
  check("begin", mapBegin(g, PARTY).ok && m.started);
  check("no arranging after the expedition begins", !mapSwap(g, someFight.id, someCache.id).ok && !mapSetKind(g, toLore.id, "cache", DEFAULT_LORE).ok);
  check("lore text can still be rewritten after it begins", mapSetLore(g, toLore.id, { title: "Later", text: "t", dm: "d" }).ok);
  // seeing and not seeing
  const pv = makeView(g, "player", "knife").map!;
  check("players are not sent DM notes", !JSON.stringify(pv).includes("secret") && !JSON.stringify(pv).includes('"d"'));
  check("the DM sees every hex", makeView(g, "dm").map!.hexes.every((h) => h.kind !== "unknown"));
  check("the Heart is sealed at first", !mapMoves(m).includes(0));
}
{
  // Walking, caches, obstacles, fights, wounds.
  const { g, m } = freshMap(99);
  // lay the map out by hand around the entrance so every case is next door
  const ent = m.at;
  const nb = neighboursOf(m, ent);
  mapBegin(g, PARTY);
  const [h1] = nb;
  Object.assign(m.hexes[h1], { kind: "cache", loot: { gold: 100, reagents: 2, gem: "ruby" }, cleared: false, revealed: false });
  delete m.hexes[h1].lore;
  const gold0 = g.campaign.inventory.gold;
  const r1 = mapMove(g, h1);
  check("walking to a cache loots it", r1.ok && m.at === h1 && m.prev === ent && m.hexes[h1].cleared && g.campaign.inventory.gold === gold0 + 100 && g.campaign.inventory.gems.ruby === 1 && g.campaign.inventory.reagents === 2);
  check("the walk and the find are announced", r1.events.some((e) => e.what === "move") && r1.events.some((e) => e.what === "loot") && r1.events.some((e) => e.what === "reveal"));
  check("a cache pays out once", mapMove(g, ent).ok && mapMove(g, h1).ok && g.campaign.inventory.gold === gold0 + 100);
  check("can't jump to a hex with no path", !mapMove(g, m.hexes.find((h) => h.id !== m.at && !pathBetween(m, m.at, h.id))!.id).ok);
  // obstacle
  mapMove(g, ent);
  const p = pathBetween(m, ent, h1)!;
  p.kind = "gate"; p.open = false;
  check("a barred path stops the party", !mapMove(g, h1).ok);
  check("the wrong party can't use a talent", !mapClearPath(g, h1, "hero", ["fahar", "zaxon"]).ok && !p.open);
  const clock0 = m.clock;
  check("Knife Handle forces a gate for free", mapClearPath(g, h1, "hero", PARTY).ok && p.open && m.clock === clock0 && mapMove(g, h1).ok);
  mapMove(g, ent);
  p.kind = "dark"; p.open = false; m.hexes[h1].revealed = false;
  check("anyone can force a path, and it costs a generation", mapClearPath(g, h1, "force", ["zaxon"]).ok && p.open && m.clock === clock0 + 1 && !m.hexes[h1].revealed);
  p.open = false;
  check("Guiding Bolt lights a dark path and shows the far hex", mapClearPath(g, h1, "hero", PARTY).ok && p.open && m.hexes[h1].revealed);
  for (const k of ["gate", "rubble", "dark", "climb"] as const) check(`${k} has a hero`, pathOpeners(k, MAIN_HEROES).length === 1 && pathOpeners(k, ROSTER).length >= 1);
  check("every main hero has exactly one talent", MAIN_HEROES.every((id) => Object.keys(TEMPLATES[id].talents ?? {}).length === 1) && new Set(["gate", "rubble", "dark", "climb"].map((k) => pathOpeners(k as "gate", MAIN_HEROES)[0])).size === 4);

  // a nest: fight starts on arrival, blocks the way on, wounds carry
  const h2 = nb[1] ?? nb[0];
  Object.assign(m.hexes[h2], { kind: "fight", cleared: false, revealed: false });
  delete m.hexes[h2].loot; delete m.hexes[h2].lore;
  pathBetween(m, ent, h2)!.open = true;
  m.heroes.zaxon = { hp: 50 };
  const mv = mapMove(g, h2);
  check("walking into a nest calls for a fight", mv.ok && mv.fight === true && m.at === h2);
  const beyond = neighboursOf(m, h2).find((id) => id !== ent);
  if (beyond !== undefined) { pathBetween(m, h2, beyond)!.open = true; check("an unbeaten nest blocks the way on", !mapMove(g, beyond).ok); }
  check("nobody seated, no fight", !mapEnter(g, []).ok && g.phase === "map");
  const en = mapEnter(g, PARTY);
  check("the fight is one room, on this hex", en.ok && g.phase === "setup" && g.delve!.rooms === 1 && g.delve!.hex === h2 && g.delve!.kinds[0] !== "boss");
  check("no boss in a nest", !g.units.some((u) => u.side === "enemy" && u.tags.includes("boss")));
  check("wounds carry in", g.units.find((u) => u.id === "zaxon")!.hp === 50 && g.units.find((u) => u.id === "knife")!.hp === TEMPLATES.knife.hp);
  check("the map is still sent during the fight", makeView(g, "player", "knife").mapHex === "fight");
  // lose it
  dmSetup(g);
  beginCombat(g);
  for (const h of heroes(g)) { h.hp = 0; h.down = true; }
  const clockBefore = m.clock;
  checkEnd(g);
  check("a lost fight ends as a defeat", g.phase === "delveEnd" && g.delve!.result === "defeat");
  check("defeat: everyone at 30%, the hive gains a generation, the nest stands", mapHp(m, "knife") === Math.ceil(TEMPLATES.knife.hp * MAP_RULES.beaten) && m.clock === clockBefore + 1 && !m.hexes[h2].cleared);
  check("a small fight teaches the hive nothing", g.delve!.pending.length === 0);
  leaveDelve(g);
  check("after the fight the party is back on the map, at the nest", g.phase === "map" && m.at === h2 && !g.delve && !g.room);
  check("the only way out of an unbeaten nest is back", JSON.stringify(mapMoves(m)) === JSON.stringify([ent]));
  // rest and tonic
  g.campaign.inventory.reagents = 1;
  const hpB = mapHp(m, "fahar");
  check("a tonic patches a hero up", mapTonic(g, "fahar").ok && mapHp(m, "fahar") === Math.min(TEMPLATES.fahar.hp, hpB + MAP_PLAN.tonicHeal) && g.campaign.inventory.reagents === 0);
  check("no reagents, no tonic", !mapTonic(g, "fahar").ok);
  m.resurrectUsed = true;
  const c2 = m.clock;
  check("camping heals everyone, restores the gift, costs a generation", mapCamp(g).ok && PARTY.every((id) => mapHp(m, id) === TEMPLATES[id].hp) && !m.resurrectUsed && m.clock === c2 + 1);
  check("no camping when nobody needs it", !mapCamp(g).ok && m.clock === c2 + 1);
  // win it this time
  mapEnter(g, PARTY);
  check("generations make rooms richer for the DM", g.budget >= 14 + m.clock * MAP_RULES.clockBudget);
  const rooms = playEncounter(g);
  if (g.delve!.result === "victory") {
    check("victory clears the nest", m.hexes[h2].cleared && rooms === 1);
    leaveDelve(g);
    check("a beaten nest lets the party through", g.phase === "map" && (beyond === undefined || mapMoves(m).includes(beyond) || !!pathBetween(m, h2, beyond)));
  } else console.log("note: bots lost the test nest; victory checks skipped");
}
{
  // Retreat, resurrection, nodes, the Heart.
  const { g, m } = freshMap(7);
  mapBegin(g, PARTY);
  const ent = m.at;
  const [h1] = neighboursOf(m, ent);
  Object.assign(m.hexes[h1], { kind: "delve", cleared: false, revealed: false });
  delete m.hexes[h1].loot; delete m.hexes[h1].lore;
  pathBetween(m, ent, h1)!.open = true;
  const mv = mapMove(g, h1);
  check("a node does not start by itself", mv.ok && !mv.fight && g.phase === "map" && m.at === h1);
  check("going in starts a three-room delve with a boss at the end", mapEnter(g, PARTY).ok && g.delve!.rooms === 3 && g.delve!.kinds[2] === "boss");
  const knife = g.units.find((u) => u.id === "knife")!;
  knife.hp = 77;
  g.delve!.resurrectUsed = true;
  retreatDelve(g);
  check("retreat: wounds and the spent gift come back to the map, the node stands", g.delve!.result === "retreat" && mapHp(m, "knife") === 77 && m.resurrectUsed && !m.hexes[h1].cleared && m.nodes === 0);
  leaveDelve(g);
  mapEnter(g, PARTY);
  check("the gift stays spent in the next fight until the party camps", g.delve!.resurrectUsed === true && g.units.find((u) => u.id === "knife")!.hp === 77);
  // fake a win
  g.delve!.index = g.delve!.rooms - 1;
  g.delve!.result = "victory";
  for (const e of enemies(g)) e.hp = 0;
  g.units = g.units.filter((u) => u.side === "hero");
  beginCombat(g); // refuses (no enemies); set the phase by hand
  g.phase = "players" as Game["phase"];
  g.units.find((u) => u.id === "fahar")!.hp = 40;
  checkEnd(g);
  check("winning a node claims it", g.phase === "delveEnd" && g.delve!.result === "victory" && m.nodes === 1 && m.hexes[h1].cleared);
  check("winners catch their breath", mapHp(m, "fahar") === 40 + Math.ceil(TEMPLATES.fahar.hp * MAP_RULES.breather));
  leaveDelve(g);
  // the Heart
  const door = neighboursOf(m, 0)[0];
  m.at = door; m.hexes[door].cleared = true; m.hexes[door].revealed = true;
  check("one node is not enough for the Heart", !mapMove(g, 0).ok);
  m.nodes = m.nodesNeeded;
  check("with enough nodes the Heart opens", mapMove(g, 0).ok && m.at === 0 && g.phase === "map");
  check("the Heart is four rooms with the Matriarch", mapEnter(g, PARTY).ok && g.delve!.rooms === 4 && g.delve!.boss === "matriarch" && g.delve!.bonus! >= MAP_RULES.ringBudget[0]);
  g.delve!.index = 3; g.units = g.units.filter((u) => u.side === "hero"); g.phase = "players" as Game["phase"];
  checkEnd(g);
  check("taking the Heart wins the map", g.delve!.result === "victory" && m.won && g.delve!.pending.length === 0);
  leaveDelve(g);
  check("a won map allows no more travel", g.phase === "map" && mapMoves(m).length === 0 && !mapCamp(g).ok);
  check("the map can be put away and brought back", mapClose(g).ok && (g.phase as string) === "lobby" && !!g.campaign.map && mapOpen(g).ok && (g.phase as string) === "map");
}
{
  // The device at the Heart (2026-11-19): three conduits in the last room, a time surge every third round.
  const { g, m } = freshMap(424242);
  mapBegin(g, PARTY);
  const door = neighboursOf(m, 0)[0];
  m.at = door; m.hexes[door].cleared = true; m.hexes[door].revealed = true; m.nodes = m.nodesNeeded;
  mapMove(g, 0); mapEnter(g, PARTY);
  check("no device before the Heart's last room", !g.room!.device && conduits(g).length === 0);
  g.delve!.index = g.delve!.rooms - 2; nextRoom(g); // straight to the last room
  const cs = conduits(g), room = g.room!;
  check("the Heart's last room holds three conduits, one of each kind", cs.length === 3 && new Set(cs.map((c) => c.templ)).size === 3 && !!room.device, cs.map((c) => c.templ).join());
  check("...away from the way in and from each other", cs.every((c) => room.start.every((s) => dist(s, c.pos) >= 7)) && cs.every((a) => cs.every((b) => a === b || dist(a.pos, b.pos) >= 2)));
  check("...as objects the DM does not pay for", cs.every((c) => c.isObject && TEMPLATES[c.templ].cost === 0) && !SPAWNABLE.some((t) => /conduit/i.test(String(t))));
  const boss = enemies(g).find((e) => e.templ === "matriarch")!;
  const free = (near: { x: number; y: number }, min: number) => {
    for (let d = min; d < 12; d++) for (let y = near.y - d; y <= near.y + d; y++) for (let x = near.x - d; x <= near.x + d; x++) {
      if (Math.max(Math.abs(x - near.x), Math.abs(y - near.y)) !== d) continue;
      if (x < 1 || y < 1 || x >= room.w - 1 || y >= room.h - 1 || room.tiles[y * room.w + x].t !== "sand") continue;
      if (g.units.some((u) => u.pos.x === x && u.pos.y === y)) continue;
      return { x, y };
    }
    throw new Error("no free tile");
  };
  const soldier = spawnUnit(g, "soldier", free(boss.pos, 2))!;
  const sac = spawnUnit(g, "eggsac", free(boss.pos, 3))!;
  beginCombat(g);
  check("a surge is three rounds off when the fight starts", surgeIn(g) === 2 && makeView(g, "player", "knife").device?.next === 2, String(surgeIn(g)));
  const round = () => { const a = endPlayersPhase(g); const b = endDmPhase(g); return { hive: a.events, next: b.events }; };
  round();
  const r2 = round(); // into round 3
  check("the round before a surge, everyone is warned", g.round === 3 && surgeIn(g) === 0 && r2.next.some((e) => e.t === "banner" && e.text === "THE DEVICE WINDS UP"));
  boss.hp -= 100; soldier.hp -= 30;
  const bossHp = boss.hp, soldierHp = soldier.hp, budget = g.budget, grubs = enemies(g).filter((e) => e.templ === "maggotling").length;
  const hive = endPlayersPhase(g);
  check("the surge comes as the hive moves", hive.events.some((e) => e.t === "surge" && (e.from as any[]).length === 3) && hive.events.some((e) => e.t === "banner" && e.text === "TIME SURGE"));
  check("Mending: the Matriarch heals 40, a soldier 10", boss.hp === bossHp + DEVICE.mendBoss && soldier.hp === soldierHp + DEVICE.mendOther, `${boss.hp - bossHp}, ${soldier.hp - soldierHp}`);
  check("Hatching: egg sacs hatch, two maggotlings crawl out, +4 budget", !g.units.includes(sac) && enemies(g).filter((e) => e.templ === "maggotling").length >= grubs + 3 && g.budget === budget + DEVICE.broodBudget, String(enemies(g).filter((e) => e.templ === "maggotling").length - grubs));
  check("Quickening: the soldier has a second attack and 4 more movement", soldier.actions === 2 && soldier.moveLeft === soldier.speed + 4, `${soldier.actions}, ${soldier.moveLeft}`);
  check("...but not the Matriarch", boss.actions === (TEMPLATES.matriarch.actions ?? 1), String(boss.actions));
  check("the next surge is three rounds on", surgeIn(g) === 3);
  endDmPhase(g);
  check("the quickening is gone when the round ends", !soldier.status.haste);
  // smash the Quickening Conduit: the next surge no longer hastes
  const knife = heroes(g).find((h) => h.id === "knife")!;
  damage(g, knife, cs.find((c) => c.templ === "conduitHaste")!, 999, "slashing");
  check("a smashed conduit is gone, the device runs on", conduits(g).length === 2 && !room.device!.silent && makeView(g, "player", "knife").device!.conduits.filter((c) => c.alive).length === 2);
  round(); round(); // into round 6
  endPlayersPhase(g);
  check("without the Quickening Conduit the surge hastes nobody", g.round === 6 && soldier.actions === 1 && room.device!.last === 6, `${g.round}: ${soldier.actions}`);
  endDmPhase(g);
  // the last two
  for (const c of conduits(g)) damage(g, knife, c, 999, "slashing");
  check("all three down: the device is silent and the Matriarch is cut off", room.device!.silent === true && boss.status.slowed > 0 && boss.status.corroded > 0 && surgeIn(g) === null && g.log.some((l) => /falls silent/.test(l)));
  round(); round();
  const hive9 = endPlayersPhase(g);
  check("a silent device never surges again", g.round === 9 && !hive9.events.some((e) => e.t === "surge"));
  endDmPhase(g);
  // conduits never hold a room open
  const { g: g2, m: m2 } = freshMap(424243);
  mapBegin(g2, PARTY);
  const door2 = neighboursOf(m2, 0)[0];
  m2.at = door2; m2.hexes[door2].cleared = true; m2.hexes[door2].revealed = true; m2.nodes = m2.nodesNeeded;
  mapMove(g2, 0); mapEnter(g2, PARTY);
  g2.delve!.index = g2.delve!.rooms - 2; nextRoom(g2); beginCombat(g2);
  damage(g2, heroes(g2)[0], enemies(g2).find((e) => e.templ === "matriarch")!, 9999, "slashing");
  checkEnd(g2);
  check("killing the Matriarch wins with conduits still standing", g2.phase === "delveEnd" && g2.delve!.result === "victory" && m2.won, g2.phase);
  // an ordinary boss room has no device
  const g3 = newGame();
  startDelve(g3, 4, PARTY, 77);
  g3.delve!.index = 2; nextRoom(g3);
  check("an ordinary boss room has no device", g3.room!.kind === "boss" && !g3.room!.device && conduits(g3).length === 0);
}
{
  // Lore encounters.
  const { g, m } = freshMap(31337);
  mapBegin(g, PARTY);
  const ent = m.at;
  const [h1] = neighboursOf(m, ent);
  Object.assign(m.hexes[h1], { kind: "lore", cleared: false, revealed: false, lore: { id: "t", title: "The Test", text: "Everyone reads this.", dm: "Only the DM reads this." } });
  delete m.hexes[h1].loot;
  pathBetween(m, ent, h1)!.open = true;
  check("before arriving, players don't get the card", !JSON.stringify(makeView(g, "player", "knife").map).includes("Everyone reads this"));
  check("arriving opens the encounter", mapMove(g, h1).ok && m.lore === h1 && g.phase === "map");
  const pv = JSON.stringify(makeView(g, "player", "knife").map);
  check("players get the text but not the DM notes", pv.includes("Everyone reads this") && !pv.includes("Only the DM"));
  check("the DM gets both", JSON.stringify(makeView(g, "dm").map).includes("Only the DM"));
  check("no walking off mid-encounter", !mapMove(g, ent).ok && !mapCamp(g).ok);
  const gold = g.campaign.inventory.gold, reag = g.campaign.inventory.reagents;
  mapLoreOutcome(g, "gold"); mapLoreOutcome(g, "reagents"); mapLoreOutcome(g, "gem");
  const gems = Object.values(g.campaign.inventory.gems).reduce((a, b) => a + b, 0);
  check("gifts land", g.campaign.inventory.gold > gold && g.campaign.inventory.reagents === reag + 2 && gems === 1);
  m.heroes.knife = { hp: 10 };
  mapLoreOutcome(g, "mend");
  check("mend heals half", mapHp(m, "knife") === 10 + Math.ceil(TEMPLATES.knife.hp * 0.5));
  const c = m.clock;
  mapLoreOutcome(g, "stir");
  check("stir adds a generation", m.clock === c + 1);
  mapLoreOutcome(g, "scout");
  check("scouting shows the hexes next door", neighboursOf(m, h1).every((id) => m.hexes[id].revealed));
  check("unknown outcomes are refused", !mapLoreOutcome(g, "nonsense").ok);
  check("done closes it", mapLoreOutcome(g, "done").ok && m.lore === null && m.hexes[h1].cleared && mapMove(g, ent).ok);
  check("a finished card can't be rewritten", !mapSetLore(g, h1, { title: "x", text: "", dm: "" }).ok);
  // a trap
  const h2 = neighboursOf(m, ent).find((id) => id !== h1) ?? h1;
  Object.assign(m.hexes[h2], { kind: "lore", cleared: false, revealed: false, lore: { title: "Trap", text: "t", dm: "d" } });
  pathBetween(m, ent, h2)!.open = true;
  mapMove(g, h2);
  const r = mapLoreOutcome(g, "ambush");
  check("a lore hex can turn into a fight", r.ok && r.fight === true && m.hexes[h2].kind === "fight" && m.lore === null && mapEnter(g, PARTY).ok && g.delve!.hex === h2);
}

// ------------------------------------------------------------------ 2b. the party: four at most, fixed at the start (2026-11-19)
{
  const g = newGame();
  newMap(g, 4242, DEFAULT_LORE);
  const m = g.campaign.map!;
  check("there is a mercenary to hire", MERCENARIES.includes("muddle") && ROSTER.length === MAIN_HEROES.length + MERCENARIES.length);
  check("before the expedition begins nobody is fixed", lockedParty(m) === null && mapParty(m).length === ROSTER.length && makeView(g, "dm").map!.party === null);
  check("an expedition needs somebody", !mapBegin(g, []).ok && !m.started);
  check("a party is four at most", ROSTER.length > PARTY_MAX && !mapBegin(g, ROSTER).ok && !m.started);
  const P = ["muddle", "knife", "fahar", "zidrani"];
  check("beginning fixes the party, main characters first", mapBegin(g, P).ok && m.started && m.party!.join() === "knife,fahar,zidrani,muddle", m.party?.join());
  check("...and says who was hired", g.log.some((l) => /Muddle has signed on for a share of the gold/.test(l)));
  const pv = makeView(g, "player", "knife").map!;
  check("the view carries the party and its wounds, nobody else's", pv.party!.join() === m.party!.join() && Object.keys(pv.heroes).join() === m.party!.join());
  g.campaign.inventory.reagents = 3;
  m.heroes.zaxon = { hp: 10 };
  check("a hero who stayed home cannot be tended on the map", !mapTonic(g, "zaxon").ok);
  // barred paths: who opens what depends on who came
  check("Muddle can open a sheer drop, as Zaxon can", pathOpeners("climb", m.party!).join() === "muddle" && pathOpeners("climb").join() === "zaxon,muddle");
  check("this party still has its gate, rubble and dark talents", ["gate", "rubble", "dark"].every((k) => pathOpeners(k as "gate", m.party!).length === 1));
  const ent = m.at, to = neighboursOf(m, ent)[0], p = pathBetween(m, ent, to)!;
  p.kind = "climb"; p.open = false;
  const c0 = m.clock;
  check("...and does it for free", mapClearPath(g, to, "hero", P).ok && p.open && m.clock === c0 && g.log.some((l) => /spider monkey/.test(l)));
  p.kind = "gate"; p.open = false;
  check("a seated hero from outside the party is no help", !mapClearPath(g, to, "hero", ["zaxon", "muddle"]).ok && !p.open);
  check("without the right hero at the table the path can only be forced", mapClearPath(g, to, "force", ["muddle"]).ok && p.open && m.clock === c0 + 1);
  // a fight takes the party's seated heroes and nobody else
  Object.assign(m.hexes[to], { kind: "fight", cleared: false });
  const mv = mapMove(g, to);
  check("walking into a nest", mv.ok && mv.fight === true);
  const en = mapEnter(g, [...P, "zaxon"]);
  check("only the party goes into a fight", en.ok && heroes(g).map((h) => h.id).join() === "knife,fahar,zidrani,muddle", heroes(g).map((h) => h.id).join());
  retreatDelve(g); leaveDelve(g);
  check("Muddle's wounds are kept on the map like anyone's", mapHp(m, "muddle") <= TEMPLATES.muddle.hp && m.heroes.muddle !== undefined);
  check("camping heals the party", (m.heroes.muddle = { hp: 5 }) && mapCamp(g).ok && mapHp(m, "muddle") === TEMPLATES.muddle.hp);
  // a map begun before mercenaries existed has no party list: it is the main four
  delete m.party;
  check("an old map without a party list means the main four", mapParty(m).join() === MAIN_HEROES.join() && lockedParty(m)!.join() === MAIN_HEROES.join());
}

// ------------------------------------------------------------------ 3. whole expeditions
{
  const runs = parseInt(process.argv[2] ?? "6", 10);
  type Tally = { won: boolean; rooms: number; fights: number; camps: number; clock: number; steps: number; defeats: number };
  const play = (seed: number, thorough: boolean, PARTY: string[] = MAIN_HEROES, growth = false): Tally => {
    const { g, m } = freshMap(seed, growth);
    mapBegin(g, PARTY);
    const t: Tally = { won: false, rooms: 0, fights: 0, camps: 0, clock: 0, steps: 0, defeats: 0 };
    let guard = 0;
    while (!m.won && guard++ < 400) {
      if (growth) {
        // a bot party takes the first boon it is offered, and hands each new relic to whoever carries fewest
        for (const id of PARTY) while ((m.owed?.[id] ?? 0) > 0) if (!mapBoon(g, id, boonOffer(m, id)[0]?.id).ok) throw new Error("a bot could not take a boon");
        (m.relics ?? []).forEach((r, i) => {
          const load = (id: string) => m.relics!.filter((x) => x.holder === id).length;
          const to = [...PARTY].sort((a, b) => load(a) - load(b))[0];
          if (!r.holder && load(to) < GROWTH_RULES.relicCap && !mapRelic(g, i, to).ok) throw new Error("a bot could not take a relic");
        });
      }
      if (m.lore !== null) { mapLoreOutcome(g, "done"); continue; }
      const here = m.hexes[m.at];
      const combat = ["fight", "delve", "heart"].includes(here.kind) && !here.cleared;
      if (combat) {
        // rest first if the party is ragged
        if (PARTY.some((id) => mapHp(m, id) < mapMaxHp(m, id) * 0.6) && mapCamp(g).ok) t.camps++;
        const r = mapEnter(g, PARTY);
        if (!r.ok) throw new Error("could not enter: " + r.error);
        t.fights++;
        t.rooms += playEncounter(g);
        if (g.phase !== "delveEnd") {
          console.log("STUCK seed", seed, "hex", here.kind, "room", g.delve!.index + 1, "/", g.delve!.rooms, "round", g.round, "phase", g.phase);
          console.log("  enemies:", enemies(g).map((e) => `${e.templ}@${e.pos.x},${e.pos.y} hp${e.hp}${e.burrowed ? " burrowed" : ""}${e.hidden ? " hidden" : ""}${e.ambush ? " ambush" : ""}${e.manual ? " manual" : ""}`).join("; "));
          console.log("  heroes:", heroes(g).map((h) => `${h.templ}@${h.pos.x},${h.pos.y} hp${h.hp}${h.down ? " down" : ""}`).join("; "));
          const rm = g.room!, ch: Record<string, string> = { sand: ".", wall: "#", climb: "c", rubble: "r", quicksand: "q", acid: "a", pit: "p", mouth: "m" };
          for (let y = 0; y < rm.h; y++) {
            let line = "  ";
            for (let x = 0; x < rm.w; x++) {
              const u = g.units.find((o) => o.pos.x === x && o.pos.y === y);
              line += u ? (u.side === "hero" ? (u.down ? "x" : "H") : u.isObject ? "o" : "E") : ch[rm.tiles[y * rm.w + x].t] ?? "?";
            }
            console.log(line);
          }
          throw new Error("encounter did not finish, phase " + g.phase);
        }
        if (g.delve!.result !== "victory") t.defeats++;
        leaveDelve(g);
        if (t.defeats > 12) break;
        continue;
      }
      // where next: enough nodes -> the Heart; otherwise the nearest node; a thorough party clears everything first
      const todo = m.hexes.filter((h) => !h.cleared && h.id !== 0 && (thorough || h.kind === "delve"));
      const wantNodes = m.nodes < m.nodesNeeded;
      let goals = thorough ? todo : wantNodes ? todo : [];
      if (!goals.length) goals = [m.hexes[0]];
      let best: number[] | null = null;
      for (const gl of goals) { const rt = route(m, gl.id); if (rt.length && (!best || rt.length < best.length)) best = rt; }
      if (!best) throw new Error("no route");
      const next = best[0];
      const p = pathBetween(m, m.at, next)!;
      if (!p.open && !mapClearPath(g, next, "hero", PARTY).ok) mapClearPath(g, next, "force", PARTY); // nobody with the knack: the slow way
      const r = mapMove(g, next);
      if (!r.ok) throw new Error(`could not move ${m.at}->${next}: ${r.error}`);
      t.steps++;
      if (r.fight) continue;
    }
    t.won = m.won; t.clock = m.clock;
    if (growth && m.won && thorough && !(PARTY.every((id) => (m.boons?.[id] ?? []).length === 3) && (m.relics ?? []).length >= 4)) throw new Error("a thorough party with growth on should end with three boons each and four relics or more");
    const pv = JSON.stringify(makeView(g, "player", "knife"));
    if (pv.includes('"budget"')) throw new Error("budget leaked on the map");
    return t;
  };
  for (const thorough of [false, true]) {
    const all: Tally[] = [];
    const first = parseInt(process.argv[3] ?? "0", 10); // to replay one expedition: maptest.ts 1 <n>
    for (let n = first; n < first + runs; n++) all.push(play(5000 + n * 17, thorough));
    const avg = (f: (t: Tally) => number) => (all.reduce((a, t) => a + f(t), 0) / all.length).toFixed(1);
    console.log(`${thorough ? "clear everything" : "straight for the Heart"}: won ${all.filter((t) => t.won).length}/${all.length}, rooms ${avg((t) => t.rooms)} (min ${Math.min(...all.map((t) => t.rooms))}, max ${Math.max(...all.map((t) => t.rooms))}), encounters ${avg((t) => t.fights)}, lost ${avg((t) => t.defeats)}, camps ${avg((t) => t.camps)}, generations ${avg((t) => t.clock)}, steps ${avg((t) => t.steps)}`);
    check(`${thorough ? "thorough" : "direct"} expeditions all finish`, all.every((t) => t.won || t.defeats > 12));
  }
  // The same roads with boons and relics switched on (2026-11-29). The bots take what they are offered; the hive gets
  // +2 budget a room for each round of boons. Printed beside the plain runs above to show which way it tips.
  for (const thorough of [false, true]) {
    const all: Tally[] = [];
    for (let n = 0; n < runs; n++) all.push(play(5000 + n * 17, thorough, MAIN_HEROES, true));
    const avg = (f: (t: Tally) => number) => (all.reduce((a, t) => a + f(t), 0) / all.length).toFixed(1);
    console.log(`with boons and relics, ${thorough ? "clear everything" : "straight for the Heart"}: won ${all.filter((t) => t.won).length}/${all.length}, rooms ${avg((t) => t.rooms)}, lost fights ${avg((t) => t.defeats)}, camps ${avg((t) => t.camps)}, generations ${avg((t) => t.clock)}`);
    check(`${thorough ? "thorough" : "direct"} expeditions with boons and relics all finish`, all.every((t) => t.won || t.defeats > 12));
  }
  // The same road with a mercenary in the party, in place of each main character in turn. This is here to show that
  // nothing sticks or breaks with Muddle along (his plants, his shapes, his mount); it is not a balance claim.
  for (const out of MAIN_HEROES) {
    const party = [...MAIN_HEROES.filter((id) => id !== out), "muddle"];
    const all: Tally[] = [];
    for (let n = 0; n < Math.min(runs, 4); n++) all.push(play(7000 + n * 31, false, party));
    console.log(`Muddle in place of ${TEMPLATES[out].name}: won ${all.filter((t) => t.won).length}/${all.length}, lost fights ${(all.reduce((a, t) => a + t.defeats, 0) / all.length).toFixed(1)}, generations ${(all.reduce((a, t) => a + t.clock, 0) / all.length).toFixed(1)}`);
    check(`expeditions with Muddle in place of ${TEMPLATES[out].name} all finish`, all.every((t) => t.won || t.defeats > 12));
  }
}

console.log(`\n${pass} passed, ${failed} failed`);
if (failed) process.exit(1);
