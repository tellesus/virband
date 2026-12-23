import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import {
  applyAction, approveAdaptations, beginCombat, concedeRoom, dmAction, endDmPhase, endPlayersPhase, leaveDelve, liveHeroes, newGame, partyUnits,
  nextRoom, retreatDelve, returnToLobby, startDelve, startSurface, unitById, visibleSet,
} from "../shared/engine";
import type { DmAction } from "../shared/engine";
import {
  mapBegin, mapCamp, mapClearPath, mapClose, mapDiscard, mapEnter, mapLoreOutcome, mapMove, mapOpen, mapSetKind, mapSetLore,
  mapSwap, mapTonic, newMap, lockedParty, mapBoon, mapRelic, mapSetGrowth,
} from "../shared/overworld";
import type { MapResult } from "../shared/overworld";
import {
  chartBegin, chartChurch, chartClose, chartDiscard, chartDragon, chartFight, chartLand, chartOpen, chartOutrun, chartRename, chartRest, chartSail,
  chartSetCard, chartShow, chartSight, chartSwap, chartToHive, hiveToChart, newChart,
} from "../shared/chart";
import type { ChartResult } from "../shared/chart";
import { DEFAULT_LORE } from "../shared/lore";
import { autoActAll, autoActUnit } from "../shared/ai";
import { chartBuy, chartGamble, chartJelly, shareJelly, waitWithdrawal } from "../shared/shop";
import { ABILITIES, PARTY_MAX, ROSTER, SITES, TEMPLATES, allAbilities } from "../shared/data";
import { makeView } from "../shared/view";
import { takeHiveBoon } from "../shared/hive";
import type { Campaign, Game, GameEvent, LoreCard } from "../shared/types";

const ROOT = path.resolve(__dirname, "..");
// `--port=3001 --saves=saves-test` runs a second, separate copy (used for automated click tests).
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const PORT = parseInt(arg("port") ?? process.env.PORT ?? "3000", 10);
const SAVE_DIR = path.join(ROOT, arg("saves") ?? "saves");
const CAMPAIGN_FILE = path.join(SAVE_DIR, "campaign.json");
fs.mkdirSync(SAVE_DIR, { recursive: true });

// The DM token is kept between launches so the DM link can be bookmarked.
function loadDmToken(): string {
  if (process.env.DM_TOKEN) return process.env.DM_TOKEN;
  const f = path.join(SAVE_DIR, "dm-token.txt");
  try {
    const t = fs.readFileSync(f, "utf8").trim();
    if (/^[0-9a-f]{8}$/.test(t)) return t;
  } catch {}
  const t = crypto.randomBytes(4).toString("hex");
  try { fs.writeFileSync(f, t); } catch {}
  return t;
}
const DM_TOKEN = loadDmToken();

let campaign: Campaign | undefined;
{
  let text: string | null = null;
  try { text = fs.readFileSync(CAMPAIGN_FILE, "utf8"); } catch { /* no save yet: a fresh campaign */ }
  if (text !== null) {
    try {
      const raw = JSON.parse(text.replace(/^\uFEFF/, ""));
      const inv = raw?.inventory;
      if (!raw || typeof raw !== "object" || Array.isArray(raw) || !inv || typeof inv !== "object" || !inv.gems || typeof inv.gems !== "object" || !Array.isArray(raw.history) || !Array.isArray(raw.adaptations)) throw new Error("it is not a campaign save");
      campaign = raw;
      console.log("Loaded campaign save.");
    } catch (e) {
      // (found in the audit of 2026-11-30: a save that would not read became a fresh campaign without a word, and the
      // next save wrote over it; one of the wrong shape stopped the server at the first page load)
      const aside = CAMPAIGN_FILE.replace(/\.json$/, `.unreadable-${Date.now()}.json`);
      try { fs.renameSync(CAMPAIGN_FILE, aside); } catch {}
      console.error("Could not read campaign.json (kept as " + path.basename(aside) + "). Starting a fresh campaign.", (e as Error)?.message ?? e);
    }
  }
}

const game: Game = newGame(campaign);
const history: string[] = []; // JSON snapshots for undo

// The lore library: the cards a lore hex can hold. It is a plain file (lore.json beside start.bat) so the DM can
// edit it by hand as well as from the map screen. It is read again whenever it has changed on disk.
const LORE_FILE = path.join(ROOT, arg("lore") ?? "lore.json");
let loreCache: { at: number; cards: LoreCard[] } | null = null;
/** Set when lore.json would not read: said to the DM's page once it is there to hear it. */
let loreProblem: string | null = null;
function loreCards(): LoreCard[] {
  let at = 0;
  try { at = fs.statSync(LORE_FILE).mtimeMs; } catch {
    try { fs.writeFileSync(LORE_FILE, JSON.stringify(DEFAULT_LORE, null, 2)); at = fs.statSync(LORE_FILE).mtimeMs; } catch {}
  }
  if (loreCache && loreCache.at === at) return loreCache.cards;
  let cards: LoreCard[] = DEFAULT_LORE;
  try {
    const raw = JSON.parse(fs.readFileSync(LORE_FILE, "utf8").replace(/^﻿/, ""));
    if (!Array.isArray(raw)) throw new Error("it is not a list of cards");
    cards = raw.filter((c) => c && typeof c.title === "string").map((c, i) => ({
      id: String(c.id ?? "card-" + i).slice(0, 60), title: String(c.title).slice(0, 80), text: String(c.text ?? "").slice(0, 2000), dm: String(c.dm ?? "").slice(0, 2000),
    }));
  } catch (e) {
    // A hand-edit that will not read is never written over: it is kept aside, the built-in cards go in its place, and
    // the DM is told. (Before 2026-11-30 the next card saved from the map screen replaced his file with the built-ins.)
    const aside = LORE_FILE.replace(/.json$/, `.unreadable-${Date.now()}.json`);
    let kept = false;
    try { fs.renameSync(LORE_FILE, aside); kept = true; } catch {}
    try { fs.writeFileSync(LORE_FILE, JSON.stringify(DEFAULT_LORE, null, 2)); at = fs.statSync(LORE_FILE).mtimeMs; } catch {}
    loreProblem = `lore.json could not be read (${(e as Error)?.message ?? e}). ${kept ? "Your file is kept as " + path.basename(aside) + "; the" : "The"} built-in cards are in use.`;
    console.error(loreProblem);
  }
  loreCache = { at, cards };
  return cards;
}
function saveLore(cards: LoreCard[]) {
  fs.writeFileSync(LORE_FILE + ".tmp", JSON.stringify(cards, null, 2));
  fs.renameSync(LORE_FILE + ".tmp", LORE_FILE);
  loreCache = null;
}

