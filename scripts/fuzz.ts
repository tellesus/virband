// A fuzzer for the campaign on the chart (written 2026-11-30 for a bug hunt). It plays random campaigns through the
// same rule functions the server calls: legal moves, illegal moves, rubbish arguments, goods bought and used in
// fights, fights won and lost, and after every step checks that nothing threw, no number went bad, both views
// build, the save survives a round trip through JSON, and (on the chart or the hive map) something can still be done.
// Run:  npx tsx scripts/fuzz.ts [campaigns] [steps each] [first seed]
import {
  applyAction, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, leaveDelve, liveHeroes, newGame, nextRoom,
  retreatDelve, spawnUnit, retireOldSpirits,
} from "../shared/engine";
import { ABILITIES, MAIN_HEROES, ROSTER, SPAWNABLE, kitOf, siteRoster } from "../shared/data";
import {
  HOME, PORT, chartBegin, chartChurch, chartDragon, chartFight, chartLand, chartOutrun, chartRename, chartRest, chartSail, chartSetCard, chartShow, chartSight, chartSwap,
  chartToHive, hiveToChart, newChart, tripBetween,
} from "../shared/chart";
import { mapBoon, mapCamp, mapClearPath, mapEnter, mapLoreOutcome, mapMove, mapRelic, mapTonic, neighboursOf, mapHp } from "../shared/overworld";
import { GOODS, SHOP_RULES, chartBuy, chartGamble, chartJelly, shareJelly, waitWithdrawal } from "../shared/shop";
import { boonOffer, mapMaxHp } from "../shared/growth";
import { DEFAULT_LORE } from "../shared/lore";
import { autoActAll } from "../shared/ai";
import { makeView } from "../shared/view";
import { heroTurn } from "./botlib";
import { readFileSync } from "node:fs";
import type { Game } from "../shared/types";

const CAMPAIGNS = parseInt(process.argv[2] ?? "60", 10), STEPS = parseInt(process.argv[3] ?? "120", 10), FIRST = parseInt(process.argv[4] ?? "1", 10);

// the fuzzer's own dice, so a seed replays (the game keeps its own)
let fz = 1;
const rnd = () => { fz = (fz * 1664525 + 1013904223) >>> 0; return fz / 4294967296; };
const ri = (n: number) => Math.floor(rnd() * n);
const one = <T,>(a: T[]): T => a[ri(a.length)];
const I = (x: any): number => x | 0; // as the server passes a number on
const S = (x: any): string => String(x); // ...and a name
const RUBBISH: any[] = [-1, 0, 0.5, 1.5, 99, 1e9, NaN, Infinity, -Infinity, "", "2", "x", null, undefined, {}, [], true, "__proto__", "constructor"];

const found = new Map<string, { n: number; first: string }>();
const LOUD = process.env.FUZZ_LOUD === "2";
const say = (x: string) => { if (LOUD) console.error(x); };
let trail: string[] = [];
const okd: Record<string, number> = {}, tried: Record<string, number> = {};
let fights = 0, wonN = 0;
const why: Record<string, number> = {};
let stale = 0, habits = 0;
const goodsUsed: Record<string, number> = {};
function finding(kind: string, detail: string, seed: number) {
  const k = kind + ": " + detail;
  const f = found.get(k);
  if (f) f.n++; else found.set(k, { n: 1, first: `seed ${seed}, after: ${trail.slice(-6).join(" > ")}` });
}

/** Every number in the save must be a real one, and nothing in it may be lost by saving. */
function badValues(o: any, path: string, out: string[], depth = 0) {
  if (depth > 40 || out.length > 5) return;
  if (typeof o === "number") { if (!Number.isFinite(o)) out.push(path + " = " + o); return; }
  if (o instanceof Map || o instanceof Set) { out.push(path + " is a " + o.constructor.name); return; }
  if (typeof o === "function") { out.push(path + " is a function"); return; }
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) { o.forEach((v, i) => { if (v === undefined) out.push(path + "[" + i + "] is undefined in an array"); else badValues(v, path + "[" + i + "]", out, depth + 1); }); return; }
  for (const k of Object.keys(o)) badValues(o[k], path + "." + k, out, depth + 1);
}