// The running delve is written to this file after every change, with who sits where,
// so a crash or restart mid-session picks up exactly where the table stopped.
const DELVE_FILE = path.join(SAVE_DIR, "delve-current.json");
type Seats = Record<string, { clientId: string; name: string }>;
function loadDelve(): { game: Game; seats: Seats; campaignAtStart: string | null } | null {
  let text: string;
  try { text = fs.readFileSync(DELVE_FILE, "utf8"); } catch { return null; }
  try {
    const raw = JSON.parse(text.replace(/^﻿/, ""));
    const g = raw?.game ?? raw; // early saves held the game alone
    if (!g || typeof g.phase !== "string" || !Array.isArray(g.units) || !g.campaign) throw new Error("not a delve save");
    if (g.phase === "lobby") return null; // nothing was running
    const seats: Seats = {};
    for (const [h, s] of Object.entries((raw?.game ? raw.seats : null) ?? {}) as [string, any][]) {
      if (ROSTER.includes(h) && s && typeof s.clientId === "string") seats[h] = { clientId: s.clientId, name: String(s.name ?? "Player") };
    }
    return { game: g as Game, seats, campaignAtStart: typeof raw?.campaignAtStart === "string" ? raw.campaignAtStart : null };
  } catch (e) {
    // keep the unreadable file for a look, out of the way of the next save
    const aside = DELVE_FILE.replace(/\.json$/, `.unreadable-${Date.now()}.json`);
    try { fs.renameSync(DELVE_FILE, aside); } catch {}
    console.error("Could not read the saved delve (kept as " + path.basename(aside) + "). Starting at the lobby.", (e as Error)?.message ?? e);
    return null;
  }
}
const resumed = loadDelve();
if (resumed) {
  for (const k of Object.keys(game)) delete (game as any)[k];
  Object.assign(game, resumed.game);
  // An ability added since this fight was saved (Zaxon's Translocate, 2026-12-05) starts with its uses, rather than
  // with none until the next delve.
  for (const u of game.units ?? []) {
    if (!u.uses) continue;
    for (const id of allAbilities(u.templ)) {
      const d = ABILITIES[id], k = d?.param?.group ?? id;
      if (d?.uses && u.uses[k] === undefined) u.uses[k] = d.uses;
    }
  }
  game.log.push(game.phase === "map" ? "The server restarted. The map is as you left it." : game.phase === "chart" ? "The server restarted. The chart is as you left it." : game.delve?.site ? "The server restarted. The fight resumes where it stopped." : "The server restarted. The delve resumes where it stopped.");
  console.log(`Resumed the ${game.phase === "map" ? "map" : game.phase === "chart" ? "chart" : "delve"} in progress (${game.room?.name ?? "between rooms"}, phase ${game.phase}).`);
}

function saveCampaign() {
  try {
    // written beside the real file and then swapped in, so a crash mid-write can't leave half a save
    fs.writeFileSync(CAMPAIGN_FILE + ".tmp", JSON.stringify(game.campaign, null, 2));
    fs.renameSync(CAMPAIGN_FILE + ".tmp", CAMPAIGN_FILE);
  } catch (e) {
    console.error("save failed", e);
  }
}
// The campaign as it stood when the running delve began, so the DM can erase a delve as if it never happened.
let campaignAtStart: string | null = resumed?.campaignAtStart ?? null;
let lastDelveSave = "";
function saveDelve() {
  try {
    const text = JSON.stringify({ game, seats, campaignAtStart });
    if (text === lastDelveSave) return;
    // written beside the real file and then swapped in, so a crash mid-write can't leave half a save
    fs.writeFileSync(DELVE_FILE + ".tmp", text);
    fs.renameSync(DELVE_FILE + ".tmp", DELVE_FILE);
    lastDelveSave = text;
  } catch (e) {
    console.error("delve save failed", e);
  }
}

// ---------------------------------------------------------------- clients
interface Client {
  ws: WebSocket;
  id: string; // persistent client id
  role: "dm" | "player" | "spectator";
  name: string;
  heroId?: string;
}
const clients = new Map<WebSocket, Client>();
const seats: Seats = { ...(resumed?.seats ?? {}) }; // heroId -> seat
let dmClientId: string | null = null;

function lobbyInfo() {
  const taken: Record<string, string> = {};
  for (const [h, s] of Object.entries(seats)) taken[h] = s.name;
  // Seats whose holder has no page open (closed tab, lost connection). The seat is kept so they can come back to it;
  // the DM sees "away" and can free it.
  const here = new Set([...clients.values()].filter((c) => c.ws.readyState === WebSocket.OPEN).map((c) => c.id));
  const away = Object.keys(seats).filter((h) => !here.has(seats[h].clientId));
  return { taken, away, players: Object.keys(seats).length, dmConnected: [...clients.values()].some((c) => c.role === "dm"), party: partyLock(), max: PARTY_MAX };
}

/**
 * The fixed party, when there is one. In a fight it is the heroes in that fight. On the hive map it is the party the
 * expedition began with, which it keeps for the whole campaign. Null while the table is free to choose: on a map that
 * has not begun, and in the lobby (a single delve from the lobby is its own outing, and may take anyone).
 */
/** The table is on an expedition's own screen, between fights: the hive map, or the chart of the Dune Sea. */
const onExpedition = () => game.phase === "map" || game.phase === "chart";
function partyLock(): string[] | null {
  if (onExpedition()) return lockedParty(game.campaign.map);
  if (game.phase !== "lobby") return game.heroOrder;
  return null;
}
/** On the hive map with an expedition that has begun (and is not yet won): the party is fixed and its seats are kept. */
function expeditionUnderWay(): boolean {
  const m = game.campaign.map;
  return onExpedition() && !!m && !m.won && !!lockedParty(m);
}
/** Why this hero cannot be given a seat right now, or null. `freeing` is how many seats the asker gives up in the same move. */
function seatBlocked(h: string, freeing = 0): string | null {
  const lock = partyLock();
  if (lock) return lock.includes(h) ? null : `${TEMPLATES[h].name} is not in this expedition's party. The party was fixed when the expedition began.`;
  if (!seats[h] && Object.keys(seats).length - freeing >= PARTY_MAX) return `The party is full: ${PARTY_MAX} heroes at most. Let one go first.`;
  return null;
}
/** On the map, a seat for a hero outside the expedition's party cannot stand (someone picked in the lobby, say): empty it. */
function pruneSeats() {
  const lock = onExpedition() ? lockedParty(game.campaign.map) : null;
  if (lock) for (const h of Object.keys(seats)) if (!lock.includes(h)) delete seats[h];
}