function invariants(g: Game, seed: number, what: string) {
  const inv = g.campaign.inventory;
  const whole = (n: any) => n === undefined || (Number.isInteger(n) && n >= 0);
  for (const k of ["gold", "reagents", "flasks", "jelly"] as const) if (!whole((inv as any)[k])) finding("purse", `${k} = ${(inv as any)[k]} after ${what}`, seed);
  for (const k of Object.keys(inv.gems)) if (!whole((inv.gems as any)[k])) finding("purse", `gem ${k} = ${(inv.gems as any)[k]} after ${what}`, seed);
  const bad: string[] = [];
  badValues(g, "game", bad);
  for (const b of bad) finding("save", b.replace(/\[\d+\]/g, "[n]") + " after " + what.split(" ")[0], seed);
  const ch = g.campaign.chart, m = g.campaign.map;
  if (ch) {
    if (!Number.isInteger(ch.day) || ch.day < 0) finding("chart", "day = " + ch.day, seed);
    if (!ch.places[ch.at]) finding("chart", "the ship is at no place: " + ch.at + " after " + what, seed);
    if (ch.shop && !whole(ch.shop.flasksSold)) finding("chart", "flasksSold = " + ch.shop.flasksSold, seed);
    if (g.phase === "chart" && (ch.pending?.length ?? 0) && !ch.event) finding("chart", "cards queued with none on the table after " + what, seed);
    if (g.phase === "chart" && ch.voyage && !ch.event) finding("chart", "a voyage is still marked with nothing to answer after " + what, seed);
    if (ch.voyage?.days !== undefined && (ch.at !== ch.voyage.from || !((ch.voyage.gone ?? 0) >= 1 && (ch.voyage.gone ?? 0) <= ch.voyage.days))) finding("chart", `a voyage under way is out of step: at ${ch.at}, ${JSON.stringify(ch.voyage)} after ${what}`, seed);
    if (ch.places[HOME].name !== "Sanspire" || ch.places[PORT].name !== "Midhaven") finding("chart", "a city was renamed by " + what, seed);
    if (ch.places.filter((p) => p.holds === "dungeon" && p.dungeon !== "lair").length !== 3 || ch.places.filter((p) => p.dungeon === "lair").length > 1 || ch.places.filter((p) => p.holds === "outcrop").length + ch.places.filter((p) => p.holds === "sand").length !== 3) finding("chart", "the marks no longer hold three dungeons and three small things after " + what, seed);
  }
  if (m) {
    if (!Number.isInteger(m.clock) || m.clock < 0) finding("hive", "clock = " + m.clock, seed);
    if (!m.hexes[m.at]) finding("hive", "the party is on no hex: " + m.at + " after " + what, seed);
    for (const id of m.party ?? []) {
      const hp = m.heroes[id]?.hp;
      if (hp !== undefined && (!(hp >= 0) || hp > mapMaxHp(m, id) + 0.001)) finding("hive", `${id} carries ${hp} hp of ${mapMaxHp(m, id)} after ${what}`, seed);
    }
    if (m.jelly && (!whole(m.jelly.today) || !whole(m.jelly.clean))) finding("jelly", JSON.stringify(m.jelly) + " after " + what, seed);
    for (const [id, n] of Object.entries(m.owed ?? {})) if (!whole(n)) finding("hive", `${id} is owed ${n} boons`, seed);
  }
  if (g.room && g.phase !== "chart" && g.phase !== "map" && g.phase !== "lobby") {
    const r = g.room, at = new Map<string, string>();
    for (const u of g.units) {
      if (u.hp > u.maxHp) finding("fight", `${u.templ} has more hp than its most after ${what.split(" ")[0]} ${what.split(" ")[1] ?? ""}`, seed);
      if (!(u.pos.x >= 0 && u.pos.y >= 0 && u.pos.x < r.w && u.pos.y < r.h) || !Number.isInteger(u.pos.x) || !Number.isInteger(u.pos.y)) { finding("fight", `${u.templ} is off the board after ${what.split(" ")[0]} ${what.split(" ")[1] ?? ""}`, seed); continue; }
      const t = r.tiles[u.pos.y * r.w + u.pos.x].t;
      if (t === "wall" && !u.down && u.hp > 0 && !u.burrowed) finding("fight", `${u.templ} stands in a wall after ${what.split(" ")[0]} ${what.split(" ")[1] ?? ""}`, seed);
      for (const k of ["actions", "bonus", "moveLeft"] as const) if ((u as any)[k] < 0) finding("fight", `${u.templ} has ${k} below nothing after ${what.split(" ")[0]} ${what.split(" ")[1] ?? ""}`, seed);
      for (const [a, n] of Object.entries(u.uses ?? {})) if ((n as number) < 0) finding("fight", `${u.templ} has ${a} uses below nothing`, seed);
      if (u.hp <= 0 && !u.down && u.side === "hero") continue;
      if (u.hp <= 0 || u.down || u.burrowed || (u as any).mountOf || (u as any).rider || u.isObject || (u as any).carried) continue;
      const key = u.pos.x + "," + u.pos.y;
      if (at.has(key) && process.env.FUZZ_SHOW) { console.error(JSON.stringify(g.units.filter((x) => x.pos.x === u.pos.x && x.pos.y === u.pos.y).map((x) => ({ t: x.templ, hp: x.hp, down: x.down, form: x.form, mounted: (x as any).mounted, st: x.status }))) + " // " + g.log.slice(-8).join(" // ")); process.exit(0); }
      if (at.has(key)) finding("fight", `two stand on one tile: ${at.get(key)} and ${u.templ} after ${what.split(" ")[0]} ${what.split(" ")[1] ?? ""}`, seed);
      at.set(key, u.templ);
    }
  }
  try {
    makeView(g, "dm");
    const v = JSON.stringify(makeView(g, "player", "knife"));
    if (v.includes('"budget"')) finding("view", "budget in a player's view in phase " + g.phase, seed);
    makeView(g, "player"); makeView(g, "spectator");
  } catch (e: any) { finding("view", "threw in phase " + g.phase + ": " + String(e?.stack ?? e).split("\n").slice(0, 3).join(" | "), seed); }
}