function send(c: Client, msg: any) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
}

/**
 * A seat the DM is only holding (running an absent player's hero, or playing alone). There is one DM, so such a seat
 * belongs to whoever is DM now: the DM's page gets a new id whenever its address changes (localhost, the LAN address,
 * a fresh tunnel link), and the seats must not stay tied to the old one. Players can always take a DM-held hero over.
 */
const isDmSeat = (s?: { name: string }) => !!s && s.name === "DM";
/** "DM" marks a DM-held seat, so no player goes by that name. */
const playerName = (n: unknown) => { const s = String(n ?? "").trim().slice(0, 20); return !s || /^dm$/i.test(s) ? "Player" : s; };

/** The heroes a client holds. The seats are the only record of who plays what; one player may hold several. */
const mineOf = (c: Client) => ROSTER.filter((h) => seats[h]?.clientId === c.id);
/** What a client may move in a fight: their own heroes, and Entheranax while the party has him (anyone playing a hero may). */
const commandOf = (c: Client) => { const mine = mineOf(c); return mine.length ? [...mine, ...game.units.filter((u) => u.hired !== undefined).map((u) => u.id)] : mine; };

/** What one client is shown: the game through their eyes, who sits where, and which heroes are theirs. */
function viewFor(c: Client) {
  const mine = mineOf(c);
  if (c.role === "player") c.heroId = mine[0];
  const view = makeView(game, c.role, c.heroId);
  view.lobby = lobbyInfo();
  view.mine = c.role === "player" ? commandOf(c) : [];
  return view;
}

function broadcast(events: GameEvent[] = [], note?: string) {
  pruneSeats();
  for (const c of clients.values()) {
    send(c, { type: "view", view: viewFor(c), events: filterEvents(events, c) });
  }
  if (note) console.log(note);
  saveDelve(); // every change to the game or the seats ends in a broadcast
}

/** A join or a leave tells everyone, outside any message being handled: it must never stop the server. */
function safeBroadcast() {
  try { broadcast(); } catch (e) { console.error("could not send the game to the table", e); }
}

/** Don't let events leak things the player can't see. */
function filterEvents(events: GameEvent[], c: Client): GameEvent[] {
  if (c.role === "dm" || !events.length) return events;
  const r = game.room;
  if (!r) return events;
  const vis = visibleSet(game);
  const seen = (p?: { x: number; y: number }) => !!p && vis.has(p.y * r.w + p.x);
  const heroIds = new Set(game.units.filter((u) => u.side === "hero").map((u) => u.id));
  const out: GameEvent[] = [];
  for (const e of events) {
    if (e.dmOnly) continue; // (the DM taking back something the party never saw)
    if (e.t === "banner" || e.t === "cleared" || e.t === "shake" || e.t === "ping") { out.push(e); continue; }
    // everyone feels a time surge, but its rings are drawn only on the conduits the party can see
    if (e.t === "surge") { out.push({ ...e, from: ((e.from ?? []) as { x: number; y: number }[]).filter((p) => seen(p)) }); continue; }
    const id = e.id as string | undefined;
    if (id && heroIds.has(id)) {
      // Hero events are always shown (a downed hero alone in a corner still needs to read DOWN).
      out.push(e);
      continue;
    }
    if (id) {
      const u = unitById(game, id);
      if (u && (u.ambush || u.hidden)) continue; // unseen ambushers stay unseen
    }
    switch (e.t) {
      case "move": {
        const path = (e.path as { x: number; y: number }[]).filter((p) => seen(p));
        if (path.length >= 2) out.push({ ...e, path });
        break;
      }
      case "cast":
      case "tele":
      case "arc":
        if (seen(e.from) || seen(e.to)) out.push(e);
        break;
      default:
        if (e.pos) { if (seen(e.pos)) out.push(e); }
        else out.push(e);
    }
  }
  return out;
}

/** The snapshot taken while the message in hand is being dealt with, if any (so a move that breaks can be put back). */
let lastSnap: string | null = null;
function snapshot() {
  lastSnap = JSON.stringify(game);
  history.push(lastSnap);
  if (history.length > 40) history.shift();
}
function restoreGame(s: string) {
  const restored = JSON.parse(s) as Game;
  for (const k of Object.keys(game)) delete (game as any)[k];
  Object.assign(game, restored);
}
/**
 * A move was refused: its snapshot is not a step to undo. If the rules broke part-way through ("Engine error"), what
 * they had already changed is put back as well: before 2026-11-30 a half-made move stayed on the board.
 */
function takeBack(error?: string) {
  const s = history.pop();
  if (s && typeof error === "string" && error.startsWith("Engine error")) { restoreGame(s); console.error("a move broke in the rules and was put back:", error); }
}
/** A whole number from a message, or -1 (which is no hex, place or relic). `x | 0` turned a missing field into 0: the Heart, Sanspire. */
const int = (x: unknown): number => (Number.isInteger(x) ? (x as number) : typeof x === "string" && /^-?\d{1,6}$/.test(x) ? parseInt(x, 10) : -1);