/** Something must always be possible on the chart or the hive map. Tried on a copy. */
function stuck(g0: Game, party: string[]): boolean {
  const copy = (): Game => JSON.parse(JSON.stringify(g0));
  const tries: ((g: Game) => any)[] = [];
  const ch = g0.campaign.chart!, m = g0.campaign.map!;
  if (g0.phase === "chart") {
    for (const p of ch.places) tries.push((g) => chartSail(g, p.id));
    tries.push((g) => chartShow(g, null), (g) => chartFight(g, party), (g) => chartOutrun(g, party), (g) => chartLand(g, party), (g) => chartSight(g, "done"), (g) => chartRest(g), (g) => chartToHive(g), (g) => waitWithdrawal(g));
    for (const o of ["done", "take", "leave", "fight", "trade", "help", "flee"]) tries.push((g) => chartSight(g, o));
    tries.push((g) => chartDragon(g, "pay"), (g) => chartDragon(g, "refuse"));
  } else {
    for (const h of m.hexes) { tries.push((g) => mapMove(g, h.id)); tries.push((g) => mapClearPath(g, h.id, "force", party)); }
    tries.push((g) => mapEnter(g, party), (g) => mapCamp(g), (g) => hiveToChart(g), (g) => mapLoreOutcome(g, "done"), (g) => waitWithdrawal(g));
    for (const id of party) tries.push((g) => mapBoon(g, id, boonOffer(g.campaign.map!, id)[0]?.id));
  }
  for (const t of tries) { try { if (t(copy()).ok) return false; } catch { /* reported elsewhere */ } }
  return true;
}

/** FUZZ_SAVE=<a saves folder>: every campaign starts from that save instead (an old save must still play). */
const SAVE = process.env.FUZZ_SAVE;
function fromSave(seed: number) {
  let g: Game;
  try {
    const raw = JSON.parse(readFileSync(SAVE + "/delve-current.json", "utf8").replace(/^﻿/, ""));
    g = (raw?.game ?? raw) as Game;
    if (g.phase === "lobby") throw new Error("lobby");
  } catch { g = newGame(JSON.parse(readFileSync(SAVE + "/campaign.json", "utf8").replace(/^﻿/, ""))); }
  g.rngState = (g.rngState ?? 1) + seed;
  retireOldSpirits(g); // (as the table does when it loads a save: spirits from before 2026-12-29 were marks on the floor)
  const ch = g.campaign.chart, m = g.campaign.map;
  if (!ch || !m) { if (seed === FIRST) console.log("(this save has no chart: nothing to play from)"); return; }
  if (g.phase === "lobby") { g.phase = ch.inHive ? "map" : "chart"; }
  const party = m.party ?? [...MAIN_HEROES];
  invariants(g, seed, "loading");
  if (!ch.started) { if (ch.inHive) hiveToChart(g); const b = chartBegin(g, party); if (!b.ok) { finding("chart", "a saved chart could not begin: " + b.error, seed); return; } }
  play(g, seed, g.campaign.map!.party ?? party);
}