// ---------------------------------------------------------------- message handling
function handle(c: Client, msg: any) {
  const events: GameEvent[] = [];
  const reply = (error?: string) => {
    if (error) send(c, { type: "error", error });
  };
  switch (msg.type) {
    case "pickHero": {
      const h = msg.hero as string;
      if (h && !ROSTER.includes(h)) return reply("Unknown hero.");
      // On the map, between fights, seats are as free as in the lobby: a map lasts several nights and people come and go.
      const atTable = game.phase === "lobby" || onExpedition();
      if (c.role === "dm") {
        // The DM can seat heroes to run them personally (solo testing, or covering for an absent player).
        if (!atTable) return reply("A delve is already running.");
        if (!h) return;
        const s = seats[h];
        if (s && (s.clientId === c.id || isDmSeat(s))) delete seats[h];
        else if (s) return reply("That hero is taken by " + s.name + ".");
        else if (seatBlocked(h)) return reply(seatBlocked(h)!);
        else seats[h] = { clientId: c.id, name: "DM" };
        broadcast();
        return;
      }
      if (c.role !== "player") return reply("Only players pick heroes.");
      const inDelve = !atTable;
      // One player may hold several heroes (a table of two, or one tester playing the whole party). The plain message
      // still means "this hero instead of mine"; `also` adds one, `drop` lets one go, `all` takes every free hero.
      const heldElsewhere = (hid: string) => {
        const s = seats[hid];
        if (!s || s.clientId === c.id || isDmSeat(s)) return false; // a DM-held hero can always be taken over
        const online = [...clients.values()].some((cl) => cl.id === s.clientId && cl.ws.readyState === WebSocket.OPEN && cl !== c);
        return !inDelve || online; // mid-delve an offline seat can be reclaimed (new device, lost cookies)
      };
      if (msg.all) {
        // every free hero of the party; with no fixed party yet, free heroes (main characters first) until the party is full
        const pool = (partyLock() ?? ROSTER).filter((hid) => ROSTER.includes(hid));
        for (const hid of pool) if (!heldElsewhere(hid) && !seatBlocked(hid)) seats[hid] = { clientId: c.id, name: c.name };
        if (!mineOf(c).length) return reply("No hero is free.");
        broadcast();
        return;
      }
      // Once an expedition is under way a player cannot empty a seat: not by clicking their own hero, and not by
      // switching to another. (A stray click once sent a party into a fight a hero short.) The DM can still free a seat.
      const underWay = expeditionUnderWay();
      if (msg.drop) {
        if (inDelve) return reply("A fight is running. Seats can change in the lobby or on the map.");
        if (underWay) return reply("The expedition is under way, so your hero stays yours. If you have to leave, the DM can free the seat.");
        if (h && seats[h]?.clientId === c.id) delete seats[h];
        broadcast();
        return;
      }
      if (inDelve) {
        // Mid-delve you can only reclaim a hero that is in play and whose seat is empty or offline.
        if (!h || !game.heroOrder.includes(h)) return reply("That hero isn't in this delve.");
      }
      if (h && heldElsewhere(h)) return reply("That hero is taken.");
      if (h && !inDelve) {
        const why = seatBlocked(h, msg.also || underWay ? 0 : mineOf(c).length);
        if (why) return reply(why);
      }
      if (!inDelve && !msg.also && !underWay) for (const hid of mineOf(c)) delete seats[hid];
      if (h) seats[h] = { clientId: c.id, name: c.name };
      broadcast();
      return;
    }
    case "sync": {
      send(c, { type: "view", view: viewFor(c), events: [] });
      return;
    }
    case "netnote": {
      // A page that has just reconnected says how its last connection ended, as its own browser saw it.
      netLog(`rejoined: ${c.role} "${c.name}" says its connection closed with code ${Number(msg.code) | 0}${msg.clean ? " (clean)" : ""}${msg.reason ? " " + String(msg.reason).slice(0, 80) : ""}, down ${Math.round((Number(msg.downMs) || 0) / 100) / 10}s${msg.hidden ? ", page hidden" : ""}`);
      return;
    }
    case "ping": {
      // "Look here": a marker everyone sees for a moment, on a tile of the board or on a hex of the map.
      // It changes nothing in the game and is not saved.
      if (c.role === "spectator") return;
      const now = Date.now();
      if (now - ((c as any).lastPing ?? 0) < 350) return; // no machine-gunning
      (c as any).lastPing = now;
      const by = c.role === "dm" ? "DM" : c.name;
      const hero = c.role === "player" ? mineOf(c)[0] : undefined;
      netLog(`ping by ${by}`); // (the DM reported that pinging dropped every remote player: the log shows whether drops follow)
      if (game.phase === "chart" && game.campaign.chart) {
        const place = msg.place | 0;
        if (!Number.isInteger(msg.place) || !game.campaign.chart.places[place]) return;
        return broadcast([{ t: "chart", what: "ping", place, by, hero } as any]);
      }
      if (game.phase === "map" && game.campaign.map) {
        const hex = msg.hex | 0;
        if (!Number.isInteger(msg.hex) || !game.campaign.map.hexes[hex]) return;
        return broadcast([{ t: "map", what: "ping", hex, by, hero }]);
      }
      const r = game.room, x = msg.pos?.x, y = msg.pos?.y;
      if (!r || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= r.w || y >= r.h) return;
      return broadcast([{ t: "ping", pos: { x, y }, by, hero }]);
    }
    case "rename": {
      c.name = c.role === "dm" ? String(msg.name ?? "").slice(0, 20) || c.name : playerName(msg.name);
      // (a DM running heroes keeps those seats labelled "DM", whatever name the DM goes by)
      if (c.role !== "dm") for (const hid of mineOf(c)) seats[hid].name = c.name;
      broadcast();
      return;
    }
    case "action": {
      if (c.role === "spectator") return reply("Spectators can't act.");
      snapshot();
      // The DM runs the hive, and may also act for any hero (solo play, absent players).
      // A player acts for whichever of their own heroes the action names.
      const target = unitById(game, msg.action?.unit);
      const hero = target && target.side === "hero" ? (target.owner ?? target.id) : undefined;
      const mine = commandOf(c);
      const actor = c.role === "dm" ? (hero ?? "dm") : hero && mine.includes(hero) ? hero : mine[0];
      if (!actor) { history.pop(); return reply("Pick a hero first."); }
      const res = applyAction(game, actor, msg.action);
      if (!res.ok) { takeBack(res.error); return reply(res.error); }
      events.push(...res.events);
      autoAdvance(events);
      afterChange();
      broadcast(events);
      return;
    }
    case "endHeroTurn": {
      if (c.role !== "player") return;
      const mine = commandOf(c);
      const id = typeof msg.unit === "string" && mine.includes(msg.unit) ? msg.unit : mine[0];
      if (!id) return;
      const u = unitById(game, id);
      if (!u || game.phase !== "players" || u.done) return; // (nothing to end: no step for Undo to take back)
      snapshot();
      u.done = true;
      autoAdvance(events);
      broadcast(events);
      return;
    }
    // ---- the overworld map: anyone at the table (a seated player, or the DM) may move the party
    case "mapMove":
    case "mapClear":
    case "mapEnter":
    case "mapCamp":
    case "mapTonic": {
      if (c.role !== "dm" && !(c.role === "player" && mineOf(c).length)) return reply("Pick a hero first.");
      if (!onExpedition()) return reply("The map isn't open.");
      // (the whole party of the expedition is on the road, whoever is at the table tonight)
      const party = lockedParty(game.campaign.map) ?? Object.keys(seats).filter((h) => ROSTER.includes(h));
      if (msg.type === "mapEnter") return startMapEncounter(c, events);
      snapshot();
      const r: MapResult =
        msg.type === "mapMove" ? mapMove(game, int(msg.to))
        : msg.type === "mapClear" ? mapClearPath(game, int(msg.to), msg.how === "force" ? "force" : "hero", party)
        : msg.type === "mapCamp" ? mapCamp(game)
        : mapTonic(game, String(msg.hero));
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      if (r.fight) return startMapEncounter(c, events);
      saveCampaign();
      broadcast(events);
      return;
    }
    // ---- boons and relics (a map charted with them): the table decides, not the DM
    case "mapBoon":
    case "mapRelic": {
      if (c.role !== "dm" && !(c.role === "player" && mineOf(c).length)) return reply("Pick a hero first.");
      if (!onExpedition()) return reply("The map isn't open.");
      if (msg.type === "mapBoon") {
        // A boon is its hero's own choice: whoever plays them picks. A hero nobody is playing tonight can be chosen
        // for by anyone at the table; one the DM is running is the DM's to choose for.
        const s = seats[String(msg.hero)];
        const mine = !!s && s.clientId === c.id;
        const free = !s || (isDmSeat(s) && c.role === "dm");
        if (!mine && !free) return reply(`That is ${isDmSeat(s) ? "the DM" : s!.name}'s choice to make.`);
      }
      snapshot();
      const r: MapResult = msg.type === "mapBoon" ? mapBoon(game, String(msg.hero), String(msg.boon))
        : mapRelic(game, int(msg.index), typeof msg.hero === "string" && msg.hero ? msg.hero : null);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      saveCampaign();
      broadcast(events);
      return;
    }
    // ---- the hive's own boons (hive.ts): the DM takes one each time the party is handed theirs
    case "hiveBoon": {
      // (on the map or the chart, or with a fight on the board: a lasting boon then counts for whatever arrives from now on)
      if (c.role !== "dm") return reply("DM only.");
      snapshot();
      const r = takeHiveBoon(game.campaign.map, String(msg.boon));
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      saveCampaign();
      broadcast(events);
      return;
    }
    // ---- what gold buys in port, the tables, and royal jelly (shop.ts): the table's business, like sailing
    case "chartBuy":
    case "chartDragon":
    case "chartGamble":
    case "chartJelly":
    case "shareJelly":
    case "waitWithdrawal": {
      if (c.role !== "dm" && !(c.role === "player" && mineOf(c).length)) return reply("Pick a hero first.");
      if (!onExpedition()) return reply("No expedition is under way.");
      snapshot();
      const r = msg.type === "chartBuy" ? chartBuy(game, String(msg.id))
        : msg.type === "chartDragon" ? chartDragon(game, String(msg.what))
        : msg.type === "chartGamble" ? chartGamble(game, msg.stake | 0)
        : msg.type === "chartJelly" ? chartJelly(game)
        : msg.type === "waitWithdrawal" ? waitWithdrawal(game)
        : shareJelly(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      saveCampaign();
      broadcast(events);
      return;
    }
    // ---- the chart of the Dune Sea: anyone at the table (a seated player, or the DM) may sail the ship
    case "chartSail":
    case "chartRest":
    case "chartChurch":
    case "chartFight":
    case "chartOutrun":
    case "chartLand":
    case "chartToHive":
    case "hiveToChart": {
      if (c.role !== "dm" && !(c.role === "player" && mineOf(c).length)) return reply("Pick a hero first.");
      const ch = game.campaign.chart;
      if (!ch || !onExpedition()) return reply("The chart isn't open.");
      // before the expedition begins only the DM walks between the chart and its hive, to arrange them
      if (!ch.started && c.role !== "dm") return reply("The DM is still arranging the chart.");
      const starts = msg.type === "chartFight" || msg.type === "chartOutrun" || msg.type === "chartLand";
      const seated = Object.keys(seats).filter((h) => ROSTER.includes(h));
      if (starts && !seated.length) return reply("Nobody is seated. At least one player has to pick a hero before the party fights.");
      // The whole party of the expedition fights, whoever is at the table tonight (as on the hive map).
      const party = lockedParty(game.campaign.map) ?? seated;
      const before = JSON.stringify(game.campaign);
      snapshot();
      const r: ChartResult =
        msg.type === "chartSail" ? chartSail(game, int(msg.to))
        : msg.type === "chartRest" ? chartRest(game)
        : msg.type === "chartChurch" ? chartChurch(game)
        : msg.type === "chartFight" ? chartFight(game, party)
        : msg.type === "chartOutrun" ? chartOutrun(game, party)
        : msg.type === "chartLand" ? chartLand(game, party)
        : msg.type === "chartToHive" ? chartToHive(game)
        : hiveToChart(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      if (r.fight) {
        // a fight at sea has begun: it can be erased back to the chart as it stood before this move
        history.length = 0;
        campaignAtStart = before;
        saveCampaign();
        afterChange();
        broadcast(events);
        const empty = game.heroOrder.filter((h) => !seats[h]).map((h) => TEMPLATES[h]?.name ?? h);
        if (empty.length) {
          const note = `${empty.join(" and ")} ${empty.length > 1 ? "have" : "has"} no player. Click the hero to run ${empty.length > 1 ? "them" : "it"} yourself, or a player can take ${empty.length > 1 ? "them" : "it"} up from the Party panel.`;
          for (const cl of clients.values()) if (cl.role === "dm") send(cl, { type: "error", error: note });
        }
        return;
      }
      saveCampaign();
      broadcast(events);
      return;
    }
    default:
      break;
  }

  // ---- DM-only below
  if (c.role !== "dm") return reply("DM only.");
  switch (msg.type) {
    case "mapNew":
    case "mapSwap":
    case "mapSetKind":
    case "mapSetLore":
    case "mapGrowth":
    case "mapBegin":
    case "mapLore":
    case "mapClose":
    case "mapOpen":
    case "mapDiscard": {
      snapshot();
      const r: MapResult =
        msg.type === "mapNew" ? newMap(game, crypto.randomBytes(4).readUInt32LE(0), loreCards(), typeof msg.growth === "boolean" ? msg.growth : !!(game.phase === "map" && game.campaign.map && !game.campaign.map.started && game.campaign.map.growth))
        : msg.type === "mapGrowth" ? mapSetGrowth(game, !!msg.on)
        : msg.type === "mapSwap" ? mapSwap(game, int(msg.a), int(msg.b))
        : msg.type === "mapSetKind" ? mapSetKind(game, int(msg.hex), msg.kind, loreCards())
        : msg.type === "mapSetLore" ? mapSetLore(game, int(msg.hex), msg.card ?? {})
        : msg.type === "mapBegin" ? mapBegin(game, Object.keys(seats))
        : msg.type === "mapLore" ? mapLoreOutcome(game, String(msg.what))
        : msg.type === "mapClose" ? mapClose(game)
        : msg.type === "mapOpen" ? mapOpen(game)
        : mapDiscard(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      if (r.fight) return startMapEncounter(c, events);
      saveCampaign();
      broadcast(events);
      return;
    }
    case "chartNew":
    case "chartSwap":
    case "chartRename":
    case "chartSetCard":
    case "chartBegin":
    case "chartSight":
    case "chartShow":
    case "chartClose":
    case "chartOpen":
    case "chartDiscard": {
      snapshot();
      const r: ChartResult =
        msg.type === "chartNew" ? newChart(game, crypto.randomBytes(4).readUInt32LE(0), loreCards())
        : msg.type === "chartSwap" ? chartSwap(game, int(msg.a), int(msg.b))
        : msg.type === "chartRename" ? chartRename(game, int(msg.place), String(msg.name ?? ""))
        : msg.type === "chartSetCard" ? chartSetCard(game, String(msg.key ?? ""), msg.card ?? {})
        : msg.type === "chartBegin" ? chartBegin(game, Object.keys(seats))
        : msg.type === "chartSight" ? chartSight(game, String(msg.what))
        : msg.type === "chartShow" ? chartShow(game, typeof msg.which === "string" ? msg.which : null)
        : msg.type === "chartClose" ? chartClose(game)
        : msg.type === "chartOpen" ? chartOpen(game)
        : chartDiscard(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      saveCampaign();
      broadcast(events);
      return;
    }
    case "loreSave": {
      // Add a card to the library, or replace the one with the same id.
      const card = msg.card ?? {};
      const title = String(card.title ?? "").trim().slice(0, 80);
      if (!title) return reply("Give the card a title.");
      const id = String(card.id || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "card").slice(0, 60);
      const cards = loreCards().filter((x) => x.id !== id);
      cards.push({ id, title, text: String(card.text ?? "").slice(0, 2000), dm: String(card.dm ?? "").slice(0, 2000) });
      try { saveLore(cards); } catch (e: any) { return reply("Could not write lore.json: " + (e?.message ?? e)); }
      sendLore();
      send(c, { type: "error", error: `Saved "${title}" to the library.` });
      return;
    }
    case "loreDelete": {
      try { saveLore(loreCards().filter((x) => x.id !== msg.id)); } catch (e: any) { return reply("Could not write lore.json: " + (e?.message ?? e)); }
      sendLore();
      return;
    }
    case "loreList": {
      sendLore();
      return;
    }
    case "startDelve": {
      if (game.phase !== "lobby") return reply("A delve is already running.");
      const picked = Object.keys(seats).filter((h) => ROSTER.includes(h));
      if (!picked.length) return reply("At least one player must pick a hero.");
      history.length = 0;
      campaignAtStart = JSON.stringify(game.campaign);
      const res = startDelve(game, msg.rooms ?? 5, picked);
      events.push(...res.events);
      saveCampaign();
      afterChange();
      broadcast(events);
      return;
    }
    case "startSurface": {
      // a fight on the surface (the Dune Sea), started from the lobby: the same footing as a single delve
      if (game.phase !== "lobby") return reply("Something is already running.");
      const picked = Object.keys(seats).filter((h) => ROSTER.includes(h));
      if (!picked.length) return reply("At least one player must pick a hero.");
      const site = String(msg.site ?? "deck");
      if (!Object.prototype.hasOwnProperty.call(SITES, site)) return reply("There is no such place.");
      const startedFrom = JSON.stringify(game.campaign);
      const res = startSurface(game, site, picked);
      if (!res.ok) return reply(res.error);
      history.length = 0;
      campaignAtStart = startedFrom;
      events.push(...res.events);
      saveCampaign();
      afterChange();
      broadcast(events);
      return;
    }
    case "dm": {
      snapshot();
      const res = dmAction(game, msg.action as DmAction);
      if (!res.ok) { takeBack(res.error); return reply(res.error); }
      events.push(...res.events);
      if (msg.action?.type === "hiveSpend") saveCampaign(); // (a charge spent is spent, whatever becomes of the fight)
      afterChange();
      broadcast(events);
      return;
    }
    case "beginCombat": {
      snapshot();
      const r = beginCombat(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      broadcast(events);
      return;
    }
    case "endPlayersPhase": {
      snapshot();
      const r = endPlayersPhase(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      broadcast(events);
      return;
    }
    case "endDmPhase": {
      snapshot();
      const r = endDmPhase(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      afterChange();
      broadcast(events);
      return;
    }
    case "autoAct": {
      if (game.phase !== "dm") return reply("Only during the DM phase.");
      snapshot();
      events.push(...autoActAll(game));
      afterChange();
      broadcast(events);
      return;
    }
    case "autoActUnit": {
      if (game.phase !== "dm") return reply("Only during the DM phase.");
      const u = unitById(game, msg.id);
      if (!u) return reply("Unknown unit.");
      snapshot();
      events.push(...autoActUnit(game, u, true));
      afterChange();
      broadcast(events);
      return;
    }
    case "concede": {
      snapshot();
      const r = concedeRoom(game);
      if (!r.ok) { takeBack(r.error); return reply(r.error); }
      events.push(...r.events);
      afterChange();
      broadcast(events);
      return;
    }
    case "nextRoom": {
      if (game.phase !== "cleared") return reply("Room isn't cleared.");
      snapshot();
      const r = nextRoom(game);
      events.push(...r.events);
      saveCampaign();
      afterChange();
      broadcast(events);
      return;
    }
    case "undo": {
      const s = history.pop();
      if (!s) return reply("Nothing to undo.");
      const restored = JSON.parse(s) as Game;
      for (const k of Object.keys(game)) delete (game as any)[k];
      Object.assign(game, restored);
      // (in the lobby too: a chart or map brought back by Undo after "throw away" was lost again at the next restart)
      if (onExpedition() || game.phase === "lobby") saveCampaign();
      broadcast([], "undo");
      return;
    }
    case "approveAdaptations": {
      approveAdaptations(game, msg.ids ?? []);
      saveCampaign();
      broadcast();
      return;
    }
    case "abandon": {
      // The DM stops the delve early. keep: the party retreats with its loot and stats (summary screen, no win).
      // Otherwise the delve is erased: the campaign goes back to how it stood when the delve began.
      if (!["setup", "players", "dm", "cleared"].includes(game.phase)) return reply("No delve is running.");
      if (msg.keep) {
        const r = retreatDelve(game);
        if (!r.ok) return reply(r.error);
        events.push(...r.events);
      } else {
        let note = "The DM called off the delve. Nothing from it was kept.";
        try {
          if (!campaignAtStart) throw new Error("no record");
          game.campaign = JSON.parse(campaignAtStart);
        } catch {
          note = "The DM called off the delve."; // an old save without the record: what was picked up stays
        }
        events.push(...leaveDelve(game).events); // a map encounter goes back to the map (a fight at sea, to the chart), as it stood before the fight
        game.log.push(note);
        for (const cl of clients.values()) send(cl, { type: "error", error: note });
      }
      history.length = 0; // no Undo back into a delve that was called off
      campaignAtStart = null;
      saveCampaign();
      broadcast(events);
      return;
    }
    case "endDelve": {
      if (game.phase !== "delveEnd") return reply("The delve isn't over.");
      events.push(...leaveDelve(game).events); // (back on the chart, a long voyage may have more to meet)
      history.length = 0;
      campaignAtStart = null;
      saveCampaign();
      broadcast(events);
      return;
    }
    case "resetCampaign": {
      const fresh = newGame();
      for (const k of Object.keys(game)) delete (game as any)[k];
      Object.assign(game, fresh);
      saveCampaign();
      broadcast();
      return;
    }
    case "kick": {
      // Free one seat (a player who closed their page keeps the seat until the DM does this).
      const h = String(msg.hero);
      if (!ROSTER.includes(h)) return reply("Unknown hero.");
      for (const cl of clients.values()) if (cl.heroId === h) cl.heroId = undefined;
      delete seats[h];
      broadcast();
      return;
    }
    case "clearSeats": {
      // Empty every seat: everyone is back at "Choose your hero". Nothing else changes (map, loot and campaign stay).
      if (game.phase !== "lobby" && !onExpedition()) return reply("A fight is running. Seats can be reset in the lobby or on the map.");
      for (const cl of clients.values()) cl.heroId = undefined;
      for (const h of Object.keys(seats)) delete seats[h];
      broadcast();
      return;
    }
    default:
      reply("Unknown message.");
  }
}

/** Start the fight or delve on the hex the party stands on. The campaign is remembered first, so "erase" can undo it. */
function startMapEncounter(c: Client, events: GameEvent[]) {
  const before = JSON.stringify(game.campaign);
  // The whole party of the expedition goes in, whoever is at the table tonight: rooms are balanced for it, and an
  // empty seat must not cost the party a hero. A hero without a player can be run by the DM, or taken up by a player.
  const seated = Object.keys(seats).filter((h) => ROSTER.includes(h));
  if (!seated.length) {
    saveCampaign();
    broadcast(events);
    send(c, { type: "error", error: "Nobody is seated. At least one player has to pick a hero before the party goes in." });
    return;
  }
  const r = mapEnter(game, lockedParty(game.campaign.map) ?? seated);
  if (!r.ok) {
    // The party may already have walked here (a nest it stumbled into with nobody seated): show that, then say why not.
    saveCampaign();
    broadcast(events);
    send(c, { type: "error", error: r.error });
    return;
  }
  history.length = 0;
  campaignAtStart = before;
  events.push(...r.events);
  saveCampaign();
  afterChange();
  broadcast(events);
  // tell the DM when a hero went in with nobody at the controls
  const empty = game.heroOrder.filter((h) => !seats[h]).map((h) => TEMPLATES[h]?.name ?? h);
  if (empty.length) {
    const note = `${empty.join(" and ")} ${empty.length > 1 ? "have" : "has"} no player. Click the hero to run ${empty.length > 1 ? "them" : "it"} yourself, or a player can take ${empty.length > 1 ? "them" : "it"} over from the Party panel.`;
    for (const cl of clients.values()) if (cl.role === "dm") send(cl, { type: "error", error: note });
  }
}

/** The lore library goes to the DM alone. */
function sendLore() {
  const cards = loreCards();
  for (const cl of clients.values()) if (cl.role === "dm") send(cl, { type: "lore", cards });
  if (loreProblem) { let told = false; for (const cl of clients.values()) if (cl.role === "dm") { send(cl, { type: "error", error: loreProblem }); told = true; } if (told) loreProblem = null; }
}

function autoAdvance(events: GameEvent[]) {
  // (Entheranax, while the party has him, is waited for like any hero)
  if (game.phase === "players" && liveHeroes(game).length > 0 && partyUnits(game).every((h) => h.done)) {
    const r = endPlayersPhase(game);
    events.push(...r.events);
  }
}

function afterChange() {
  if (game.phase === "cleared" || game.phase === "delveEnd") saveCampaign();
}

// ---------------------------------------------------------------- HTTP + WS
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
};

const server = http.createServer((req, res) => {
  let url: string;
  try { url = decodeURIComponent((req.url ?? "/").split("?")[0]); } catch { res.writeHead(400); res.end("Bad request"); return; }
  if (url.includes("\0")) { res.writeHead(400); res.end("Bad request"); return; }
  if (url === "/") url = "/index.html";
  if (url === "/info") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ game: "virband" }));
    return;
  }
  // Custom art: drop pictures named after a hero or monster into the art/ folder (see art/README.txt).
  const ART_DIR = path.join(ROOT, "art");
  if (url === "/art-list") {
    let files: string[] = [];
    try { files = fs.readdirSync(ART_DIR).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)); } catch {}
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
    res.end(JSON.stringify(files));
    return;
  }
  // Recorded sound effects: files named after a sound in the sounds/ folder (see sounds/README.txt).
  const SOUND_DIR = path.join(ROOT, "sounds");
  if (url === "/sound-list") {
    let files: string[] = [];
    try { files = fs.readdirSync(SOUND_DIR).filter((f) => /\.(mp3|ogg|wav)$/i.test(f)); } catch {}
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
    res.end(JSON.stringify(files));
    return;
  }
  // Music: tracks named after a moment of the game in the music/ folder (see music/README.txt).
  const MUSIC_DIR = path.join(ROOT, "music");
  if (url === "/music-list") {
    let files: string[] = [];
    try { files = fs.readdirSync(MUSIC_DIR).filter((f) => /\.(mp3|ogg|wav)$/i.test(f)); } catch {}
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
    res.end(JSON.stringify(files));
    return;
  }
  const inArt = url.startsWith("/art/"), inSounds = url.startsWith("/sounds/"), inMusic = url.startsWith("/music/");
  const base = inArt ? ART_DIR : inSounds ? SOUND_DIR : inMusic ? MUSIC_DIR : path.join(ROOT, "dist");
  const file = path.normalize(path.join(base, inArt ? url.slice(5) : inSounds ? url.slice(8) : inMusic ? url.slice(7) : url));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); res.end("no"); return; }
  fs.stat(file, (serr, st) => {
    if (serr || !st.isFile()) { res.writeHead(404); res.end("Not found"); return; }
    // The browser always asks whether its copy is still current ("no-cache"), and gets a short "yes" unless the file
    // changed. So pictures, sounds and music are downloaded once, yet a replaced file shows up on the next refresh.
    const etag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
    const head = { "content-type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-cache", etag };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, head); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, head);
      res.end(data);
    });
  });
});

// (messages are small: the largest is a lore card of a few thousand letters)
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 256 * 1024 });
wss.on("error", (e: any) => { if (e?.code !== "EADDRINUSE") console.error("websocket server error", e); }); // (a taken port is reported by the web server below)
wss.on("connection", (ws, req) => {
  const u = new URL(req.url ?? "", "http://x");
  const clientId = (u.searchParams.get("cid") ?? crypto.randomBytes(6).toString("hex")).slice(0, 32);
  const wantsDm = u.searchParams.get("dm") === DM_TOKEN;
  let role: Client["role"] = "player";
  if (wantsDm) role = "dm";
  const name = wantsDm ? (u.searchParams.get("name") ?? "DM").slice(0, 20) : playerName(u.searchParams.get("name"));
  const client: Client = { ws, id: clientId, role, name };
  // Rejoin a seat if this client had one.
  for (const [hid, s] of Object.entries(seats)) if (s.clientId === clientId) client.heroId = hid;
  if (role === "dm") {
    // kick any previous DM connection
    // and tell that page, or it goes on saying "Dungeon Master" while every click it makes is ignored (2026-12-15: a
    // second DM page opened to check the game left the DM's own page unable to pick a hero, with no word why)
    for (const [w, c] of clients) if (c.role === "dm" && c.id !== clientId) {
      c.role = "spectator";
      send(c, { type: "hello", role: "spectator", id: c.id, heroId: c.heroId });
      send(c, { type: "error", error: "Another Dungeon Master page has taken over the game, so this one only watches now. Refresh this page to take it back." });
    }
    dmClientId = clientId;
    // the heroes the DM was holding follow the DM to this page
    for (const s of Object.values(seats)) if (isDmSeat(s)) s.clientId = clientId;
  }
  clients.set(ws, client);
  // a frame that breaks the protocol raises "error" on the socket; with nobody listening that stopped the whole server
  ws.on("error", (e) => console.error(`socket error (${client.role} "${client.name}")`, (e as Error)?.message ?? e));
  // local (the DM's own machine) or through the tunnel: a tunnel drop closes every tunnelled page at once and no local one
  const via = req.headers["cf-connecting-ip"] || req.headers["cf-ray"] ? "tunnel" : "direct";
  netLog(`joined: ${client.role} "${client.name}" (${via}), ${clients.size} connected`);
  send(client, { type: "hello", role: client.role, id: client.id, heroId: client.heroId });
  if (role === "dm") {
    send(client, { type: "lore", cards: loreCards() });
    if (loreProblem) { send(client, { type: "error", error: loreProblem }); loreProblem = null; }
  }
  safeBroadcast();
  ws.on("message", (raw) => {
    let msg: any;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== "object") return;
    lastSnap = null;
    try { handle(client, msg); } catch (e: any) {
      console.error("handler error", e);
      // whatever the move had half done is put back, and its snapshot is not a step to undo
      if (lastSnap) {
        if (history[history.length - 1] === lastSnap) history.pop();
        try { restoreGame(lastSnap); } catch {}
        safeBroadcast();
      }
      send(client, { type: "error", error: "Server error: " + (e?.message ?? e) });
    }
  });
  ws.on("close", (code, reason) => {
    clients.delete(ws);
    // 1001 = the page was closed or reloaded; 1006 = the connection was cut (network, tunnel); others are rare
    netLog(`left: ${client.role} "${client.name}" (${via}), code ${code}${String(reason) ? " " + String(reason).replace(/[\r\n]+/g, " ").slice(0, 80) : ""}, ${clients.size} connected`);
    safeBroadcast();
  });
});