function campaign(seed: number) {
  fz = seed * 7919 + 13;
  trail = [];
  if (SAVE) return fromSave(seed);
  const g = newGame();
  g.rngState = seed;
  newChart(g, seed, DEFAULT_LORE);
  const rich = seed % 3 !== 0;
  if (rich) { g.campaign.inventory.gold = 20000 + ri(60000); g.campaign.inventory.reagents = 50 + ri(400); }
  const party = seed % 5 === 0 ? ["knife", "fahar", "muddle", "borc"].filter((x) => ROSTER.includes(x)) : [...MAIN_HEROES];
  // before it begins: the DM arranges, and some of it is rubbish
  for (let i = 0; i < 6; i++) step(g, seed, party, true);
  if (g.campaign.chart!.inHive) hiveToChart(g);
  if (g.campaign.chart!.showing) chartShow(g, null);
  const b = chartBegin(g, party);
  if (!b.ok) { finding("chart", "could not begin: " + b.error, seed); return; }
  const ch = g.campaign.chart!, m = g.campaign.map!;
  m.clock = 4 + ri(8);
  if (rich && seed % 2 === 0) {
    g.campaign.inventory.gold += 60000;
    for (const gd of GOODS) { ch.at = GOODS.indexOf(gd) >= 0 && chartBuy(g, gd.id).ok ? ch.at : ch.at === HOME ? PORT : HOME; if (ch.at !== HOME) { chartBuy(g, gd.id); chartBuy(g, gd.id); } }
    ch.at = HOME;
    invariants(g, seed, "shopping");
  }
  if (seed % 4 === 1) {
    // some parties start with a habit: doses taken through the real rule until one takes hold
    g.campaign.inventory.jelly = (g.campaign.inventory.jelly ?? 0) + 8;
    // (a dose is refused while nobody needs it, so somebody is hurt before each)
    for (let i = 0; i < 8 && !m.jelly?.addicted; i++) { m.heroes[party[0]] = { hp: 5 }; shareJelly(g); }
    if (m.jelly?.addicted) habits++;
    g.campaign.inventory.jelly = ri(3);
    invariants(g, seed, "dosing");
  }
  play(g, seed, party);
}

function play(g: Game, seed: number, party: string[]) {
  const ch = g.campaign.chart!, m = g.campaign.map!;
  for (let n = 0; n < STEPS && !m.won; n++) {
    if (g.phase === "chart" || g.phase === "map") {
      if (stuck(g, party)) { finding("softlock", `nothing can be done: phase ${g.phase}, at ${g.phase === "chart" ? ch.at : m.at}, day ${ch.day}, event ${JSON.stringify(ch.event)}, lore ${m.lore}, jelly ${JSON.stringify(m.jelly)}, hp ${party.map((id) => mapHp(m, id)).join("/")}`, seed); return; }
      step(g, seed, party, false);
    } else if (g.phase === "lobby") { finding("phase", "the campaign fell back to the lobby after " + trail[trail.length - 1], seed); return; }
    else fight(g, seed, party);
  }
}