/**
 * A line in saves/connections.log (and the console) each time a page joins or drops, and for each ping. After a night
 * where "everyone got disconnected", this shows what happened in what order, to the second.
 */
function netLog(text: string) {
  const line = `${new Date().toISOString()} ${text.replace(/[\r\n]+/g, " ")}`; // (one line each: a name or a reason cannot forge another)
  console.log(line);
  fs.appendFile(path.join(SAVE_DIR, "connections.log"), line + "\n", () => {});
}

function lanAddresses() {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push(i.address);
  return out;
}

// Last resort: whatever slips past everything above is written down and the table's game goes on. The game is saved
// after every change, so there is nothing a stop would protect, and start.bat does not start it again by itself.
process.on("uncaughtException", (e) => console.error("uncaught error (the server carries on)", e));
process.on("unhandledRejection", (e) => console.error("unhandled rejection (the server carries on)", e));

server.on("error", (e: any) => {
  if (e?.code === "EADDRINUSE") console.error(`
Port ${PORT} is already in use: a Virband server is probably running already (close it, or the Claude app's preview, first).
`);
  else console.error("the web server could not start", e);
  process.exit(1);
});
server.listen(PORT, () => {
  console.log("\n=========== VIRBAND SERVER ===========");
  console.log(`Players:  http://localhost:${PORT}/`);
  console.log(`DM:       http://localhost:${PORT}/?dm=${DM_TOKEN}`);
  for (const ip of lanAddresses()) console.log(`LAN:      http://${ip}:${PORT}/   (DM add ?dm=${DM_TOKEN})`);
  console.log("======================================");
  console.log("For friends outside your network, run the tunnel (see start.bat) and share the tunnel URL.");
  console.log("Players use the plain URL. The DM adds ?dm=TOKEN to the same URL.\n");
});