/** One thing done on the chart or the hive map: mostly sensible, sometimes not. */
function step(g: Game, seed: number, party: string[], arranging: boolean) {
  const ch = g.campaign.chart!, m = g.campaign.map;
  const junk = () => one(RUBBISH);
  const place = () => (rnd() < 0.12 ? junk() : ri(ch.places.length));
  const hex = () => (rnd() < 0.12 ? junk() : m ? (rnd() < 0.7 ? one(neighboursOf(m, m.at).length ? neighboursOf(m, m.at) : [0]) : ri(m.hexes.length)) : 0);
  const hero = () => (rnd() < 0.12 ? junk() : one(rnd() < 0.8 ? party : ROSTER));
  const acts: [string, number, () => any][] = arranging ? [
    ["chartSwap", 3, () => chartSwap(g, I(place()), I(place()))],
    ["chartRename", 2, () => chartRename(g, I(place()), String((rnd() < 0.3 ? junk() : "Rock " + ri(99)) ?? ""))],
    ["chartSetCard", 1, () => chartSetCard(g, String(one(["queen", "midhaven", "sight0", "sight1", "x", junk()]) ?? ""), (rnd() < 0.3 ? junk() : rnd() < 0.3 ? { title: junk(), text: junk(), dm: junk() } : { title: "T", text: "t", dm: "d" }) ?? {})],
    ["chartSail", 1, () => chartSail(g, I(place()))],
    ["chartBuy", 1, () => chartBuy(g, one(GOODS).id)],
    ["chartRest", 1, () => chartRest(g)],
    ["chartToHive", 1, () => chartToHive(g)],
    ["hiveToChart", 1, () => hiveToChart(g)],
  ] : [
    ["chartSail", 10, () => chartSail(g, I(place()))],
    ["chartFight", 6, () => chartFight(g, party)],
    ["chartOutrun", 3, () => chartOutrun(g, party)],
    ["chartLand", 6, () => chartLand(g, party)],
    ["chartSight", 4, () => chartSight(g, S(one(["done", "take", "leave", "fight", "trade", "help", "flee", junk()])))],
    ["chartRest", 3, () => chartRest(g)],
    ["chartDragon", 3, () => chartDragon(g, S(one(["pay", "refuse", "refuse", junk()])))],
    ["chartChurch", 2, () => chartChurch(g)],
    ["chartShow", 1, () => chartShow(g, ((w: any) => (typeof w === "string" ? w : null))(one(["queen", "midhaven", null, junk()])))],
    ["chartBuy", 5, () => chartBuy(g, S(rnd() < 0.15 ? junk() : one(GOODS).id))],
    ["chartGamble", 2, () => chartGamble(g, I(rnd() < 0.3 ? junk() : one(SHOP_RULES.stakes)))],
    ["chartJelly", 3, () => chartJelly(g)],
    ["shareJelly", 4, () => shareJelly(g)],
    ["waitWithdrawal", 2, () => waitWithdrawal(g)],
    ["chartToHive", 2, () => chartToHive(g)],
    ["hiveToChart", 2, () => hiveToChart(g)],
    ["chartSwap", 1, () => chartSwap(g, I(place()), I(place()))],
    ["chartRename", 1, () => chartRename(g, I(place()), "Rock " + ri(99))],
    ["mapMove", 8, () => mapMove(g, I(hex()))],
    ["mapClear", 5, () => mapClearPath(g, I(hex()), one(["hero", "force"]) as any, party)],
    ["mapEnter", 6, () => mapEnter(g, party)],
    ["mapCamp", 2, () => mapCamp(g)],
    ["mapTonic", 1, () => mapTonic(g, S(hero()))],
    ["mapBoon", 4, () => { const h = S(hero()); return mapBoon(g, h, S(rnd() < 0.2 || !party.includes(h) ? junk() : boonOffer(g.campaign.map!, h)[ri(3)]?.id)); }],
    ["mapRelic", 3, () => mapRelic(g, I(rnd() < 0.2 ? junk() : ri(4)), ((h: any) => (typeof h === "string" && h ? h : null))(rnd() < 0.2 ? null : hero()))],
    ["mapLore", 3, () => mapLoreOutcome(g, S(one(["done", "take", "leave", "fight", junk()])))],
  ];
  if (!arranging) {
    const here = g.phase === "map" ? /^map|hiveToChart|shareJelly|waitWithdrawal/ : /^chart|shareJelly|waitWithdrawal/;
    for (const a of acts) if (!here.test(a[0])) a[1] *= 0.15;
    if (ch.event) for (const a of acts) if (/chartFight|chartOutrun|chartSight|chartDragon/.test(a[0])) a[1] *= 6;
    if (g.phase === "map" && m && m.lore !== null) for (const a of acts) if (a[0] === "mapLore") a[1] *= 10;
  }
  const total = acts.reduce((a, x) => a + x[1], 0);
  let roll = rnd() * total, pickd = acts[0];
  for (const a of acts) { roll -= a[1]; if (roll < 0) { pickd = a; break; } }
  const before = JSON.stringify(g.campaign), phase0 = g.phase;
  say("  " + pickd[0]);
  let r: any;
  try { r = pickd[2](); } catch (e: any) {
    finding("threw", pickd[0] + ": " + String(e?.stack ?? e).split("\n").slice(0, 3).join(" | "), seed);
    trail.push(pickd[0] + "!");
    return;
  }
  trail.push(pickd[0] + (r?.ok ? "" : "x"));
  tried[pickd[0]] = (tried[pickd[0]] ?? 0) + 1; if (!r?.ok && pickd[0] === "waitWithdrawal") why[r?.error] = (why[r?.error] ?? 0) + 1; if (r?.ok) okd[pickd[0]] = (okd[pickd[0]] ?? 0) + 1;
  if (!r || typeof r.ok !== "boolean") finding("result", pickd[0] + " gave back no result", seed);
  // the server takes its snapshot back when a move is refused, but nothing else: a refused move must change nothing
  else if (!r.ok && (JSON.stringify(g.campaign) !== before || g.phase !== phase0)) finding("refused but changed", pickd[0] + ": " + r.error, seed);
  invariants(g, seed, pickd[0] + " " + (r?.ok ? "ok" : "refused"));
}

function fight(g: Game, seed: number, party: string[]) {
  const mode = rnd(); // most fights are fought properly; some are thrown, some are run from
  let guard = 0;
  trail.push("fight(" + (g.delve?.site ?? "hive") + ")");
  const setup = () => {
    const site = g.delve!.site;
    let n = 0;
    while (g.budget >= 2 && n++ < 60) {
      const list = site ? siteRoster(site, g.delve!.wave) : SPAWNABLE;
      const r = g.room!;
      dmAction(g, { type: "spawn", templ: one(list), pos: { x: 8 + ri(r.w - 10), y: 1 + ri(r.h - 2) } } as any);
    }
    if (!enemies(g).length) spawnUnit(g, site ? siteRoster(site, 0)[0] : "maggotling", { x: Math.min(18, g.room!.w - 2), y: Math.min(9, g.room!.h - 2) });
  };
  /** Anything in the kit thrown at anything: the bought goods among it. */
  const flail = (h: any) => {
    const kit = kitOf(h).abilities;
    for (let i = 0; i < 3; i++) {
      const id = rnd() < 0.5 ? one(["grapple", "frostFlask", "swivelGun"]) : rnd() < 0.9 ? one(kit) : (one(Object.keys(ABILITIES)) as string);
      const r = g.room!;
      const target = rnd() < 0.1 ? one(RUBBISH) : rnd() < 0.08 ? { x: one(RUBBISH), y: one(RUBBISH) } : { x: ri(r.w + 2) - 1, y: ri(r.h + 2) - 1 };
      const u = rnd() < 0.1 ? one(RUBBISH) : one(g.units).id;
      const a: any = { type: "ability", unit: h.id, ability: id, target, targetUnit: rnd() < 0.5 ? u : undefined, opt: rnd() < 0.3 ? one(["ruby", "topaz", "x", ...RUBBISH]) : undefined };
      const before = JSON.stringify([g.units, g.campaign.inventory, g.budget]);
      say("    " + h.templ + " " + JSON.stringify(a));
      let res: any;
      try { res = applyAction(g, h.id, a); } catch (e: any) { finding("threw", "ability " + id + ": " + String(e?.stack ?? e).split("\n").slice(0, 3).join(" | "), seed); continue; }
      say("      -> " + JSON.stringify(res && { ok: res.ok, error: res.error }));
      if (res && !res.ok && JSON.stringify([g.units, g.campaign.inventory, g.budget]) !== before) finding("refused but changed", "ability " + id + ": " + res.error, seed);
      if (res?.ok && (id === "grapple" || id === "frostFlask" || id === "swivelGun")) goodsUsed[id] = (goodsUsed[id] ?? 0) + 1;
      invariants(g, seed, "ability " + id + (res?.ok ? " ok" : " refused"));
      if (h.down || h.hp <= 0 || g.phase !== "players") return;
    }
    if (rnd() < 0.3) {
      const r = g.room!;
      for (const a of [{ type: "move", unit: h.id, to: rnd() < 0.3 ? one(RUBBISH) : { x: ri(r.w + 2) - 1, y: ri(r.h + 2) - 1 } }, { type: one(["harvest", "useReagent", "freeAlly", "endTurn", "x"]), unit: h.id, item: one(RUBBISH), target: one(g.units).id }] as any[]) {
        try { applyAction(g, h.id, a); } catch (e: any) { finding("threw", "action " + a.type + ": " + String(e?.stack ?? e).split("\n").slice(0, 3).join(" | "), seed); }
        invariants(g, seed, "action " + a.type);
        if (g.phase !== "players") return;
      }
    }
  };
  while (g.phase !== "delveEnd" && guard++ < 4000) {
    say("   fight " + g.phase + " round " + g.round + " room " + g.delve?.index + " foes " + enemies(g).length);
    try {
      if (g.phase === "setup") { setup(); const r = beginCombat(g); if (!r.ok) { finding("fight", "combat would not begin: " + r.error, seed); break; } }
      else if (g.phase === "players") {
        if (mode < 0.15) { for (const h of heroes(g)) damage(g, null, h, 99999, "force"); for (const h of heroes(g)) if (!h.down) damage(g, null, h, 99999, "force"); checkEnd(g); if (g.phase === "players") endPlayersPhase(g); }
        else if (mode < 0.22 && g.round >= 2) { const r = retreatDelve(g); if (!r.ok) { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); } }
        else { for (const h of liveHeroes(g)) { if (g.phase !== "players") break; if (rnd() < 0.5) flail(h); if (g.phase === "players" && !h.down && h.hp > 0) { say("    bot " + h.templ); heroTurn(g, h); say("    bot done"); } } if (g.phase === "players") endPlayersPhase(g); }
      }
      else if (g.phase === "dm") { if (g.delve!.site && g.budget >= 3) setup(); autoActAll(g); endDmPhase(g); }
      else if (g.phase === "cleared") nextRoom(g);
      else break;
    } catch (e: any) { finding("threw", "in a fight (" + g.phase + "): " + String(e?.stack ?? e).split("\n").slice(0, 4).join(" | "), seed); break; }
    invariants(g, seed, "fight " + g.phase);
    if (g.round > 120 && g.phase === "players") { stale++; for (let k = 0; k < 3; k++) for (const h of heroes(g)) if (!h.down) damage(g, null, h, 99999, "force"); checkEnd(g); if (g.phase === "players") endPlayersPhase(g); }
  }
  if (g.phase !== "delveEnd" && process.env.FUZZ_SHOW) { console.error(JSON.stringify(g.units.map((x) => ({ t: x.templ, hp: x.hp, down: x.down, pos: x.pos, st: x.status, bur: x.burrowed, hid: x.hidden, obj: x.isObject, a: x.actions, mv: x.moveLeft }))) + " // wave " + g.delve?.wave + " fresh " + g.delve?.waveFresh + " budget " + g.budget + " // " + g.log.slice(-10).join(" // ")); process.exit(0); }
  if (g.phase !== "delveEnd") { finding("fight", `a fight did not end: ${g.delve?.site ?? "hive"}, phase ${g.phase}, round ${g.round}`, seed); g.phase = "delveEnd" as any; g.delve!.result = g.delve!.result ?? "defeat"; }
  const result = g.delve!.result;
  fights++; if (result === "victory") wonN++;
  try { leaveDelve(g); } catch (e: any) { finding("threw", "leaveDelve: " + String(e?.stack ?? e).split("\n").slice(0, 4).join(" | "), seed); }
  trail.push("left(" + result + ")");
  invariants(g, seed, "leaveDelve " + result);
  if (g.phase !== "chart" && g.phase !== "map") finding("phase", "after a fight the game is in phase " + g.phase, seed);
  void party; void tripBetween;
}

const t0 = Date.now();
for (let s = FIRST; s < FIRST + CAMPAIGNS; s++) {
  if (process.env.FUZZ_LOUD) console.error("seed " + s);
  try { campaign(s); } catch (e: any) { finding("threw", "outside any step: " + String(e?.stack ?? e).split("\n").slice(0, 4).join(" | "), s); }
}
console.log(`${CAMPAIGNS} campaigns of up to ${STEPS} steps in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log("moves accepted / tried: " + Object.keys(tried).sort().map((k) => `${k} ${okd[k] ?? 0}/${tried[k]}`).join(", "));
console.log(`fights ${fights}, won ${wonN}, thrown after 120 rounds of bots circling ${stale}`);
console.log("waiting refused: " + JSON.stringify(why));
console.log(`parties that began with a habit ${habits}; shop goods used in fights: ${JSON.stringify(goodsUsed)}`);
if (!found.size) console.log("nothing found");
for (const [k, f] of [...found].sort((a, b) => b[1].n - a[1].n)) console.log(`\n[${f.n}x] ${k}\n      first: ${f.first}`);
