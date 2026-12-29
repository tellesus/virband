import type { Pos, AbilityDef, GemType } from "../shared/types";
import type { View, ViewUnit, ViewHiveBoon } from "../shared/view";
import {
  ABILITIES, TEMPLATES, DAMAGE_COLORS, SPAWNABLE, BOSSES, SUMMONED, SITES, siteRoster, headCount, regrowOf, TRAP_COSTS, TRAP_TIPS, TRAP_RULES, TERRAIN_COSTS, TREASURE_COSTS, GEM_INFO, MAIN_HEROES, MERCENARIES, ROSTER, PARTY_MAX, ZONES, isHeavy, kitOf, TREASURE, treasureDice, crText,
  CHARGE, canStandOn, isSpiritTempl, tagsInShape,
} from "../shared/data";
import { GEM_TYPES } from "../shared/types";
import { DIRS, DIR_NAMES, GLITCH_ACT, PROGRAM_SLOTS, dirToward, laneTiles, programOrigin, programShape, type Grid } from "../shared/program";
import { between, grappleSpots, viewGrappleGrid } from "../shared/grapple";
import { findReach, pathSteps, type PathNode } from "../shared/path";
import { R, draw, drawToken, lookOf, playEvents, computeLayout, displayPos, HERO_COLOR, loadArt, artUrl, frameUrl, sheetGrid, biomeOf, BIOME_INFO, CONDUIT_LOOK, PROGRAM_COL } from "./render";
import type { Layout, Ui } from "./render";
import { sfx, setMuted, muted, loadSounds, sfxLog, soundNames, soundInfo, outputPeak, ignoredFiles } from "./sfx";
import { loadMusic, setMusic, setMusicOn, musicOn, musicState } from "./music";
import { initMap, renderMap, playMapEvents, setLoreLibrary, mapClick, mapState } from "./mapui";
import { renderChart, playChartEvents, chartClick, chartState } from "./chartui";

// ============================================================== connection
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const dmToken = params.get("dm");
// The DM gets a separate id from players so a DM tab and a player tab in one browser never collide.
const cidKey = dmToken ? "virband-cid-dm" : "virband-cid";
let cid = params.get("cid") ?? "";
if (!cid) try { cid = localStorage.getItem(cidKey) ?? ""; } catch {}
if (!cid) {
  cid = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  try { localStorage.setItem(cidKey, cid); } catch {}
}
let myName = "";
try { myName = localStorage.getItem("virband-name") ?? ""; } catch {}
if (!myName) myName = dmToken ? "DM" : "Player";

let ws: WebSocket | null = null;
let connected = false;
let me: { role: string; heroId?: string } = { role: dmToken ? "dm" : "player" };
let mine: string[] = []; // a player's heroes: usually one, but one player may run several (or all four)
let view: View | null = null;
let lastViewRaw = "";

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const url = `${proto}://${location.host}/ws?cid=${cid}&name=${encodeURIComponent(myName)}${dmToken ? "&dm=" + encodeURIComponent(dmToken) : ""}`;
  ws = new WebSocket(url);
  ws.onopen = () => {
    connected = true;
    if (offlineSince && Date.now() - offlineSince > 1200) toast("Back online.");
    // tell the server how the last connection ended, as this browser saw it (for saves/connections.log)
    if (lastClose) { try { ws!.send(JSON.stringify({ type: "netnote", ...lastClose, downMs: offlineSince ? Date.now() - offlineSince : 0 })); } catch {} lastClose = null; }
    offlineSince = 0; retries = 0;
    showOffline(false); renderTop();
  };
  // A dropped connection (a tunnel hiccup drops every remote player at once) is retried at once, then every second and
  // a half. The big "not connected" window only comes up if it has not come back after a few seconds.
  ws.onclose = (ev) => {
    connected = false;
    if (!offlineSince) { offlineSince = Date.now(); lastClose = { code: ev.code, clean: ev.wasClean, reason: String(ev.reason ?? "").slice(0, 80), hidden: document.hidden }; }
    renderTop();
    setTimeout(connect, retries++ === 0 ? 300 : 1500);
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "hello") { me = { role: msg.role, heroId: msg.heroId }; }
    else if (msg.type === "view") {
      // Periodic resyncs usually carry nothing new; skip re-rendering when identical.
      const raw = JSON.stringify(msg.view);
      if (!(msg.events ?? []).length && raw === lastViewRaw) return;
      lastViewRaw = raw;
      onView(msg.view, msg.events ?? []);
    }
    else if (msg.type === "lore") setLoreLibrary(msg.cards ?? []);
    else if (msg.type === "error") toast(msg.error);
  };
}
let offlineSince = 0, retries = 0;
let lastClose: { code: number; clean: boolean; reason: string; hidden: boolean } | null = null;
const OFFLINE_GRACE = 4000;
function send(m: any) {
  if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return; }
  if (m?.type !== "sync") toast("Reconnecting to the game server… that click was not sent. Try again in a moment.");
}
function showOffline(on: boolean) {
  const el = document.getElementById("offline");
  if (el) el.style.display = on ? "flex" : "none";
}
setInterval(() => showOffline(!connected && offlineSince > 0 && Date.now() - offlineSince > OFFLINE_GRACE), 500);

/**
 * A message at the foot of the board. Several stack (the newest at the bottom, three at most) instead of one wiping
 * out the last, and each stays long enough to read: longer messages stay longer. A click puts one away; the same
 * message again just starts its clock over.
 */
function toast(text: string) {
  const box = $("toast");
  const ms = Math.min(9000, 3500 + text.length * 45);
  let el = [...box.children].find((c) => c.textContent === text) as HTMLElement | undefined;
  if (el) { clearTimeout(Number(el.dataset.t)); box.appendChild(el); }
  else {
    el = document.createElement("div");
    el.textContent = text;
    el.title = "Click to dismiss";
    const gone = el;
    el.onclick = () => gone.remove();
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
  }
  const mine = el;
  el.dataset.t = String(setTimeout(() => mine.remove(), ms));
}

// A small in-page question window (instead of the browser's own pop-up, which looks foreign and blocks the page).
type AskBtn = { label: string; cls?: string; hint?: string; fn?: () => void };
/** The DM keeps the whole game as one file (the campaign, whatever is running, the lore cards). */
async function downloadSave() {
  try {
    const r = await fetch("/save", { headers: { "x-dm-token": dmToken ?? "" } });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "the server said " + r.status);
    const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([await r.text()], { type: "application/json" }));
    a.download = `virband-save-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e: any) {
    toast("The save could not be downloaded: " + (e?.message ?? e));
  }
}
/** ...and puts such a file in place of the game that is here. */
function loadSave() {
  const pick = document.createElement("input");
  pick.type = "file";
  pick.accept = ".json,application/json";
  pick.onchange = async () => {
    const file = pick.files?.[0];
    if (!file) return;
    const text = await file.text();
    const put = async (freeSeats: boolean) => {
      try {
        const r = await fetch("/save" + (freeSeats ? "?seats=free" : ""), { method: "POST", headers: { "x-dm-token": dmToken ?? "", "content-type": "application/json" }, body: text });
        const out = await r.json().catch(() => null);
        toast(r.ok ? "The save is loaded." : "The save was not loaded: " + (out?.error ?? "the server said " + r.status));
      } catch (e: any) {
        toast("The save was not loaded: " + (e?.message ?? e));
      }
    };
    ask("Load this save?", `${escHtml(file.name)} takes the place of the game that is here: the campaign, anything that is running, and the lore cards. The game it replaces is kept once on the server, in case this is the wrong file.`, [
      { label: "Load it, seats empty", cls: "danger", hint: "For a save from another address. Everyone picks their hero again.", fn: () => put(true) },
      { label: "Load it, seats kept", cls: "danger", hint: "For a backup of this same game: each player keeps their hero.", fn: () => put(false) },
      { label: "Cancel" },
    ]);
  };
  pick.click();
}
function ask(title: string, text: string, buttons: AskBtn[]) {
  const el = $("ask");
  el.innerHTML = `<div class="askbox"><h1>${title}</h1><div class="sub">${text}</div><div class="askopts">` +
    buttons.map((b, i) => `<div class="askopt"><button class="btn ${b.cls ?? ""}" data-ask="${i}">${b.label}</button><div class="sub">${b.hint ?? ""}</div></div>`).join("") + `</div></div>`;
  el.className = "show";
  el.querySelectorAll<HTMLElement>("[data-ask]").forEach((b) => (b.onclick = () => { closeAsk(); buttons[+b.dataset.ask!].fn?.(); }));
  el.onclick = (e) => { if (e.target === el) closeAsk(); };
}
const escHtml = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
/** DM: free a seat a player holds. Someone whose page is closed is freed at once; someone connected gets a question first. */
function freeSeat(id: string, by: string, gone: boolean) {
  const name = TEMPLATES[id]?.name ?? id;
  const go = () => { send({ type: "kick", hero: id }); toast(`${name}'s seat is open again.`); };
  if (gone) return go();
  ask(`Free ${name}'s seat?`, `${escHtml(by)} is connected and will be sent back to choose a hero.`, [{ label: "Free the seat", fn: go }, { label: "Cancel" }]);
}
/**
 * A player clicks a hero in the lobby or on the map. Their own hero is let go; an open one is taken, and if they
 * already play somebody they are asked whether to play both or to switch (one player may run several heroes).
 */
function pickSeat(id: string, takenBy?: string) {
  const name = TEMPLATES[id]?.name ?? id;
  // An expedition that has begun keeps its seats: a stray click must not send the party into a fight a hero short.
  const underWay = (view?.phase === "map" || view?.phase === "chart") && !!view.map?.started && !view.map.won;
  if (mine.includes(id)) {
    if (underWay) return toast(`The expedition is under way, so ${name} stays yours. If you have to leave, the DM can free the seat.`);
    return send({ type: "pickHero", hero: id, drop: true });
  }
  if (takenBy && takenBy !== "DM") return toast(`${name} is taken by ${takenBy}.`);
  if (underWay && mine.length) {
    return ask(`Play ${name} too?`, `You are playing ${mine.map((h) => TEMPLATES[h].name).join(", ")}. One player can run several heroes and takes a turn with each. (Seats are kept once the expedition is under way, so this adds ${name} to yours.)`, [
      { label: `Play ${name} as well`, fn: () => send({ type: "pickHero", hero: id, also: true }) },
      { label: "Cancel" },
    ]);
  }
  // Four are picked already and this hero is not one of them: somebody has to step out for them.
  const full = !view?.lobby?.party && !takenBy && Object.keys(view?.lobby?.taken ?? {}).length >= PARTY_MAX;
  if (full) {
    if (!mine.length) return toast(`The party is full (${PARTY_MAX} heroes). Someone has to let a hero go before ${name} can come.`);
    return ask("The party is full", `A party is ${PARTY_MAX} at most. For ${name} to come along, one of your heroes has to stay behind.`, [
      ...mine.map((h) => ({ label: `${name} in place of ${TEMPLATES[h].name}`, fn: () => { send({ type: "pickHero", hero: h, drop: true }); send({ type: "pickHero", hero: id, also: true }); } })),
      { label: "Cancel" },
    ]);
  }
  if (!mine.length) return send({ type: "pickHero", hero: id });
  const now = mine.map((h) => TEMPLATES[h].name).join(", ");
  ask(`Play ${name} too?`, `You are playing ${now}. One player can run several heroes and takes a turn with each.`, [
    { label: `Play ${name} as well`, fn: () => send({ type: "pickHero", hero: id, also: true }) },
    { label: `Switch to ${name}`, hint: mine.length > 1 ? "Lets go of all the others." : "", fn: () => send({ type: "pickHero", hero: id }) },
    { label: "Cancel" },
  ]);
}
/** DM: empty every seat. Asks first only when a connected player would lose theirs. */
function resetSeats(taken: Record<string, string>, away: string[]) {
  const go = () => { send({ type: "clearSeats" }); toast("Every seat is open."); };
  const live = Object.keys(taken).filter((h) => taken[h] !== "DM" && !away.includes(h)).map((h) => taken[h]);
  if (!live.length) return go();
  ask("Reset all seats?", `${live.map(escHtml).join(", ")} will be sent back to choose a hero. Nothing else changes.`, [{ label: "Reset seats", fn: go }, { label: "Cancel" }]);
}
function askOpen() { return $("ask").className === "show"; }
function closeAsk() { const el = $("ask"); el.className = ""; el.innerHTML = ""; endTurnAsk = null; }
function askAbandon() {
  const v = view;
  if (!v?.delve) return;
  const site = !!v.delve.site; // a fight on the surface is not a delve: say so
  ask(site ? "Break off the fight?" : "Abandon the delve?", site && v.delve.rooms === 1 ? "Choose how it ends." : `Room ${v.delve.index + 1} of ${v.delve.rooms}. Choose how it ends.${site ? " A dungeon left unwon starts again from its first room next time." : ""}`, [
    { label: site ? "Break away with the loot" : "Retreat with the loot", cls: "go", hint: site ? "The fight ends now on the summary screen. Loot and stats so far are kept. It is not a win, and nothing is lost." : "The delve ends now on the summary screen. Loot and stats so far are kept. It is not a win, and nothing is lost.", fn: () => send({ type: "abandon", keep: true }) },
    { label: site ? "Erase this fight" : "Erase this delve", cls: "danger", hint: `Back to the ${v.mapHex ? "map" : v.delve.sea ? "chart" : "lobby"} as if it never started. Loot, spent gems and tonics, and stats from this ${site ? "fight" : "delve"} are rolled back.`, fn: () => send({ type: "abandon", keep: false }) },
    { label: "Cancel", hint: "Keep playing." },
  ]);
}

// ============================================================== state
let sel: string | null = null;
/** The DM let go of whatever was selected (Esc, a right-click, the deselect button): nothing is picked up again until the DM clicks something. */
let handsOff = false;
/** Select a unit, or nothing. A player always has a hero of their own selected, so only the DM can end up with nothing. */
function select(id: string | null) {
  sel = id; echoSel = false; armed = null;
  handsOff = id === null;
  if (id === null && me.role === "player" && mine.length) sel = mine[0];
}
/** The ability whose button the mouse is over: its range or area is previewed on the board. */
let hoverAbility: string | null = null;
let armed: { ability: string; first?: string } | null = null; // (`first`: what Sutha has picked up, while her Hurl waits for its second click)
let echoSel = false; // true while the selected hero's echo is the thing being commanded
let placing: { kind: "spawn" | "trap" | "terrain" | "treasure" | "teleport"; key: string; label: string } | null = null;
let ambushToggle = false;
let hoverTile: Pos | null = null;
// Touch screens (a tablet): there is no mouse to hover with, so a first tap on the board shows what the mouse would
// (the card, the path, the blast) and a second tap on the same tile does it. Mouse players never see any of this.
let touchUi = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
/** What the last pointer was: a finger, a pen or a mouse. Browsers follow a tap with pretend mouse events; this tells them apart. */
let lastPointer = "mouse";
/** The tile tapped once, and what was armed and selected then: tapping it again with nothing changed does it. */
let tapPending: string | null = null;
/** The board pinched larger on a touch screen (see render.ts zoomLayout). */
const zoom = { k: 1, tx: 0, ty: 0 };
let zoomRoom = "";
let mouse = { x: 0, y: 0 };
let layout: Layout | null = null;
let lastOverlayKey = "";
let tabOpen: Record<string, boolean> = { spawn: true, hazards: true, treasure: false };

/** Which music fits what this player can see right now: [names to try in order, play once?]. */
function musicFor(v: View | null): [string[], boolean] {
  if (!v || v.phase === "lobby") return [["lobby"], false];
  if (v.phase === "map" || v.phase === "chart") return [v.map?.won ? ["mapwon", "lobby"] : ["map", "explore", "lobby"], false];
  if (v.phase === "delveEnd") {
    const r = v.delve?.result;
    if (r === "victory" && v.mapHex === "heart") return [["heartwon", "victory"], true];
    return [r === "victory" ? ["victory"] : r === "retreat" ? ["retreat"] : ["defeat"], true];
  }
  if (v.phase === "players" || v.phase === "dm") {
    // only a boss this player can actually see changes the music, so it gives nothing away
    const boss = v.units.some((u) => u.side === "enemy" && u.hp > 0 && u.tags.includes("boss"));
    return [boss ? ["boss", "combat"] : ["combat"], false];
  }
  return [["explore", "lobby"], false]; // setting up a room, or a room just cleared
}

function onView(v: View, events: any[]) {
  const prev = view;
  view = v;
  setMusic(...musicFor(v));
  me.role = v.role;
  me.heroId = v.heroId;
  mine = v.mine?.length ? v.mine : v.heroId && v.role === "player" ? [v.heroId] : [];
  // Animation must never be able to stop the panels from updating.
  try {
    const board = events.filter((e) => e.t !== "map" && e.t !== "chart");
    if (board.length) playEvents(board, v.units);
    if (board.length !== events.length) { playMapEvents(events); playChartEvents(events); }
  } catch (e) { console.error("playEvents failed", e); }
  R.prevUnits = new Map(v.units.map((u) => [u.id, u]));
  if (prev && prev.phase !== v.phase) {
    armed = null; placing = null;
    if (["lobby", "map", "chart", "delveEnd", "cleared"].includes(v.phase)) closeAsk(); // the question no longer applies
  }
  // default selection
  if (me.role === "player" && mine.length) {
    if (!sel || !v.units.find((u) => u.id === sel)) sel = mine[0];
    // A player running several heroes: when one finishes, the next that still has a turn is selected.
    if (v.phase === "players") {
      const cur = v.units.find((u) => u.id === sel);
      if (!cur || (mine.includes(cur.id) && (cur.done || cur.down)) || (prev && prev.phase !== "players")) {
        const next = v.units.find((u) => mine.includes(u.id) && !u.done && !u.down);
        if (next) sel = next.id;
      }
    }
  }
  // A DM running heroes personally: keep a hero that still has a turn selected.
  if (prev && prev.phase !== v.phase) handsOff = false;
  if (me.role === "dm" && v.phase === "players" && !handsOff) {
    const cur = sel ? v.units.find((u) => u.id === sel) : null;
    if (!cur || (cur.side === "hero" && (cur.done || cur.down)) || (prev && prev.phase !== "players")) {
      const mine = v.units.find((u) => isHeroV(u) && !u.done && !u.down && v.lobby?.taken[u.id] === "DM");
      if (mine) sel = mine.id;
    }
  }
  if (sel && !v.units.find((u) => u.id === sel)) sel = null;
  if (echoSel && !(sel && v.units.some((u) => u.templ === "echo" && u.owner === sel))) echoSel = false;
  // entering a new room: show its entrance card (not when simply reloading the page mid-fight)
  const roomKey = v.room ? `${v.delve?.index ?? 0}|${v.room.name}` : "";
  if (roomKey !== lastRoomKey) {
    if (v.room && (lastRoomKey !== null || v.phase === "setup")) showSplash(v);
    lastRoomKey = roomKey;
  }
  try { renderAll(); } catch (e) { console.error("renderAll failed", e); toast("UI error: " + (e as Error).message); }
  // The first time the sword eats a kind of gem, whoever is playing Knife Handle is told what it does.
  for (const e of events) if (e.t === "gemLearned" && GEM_INFO[e.gem as GemType] && (mine.includes(e.id) || (me.role === "dm" && v.lobby?.taken[e.id] === "DM"))) {
    const gi = GEM_INFO[e.gem as GemType];
    ask(`<span style="color:${gi.color}">◆</span> ${gi.name}: first taste`, `${gi.blurb}<br/>Every sword hit (and every blow from the echo) adds <b>${gi.dice} ${gi.type}</b> until this room is done. The gem picker will show this from now on.`, [{ label: "Got it", cls: "go" }]);
  }
}

let lastRoomKey: string | null = null;
let splashTimer: number | undefined;
function showSplash(v: View) {
  const el = $("splash");
  const biome = biomeOf(v.room!.name);
  const pic = (v.delve?.site ? artUrl("splash_" + v.delve.site) : undefined) ?? artUrl("splash_" + biome); // (a surface place's own picture, else its look's)
  el.style.backgroundImage = pic ? `url('${pic}')` : "radial-gradient(ellipse at center, #2a1210, #050303)";
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
  el.innerHTML = `<div class="txt"><div class="where">${v.delve?.site && v.delve.rooms === 1 ? "" : `Room ${(v.delve?.index ?? 0) + 1} of ${v.delve?.rooms ?? "?"} &middot; `}${BIOME_INFO[biome].label}</div><div class="name">${esc(v.room!.name)}</div><div class="skip">click to continue</div></div>`;
  el.classList.remove("show");
  void el.offsetWidth; // restart the fade animation
  el.classList.add("show");
  clearTimeout(splashTimer);
  splashTimer = window.setTimeout(() => el.classList.remove("show"), 3600);
  el.onclick = () => { clearTimeout(splashTimer); el.classList.remove("show"); };
}

// Safety net: ask the server for a fresh view whenever the tab wakes up and every few seconds.
document.addEventListener("visibilitychange", () => { if (!document.hidden) send({ type: "sync" }); });
window.addEventListener("focus", () => send({ type: "sync" }));
setInterval(() => send({ type: "sync" }), 6000);

// ============================================================== helpers
const unitsById = () => new Map((view?.units ?? []).map((u) => [u.id, u]));
const selUnit = () => (sel ? view?.units.find((u) => u.id === sel) ?? null : null);
/** A hero somebody plays: not an echo, not the hired dragon, not one of Muddle's spirits (which go by themselves). */
const isHeroV = (u: ViewUnit) => u.side === "hero" && u.templ !== "echo" && u.hiredLeft === undefined && !isSpiritTempl(u.templ);
/** The kind of ground under a tile's code in the view, as the rules name it (for `canStandOn`). */
const terrainOf = (code: string) => (({ w: "wall", c: "climb", p: "pit", d: "dune" }) as Record<string, string>)[code] ?? "floor";

function controllable(u: ViewUnit | null | undefined): boolean {
  if (!u || !view) return false;
  if (u.down) return false;
  if (me.role === "dm") {
    if (u.side === "enemy") return view.phase === "dm" && !u.isObject;
    return u.templ !== "echo" && !isSpiritTempl(u.templ) && view.phase === "players" && !u.done; // the DM may run any hero (nobody steers a spirit)
  }
  if (me.role === "player") return mine.includes(u.id) && view.phase === "players" && !u.done;
  return false;
}

function tileCode(x: number, y: number): string {
  if (!view?.room) return "w";
  const r = view.room;
  if (x < 0 || y < 0 || x >= r.w || y >= r.h) return "w";
  return r.tiles[y * r.w + x];
}
const blocksSight = (c: string) => c === "w" || c === "c";
function losC(a: Pos, b: Pos): boolean {
  let x0 = a.x, y0 = a.y;
  const dx = Math.abs(b.x - x0), dy = Math.abs(b.y - y0);
  const sx = x0 < b.x ? 1 : -1, sy = y0 < b.y ? 1 : -1;
  let err = dx - dy;
  while (!(x0 === b.x && y0 === b.y)) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    if (x0 === b.x && y0 === b.y) break;
    if (blocksSight(tileCode(x0, y0))) return false;
  }
  return true;
}
const dist = (a: Pos, b: Pos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

function stepCostC(u: ViewUnit, x: number, y: number): number {
  const c = tileCode(x, y);
  if (c === "?" ) return Infinity;
  const flyer = u.tags.includes("flying");
  const climber = u.tags.includes("climber");
  if (u.burrowed) return c === "w" || c === "c" || (u.tags.includes("sandswim") && c !== "d") ? Infinity : 1; // (under the sand: only through open sand)
  let base = 1;
  switch (c) {
    case "w": return Infinity;
    case "c": if (!climber) return Infinity; break;
    case "p": if (!flyer) return Infinity; break;
    case "d": if (!flyer && !u.tags.includes("sandswim")) return Infinity; break; // the open sand of the Dune Sea
    case "r": base = flyer ? 1 : 2; break;
    case "q": base = flyer || climber ? 1 : 2; break;
  }
  if (flyer) return base;
  // a hero's plant spells on the ground (the same rule as the server's stepCost)
  for (const f of view!.room!.fx) {
    const z = ZONES[f.kind];
    if (z && f.pos.x === x && f.pos.y === y && !(z.foesOnly && u.side === "hero")) base = Math.max(base, z.cost);
  }
  return base;
}

/** Where this unit can walk this move, each tile by the way it would take: the server's own rules (shared/path.ts). */
function reachC(u: ViewUnit): Map<number, PathNode> {
  const r = view!.room!;
  const blockers = view!.units.filter((o) => o.id !== u.id && !o.down && !o.burrowed && o.templ !== "echo");
  const blocked = (x: number, y: number) => blockers.some((o) => o.pos.x === x && o.pos.y === y && (o.isObject || o.side !== u.side));
  const flyer = u.tags.includes("flying");
  const onFoot = !u.burrowed && !flyer;
  const sore = new Set<number>();
  if (onFoot) {
    for (const f of r.fx) if (f.kind === "acidpool") sore.add(f.pos.y * r.w + f.pos.x);
    if (u.side === "hero") for (const t of r.traps) if (t.revealed) sore.add(t.pos.y * r.w + t.pos.x);
  }
  const hot = onFoot && !u.tags.includes("fireborn") && (u.resist?.fire ?? 1) !== 0;
  return findReach({
    w: r.w, h: r.h, start: u.pos.y * r.w + u.pos.x, budget: u.moveLeft,
    step: (x, y) => stepCostC(u, x, y),
    blocked,
    hazard: (i) => onFoot && (sore.has(i) || r.tiles[i] === "a" || (hot && r.tiles[i] === "l")),
    stops: (i) => !u.burrowed && r.tiles[i] === "q" && !flyer && !u.tags.includes("climber"),
  });
}

function occupied(p: Pos, except?: string) {
  return view!.units.some((o) => o.id !== except && !o.down && !o.burrowed && o.pos.x === p.x && o.pos.y === p.y);
}

function abilityOrigin(u: ViewUnit, def: AbilityDef): Pos | null {
  if (def.id === "echoStrike") {
    const e = view!.units.find((x) => x.templ === "echo" && x.owner === u.id);
    return e ? e.pos : null;
  }
  return u.pos;
}

function usesLeft(u: ViewUnit, def: AbilityDef): number | null {
  if (!def.uses) return null;
  return u.uses?.[def.param?.group ?? def.id] ?? 0;
}

function abilityUsable(u: ViewUnit, def: AbilityDef): string | null {
  if (!controllable(u)) return "Not your turn";
  if (def.uses && (usesLeft(u, def) ?? 0) <= 0) return "No uses left";
  if (def.param?.glitch && u.hp > u.maxHp * GLITCH_ACT) return "Unlocks below a third of its health";
  if (def.kind === "program") {
    const prog = u.program ?? [];
    if (prog.length >= PROGRAM_SLOTS) return "Program is full (Rewrite to change it)";
    if (def.param?.op !== "beam" && prog.some((i) => i.id === def.id)) return "Already queued";
    if (u.actions <= 0) return "Both instructions are written";
  }
  if (def.kind === "progClear" && !u.program?.length) return "Nothing queued yet";
  if (def.kind === "recycle" && view!.inventory.reagents <= 0) return "No reagents in the pack";
  if (def.kind === "jump") {
    if (u.jumped) return "One leap a turn";
    if (u.status.restrained) return "Restrained";
    if (u.moveLeft <= 0) return "No movement left";
  }
  if (def.kind === "eyeRay" && u.raysUsed?.includes(def.id)) return "This head has fired this turn";
  if (def.kind === "hurl") {
    if (u.status.restrained) return "Restrained";
    if (!view!.units.some((x) => x.side !== u.side && !x.down && !x.burrowed && !x.isObject && x.templ !== "echo" && !x.tags.includes("boss") && dist(x.pos, u.pos) <= 1)) return "Nothing beside you to pick up";
  }
  if (def.kind === "heedless" && u.status.heedless) return "Already heedless";
  if (def.kind === "haulOut" && !view!.units.some((x) => x.side !== u.side && x.burrowed && !x.down && dist(x.pos, u.pos) <= def.range)) return "Nothing burrowed beside you";
  if (def.kind === "whirl" && !view!.units.some((x) => x.side !== u.side && !x.down && !x.burrowed && !x.isObject && x.templ !== "echo" && dist(x.pos, u.pos) <= 1)) return "Nothing beside you to cut";
  if (def.uses && u.side === "hero" && u.status.gazed) return "Under the Rotting Gaze";
  if (u.status.asleep) return "Asleep";
  if (def.cost === "action" && u.actions <= 0) return def.id === "dashAll" ? "No attacks left to trade" : def.param?.allActions ? "No attacks left" : "No action left";
  if ((def.id === "dashAll" || def.kind === "dive") && u.status.restrained) return "Restrained";
  if (def.kind === "mount" && u.mounted) return "Already riding";
  if (def.kind === "dive" && !u.mounted) return "Only from Bill's back";
  if (def.kind === "guard" && !view!.units.some((x) => x.templ === "spiritpack" && x.owner === u.id)) return "Call a pack first (Conjure Animals)";
  const echoMove = def.id === "echoPlace" && view!.units.some((x) => x.templ === "echo" && x.owner === u.id);
  if (def.cost === "bonus" && u.bonus <= 0 && !echoMove) return "No bonus action left";
  if (def.cost === "free" && u.free <= 0) return "No free action left";
  if (def.id === "echoStrike" && !abilityOrigin(u, def)) return "Place an echo first";
  if (def.id === "swap" && !view!.units.some((x) => x.templ === "echo" && x.owner === u.id)) return "Place an echo first";
  if (def.id === "hide" && view!.units.some((x) => x.side !== u.side && !x.down && !x.burrowed && dist(x.pos, u.pos) <= 1)) return "Enemy next to you";
  if (def.id === "feed") {
    const gems = view!.inventory.gems;
    if (!GEM_TYPES.some((g) => gems[g] > 0)) return "No gems";
  }
  return null;
}

/** The room as the Warden's shapes need it (the same code the server locks them with). */
const clientGrid: Grid = {
  solid: (x, y) => { const c = tileCode(x, y); return c === "w" || c === "?"; },
  tall: (x, y) => tileCode(x, y) === "c",
  pit: (x, y) => tileCode(x, y) === "p",
  sand: (x, y) => tileCode(x, y) === "d",
};
/** Where the Warden will stand when a new instruction is measured: the end of a queued March, else where it is. */
const programFrom = (u: ViewUnit) => programOrigin(u.pos, u.program);
/** The tiles a click can aim an instruction at: the four lines for Beam and March, open floor in reach for Assemble. */
function programTargets(u: ViewUnit, def: AbilityDef): { range: Set<number>; targets: Set<number> } {
  const r = view!.room!, set = new Set<number>(), from = programFrom(u), op = def.param.op;
  const add = (p: Pos) => { if (p.x >= 0 && p.y >= 0 && p.x < r.w && p.y < r.h) set.add(p.y * r.w + p.x); };
  if (op === "beam" || op === "march") {
    for (const d of DIRS) {
      const sh = programShape(op, def.param, from, { x: from.x + d.x, y: from.y + d.y }, clientGrid);
      if (typeof sh !== "string") sh.tiles.forEach(add);
    }
  } else if (op === "assemble") {
    const R0 = def.param.range ?? 3;
    for (let y = from.y - R0; y <= from.y + R0; y++) for (let x = from.x - R0; x <= from.x + R0; x++) if (typeof programShape(op, def.param, from, { x, y }, clientGrid) !== "string") add({ x, y });
  }
  return { range: set, targets: set };
}
/** An instruction's tiles as the board's area marker, in the colour of the slot it would take. */
function programAoe(u: ViewUnit, def: AbilityDef, target?: Pos): Ui["aoe"] {
  const sh = programShape(def.param.op, def.param, programFrom(u), target, clientGrid);
  if (typeof sh === "string" || !sh.tiles.length) return null;
  return { center: u.pos, radius: 0, tiles: sh.tiles, color: PROGRAM_COL[(u.program?.length ?? 0) % PROGRAM_COL.length], side: "enemy", mark: "foes" };
}
/** What every Warden has announced, for the board: one entry per instruction whose tiles this viewer may know. */
function programsUi(): NonNullable<Ui["programs"]> {
  const out: NonNullable<Ui["programs"]> = [];
  for (const p of view?.programs ?? []) p.slots.forEach((sl, i) => {
    if (sl.tiles?.length) out.push({ tiles: sl.tiles, slot: i, label: (sl.name ?? "?").toUpperCase() + (sl.hidden ? " · hidden from players" : "") });
  });
  return out;
}
/** An instruction as a few words: "BEAM west", or "???" when the hive has scrambled it. */
const slotText = (sl: { name?: string; dir?: number; hidden?: boolean }, forDm: boolean) =>
  sl.hidden && !forDm ? "???" : (sl.name ?? "?").toUpperCase() + (sl.dir !== undefined ? " " + DIR_NAMES[sl.dir] : "") + (sl.hidden ? " (players see ???)" : "");

/** Borc's Sunbeam: the tiles one of its four beams would cover (the same lanes the server burns). */
function sunbeamTiles(u: ViewUnit, def: AbilityDef, dir: number): Pos[] { return laneTiles(lineFrom(u, def), dir, clientGrid, def.param?.half ?? 1, def.param?.len); }
/** Abilities aimed by picking one of four directions: a band of lanes out from whoever uses it (a beam, a gun, the efreet's wave, the Auditor's gaze). */
const isBand = (def: AbilityDef) => def.kind === "sunbeam" || def.kind === "gunLine" || def.kind === "wave" || def.kind === "gaze";
/** Where a line ability starts: the hero, or (the ship's swivel gun) the gun itself. */
const lineFrom = (u: ViewUnit, def: AbilityDef): Pos => (def.param?.origin === "gun" && view?.room?.gun) || u.pos;
/** The arcanomechanic grappling hook: every tile the hero could swing to (shared/grapple.ts, the server's own rule). */
function grappleTargets(u: ViewUnit): { range: Set<number>; targets: Set<number> } {
  const spots = grappleSpots(u.pos, viewGrappleGrid(view!.room!, view!.units, u.tags));
  const set = new Set(spots.keys());
  return { range: set, targets: set };
}
/** Everything any of the four beams could reach: click inside one to pick that direction. */
function sunbeamTargets(u: ViewUnit, def: AbilityDef): { range: Set<number>; targets: Set<number> } {
  const r = view!.room!, set = new Set<number>();
  for (let d = 0; d < 4; d++) for (const p of sunbeamTiles(u, def, d)) set.add(p.y * r.w + p.x);
  return { range: set, targets: set };
}
/** A blue dragon's breath (and the Stormglass Scale): the engine's breathTiles, worked out from what the client sees. */
function breathLineC(from: Pos, to: Pos, len: number): Pos[] {
  const dx = to.x - from.x, dy = to.y - from.y, m = Math.max(Math.abs(dx), Math.abs(dy));
  if (!m) return [];
  const far = { x: from.x + Math.round((dx * len) / m), y: from.y + Math.round((dy * len) / m) };
  const out: Pos[] = [];
  for (const p of [...between(from, far), far]) {
    const c = p.x < 0 || p.y < 0 || p.x >= view!.room!.w || p.y >= view!.room!.h ? "w" : tileCode(p.x, p.y);
    if (c === "w" || c === "c") break;
    out.push(p);
  }
  return out;
}
function sunbeamAoe(u: ViewUnit, def: AbilityDef, toward: Pos): Ui["aoe"] {
  const from = lineFrom(u, def);
  const tiles = sunbeamTiles(u, def, dirToward(from, toward));
  return tiles.length ? { center: from, radius: 0, tiles, color: def.param?.color ?? "#ffd86a", side: u.side, mark: "foes" } : null;
}

/**
 * Sutha's Hurl is aimed in two clicks: first an enemy beside her that is not a boss, then where it goes. That is another
 * enemy she can see, an empty tile she can see (a pit or open sand is one), or a wall with a clear tile at its foot,
 * within the ability's range: 2 tiles for a heavy thing. (The engine has the last word on all of it.)
 */
function hurlReach(def: AbilityDef, first: string | undefined): number {
  const held = first ? view!.units.find((o) => o.id === first) : undefined;
  return !first ? 1 : held && isHeavy(held.tags) ? Math.min(def.param?.heavy ?? 2, def.range) : def.range;
}
function hurlTargets(u: ViewUnit, def: AbilityDef): { range: Set<number>; targets: Set<number> } {
  const r = view!.room!, range = new Set<number>(), targets = new Set<number>();
  const first = armed?.ability === def.id ? armed.first : undefined;
  const held = first ? view!.units.find((o) => o.id === first) : undefined;
  const reach = hurlReach(def, first);
  const isWall = (c: string) => c === "w" || c === "c";
  // a tile she could put it down on: known floor in reach and in sight, with nobody on it (or where it stands now)
  const clear = (x: number, y: number) => x >= 0 && y >= 0 && x < r.w && y < r.h && !isWall(tileCode(x, y)) && tileCode(x, y) !== "?"
    && dist(u.pos, { x, y }) <= reach && losC(u.pos, { x, y }) && (!occupied({ x, y }, first) || (held?.pos.x === x && held?.pos.y === y)) && !(x === u.pos.x && y === u.pos.y);
  for (let y = u.pos.y - reach; y <= u.pos.y + reach; y++)
    for (let x = u.pos.x - reach; x <= u.pos.x + reach; x++) {
      if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
      const code = tileCode(x, y);
      if (code === "?") continue;
      const i = y * r.w + x;
      if (isWall(code)) {
        // a wall to throw it into: there must be somewhere at its foot for it to come down
        if (!first) continue;
        let foot = false;
        for (let dy = -1; dy <= 1 && !foot; dy++) for (let dx = -1; dx <= 1 && !foot; dx++) if ((dx || dy) && clear(x + dx, y + dy) && code2ok(tileCode(x + dx, y + dy))) foot = true;
        if (foot) { range.add(i); targets.add(i); }
        continue;
      }
      if (first && !losC(u.pos, { x, y })) continue;
      range.add(i);
      const here = view!.units.find((o) => o.pos.x === x && o.pos.y === y && o.side !== u.side && !o.burrowed && !o.down && o.templ !== "echo");
      if (!first) { if (here && !here.isObject && !here.tags.includes("boss")) targets.add(i); continue; }
      if (here ? here.id !== first : clear(x, y) && !(held?.pos.x === x && held?.pos.y === y)) targets.add(i);
    }
  return { range, targets };
}
/** Solid ground (not a pit, not open sand): what the foot of a wall must be for something to be thrown against it. */
const code2ok = (c: string) => c !== "p" && c !== "d";

function validTargetTiles(u: ViewUnit, def: AbilityDef): { range: Set<number>; targets: Set<number> } {
  if (def.kind === "program") return programTargets(u, def);
  if (isBand(def)) return sunbeamTargets(u, def);
  if (def.kind === "grapple") return grappleTargets(u);
  if (def.kind === "hurl") return hurlTargets(u, def);
  const r = view!.room!;
  const range = new Set<number>(), targets = new Set<number>();
  const origin = abilityOrigin(u, def);
  if (!origin) return { range, targets };
  const maxR = def.range;
  for (let y = origin.y - maxR; y <= origin.y + maxR; y++)
    for (let x = origin.x - maxR; x <= origin.x + maxR; x++) {
      if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
      const code = tileCode(x, y);
      const at = view!.units.filter((o) => o.pos.x === x && o.pos.y === y && !o.burrowed && o.templ !== "echo");
      // rock is never a target, except a tall wall with somebody standing on it (Zaxon can be healed, or attacked, up there)
      // (and Zaxon's Translocate, which can set him down on top of one)
      if (code === "?" || (code === "w") || (code === "c" && !at.length && def.kind !== "translocate" && def.kind !== "shape")) continue;
      if (def.needsLos && !losC(origin, { x, y })) continue;
      const i = y * r.w + x;
      range.add(i);
      const here = at.find((o) => !o.down) ?? at[0];
      // a fallen ally may lie under a monster. (Guard, Living Weapon and Lifebloom are for heroes: not for a spirit.)
      const friend = at.find((o) => o.side === u.side && (!["guard", "enliven", "bloom"].includes(def.kind) || isHeroV(o)));
      const enemyOfMe = (o: ViewUnit) => o.side !== u.side;
      if (def.target === "enemy" && here && enemyOfMe(here) && !here.down) targets.add(i);
      else if ((def.target === "ally" || def.target === "allyOrSelf") && friend) targets.add(i);
      else if (def.target === "downedAlly" && friend?.down) targets.add(i);
      else if (def.target === "tile") {
        if (def.kind === "echoPlace" && (occupied({ x, y }) || code === "p" || code === "d")) continue;
        if (def.kind === "tunnel" && code !== "m") continue;
        if ((def.kind === "breathLine" || def.kind === "glassRoad") && x === origin.x && y === origin.y) continue;
        // Entheranax comes up on an open tile the party can see
        if (def.kind === "callDragon" && (occupied({ x, y }) || code === "c" || !view!.room!.visible.includes(i))) continue;
        // Translocate: an open tile in sight, with nobody on it, that he can stand on
        if (def.kind === "translocate" && (occupied({ x, y }) || at.length || code === "p" || code === "d" || (x === origin.x && y === origin.y) || !view!.room!.visible.includes(i))) continue;
        // Knife Handle's leap: an open spot he can stand on, no farther than the movement he has left
        if (def.kind === "jump" && (occupied({ x, y }) || at.length || code === "p" || code === "d" || code === "c" || (x === origin.x && y === origin.y) || dist(origin, { x, y }) > u.moveLeft)) continue;
        // A change of shape that comes with a leap or a set-down: his own tile to stay, or a free tile the new shape can stand on
        if (def.kind === "shape") {
          const stay = x === origin.x && y === origin.y;
          if (!stay && (u.status.restrained || u.status.rooted || occupied({ x, y }) || at.length)) continue;
          if (!canStandOn(tagsInShape(u, def.param?.form || undefined, !!def.param?.mounted), terrainOf(code))) continue;
        }
        targets.add(i);
      }
    }
  return { range, targets };
}

// ============================================================== input
const cv = $("cv") as HTMLCanvasElement;
function eventTile(e: MouseEvent): Pos | null {
  if (!layout || !view?.room) return null;
  const rect = cv.getBoundingClientRect();
  const x = Math.floor((e.clientX - rect.left - layout.ox) / layout.ts);
  const y = Math.floor((e.clientY - rect.top - layout.oy) / layout.ts);
  if (x < 0 || y < 0 || x >= view.room.w || y >= view.room.h) return null;
  return { x, y };
}

cv.addEventListener("mousemove", (e) => {
  if (lastPointer === "touch") return; // (a tap's pretend mouse event: the tap itself decides what is previewed)
  hoverTile = eventTile(e);
  mouse = { x: e.clientX, y: e.clientY };
  updateTip();
});
cv.addEventListener("mouseleave", () => { hoverTile = null; updateTip(); });
cv.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (lastPointer === "touch") return; // a long press on a tablet is not a right-click: it must not throw away what is armed
  // right-click cancels what is armed; with nothing armed, the DM's right-click lets go of the selected unit
  if (!armed && !placing && !echoSel && me.role === "dm" && sel) { select(null); renderAll(); return; }
  armed = null; placing = null; echoSel = false; renderBottom(); renderRight();
});
cv.addEventListener("click", (e) => {
  if (!view?.room) return;
  const p = eventTile(e);
  if (!p) return;
  if (lastPointer === "touch") {
    if (dragged) { dragged = false; return; } // the end of a drag or a pinch is not a tap
    if (!pingMode && !tapSelects(p)) {
      const key = tapKey(p);
      if (tapPending !== key) { // the first tap only shows: the card, the path, the blast
        tapPending = key; hoverTile = p; mouse = { x: e.clientX, y: e.clientY };
        updateTip();
        return;
      }
    }
    tapPending = null; hoverTile = null; updateTip();
  }
  if (e.altKey || pingMode) return pingTile(p); // a ping never moves, attacks or places anything
  sfx("click");
  if (placing) return handlePlace(p);
  if (view.phase === "setup" && setupClick(p)) return;
  const u = selUnit();
  if (armed && u) return handleArmedClick(u, p);
  const idx = p.y * view.room.w + p.x;
  const here = view.units.find((o) => o.pos.x === p.x && o.pos.y === p.y && !o.burrowed && o.templ !== "echo");

  // 1. Clicking an echo selects it (you now act through the echo).
  const echoHere = !here ? view.units.find((o) => o.templ === "echo" && o.pos.x === p.x && o.pos.y === p.y) : undefined;
  if (echoHere) {
    const owner = view.units.find((o) => o.id === echoHere.owner);
    if (owner && (me.role === "dm" || mine.includes(owner.id))) {
      sel = owner.id; echoSel = true; armed = null;
      renderAll();
      return;
    }
  }

  // 2. Echo selected: tiles move it, enemies next to it get struck, clicking the hero goes back.
  const myEcho = u && u.side === "hero" ? view.units.find((o) => o.templ === "echo" && o.owner === u.id) : undefined;
  if (echoSel && u && myEcho) {
    if (!controllable(u)) { toast(u.done ? `${u.name}'s turn is over.` : "Not the heroes' turn."); return; }
    if (here && here.id === u.id) { echoSel = false; renderAll(); return; }
    if (here && here.side !== u.side && !here.down) {
      if (dist(myEcho.pos, here.pos) > 1) { toast("The echo must stand next to that enemy. Click a tile beside it to move the echo there first."); return; }
      const err = abilityUsable(u, ABILITIES["echoStrike"]);
      if (err) { toast("Echo Strike: " + err + "."); return; }
      send({ type: "action", action: { type: "ability", unit: u.id, ability: "echoStrike", targetUnit: here.id } });
      return;
    }
    if (!here) {
      if (!validTargetTiles(u, ABILITIES["echoPlace"]).targets.has(idx)) { toast(`The echo can't go there. It must stay within 8 tiles of ${u.name}, in sight, on open ground.`); return; }
      send({ type: "action", action: { type: "ability", unit: u.id, ability: "echoPlace", target: p } });
      return;
    }
  }

  // 3. Clicking a unit: an enemy gets attacked with your main attack, an ally of yours gets selected.
  if (here) {
    if (u && controllable(u) && here.side !== u.side && !here.down) { smartAttack(u, here); return; }
    if (me.role === "player") { if (mine.includes(here.id)) select(here.id); }
    else select(here.id); // (clicking the selected unit again keeps it selected: the DM lets go with Esc or a right-click)
    renderAll();
    return;
  }
  echoSel = false;
  // remains harvesting
  if (u && controllable(u) && u.side === "hero") {
    const rem = view.room.items.find((i) => i.kind === "remains" && i.pos.x === p.x && i.pos.y === p.y);
    if (rem && dist(rem.pos, u.pos) <= 1) {
      send({ type: "action", action: { type: "harvest", unit: u.id, item: rem.id } });
      return;
    }
  }
  // move
  if (u && controllable(u)) {
    if (u.moveLeft <= 0) {
      const why = Object.keys(u.status).filter((k) => ["restrained", "sunk", "prone", "slowed"].includes(k));
      toast("No movement left this turn" + (why.length ? " (" + why.join(", ") + ")" : "") + ".");
      return;
    }
    const map = reachC(u);
    if (!map.has(idx)) {
      const c = tileCode(p.x, p.y);
      if (c === "w" || c === "c" || c === "?") toast("Solid rock or unexplored.");
      else if (c === "p") toast("That's a pit.");
      else if (c === "d") toast("That is open sand. Nothing stands on it: it swallows whatever goes in.");
      else toast(`Too far: you have ${u.moveLeft} movement (rough ground costs 2).`);
      return;
    }
    if (occupied(p, u.id)) { toast("That tile is occupied."); return; }
    send({ type: "action", action: { type: "move", unit: u.id, to: p } });
  } else if (u && me.role === "player" && mine.includes(u.id) && view.phase === "players" && u.done) {
    toast(`${mine.length > 1 ? u.name + "'s" : "Your"} turn is over; wait for the hive.`);
  } else if (u && me.role === "player" && view.phase !== "players") {
    toast("The hive is moving.");
  }
});

/** Setup: a click picks up one of your heroes, or stands the one you hold on a square of the start box. False: not ours to handle. */
function setupClick(p: Pos): boolean {
  const v = view!;
  const box = v.room?.startBox ?? [];
  const inBox = box.some((q) => q.x === p.x && q.y === p.y);
  const mineToPlace = (o: ViewUnit) => o.side === "hero" && o.templ !== "echo" && o.hiredLeft === undefined && (me.role === "dm" || mine.includes(o.id));
  const here = v.units.find((o) => o.pos.x === p.x && o.pos.y === p.y && !o.burrowed && o.templ !== "echo");
  if (here && mineToPlace(here)) { select(here.id); renderAll(); return true; }
  const u = selUnit();
  if (!u || !mineToPlace(u) || !box.length) return false;
  if (!inBox) { if (me.role === "dm") return false; toast("Start inside the gold square."); return true; }
  if (partyReadyC()) { toast("The party is in position: the places are fixed now."); return true; }
  if (u.ready) { toast(`${u.name} is marked ready. Press Move again to change places.`); return true; }
  if (here) { toast("Someone is already standing there."); return true; }
  send({ type: "action", action: { type: "place", unit: u.id, to: p } });
  return true;
}
const setupHeroes = () => (view?.units ?? []).filter(isHeroV);
const partyReadyC = () => setupHeroes().length > 0 && setupHeroes().every((o) => o.ready);

/** Setup, the right panel: who has taken their place, and the Ready button for your own hero(es). */
function setupCard(): string {
  const v = view!;
  if (v.phase !== "setup" || !v.room?.startBox?.length) return "";
  const hs = setupHeroes();
  const ready = hs.filter((o) => o.ready).length;
  let h = `<div class="card" id="setupCard"><b>${partyReadyC() ? "The party is in position." : "Take your places."}</b>`;
  if (!partyReadyC()) h += `<div class="sub" style="margin:4px 0 6px">${me.role === "dm" ? "Players are placing their heroes in the gold square while you set up." : `${touchUi ? "Tap" : "Click"} a square inside the <b style="color:#e8c46a">gold square</b> to stand your hero there. Move as often as you like, then press <b>Ready</b>. Once everyone is ready the places are fixed.`}</div>`;
  h += `<div class="sub">` + hs.map((o) => {
    const own = me.role === "dm" || mine.includes(o.id);
    // The button says what pressing it does, and the words before it say how things stand. (Until 2026-12-22 the DM
    // saw only the button, so a hero who was ready read "Not ready".) The DM's button is a quiet one: it acts for a
    // player who is away, and must not look like the hero's state.
    const seated = me.role === "dm" && !mine.includes(o.id);
    const label = o.ready ? (seated ? "undo" : "Move again") : seated ? "mark ready" : "Ready";
    const btn = own && !partyReadyC() ? ` <button class="btn small${o.ready || seated ? "" : " go"}" data-ready="${o.id}" data-on="${o.ready ? "" : "1"}"${seated ? ' style="opacity:.75"' : ""}>${label}</button>` : "";
    const state = o.ready ? `<b style="color:#8fd14f">ready</b>` : `<span style="color:var(--dim)">choosing a place</span>`;
    return `<div style="margin:3px 0">${o.ready ? "✅" : "⏳"} ${escHtml(o.name)}: ${state}${btn}</div>`;
  }).join("") + `</div>`;
  if (me.role === "dm") h += `<div class="sub" style="margin-top:4px">${ready} of ${hs.length} ready.</div>`;
  return h + `</div>`;
}
function bindSetupCard(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("[data-ready]").forEach((b) => (b.onclick = () =>
    send({ type: "action", action: { type: "ready", unit: b.dataset.ready!, ready: b.dataset.on === "1" } })));
}

function handlePlace(p: Pos) {
  if (!placing) return;
  if (placing.kind === "spawn") send({ type: "dm", action: { type: "spawn", templ: placing.key, pos: p, ambush: ambushToggle } });
  else if (placing.kind === "trap") send({ type: "dm", action: { type: "trap", kind: placing.key, pos: p } });
  else if (placing.kind === "terrain") send({ type: "dm", action: { type: "terrain", kind: placing.key, pos: p } });
  else if (placing.kind === "treasure") send({ type: "dm", action: { type: "treasure", kind: placing.key, pos: p } });
  else if (placing.kind === "teleport") {
    if (sel) send({ type: "dm", action: { type: "moveUnit", id: sel, pos: p } });
    placing = null; renderRight();
  }
}

/** Clicking an enemy with nothing armed: use the first attack that can reach it. */
function smartAttack(u: ViewUnit, tgt: ViewUnit) {
  const idx = tgt.pos.y * view!.room!.w + tgt.pos.x;
  // (an attack that eats the whole turn, like Eldritch Blast, is never fired by a plain click: it is picked from the bar)
  const attacks = kitOf(u).abilities.map((id) => ABILITIES[id]).filter((d) => d && d.kind === "attack" && d.target === "enemy" && d.id !== "echoStrike" && !d.param?.allActions);
  let usable = 0;
  for (const def of attacks) {
    if (abilityUsable(u, def)) continue;
    usable++;
    if (validTargetTiles(u, def).targets.has(idx)) {
      send({ type: "action", action: { type: "ability", unit: u.id, ability: def.id, targetUnit: tgt.id } });
      return;
    }
  }
  if (!attacks.length) toast(`${u.name} has no direct attack. Pick an ability below.`);
  else if (!usable) toast(`${u.name} has no attack left this turn.`);
  else toast(`${tgt.name} is out of reach or out of sight. Move closer, or pick an ability below.`);
}

function handleArmedClick(u: ViewUnit, p: Pos) {
  const def = ABILITIES[armed!.ability];
  if (!def) return;
  const at = view!.units.filter((o) => o.pos.x === p.x && o.pos.y === p.y && !o.burrowed && o.templ !== "echo");
  const wantsFriend = def.target === "ally" || def.target === "allyOrSelf" || def.target === "downedAlly";
  const here = wantsFriend ? at.find((o) => o.side === u.side) : at.find((o) => !o.down) ?? at[0];
  const act: any = { type: "ability", unit: u.id, ability: def.id };
  // Only highlighted targets count; a miss-click keeps the ability armed instead of silently wasting it.
  if (!validTargetTiles(u, def).targets.has(p.y * view!.room!.w + p.x)) {
    toast(`${def.name}: that isn't a valid target. Click a highlighted one, or press Esc to cancel.`);
    return;
  }
  if (def.kind === "hurl") {
    // two clicks: what she picks up, then where it goes (another enemy, an empty tile, a wall, a pit, open sand)
    if (!armed!.first) {
      if (!here) { toast("Pick a unit."); return; }
      armed!.first = here.id;
      toast(`${here.name} is off the ground. Now click where to throw it: another enemy, an empty tile, a wall, a pit or open sand${isHeavy(here.tags) ? " (it is heavy: 2 tiles at most)" : ""}.`);
      renderBottom();
      return;
    }
    act.targetUnit = armed!.first;
    act.target = p;
  } else if (def.target === "enemy" || def.target === "ally" || def.target === "allyOrSelf" || def.target === "downedAlly") {
    if (!here) { toast("Pick a unit."); return; }
    act.targetUnit = here.id;
  } else if (def.target === "tile") act.target = p;
  send({ type: "action", action: act });
  armed = null;
  renderBottom();
}

// ------------------------------------------------------------- touch screens
/** What a tap on this tile means now; a second tap on it acts only if none of this has changed. */
function tapKey(p: Pos): string {
  const at = view?.units.filter((o) => o.pos.x === p.x && o.pos.y === p.y).map((o) => o.id).join(",") ?? "";
  return [p.x, p.y, at, sel, armed?.ability, armed?.first, echoSel, placing?.kind, placing?.key].join("|");
}
/** A tap that only picks up one of your own units goes through at once: there is nothing to preview. */
function tapSelects(p: Pos): boolean {
  if (!view?.room || armed || placing) return false;
  const u = selUnit();
  const here = view.units.find((o) => o.pos.x === p.x && o.pos.y === p.y && !o.burrowed && o.templ !== "echo");
  if (!here) {
    const echo = view.units.find((o) => o.templ === "echo" && o.pos.x === p.x && o.pos.y === p.y);
    const owner = echo && view.units.find((o) => o.id === echo.owner);
    return !!owner && (me.role === "dm" || mine.includes(owner.id)) && !(echoSel && u?.id === owner.id);
  }
  if (u && controllable(u) && here.side !== u.side && !here.down) return false; // that tap attacks
  return me.role === "dm" || mine.includes(here.id);
}
/** The line under the card after a first tap: what a second tap on the tile will do. */
function tapWhat(p: Pos): string {
  if (!view?.room) return "";
  const idx = p.y * view.room.w + p.x;
  if (placing) return placing.kind === "teleport" ? "Tap again to move it here." : `Tap again to place ${escHtml(placing.label)} here.`;
  const u = selUnit();
  if (view.phase === "setup") {
    const free = !view.units.some((o) => o.pos.x === p.x && o.pos.y === p.y && !o.burrowed && o.templ !== "echo");
    return u && (me.role === "dm" || mine.includes(u.id)) && !u.ready && free && view.room.startBox?.some((q) => q.x === p.x && q.y === p.y) ? `Tap again to stand ${escHtml(u.name)} here.` : "";
  }
  if (!u || !controllable(u)) return "";
  if (armed && armed.ability !== "feed") {
    const def = ABILITIES[armed.ability];
    return def && validTargetTiles(u, def).targets.has(idx) ? `Tap again: <b>${def.name}</b> here.` : "";
  }
  const here = view.units.find((o) => o.pos.x === p.x && o.pos.y === p.y && !o.burrowed && o.templ !== "echo");
  const myEcho = u.side === "hero" ? view.units.find((o) => o.templ === "echo" && o.owner === u.id) : undefined;
  if (echoSel && myEcho) return here ? (here.side !== u.side && !here.down && dist(myEcho.pos, here.pos) <= 1 ? "Tap again to strike it from the echo." : "") : validTargetTiles(u, ABILITIES["echoPlace"]).targets.has(idx) ? "Tap again to move the echo here." : "";
  if (here) return here.side !== u.side && !here.down ? "Tap again to attack." : "";
  if (u.side === "hero" && view.room.items.some((i) => i.kind === "remains" && i.pos.x === p.x && i.pos.y === p.y) && dist(p, u.pos) <= 1) return "Tap again to harvest.";
  return u.moveLeft > 0 && reachC(u).has(idx) && !occupied(p, u.id) ? "Tap again to move here." : "";
}
/** Esc, a right-click, or the Cancel button on a touch screen: drop what is armed (or, for the DM, let go of the unit). */
function cancelArmed() {
  if (!armed && !placing && !echoSel && !pingMode && me.role === "dm" && sel) { select(null); renderAll(); return; }
  armed = null; placing = null; echoSel = false; if (pingMode) setPing(false);
  tapPending = null; if (lastPointer === "touch") { hoverTile = null; updateTip(); }
  renderBottom(); renderRight();
}
function setTouchUi(on: boolean) {
  if (touchUi === on && document.body.classList.contains("touch") === on) return;
  touchUi = on;
  document.body.classList.toggle("touch", on);
  lastHint = ""; renderAll();
}

// One finger drags the board once it is pinched larger; two fingers pinch it. A tap is still a tap.
const fingers = new Map<number, { x: number; y: number }>();
let tapFrom: { x: number; y: number } | null = null;
let dragged = false;
cv.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "touch") return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { cv.setPointerCapture(e.pointerId); } catch {}
  if (fingers.size === 1) { tapFrom = { x: e.clientX, y: e.clientY }; dragged = false; }
  else dragged = true;
});
cv.addEventListener("pointermove", (e) => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  const rect = cv.getBoundingClientRect();
  if (fingers.size >= 2) {
    const [a, b] = [...fingers.entries()].slice(0, 2);
    const other = a[0] === e.pointerId ? b[1] : b[0] === e.pointerId ? a[1] : null;
    if (other) {
      const d0 = Math.hypot(was.x - other.x, was.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      const m0x = (was.x + other.x) / 2 - rect.left, m0y = (was.y + other.y) / 2 - rect.top;
      const m1x = (e.clientX + other.x) / 2 - rect.left, m1y = (e.clientY + other.y) / 2 - rect.top;
      const k = Math.max(1, Math.min(4, zoom.k * (d0 > 0 ? d1 / d0 : 1)));
      const s = k / zoom.k;
      if (k <= 1.01) { zoom.k = 1; zoom.tx = 0; zoom.ty = 0; }
      else { zoom.tx = m1x - s * (m0x - zoom.tx); zoom.ty = m1y - s * (m0y - zoom.ty); zoom.k = k; }
    }
  } else {
    if (!dragged && tapFrom && Math.hypot(e.clientX - tapFrom.x, e.clientY - tapFrom.y) > 12) dragged = true;
    if (dragged && zoom.k > 1.01) { zoom.tx += e.clientX - was.x; zoom.ty += e.clientY - was.y; }
  }
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
const fingerUp = (e: PointerEvent) => { fingers.delete(e.pointerId); };
cv.addEventListener("pointerup", fingerUp);
cv.addEventListener("pointercancel", (e) => { fingerUp(e); dragged = false; });

// Anywhere on the page: learn whether this is a finger or a mouse, and let a long press on a button show its card.
let pressTimer: number | undefined, pressAt: { x: number; y: number } | null = null, pressShown = false, swallowClickUntil = 0;
document.addEventListener("pointerdown", (e) => {
  lastPointer = e.pointerType;
  if (e.pointerType !== "touch") return;
  if (!touchUi) setTouchUi(true);
  // a new touch puts away the card a long press showed, and the board's preview when the tap is somewhere else
  if (uiMouse) { uiMouse = null; updateUiTip(); }
  if (e.target !== cv && hoverTile) { hoverTile = null; tapPending = null; updateTip(); }
  pressShown = false; clearTimeout(pressTimer); pressAt = null;
  if (!tipTarget(e.clientX, e.clientY)) return;
  pressAt = { x: e.clientX, y: e.clientY };
  pressTimer = window.setTimeout(() => { if (!pressAt) return; uiMouse = { ...pressAt }; pressShown = true; updateUiTip(); }, 420);
}, true);
document.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse" || lastPointer === "mouse") { if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 12) { clearTimeout(pressTimer); pressAt = null; } return; }
  lastPointer = "mouse"; // a real mouse after a finger (a laptop with a touch screen): back to the mouse's ways
  if (touchUi) setTouchUi(false);
}, true);
const pressEnd = () => { clearTimeout(pressTimer); pressAt = null; if (pressShown) swallowClickUntil = performance.now() + 700; pressShown = false; };
document.addEventListener("pointerup", pressEnd, true);
document.addEventListener("pointercancel", pressEnd, true);
// the tap that ends a long press only showed the card: it must not also press the button
document.addEventListener("click", (e) => { if (performance.now() < swallowClickUntil) { swallowClickUntil = 0; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener("contextmenu", (e) => {
  if (lastPointer === "touch" && !(e.target as HTMLElement)?.closest?.("input, textarea")) e.preventDefault(); // no copy/save menu over a held button
});
if (touchUi) document.body.classList.add("touch");

window.addEventListener("keydown", (e) => {
  if (askOpen()) { // no hotkeys reach the game behind a question
    if (e.key === "Escape") closeAsk();
    else if (endTurnAsk && (e.key.toLowerCase() === "e" || e.key === "Enter") && !e.repeat) { const go = endTurnAsk; closeAsk(); go(); }
    return;
  }
  // typing in a box (a name, a lore card's text or notes) is never a hotkey
  if (["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable) return;
  if (e.key === "Escape") {
    // Esc cancels what is armed. With nothing to cancel, the DM's Esc lets go of the selected unit.
    cancelArmed(); return;
  }
  if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.metaKey && view && (view.phase === "map" || view.phase === "chart" || view.room) && me.role !== "spectator") { setPing(!pingMode); return; }
  const u = selUnit();
  if (!u || !view) return;
  if (e.key.toLowerCase() === "e" && controllable(u)) endTurn(u);
  const n = parseInt(e.key, 10);
  if (n >= 0 && n <= 9 && controllable(u)) {
    const ids = kitOf(u).abilities;
    const def = ABILITIES[ids[n === 0 ? 9 : n - 1]]; // the tenth button answers to 0
    if (def) clickAbility(def);
  }
});

/** Set when the player ticked "stop asking" on the end-turn question (this browser only). */
let endTurnNoAsk = false;
try { endTurnNoAsk = localStorage.getItem("virband-endturn-noask") === "1"; } catch {}
/** The end-turn question is up: E or Enter answers it (so a deliberate E, E still takes one keystroke more). */
let endTurnAsk: (() => void) | null = null;
function endTurn(u: ViewUnit, sure = false) {
  // Ending with attacks still in hand is usually a slip (E sits next to the number keys), so ask first.
  if (!sure && !endTurnNoAsk && u.actions > 0) {
    const go = () => endTurn(u, true);
    ask(`End ${escHtml(u.name)}'s turn?`, `${u.actions === 1 ? "An attack is" : `${u.actions} attacks are`} still unused${u.moveLeft > 0 ? `, and ${u.moveLeft} movement` : ""}. Press <b>E</b> again or Enter to end the turn anyway.`, [
      { label: "End turn", cls: "go", fn: go },
      { label: "Keep playing", hint: "Esc" },
      { label: "End turn, stop asking", hint: "This browser won't ask again.", fn: () => { endTurnNoAsk = true; try { localStorage.setItem("virband-endturn-noask", "1"); } catch {} go(); } },
    ]);
    endTurnAsk = go;
    return;
  }
  endTurnAsk = null;
  if (me.role === "player") send({ type: "endHeroTurn", unit: u.id });
  else send({ type: "action", action: { type: "endTurn", unit: u.id } });
  armed = null;
}

/**
 * Feed Gem: Knife Handle picks which gem the sword eats. What a gem does is only shown once he has fed one of that kind
 * (the campaign remembers); until then it is a mystery, and the first taste tells him (2026-12-15, the DM's ask).
 */
function feedPicker(u: ViewUnit) {
  const v = view!;
  const known = v.gemsKnown ?? [];
  const have = GEM_TYPES.filter((g) => v.inventory.gems[g] > 0);
  const none = GEM_TYPES.filter((g) => !(v.inventory.gems[g] > 0));
  const now = u.imbue ? `The sword holds ${GEM_INFO[u.imbue as GemType].name} now; a new gem takes its place. ` : "";
  if (!have.length) return toast("The pack holds no gems.");
  ask(`Feed which gem to ${escHtml(u.name)}'s sword?`,
    `${now}It keeps that gem's power until the room is done.${none.length ? ` <span style="opacity:.7">(None in the pack: ${none.map((g) => GEM_INFO[g].name).join(", ")}.)</span>` : ""}`,
    [
      ...have.map((g) => ({
        label: `<span style="color:${GEM_INFO[g].color}">◆</span> ${GEM_INFO[g].name} ×${v.inventory.gems[g]}`,
        hint: known.includes(g) ? `${GEM_INFO[g].blurb} <span style="opacity:.7">+${GEM_INFO[g].dice} ${GEM_INFO[g].type} a hit.</span>` : `<i>Never tried.</i> Feed one to find out what it does.`,
        fn: () => send({ type: "action", action: { type: "ability", unit: u.id, ability: "feed", opt: g } }),
      })),
      { label: "Cancel", hint: "Esc" },
    ]);
}

/** The Prism of Changing: its wearer picks what their elemental damage comes out as. */
const ELEMENT_COL: Record<string, string> = { fire: "#ff8a3a", cold: "#9bdcff", lightning: "#ffe066", acid: "#9be04a", poison: "#7fc46a", radiant: "#fff3a8", necrotic: "#b07cff" };
function prismPicker(u: ViewUnit) {
  const pickEl = (el: string) => send({ type: "action", action: { type: "ability", unit: u.id, ability: "prismTune", opt: el } });
  ask(`Turn the Prism of Changing to which element?`,
    `Whatever fire, cold, lightning, acid, poison, radiant or necrotic damage ${escHtml(u.name)} deals comes out as the one chosen, until the prism is turned again. ${u.element ? `It is set to <b style="color:${ELEMENT_COL[u.element]}">${u.element}</b> now.` : "It is put away now."}`,
    [
      ...Object.keys(ELEMENT_COL).map((el) => ({ label: `<span style="color:${ELEMENT_COL[el]}">◆</span> ${el[0].toUpperCase() + el.slice(1)}`, hint: el === u.element ? "set now" : "", fn: () => pickEl(el) })),
      ...(u.element ? [{ label: "Put it away", hint: "your elements are your own again", fn: () => pickEl("off") }] : []),
      { label: "Cancel", hint: "Esc" },
    ]);
}

function clickAbility(def: AbilityDef) {
  const u = selUnit();
  if (!u) return;
  const err = abilityUsable(u, def);
  if (err) { toast(err); return; }
  placing = null;
  if (def.id === "feed") { armed = null; feedPicker(u); renderBottom(); return; }
  if (def.kind === "prism") { armed = null; prismPicker(u); renderBottom(); return; }
  if (def.target === "none" || def.target === "self") {
    send({ type: "action", action: { type: "ability", unit: u.id, ability: def.id } });
    armed = null;
    renderBottom();
    return;
  }
  armed = armed?.ability === def.id ? null : { ability: def.id };
  renderBottom();
}

// ============================================================== painted icons (3 x 3 sheets in the art folder)
const ICON_SHEETS: Record<string, string[]> = {
  icons1: ["sword", "echoStrike", "echoPlace", "swap", "feed", "shove", "rifle", "revolvers", "tripShot"],
  icons2: ["menaceShot", "precision", "hide", "dash", "frostbrand", "haste", "smite", "challenge", "pagecut"],
  icons3: ["fireball", "bindingPages", "lore", "healWord", "massHeal", "bless", "harvest", "tonic", "endturn"],
  // the Vir (the last five cells of icons6 are spare emblems)
  icons4: ["bite", "blade2", "acidSpit", "erupt", "burrow", "useTunnel", "rotBlessing", "maggotBolt", "brood"],
  icons5: ["rotBurst", "larvalBolt", "maul", "cleave3", "imp", "archer", "fiendClaws", "wail", "burstOpen"],
  icons6: ["hellfire", "acidLash", "eggBarrage", "echoCmd"],
  // the Dune Sea (2026-12-03): the party's relics and gear, then the things met on the sand
  icons7: ["grapple", "frostFlask", "swivelGun", "relicFlag", "hurlFlame", "relicGlass", "relicHide", "relicStride", "callEntheranax"],
  icons8: ["cutlass", "musket", "harpoon", "powderBomb", "thrownKnife", "sabre", "captainPistol", "rally", "priceOnHead"],
  icons9: ["broadside", "boardingSabre", "hydraBite", "fireBreath", "sandDive", "hatchlingBite", "yearlingBite", "efreetScimitar", "pillarOfFire"],
  icons10: ["dragonRend", "lightningBreath", "sandflight", "wyrmlingBite", "wyrmlingBreath", "koboldSpear", "koboldSnare", "fanaticGlaive", "fanaticBreath"],
  icons11: ["sentinelBlade", "mephitClaws", "xornClaws", "stoneSlam", "tremor", "magminTouch", "flameTouch", "hotSpear", "tailCoil"],
};
/** Abilities that show another one's picture: the same thing in other hands. */
const ICON_SAME: Record<string, string> = { dashAll: "dash", relicHurlFlame: "hurlFlame" };
/** CSS that shows one cell of a 3 x 3 sheet: a square from the middle of the cell (`keep` of its width), so the cell's border is cropped away. */
function cellStyle(sheet: string, i: number, keep = 0.86): string | null {
  const url = artUrl(sheet), g = sheetGrid(sheet);
  if (!url || !g || i < 0) return null;
  const cx = i % 3, cy = (i / 3) | 0;
  const side = Math.min(g.xs[cx + 1] - g.xs[cx], g.ys[cy + 1] - g.ys[cy]) * keep;
  const pos = (a: number, b: number) => ((((a + b) / 2 - side / 2) / (1 - side)) * 100).toFixed(2);
  const size = (100 / side).toFixed(1);
  return `background-image:url('${url}');background-size:${size}% ${size}%;background-position:${pos(g.xs[cx], g.xs[cx + 1])}% ${pos(g.ys[cy], g.ys[cy + 1])}%`;
}
/** CSS that shows the picture of an ability: its own file `icon_<id>` when the art folder has one, else its cell of an icon sheet. */
function iconStyle(id: string): string | null {
  const own = artUrl("icon_" + id.toLowerCase());
  if (own) return `background-image:url('${own}');background-size:108% 108%;background-position:center`;
  id = ICON_SAME[id] ?? id; // (everyone's Dash borrows the running boots until it has a picture of its own)
  for (const [sheet, ids] of Object.entries(ICON_SHEETS)) {
    const i = ids.indexOf(id);
    if (i >= 0) return cellStyle(sheet, i);
  }
  return null;
}
/** Small round picture for a button in the DM's spawn list, or "" when the art folder has nothing for it. */
const PAL_CELLS: Record<string, [string, number, number]> = {
  barbs: ["terrain", 4, 0.94], spores: ["terrain", 5, 0.94], collapse: ["terrain", 6, 0.94], rubble: ["terrain", 0, 0.94],
  gem: ["items", 0, 0.8], gold: ["items", 5, 0.8], reagent: ["items", 6, 0.8],
};
function palThumb(key: string): string {
  let st: string | null = null;
  if (TEMPLATES[key]) {
    const u = artUrl(key);
    if (u) st = `background-image:url('${u}');background-size:${TEMPLATES[key].tags?.includes("boss") ? "210%;background-position:center 14%" : "135%;background-position:center 22%"}`;
  } else if (PAL_CELLS[key]) {
    const [sheet, i, keep] = PAL_CELLS[key];
    st = cellStyle(sheet, i, keep);
  } else if (key === "quicksand" || key === "acidpool") {
    const u = artUrl(key === "acidpool" ? "acid" : "quicksand");
    if (u) st = `background-image:url('${u}');background-size:260%;background-position:center`;
  } else if (key === "vapor" && artUrl("terrain")) {
    // the gas cloud is drawn by the game, so its picture here is a small painted haze
    st = "background:radial-gradient(circle at 30% 36%, #d4e88acc 0, transparent 46%), radial-gradient(circle at 70% 58%, #9ab84ab0 0, transparent 50%), radial-gradient(circle at 44% 82%, #6a8a3499 0, transparent 44%), #10160a";
  }
  return st ? `<i class="th" style="${st}"></i>` : "";
}
/** Hover text for an ability. The Vir's abilities have no written description, so one is built from their numbers. */
function abilityTip(def: AbilityDef): string {
  if (def.desc) return def.desc;
  const p: any = def.param ?? {};
  const bits: string[] = [];
  if (def.kind === "attack") {
    bits.push(p.hits > 1 ? `${p.hits} attacks, ${p.dmg} ${p.type} each` : `${p.dmg} ${p.type}`);
    bits.push(p.ranged ? `range ${def.range}` : def.range > 1 ? `reach ${def.range}` : "melee");
    if (p.maneuver === "trip") bits.push("knocks prone");
    if (p.pull) bits.push(`drags its target ${p.pull} tiles toward it, into the open sand if that lies between`);
    if (p.eruptBonus) bits.push("+2d6 when erupting from below");
    if (p.corrode) bits.push("corrodes armor");
    if (p.pool) bits.push("leaves an acid pool");
  } else if (def.kind === "aoe" || def.kind === "aoeSelf") {
    bits.push(`${p.dmg} ${p.type} to everyone within ${def.radius ?? 2}`);
    bits.push(def.kind === "aoe" ? `range ${def.range}` : "centred on itself");
    if (p.dc) bits.push(`save DC ${p.dc} for half`);
    if (p.fright) bits.push("frightens on a failed save");
  } else if (def.kind === "heal") {
    bits.push(`heals an ally for ${p.dice}`, `range ${def.range}`);
  } else if (def.kind === "summon") {
    bits.push(`calls ${p.n} ${TEMPLATES[p.templ]?.name ?? p.templ}s`);
  } else if (def.kind === "eggs") {
    bits.push(`lobs ${p.n} egg sacs near the heroes`);
  }
  if (def.uses) bits.push(`${def.uses} uses per room`);
  bits.push(def.cost === "bonus" ? "bonus action" : def.cost === "action" ? "action" : "free");
  const s = bits.join(" · ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
/** A status as people read it: "restrained 2", or for a Vir in the earth spirit's grip (no count of rounds) "held". */
const statusText = (k: string, n: number, sep = " ") => (k === "asleep" ? "asleep: loses their turn unless hurt or shaken awake" : k === "charmed" ? "the hive's whisper: cannot attack the Auditor" : k === "gazed" ? "under the Rotting Gaze: nothing with limited uses works" : k === "raging" ? `raging${sep}${sep === "(" ? n + ")" : n}: half damage from all but psychic, harder blows, a third attack, cannot be held, slowed or frightened` : k === "heedless" ? "heedless: 4 better to hit and crits on 18+, and 4 easier to hit, until her next turn" : k === "blooded" ? `blood in the water${sep}${sep === "(" ? n + ")" : n}: Sutha's sword does 2d8 more to it and reckons its defense 4 lower` : k === "frenzied" ? `frenzied${sep}${sep === "(" ? n + ")" : n}: 2 better to hit` : k === "withdrawal" ? "royal jelly withdrawal: poisoned, 4 worse to hit" : k === "bounty" ? `a price on their head (${n}): every pirate 3 better to hit` : k === "thief" ? "a thief of the dragon's gold: he and his faithful 3 better to hit" : k === "lastStand" ? "will not fall: dies when its next turn is done" : k === "restrained" && n > 50 ? "held in the bear's hug" : k === "grabbed" ? "hugged by Muddle the bear: crushed each time the hive's turn begins, until it breaks out or he lets go" : k === "slowed" ? "slowed: 2 tiles less movement" : k === "livingWeapon" ? `living weapon${sep}${sep === "(" ? n + ")" : n}: ${ABILITIES.livingWeapon.param.dmg} more on every hit` : k === "lifebloom" ? `lifebloom${sep}${sep === "(" ? n + ")" : n}: +${ABILITIES.lifebloom.param.def} defense, and heals them if hurt under ${ABILITIES.lifebloom.param.under}%` : k === "moonlit" ? `moonlit: ${ABILITIES.silverBeam.param.moon.save} worse on its saves` : k === "marked" ? `silver mark${sep}${sep === "(" ? n + ")" : n}: the next friend of Borc's to hit it does ${ABILITIES.silverBeam.param.moon.mark} more` : k === "frostbitten" ? "stumps frozen" : k === "blinded" ? `blinded${sep}${sep === "(" ? n + ")" : n}: 4 worse to hit` : `${k}${sep}${sep === "(" ? n + ")" : n}`);
/** The hover card of an ability button: what it costs, how far it reaches, what it does, and why it is greyed out. */
function abilityCard(def: AbilityDef, u: ViewUnit | null, err: string | null, hotkey = ""): string {
  const ul = u ? usesLeft(u, def) : null;
  const bits: string[] = [];
  bits.push(def.kind === "program" ? `instruction: one of ${PROGRAM_SLOTS} a turn, runs when the hive's next turn begins` : def.param?.allActions ? "all your attacks" : def.cost === "action" ? (u && kitOf(u).actions > 1 && def.kind === "attack" ? "one attack" : "action") : def.cost === "bonus" ? "bonus action" : def.cost === "free" ? "free, once a turn" : "costs nothing");
  const key = def.param?.group ?? def.id;
  const more = (u?.gear ?? []).reduce((n, x) => n + (x.uses?.[key] ?? 0), 0); // extra uses from a boon
  if (def.uses) bits.push(ul !== null ? `${ul} of ${def.uses + more} left this ${def.perDelve ? "delve" : "room"}` : `${def.uses + more} a ${def.perDelve ? "delve" : "room"}`);
  // (a button a relic itself adds already says so in its own text)
  const gains = (u?.gear ?? []).filter((x) => x.abilities?.includes(def.id) && !u?.granted?.includes(def.id)).map((x) => `<div class="tgain ${x.kind}">${x.kind === "boon" ? "✦ Boon" : "◈ Relic"}: <b>${escHtml(x.name)}</b>. ${escHtml(x.text)}</div>`).join("");
  if (def.range && def.range < 30) bits.push((def.target === "none" || def.target === "self" ? "within " : "range ") + def.range);
  if (def.radius) bits.push(def.radius === 1 ? "3×3 area" : `area radius ${def.radius}`);
  if (def.needsLos) bits.push("needs line of sight");
  return `<b>${def.name}</b>${hotkey ? ` <span class="tkey">${hotkey}</span>` : ""}<div class="tmeta">${bits.join(" · ")}</div><div>${escHtml(abilityTip(def))}</div>` + gains +
    (err ? `<div class="twhy">Not now: ${escHtml(err)}.</div>` : "");
}
const tipAttr = (html: string) => ` data-tip="${escHtml(html)}"`;
function iconHtml(id: string, fallback: string): { cls: string; html: string } {
  const st = iconStyle(id);
  return st ? { cls: "haspic", html: `<span class="pic" style="${st}"></span>` } : { cls: "", html: `<span class="ico">${fallback}</span>` };
}

// ============================================================== panels
function chip(t: string, color?: string) {
  return `<span class="chip"${color ? ` style="color:${color};border-color:${color}55"` : ""}>${t}</span>`;
}

function renderTop() {
  const v = view;
  const room = v?.room;
  const phaseName: Record<string, string> = { lobby: "Lobby", setup: "Setup", players: "Heroes' Turn", dm: "The Hive Moves", cleared: "Cleared", delveEnd: "Delve Over" };
  if (v?.delve?.site) phaseName.dm = SITES[v.delve.site]?.turn ?? "Their Turn";
  let html = `<span class="title">VIRBAND</span>`;
  if (v?.delve && room) html += `<span class="pill">${v.delve.site && v.delve.rooms === 1 ? "" : `Room ${v.delve.index + 1}/${v.delve.rooms}: `}${room.name}</span>`;
  if (v && v.phase !== "lobby") html += `<span class="pill">${phaseName[v.phase] ?? v.phase}${v.round ? " · Round " + v.round : ""}</span>`;
  if (v?.delve?.wave && room && ["setup", "players", "dm"].includes(v.phase)) {
    // a fight in waves: which one is on the deck, and how long until the next comes whatever happens
    const w = v.delve.wave;
    const when = w.next === null ? "the last" : v.phase === "setup" ? "the next comes when this one is beaten, or after 4 rounds" : w.next <= 1 ? "THE NEXT COMES NEXT ROUND" : `the next in ${w.next} rounds, or sooner`;
    const tip = "The attackers come in " + w.of + " waves, each harder than the last. The next wave arrives as soon as the deck is clear of this one, or by itself when the count runs out, whatever still stands. Beat the last wave to win.";
    html += `<span class="pill" id="wavePill" title="${tip}" style="border-color:#8a6a2a;color:${w.next !== null && w.next <= 1 && v.phase !== "setup" ? "#ffcf7a" : "#d8c090"}">⚑ Wave ${w.n} of ${w.of}: ${w.name} · ${when}</span>`;
  }
  // Entheranax, called in: how many of the party's turns he has left
  const hired = v?.units.find((u) => u.hiredLeft);
  if (hired && room) html += `<span class="pill" id="hiredPill" title="The bargain: he fights for the party for four rounds, then goes. Any player may move him." style="border-color:#2a5a8a;color:#8fd8ff">🐉 ${hired.name}: ${hired.hiredLeft === 1 ? "his last turn" : hired.hiredLeft + " turns left"}</span>`;
  html += `<span class="grow"></span>`;
  if (v) {
    const inv = v.inventory;
    html += `<span class="pill" title="Gold">🪙 ${inv.gold.toLocaleString("en-US")}</span><span class="pill" title="Vir reagents">🧪 ${inv.reagents}</span>`;
    html += `<span class="pill" title="Gems">` + GEM_TYPES.map((g) => `<span style="color:${GEM_INFO[g].color}">◆</span>${inv.gems[g]}`).join(" ") + `</span>`;
  }
  if (v?.device && v.room && (v.phase === "setup" || v.phase === "players" || v.phase === "dm")) {
    // the Heart's last room: which conduits still stand, and when the device next pulses
    const d = v.device;
    const marks = d.conduits.map((c) => `<span style="color:${c.alive ? CONDUIT_LOOK[c.templ]?.color ?? "#ffcf7a" : "#5a5044"}">${c.alive ? CONDUIT_LOOK[c.templ]?.glyph ?? "◆" : "×"}</span>`).join(" ");
    const when = d.silent ? "silent" : v.phase === "setup" ? `surges every ${d.every} rounds` : d.next === 0 ? "SURGE THIS ROUND" : `surge in ${d.next} round${d.next === 1 ? "" : "s"}`;
    const tip = "The device at the Heart beams stolen time. Every " + d.every + " rounds it surges, and each conduit still standing adds its effect: " +
      d.conduits.map((c) => c.name + (c.alive ? "" : " (smashed)")).join(", ") + ". Hover a conduit on the board to read what it does. Smash all three and the Matriarch is cut off: slowed, and -2 defense.";
    html += `<span class="pill" title="${tip.replace(/"/g, "&quot;")}" style="border-color:#8a6a2a;color:${d.next === 0 && !d.silent ? "#ffcf7a" : "#d8c090"};${d.next === 0 && !d.silent ? "box-shadow:0 0 12px #e0a03a88" : ""}">⚙ Device ${marks} · ${when}</span>`;
  }
  if (v?.room && (v.phase === "players" || v.phase === "dm")) {
    for (const p of v.programs ?? []) {
      // what the Clockwork Warden has announced, in words as well as on the floor
      const isDm = me.role === "dm";
      const txt = p.slots.length ? p.slots.map((sl, i) => `<span style="color:${PROGRAM_COL[i % PROGRAM_COL.length]}">${i + 1} ${slotText(sl, isDm)}</span>`).join(" · ") : isDm ? "nothing queued yet" : v.phase === "dm" ? "writing its orders…" : "no orders";
      if (v.units.find((x) => x.id === p.id)?.templ === "gunCrew") { // the Commodore's guns: laid, or not yet
        html += `<span class="pill" title="Where the gun is laid is painted on the deck. It fires along that line when the pirates' next turn begins: 6d10 to everyone on it, pirates too. Kill the crew and the gun is silent." style="border-color:#8a6a2a;color:#ffcf7a">💥 Gun: ${p.slots.length ? "laid, fires when the pirates move" : v.phase === "dm" && !isDm ? "being laid…" : "not laid"}</span>`;
        continue;
      }
      const tip = `The ${p.name} announces what it will do. These instructions run, in this order, when the hive's next turn begins, on the tiles painted on the floor. ??? is one the hive has scrambled: it is not shown.`;
      html += `<span class="pill" title="${tip}" style="border-color:#8a6a2a;color:#d8c090">⚙ ${p.name.replace("Clockwork ", "")}: ${txt}</span>`;
    }
    for (const ph of v.units.filter((x) => x.templ === "phylactery" && x.reformIn !== undefined)) {
      html += `<span class="pill" title="The lich lies collapsed inside his phylactery. Break it before he reforms and he is gone for good. While he is down it takes full damage." style="border-color:#7a4ab0;color:#e0c8ff;box-shadow:0 0 10px #9a6ad866">☠ Lich reforms ${ph.reformIn! <= 0 ? "when the hive moves" : `in ${ph.reformIn} round${ph.reformIn === 1 ? "" : "s"}`}</span>`;
    }
  }
  if (me.role === "dm" && v?.budget !== undefined) html += `<span class="pill" style="border-color:#8a6a2a;color:#ffd25a">Budget ${v.budget} (+${v.income}/rd)</span>`;
  html += `<span class="pill">${me.role === "dm" ? "Dungeon Master" : me.role === "spectator" ? "Spectator" : "Player"}</span>`;
  html += `<span class="pill" style="color:${connected ? "#8fd14f" : "#e06050"}">${connected ? "online" : "reconnecting…"}</span>`;
  $("top").innerHTML = html;
  // The sound buttons live outside the bar, above the lobby and end-of-delve windows, so music can always be switched off.
  const canPing = !!v && (v.phase === "map" || v.phase === "chart" || !!v.room) && me.role !== "spectator";
  $("audioCtl").innerHTML =
    (canPing ? `<button class="btn small ${pingMode ? "armed" : ""}" id="pingBtn" title="Ping: click this (or press P), then click a ${v!.phase === "map" ? "hex" : v!.phase === "chart" ? "place" : "tile"}. Everyone sees a marker there with your name for a few seconds. Alt+click does it in one go.">📍</button>` : "") +
    `<button class="btn small" id="musicBtn" title="Music ${musicOn ? "on" : "off"} (click to switch)" style="${musicOn ? "" : "opacity:.45;text-decoration:line-through"}">♪</button>` +
    `<button class="btn small" id="mute" title="All sound ${muted ? "off" : "on"} (click to switch)">${muted ? "🔇" : "🔊"}</button>`;
  const m = document.getElementById("mute");
  if (m) m.onclick = () => { setMuted(!muted); renderTop(); };
  const mb = document.getElementById("musicBtn");
  if (mb) mb.onclick = () => { setMusicOn(!musicOn); renderTop(); };
  const pb = document.getElementById("pingBtn");
  if (pb) pb.onclick = () => setPing(!pingMode);
  if (!canPing && pingMode) setPing(false);
}

// "Look here": the next click on a tile (or a hex of the map) shows everyone a marker for a few seconds.
let pingMode = false;
function setPing(on: boolean) {
  pingMode = on;
  document.body.classList.toggle("pinging", on);
  if (on) toast(`Ping: click a ${view?.phase === "map" ? "hex" : view?.phase === "chart" ? "place" : "tile"} to mark it for everyone. Esc cancels.`);
  renderTop();
}
function pingTile(p: Pos) {
  if (me.role !== "dm" && tileCode(p.x, p.y) === "?") { toast("You can only ping somewhere the party has seen."); return; }
  send({ type: "ping", pos: p });
  if (pingMode) setPing(false);
}

function heroCard(u: ViewUnit) {
  const pct = Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100));
  const high = !u.down && tileCode(u.pos.x, u.pos.y) === "c" ? chip("high ground: +2 hit, +2 def", "#cfe0ff") : "";
  const stat = high + Object.entries(u.status).map(([k, n]) => chip(statusText(k, n))).join("");
  // a hero nobody is playing (their player left the seat): the DM can run them, or a player can take them over
  const open = view!.room && !u.hiredLeft && !view!.lobby?.taken[u.id] ? chip("no player", "#e0a05a") + (me.role === "player" ? `<button class="btn small" data-take="${u.id}" style="margin-left:4px">Play ${u.name.split(" ")[0]} too</button>` : "") : "";
  const uses = Object.entries(u.uses ?? {}).filter(([, n]) => n >= 0).map(([k, n]) => chip(`${ABILITIES[k]?.name ?? k}: ${n}`)).join("");
  // heals over time on this hero: how much at the end of each round, and for how many more rounds
  const hots = (u.hots ?? []).map((h) => chip(`${h.name}: +${h.amt} a round, ${h.turns} left`, "#9bf07a")).join("");
  // A downed hero can be healed back up for a round; after that only a revive works. Say which, where everyone looks.
  // (who can still raise the fallen depends on who came: Zidrani's Last Page, if she is in the party)
  const reviver = view!.units.find((x) => x.side === "hero" && x.id !== u.id && kitOf(x).abilities.some((id) => ABILITIES[id]?.kind === "revive"));
  const reviveBy = reviver ? `needs ${reviver.name}'s ${ABILITIES[kitOf(reviver).abilities.find((id) => ABILITIES[id]?.kind === "revive")!].name}` : "stays down until the room is won";
  const downChip = !u.down ? "" : u.fallen ? chip("fallen: " + reviveBy, "#e06050") : chip("down: any healing gets them up, this round or next", "#ffd25a");
  const shape = u.form ? chip(kitOf(u).form?.name ?? u.form, "#bfe8a0") : "";
  const turn = (view!.phase === "players" ? (u.done ? chip("done", "#8fd14f") : u.down ? "" : chip("ready", "#ffd25a")) : "") + downChip;
  const gear = (u.gear ?? []).map((x) => `<span class="chip ${x.kind}"${tipAttr(`<b>${escHtml(x.name)}</b><div class="tmeta">${x.kind === "boon" ? "a boon" : "a relic"}</div><div>${escHtml(x.text)}</div>`)}>${x.kind === "relic" ? "◈" : "✦"} ${escHtml(x.name)}</span>`).join("");
  return `<div class="card hero ${sel === u.id ? "sel" : ""} ${u.down ? "down" : ""}" data-id="${u.id}">
    <div class="hrow"><canvas width="92" height="92" data-token="${u.templ}" data-look="${lookOf(u)}"></canvas>
      <div style="flex:1"><div class="nm" style="color:${HERO_COLOR[u.templ]}">${u.name}</div>
      <div class="sub">${u.hp}/${u.maxHp} HP · DEF ${u.def} ${u.down ? (u.fallen ? "· FALLEN" : "· DOWN") : ""}</div>
      <div class="bar ally"><i style="width:${pct}%"></i></div></div></div>
    <div class="chips">${turn}${open}${shape}${hots}${u.imbue ? chip("sword: " + GEM_INFO[u.imbue as GemType].name, GEM_INFO[u.imbue as GemType].color) : ""}${stat}${uses}${gear}</div></div>`;
}

/** One of Muddle's spirits in the party list: a small card. It is a creature (it can be hurt and healed), but nobody plays it. */
function spiritCard(u: ViewUnit) {
  const v = view!;
  const pct = Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100));
  const first = (id?: string) => (id ? v.units.find((x) => x.id === id)?.name.split(" ")[0] : undefined);
  const ward = first(u.ward), prey = u.prey ? v.units.find((x) => x.id === u.prey)?.name : undefined;
  const doing = ward ? chip("guards " + escHtml(ward), "#7fe8d0") : prey ? chip("set on the " + escHtml(prey), "#7fe8d0") : chip("goes for the nearest enemy", "#7fe8d0");
  const left = u.until !== undefined ? chip(u.until - v.round <= 1 ? "its last round" : `${u.until - v.round} rounds left`, "#e0b070") : "";
  const turn = v.phase === "players" ? (u.done ? chip("has struck this round", "#8fd14f") : chip("strikes when the party's turn ends", "#ffd25a")) : "";
  const stat = Object.entries(u.status).map(([k, n]) => chip(statusText(k, n))).join("");
  return `<div class="card hero ${sel === u.id ? "sel" : ""}" data-id="${u.id}" style="padding:5px 8px">
    <div class="hrow"><canvas width="56" height="56" data-token="${u.templ}" data-look="${lookOf(u)}" style="width:40px;height:40px"></canvas>
      <div style="flex:1"><div class="nm" style="color:${u.templ === "earthspirit" ? "#e0b070" : "#7fe8d0"};font-size:13px">${escHtml(first(u.owner) ?? "A")}${first(u.owner) ? "'s" : ""} ${u.name.toLowerCase()}</div>
      <div class="sub">${u.hp}/${u.maxHp} HP · DEF ${u.def}</div>
      <div class="bar ally"><i style="width:${pct}%"></i></div></div></div>
    <div class="chips">${turn}${doing}${left}${stat}</div></div>`;
}

function renderLeft() {
  const l = $("left");
  if (!view) { l.innerHTML = ""; return; }
  const hs = view.units.filter((u) => u.side === "hero" && u.templ !== "echo" && !isSpiritTempl(u.templ));
  const spirits = view.units.filter((u) => u.side === "hero" && isSpiritTempl(u.templ));
  let html = `<h3>Party</h3>`;
  html += hs.length ? hs.map(heroCard).join("") : `<div class="sub">No heroes yet.</div>`;
  html += spirits.map(spiritCard).join("");
  const stats = view.ledger.heroStats;
  if (view.phase !== "lobby") {
    html += `<h3>This delve</h3><div class="card"><table><tr><th></th><th>dmg</th><th>kills</th><th>heal</th></tr>` +
      hs.map((u) => `<tr><td style="color:${HERO_COLOR[u.templ]}">${u.name.split(" ")[0]}</td><td>${stats[u.templ]?.damage ?? 0}</td><td>${stats[u.templ]?.kills ?? 0}</td><td>${stats[u.templ]?.heals ?? 0}</td></tr>`).join("") + `</table></div>`;
  }
  l.innerHTML = html;
  l.querySelectorAll<HTMLCanvasElement>("canvas[data-token]").forEach((c) => {
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    drawToken(g, c.dataset.token!, c.width / 2, c.height / 2 + 4, c.width * 0.95, 0, { id: c.dataset.token, look: c.dataset.look });
  });
  l.querySelectorAll<HTMLElement>(".card.hero").forEach((el) => {
    el.onclick = () => { select(el.dataset.id!); renderAll(); };
  });
  l.querySelectorAll<HTMLElement>("[data-take]").forEach((el) => {
    el.onclick = (e) => { e.stopPropagation(); send({ type: "pickHero", hero: el.dataset.take, also: true }); };
  });
}

function renderBottom() { renderBottomInner(); updateUiTip(); }
function renderBottomInner() {
  const b = $("bottom");
  const u = selUnit();
  if (!view || view.phase === "lobby" || !u) {
    b.innerHTML = `<div class="sub" style="align-self:center">${view?.phase === "lobby" ? "Waiting in the lobby…" : "Click a unit to select it."}</div>`;
    return;
  }
  const can = controllable(u);
  let html = "";
  if (armed?.ability === "feed") {
    html += `<div style="align-self:center;margin-right:8px"><b>Feed which gem?</b></div>`;
    for (const g of GEM_TYPES) {
      const n = view.inventory.gems[g];
      html += `<button class="abtn" ${n ? "" : "disabled"} data-feed="${g}"><span class="ico" style="color:${GEM_INFO[g].color}">◆</span><span class="an">${GEM_INFO[g].name} ×${n}</span><span class="ad">${GEM_INFO[g].blurb}</span></button>`;
    }
    html += `<button class="btn" id="cancelArm" style="align-self:center">Cancel</button>`;
    b.innerHTML = html;
    b.querySelectorAll<HTMLElement>("[data-feed]").forEach((el) => {
      el.onclick = () => {
        send({ type: "action", action: { type: "ability", unit: u.id, ability: "feed", opt: el.dataset.feed } });
        armed = null; renderBottom();
      };
    });
    $("cancelArm").onclick = () => { armed = null; renderBottom(); };
    return;
  }
  const defs = kitOf(u).abilities.map((id) => ABILITIES[id]);
  defs.forEach((def, i) => {
    const err = abilityUsable(u, def);
    const ul = usesLeft(u, def);
    const tag = (def.param?.allActions ? "A all" : def.cost === "action" ? "A" : def.cost === "bonus" ? "B" : "F") + (ul !== null ? ` ×${ul}` : "");
    const ic = iconHtml(def.id, def.icon || "✦");
    html += `<button class="abtn ${ic.cls} ${armed?.ability === def.id ? "armed" : ""}" data-i="${i}" data-abil="${def.id}" ${err ? "disabled" : ""}${tipAttr(abilityCard(def, u, can ? err : null, i < 9 ? "key " + (i + 1) : i === 9 ? "key 0" : ""))}>
      <span class="tag">${tag}</span>${ic.html}<span class="an">${def.name}</span><span class="ad ${err && can ? "why" : ""}">${err && can ? `<span style="color:#e08a70">${err}</span>` : def.kind === "program" ? "queue it" : def.kind === "sunbeam" ? "3 wide, to the wall" : (def.range ? "range " + def.range : def.target === "self" || def.target === "none" ? "self" : "") + (def.radius ? (def.radius === 1 ? " · 3×3" : " · r" + def.radius) : "")}</span><span class="key">${i < 9 ? i + 1 : i === 9 ? 0 : ""}</span></button>`;
  });
  // extra: command the echo / harvest / tonic / end turn
  if (can && view.units.some((x) => x.templ === "echo" && x.owner === u.id)) {
    const ci = iconHtml("echoCmd", "◍");
    html += `<button class="abtn ${ci.cls} ${echoSel ? "armed" : ""}" id="echocmd"${tipAttr("<b>Command Echo</b><div>Select the echo: then click a tile to move it (free), or an enemy beside it to strike from where it stands (one of your attacks).</div>")}><span class="tag">free</span>${ci.html}<span class="an">${echoSel ? "Back to hero" : "Command Echo"}</span><span class="ad">${echoSel ? "stop commanding" : "or click the echo"}</span></button>`;
  }
  if (can) {
    const rem = view.room?.items.find((i) => i.kind === "remains" && dist(i.pos, u.pos) <= 1);
    if (u.side === "hero") {
      const hi = iconHtml("harvest", "🧪"), ti = iconHtml("tonic", "⚗");
      const n = view.inventory.reagents;
      const why = n <= 0 ? "No reagents: harvest Vir remains to get one." : u.bonus <= 0 ? "No bonus action left." : "";
      html += `<button class="abtn ${hi.cls}" id="harvest" ${rem && u.bonus > 0 ? "" : "disabled"}${tipAttr(`<b>Harvest</b><div class="tmeta">bonus action · next to Vir remains</div><div>Cut a reagent out of the remains of a dead Vir beside you, before they sublimate (the number on them is the rounds left). A reagent is a tonic: 35 HP for you or a friend beside you.</div>` + (rem ? "" : `<div class="twhy">Not now: no remains beside you.</div>`))}><span class="tag">B</span>${hi.html}<span class="an">Harvest</span><span class="ad">remains nearby</span></button>`;
      html += `<button class="abtn ${ti.cls}" id="tonic" ${!why ? "" : "disabled"}${tipAttr(`<b>Tonic</b><div class="tmeta">bonus action · ${n} reagent${n === 1 ? "" : "s"} in the party's pack</div><div>Drink a reagent: heal 35. When an ally beside you is hurt or down, a button appears next to this one to give it to them instead; it gets a downed ally back on their feet if they fell this round or last.</div>` + (why ? `<div class="twhy">Not now: ${why}</div>` : ""))}><span class="tag">B</span>${ti.html}<span class="an">Tonic ×${n}</span><span class="ad">heal 35 (self)</span></button>`;
      // a friend beside you who is hurt or down can be given the tonic instead (a bonus action, the same reagent)
      for (const o of view.units.filter((x) => x.side === "hero" && x.templ !== "echo" && !isSpiritTempl(x.templ) && x.id !== u.id && dist(x.pos, u.pos) <= 1 && (x.down || x.hp < x.maxHp))) {
        const whyO = why || (o.fallen ? `${o.name} has been down too long: only a revive will do.` : "");
        html += `<button class="abtn ${ti.cls} give" data-give="${o.id}" ${!whyO ? "" : "disabled"}${tipAttr(`<b>Tonic for ${o.name}</b><div class="tmeta">bonus action · ally beside you</div><div>${o.down ? `Pour a tonic into ${o.name}: back on their feet at 35 HP. Works on an ally who fell this round or last round.` : `Hand ${o.name} a tonic: heal 35.`}</div>` + (whyO ? `<div class="twhy">Not now: ${whyO}</div>` : ""))}><span class="tag">B</span>${ti.html}<span class="an" style="color:${HERO_COLOR[o.templ]}">Tonic → ${o.name.split(" ")[0]}</span><span class="ad ${o.down ? "why" : ""}">${o.down ? `<span style="color:#ffd25a">${o.fallen ? "fallen" : "get them up"}</span>` : "heal 35"}</span></button>`;
      }
    }
    // a friend beside you who is held fast (the lich's dead hands, the Warden's clamp, a snare) can be pulled loose
    if (u.side === "hero") for (const o of view.units.filter((x) => x.side === "hero" && x.templ !== "echo" && x.id !== u.id && !x.down && x.status.restrained && dist(x.pos, u.pos) <= 1)) {
      const whyF = u.actions <= 0 ? "No action left." : "";
      html += `<button class="abtn give" data-free="${o.id}" ${whyF ? "disabled" : ""}${tipAttr(`<b>Free ${o.name}</b><div class="tmeta">${kitOf(u).actions > 1 ? "one attack" : "action"} · restrained ally beside you</div><div>Pull ${o.name} loose: they are no longer restrained, and can move half their speed this turn.</div>` + (whyF ? `<div class="twhy">Not now: ${whyF}</div>` : ""))}><span class="tag">A</span><span class="ico">✊</span><span class="an" style="color:${HERO_COLOR[o.templ]}">Free ${o.name.split(" ")[0]}</span><span class="ad why"><span style="color:#d9a8ff">restrained</span></span></button>`;
    }
    // a friend beside you who is asleep (the Auditor's Torpor Ray) can be shaken awake
    if (u.side === "hero") for (const o of view.units.filter((x) => x.side === "hero" && x.templ !== "echo" && x.id !== u.id && !x.down && x.status.asleep && !x.status.restrained && dist(x.pos, u.pos) <= 1)) {
      const whyF = u.actions <= 0 ? "No action left." : "";
      html += `<button class="abtn give" data-free="${o.id}" ${whyF ? "disabled" : ""}${tipAttr(`<b>Wake ${o.name}</b><div class="tmeta">${kitOf(u).actions > 1 ? "one attack" : "action"} · sleeping ally beside you</div><div>Shake ${o.name} awake: they get their turn after all.</div>` + (whyF ? `<div class="twhy">Not now: ${whyF}</div>` : ""))}><span class="tag">A</span><span class="ico">💤</span><span class="an" style="color:${HERO_COLOR[o.templ]}">Wake ${o.name.split(" ")[0]}</span><span class="ad why"><span style="color:#9bb8ff">asleep</span></span></button>`;
    }
    const ei = iconHtml("endturn", "⏭");
    html += `<button class="abtn ${ei.cls}" id="endturn"${tipAttr("<b>End turn</b> <span class=\"tkey\">key E</span><div>This hero is done for the round. When every hero has ended their turn, the hive moves.</div>")}><span class="tag">E</span>${ei.html}<span class="an">End turn</span><span class="ad">pass to the hive</span></button>`;
    html += `<div style="align-self:center;margin-left:8px;font-size:12px;color:var(--dim)">Move ${u.moveLeft} · Attacks/actions ${u.actions} · Bonus ${u.bonus}${u.free ? " · Free " + u.free : ""}</div>`;
  } else {
    html += `<div style="align-self:center;margin-left:8px;font-size:12px;color:var(--dim)">${u.name}: ${view.phase === "players" ? (me.role === "player" && mine.includes(u.id) ? "turn over" : "") : ""}</div>`;
  }
  // Stances (2026-12-22): they are not part of a turn, so a hero who has ended theirs can still set them.
  const stance = view.phase === "players" && u.side === "hero" && u.templ !== "echo" && !isSpiritTempl(u.templ) && !u.down && (me.role === "dm" || mine.includes(u.id));
  if (stance) {
    const up = view.units.filter((x) => isHeroV(x) && !x.down && x.hp > 0);
    const yes = up.filter((x) => x.flee).length;
    html += `<button class="abtn ${u.overwatch ? "armed" : ""}" id="owatch"${tipAttr(`<b>Overwatch</b><div class="tmeta">a stance · stays on until you turn it off</div><div>Hold your fire. Any attacks you have not used when your turn ends are kept for the hive's turn: when an enemy moves, comes out of the ground or attacks where you can reach it, you strike it at once with your plain attack. One blow for each enemy, until the attacks you held are gone.</div><div class="twhy" style="color:#ffe9a0">${u.overwatch ? `On. ${u.actions} attack${u.actions === 1 ? "" : "s"} held right now.` : "Off."}</div>`)}><span class="tag">${u.overwatch ? "on" : "off"}</span><span class="ico">👁</span><span class="an">Overwatch</span><span class="ad">${u.overwatch ? "holding attacks" : "strike what comes"}</span></button>`;
    html += `<button class="abtn ${u.flee ? "armed" : ""}" id="fleebtn"${tipAttr(`<b>Flee the fight</b><div class="tmeta">the whole party must agree · ${yes} of ${up.length} so far</div><div>Break off and run. When every hero still standing has called for it, the fight ends at once: each of them loses a quarter of their health on the way out, and the party drops a quarter of the gold and reagents this delve has brought in, plus 2 reagents from the pack. What is left is kept, and wounds stay as they are.</div>`)}><span class="tag">${yes}/${up.length}</span><span class="ico">🏃</span><span class="an">${u.flee ? "Stand fast" : "Flee"}</span><span class="ad">${u.flee ? "take it back" : "costs blood and loot"}</span></button>`;
  }
  b.innerHTML = html;
  const ow = document.getElementById("owatch");
  if (ow) ow.onclick = () => send({ type: "action", action: { type: "overwatch", unit: u.id, on: !u.overwatch } });
  const fb = document.getElementById("fleebtn");
  if (fb) fb.onclick = () => {
    if (u.flee) return send({ type: "action", action: { type: "flee", unit: u.id, on: false } });
    ask(`${escHtml(u.name)} calls for the party to run?`,
      "When every hero still standing agrees, the fight ends at once. Each of them loses a quarter of their health, and the party drops a quarter of what this delve has brought in, plus 2 reagents.",
      [{ label: "Run for it", hint: "this hero's vote", fn: () => send({ type: "action", action: { type: "flee", unit: u.id, on: true } }) }, { label: "Stay and fight", hint: "Esc" }]);
  };
  b.querySelectorAll<HTMLElement>(".abtn[data-i]").forEach((el) => {
    el.onclick = () => clickAbility(defs[parseInt(el.dataset.i!, 10)]);
  });
  const ec = document.getElementById("echocmd");
  if (ec) ec.onclick = () => { echoSel = !echoSel; armed = null; renderAll(); };
  const h = document.getElementById("harvest");
  if (h) h.onclick = () => {
    const rem = view!.room!.items.find((i) => i.kind === "remains" && dist(i.pos, u.pos) <= 1);
    if (rem) send({ type: "action", action: { type: "harvest", unit: u.id, item: rem.id } });
  };
  const t = document.getElementById("tonic");
  if (t) t.onclick = () => send({ type: "action", action: { type: "useReagent", unit: u.id, target: u.id } });
  b.querySelectorAll<HTMLElement>("[data-give]").forEach((el) => (el.onclick = () => send({ type: "action", action: { type: "useReagent", unit: u.id, target: el.dataset.give } })));
  b.querySelectorAll<HTMLElement>("[data-free]").forEach((el) => (el.onclick = () => send({ type: "action", action: { type: "freeAlly", unit: u.id, target: el.dataset.free } })));
  const e = document.getElementById("endturn");
  if (e) e.onclick = () => endTurn(u);
}

function renderRight() { renderRightInner(); updateUiTip(); }
function renderRightInner() {
  const r = $("right");
  if (!view) { r.innerHTML = ""; return; }
  let html = "";
  if (me.role === "dm") html += dmPanel();
  else {
    html += `<h3>Hive Status</h3><div class="card">`;
    if (view.phase === "players") html += `<b>Your move.</b> Heroes may act in any order. Click your hero, then tiles to move or abilities to act. The round passes when everyone ends their turn.`;
    else if (view.phase === "dm") html += view.delve?.site ? `<b>${SITES[view.delve.site]?.moving ?? "They come on…"}</b>` : `<b>The hive moves…</b>`;
    else if (view.phase === "setup") html += `The DM is arranging the room. Brace yourselves.`;
    else html += `Waiting…`;
    html += `</div>`;
    html += setupCard();
    html += touchUi ? `<h3>Controls</h3><div class="card sub">Tap a tile once to see it, again to move there or act · Tap an ability, then a target (twice) · <b>Cancel</b> drops it · Hold any button to read it · Pinch the board to zoom, drag to look around · 📍 then a tile pings it for everyone.</div>` : `<h3>Controls</h3><div class="card sub">Click a tile to move · Click an ability, then a target · Right-click / Esc cancels · 1-9 and 0 hotkeys · E ends turn · <b>Alt+click</b> a tile (or 📍 / P, then click) to ping it for everyone · Hover anything for details.</div>`;
  }
  html += chronicleHtml(view);
  r.innerHTML = html;
  const lg = document.getElementById("log"); if (lg) lg.scrollTop = lg.scrollHeight;
  if (me.role === "dm") bindDm(r);
  bindSetupCard(r);
  bindChronicle(r);
}

// ---- the Chronicle, with the dice behind each line: a line that rolled anything has a 🎲, and a click opens it
// (the to-hit sum, then each die). "Show dice" opens them all. (2026-12-15: the DM asked for a detailed combat log.)
let diceAll = (() => { try { return localStorage.getItem("virband-dice-all") === "1"; } catch { return false; } })();
const diceOpen = new Set<string>();
function chronicleHtml(v: View): string {
  const n = 40;
  const lines = v.log.slice(-n);
  const dice = (v.logDice ?? []).slice(-n);
  const off = lines.length - dice.length; // (an older server sends no dice: then none line up)
  const rows = lines.map((l, i) => {
    const d = i - off >= 0 ? dice[i - off] : "";
    if (!d) return `<div class="lline">${escHtml(l)}</div>`;
    const key = l + "\u0001" + d;
    return `<div class="lline hasdice${diceOpen.has(key) ? " open" : ""}" data-dk="${escHtml(key)}" title="Click for the dice">${escHtml(l)} <span class="dz">🎲</span><div class="dice">${d.split("\n").map(escHtml).join("<br/>")}</div></div>`;
  }).join("");
  const any = dice.some((d) => d);
  return `<h3>Chronicle${any || diceAll ? ` <button class="btn small" id="diceAll" style="float:right;margin-top:-3px" title="Show the dice behind every line, or click a single line with a 🎲">🎲 ${diceAll ? "Hide dice" : "Show dice"}</button>` : ""}</h3><div id="log" class="card${diceAll ? " all" : ""}">${rows}</div>`;
}
function bindChronicle(root: HTMLElement) {
  const lg = root.querySelector<HTMLElement>("#log");
  if (lg) lg.onclick = (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".hasdice");
    if (!row || diceAll) return;
    const key = row.dataset.dk!;
    if (diceOpen.has(key)) diceOpen.delete(key); else diceOpen.add(key);
    row.classList.toggle("open"); // (no redraw: the panel would jump back to the newest line)
  };
  const btn = root.querySelector<HTMLElement>("#diceAll");
  if (btn) btn.onclick = () => {
    diceAll = !diceAll;
    try { localStorage.setItem("virband-dice-all", diceAll ? "1" : "0"); } catch {}
    renderRight();
  };
}

/** The DM's hover card for something in the spawn list: its numbers, what it carries, and what it can do. */
function spawnCard(key: string, free = false): string {
  const t = TEMPLATES[key];
  const boss = t.tags.includes("boss");
  const cr = t.cr ?? (boss ? 11 : undefined);
  const meta = [boss || free ? "boss · free" : `costs ${t.cost} budget`, `HP ${t.hp}`, `DEF ${t.def}`, `ATK +${t.atk}`, `speed ${t.speed}`, `save +${t.save}`];
  if (t.actions && t.actions > 1) meta.push(`${t.actions} actions a turn`);
  let h = `<b>${t.name}</b><div class="tmeta">${meta.join(" · ")}</div><div>${escHtml(t.desc)}</div>`;
  const rs = Object.entries(t.resist ?? {}).map(([k, m]) => (m === 0 ? "immune to " + k : m < 1 ? "resists " + k : "weak to " + k));
  if (rs.length) h += `<div class="tsub">${rs.join(", ")}</div>`;
  if (t.abilities.length) h += `<div class="tabil">` + t.abilities.map((id) => {
    const def = ABILITIES[id], stl = iconStyle(id);
    return `<div>${stl ? `<span class="pic" style="${stl}"></span>` : ""}<span><b>${def.name}</b><br/><span class="sub">${escHtml(abilityTip(def))}</span></span></div>`;
  }).join("") + `</div>`;
  if (cr !== undefined) h += `<div class="tsub">CR ${crText(cr)}: one you place carries ${treasureDice("carried", cr)}${boss ? `, and a boss room won pays its hoard of ${treasureDice("hoard", cr)}` : ""}.</div>`;
  h += `<div class="tsub">${boss ? "You play a boss yourself: Auto-act leaves it alone." : "Ticking “hidden ambush” costs 1 more: the players cannot see it until it acts or Scholar's Insight finds it."}</div>`;
  return h;
}

function dmPanel(): string {
  const v = view!;
  const ph = v.phase;
  let h = `<h3>Phase</h3><div class="card">`;
  if (ph === "setup") h += `<div class="sub" style="margin-bottom:6px">Spend your budget to arm the room, then begin. The heroes start in the gold square (nothing of yours may go there). Treasure is free and raises your budget.</div>${setupCard()}<button class="btn go" id="dmBegin" style="width:100%"${tipAttr("<b>Begin combat</b><div>Closes setup. The heroes act first, in any order; then the hive moves.</div>")}>Begin combat</button>`;
  if (ph === "players") h += `<div class="sub" style="margin-bottom:6px">Heroes are acting.</div><button class="btn" id="dmEndPlayers" style="width:100%"${tipAttr("<b>Force end of hero phase</b><div>Ends the heroes' turn now, whether or not everyone has acted (an absent player, a hero nobody is running). The hive moves next.</div>")}>Force end of hero phase</button>`;
  if (ph === "dm") h += `<div class="grid2"><button class="btn go" id="dmAuto"${tipAttr("<b>Auto-act minions</b><div>Every Vir that has not acted yet moves and attacks on its own, one after another. Bosses are left for you: click one, move it, and use its abilities from the bar below.</div>")}>Auto-act minions</button><button class="btn" id="dmAutoSel" ${selUnit()?.side === "enemy" ? "" : "disabled"}${tipAttr("<b>Auto-act selected</b><div>Only the Vir you have selected takes its turn on its own (a boss too).</div>")}>Auto-act selected</button></div><button class="btn go" id="dmEndDm" style="width:100%;margin-top:6px"${tipAttr("<b>End hive phase</b><div>The round ends: poison, acid and burning tick, you gain your income of budget, and the heroes act again.</div>")}>End hive phase →</button>`;
  if (ph === "cleared") h += `<button class="btn go" id="dmNext" style="width:100%">${v.delve?.site ? "On to the next room" : "Descend to the next room"}</button>`;
  if (ph === "delveEnd") h += `<div class="sub">The delve is over. See the summary.</div>`;
  h += `<div class="grid2" style="margin-top:6px"><button class="btn small" id="dmUndo"${tipAttr("<b>Undo</b><div>Takes back the last thing anyone did (a move, an attack, a placement), up to 40 steps back.</div>")}>↶ Undo</button><button class="btn small danger" id="dmConcede" ${ph === "lobby" || ph === "delveEnd" || ph === "cleared" ? "disabled" : ""}${tipAttr("<b>Concede room</b><div>The remaining Vir flee and the room counts as cleared for the party. It asks first.</div>")}>Concede room</button></div>`;
  if (["setup", "players", "dm"].includes(ph)) h += `<button class="btn small" id="dmAbandon" style="width:100%;margin-top:6px;color:#c9917f" title="End the whole delve early: retreat with the loot, or erase it">Abandon delve…</button>`;
  h += `</div>`;
  if (["setup", "players", "dm"].includes(ph)) {
    const site = v.delve?.site ? SITES[v.delve.site] : undefined; // a fight on the surface: its own creatures, none of the hive's traps
    h += `<h3 title="Only you see the budget. These buttons change it without telling the players.">Budget: <span style="color:#ffd25a">${v.budget}</span> <button class="btn small" data-bud="5">+5</button> <button class="btn small" data-bud="1">+1</button> <button class="btn small" data-bud="-1">−1</button></h3>`;
    h += `<div class="sub" style="margin-bottom:4px">${ph === "setup" ? (site ? site.place : "Place anywhere.") : site ? `More can only arrive at ${site.boarding}.` : "Spawn in darkness or at a tunnel mouth."} <label${tipAttr("<b>Hidden ambush</b><div class=\"tmeta\">+1 budget on each Vir placed while ticked</div><div>The Vir lies in wait: the players do not see it until it acts or Scholar's Insight flushes it out. You see it marked “ambush”.</div>")}><input type="checkbox" id="ambush" ${ambushToggle ? "checked" : ""}/> hidden ambush (+1)</label></div>`;
    const wave = v.delve?.wave;
    const later = site?.waves && wave ? site.roster.filter((s) => !siteRoster(v.delve!.site!, wave.n - 1).includes(s)) : [];
    h += `<div class="card"><div class="sub">${site ? site.rosterName : "Vir"}${wave ? ` · wave ${wave.n} of ${wave.of}${later.length ? ` <span style="opacity:.7">(still to come: ${later.map((s) => TEMPLATES[s].name).join(", ")})</span>` : ""}` : ""}</div><div class="grid2">` + (site ? siteRoster(v.delve!.site!, wave ? wave.n - 1 : 0) : SPAWNABLE).map((s) => {
      const t = TEMPLATES[s];
      return `<button class="pal ${placing?.kind === "spawn" && placing.key === s ? "on" : ""}" data-spawn="${s}"${tipAttr(spawnCard(s))}>${palThumb(s)}<span class="n">${t.name}</span><span class="c">${t.cost}</span></button>`;
    }).join("") + (site ? "" : `</div><div class="sub" style="margin-top:6px">Bosses (free)</div><div class="grid2">` + BOSSES.map((s) => `<button class="pal ${placing?.kind === "spawn" && placing.key === s ? "on" : ""}" data-spawn="${s}"${tipAttr(spawnCard(s))}>${palThumb(s)}<span class="n">${TEMPLATES[s].name}</span><span class="c">—</span></button>`).join("")) + `</div></div>`;
    const palBtn = (s: string, cost: string, off = false, free = false) => `<button class="pal ${placing?.kind === "spawn" && placing.key === s ? "on" : ""}" data-spawn="${s}" ${off ? "disabled" : ""}${tipAttr(spawnCard(s, free))}>${palThumb(s)}<span class="n">${TEMPLATES[s].name}</span><span class="c">${cost}</span></button>`;
    h += `<div class="card"><div class="sub"${tipAttr("<b>Summoned</b><div>Never dealt into a boss room. When the party calls one up at the table, stand it in the fight yourself: free, in the hive or on the surface, on any free tile, even in plain sight.</div>")}>Summoned <span style="opacity:.7">(free, anywhere, when the party calls it)</span></div><div class="grid2">` + SUMMONED.map((s) => palBtn(s, "—", false, true)).join("") + `</div></div>`;
    if (v.outcrop) h += `<div class="card"><div class="sub">Something has made this rock its own: <b>one boss, free</b>${ph !== "setup" ? " (only while setting up)" : v.outcrop.used ? " (placed: remove it to choose another)" : ""}</div><div class="grid2">` + v.outcrop.bosses.map((s) => palBtn(s, "—", ph !== "setup" || v.outcrop!.used, true)).join("") + `</div></div>`;
    if (v.abroad?.length) h += `<div class="card"><div class="sub">The hive, abroad <span style="opacity:.7">(Surface Brood)</span></div><div class="grid2">` + v.abroad.map((s) => palBtn(s, String(TEMPLATES[s].cost))).join("") + `</div></div>`;
    const hv = v.map?.growth?.hive;
    if (hv) {
      const sel0 = selUnit();
      const charges = hv.boons.filter((b) => b.kind === "fight");
      // (a fight started from the lobby stands alone: neither side's boons count in it, and no charge can be spent)
      const apart = !!v.delve && v.mapHex === undefined && !v.delve.sea;
      h += `<div class="card"><div class="sub">Hive boons ${hv.owed > 0 ? `<b style="color:#ffd25a">· ${hv.owed} to pick</b>` : ""} <button class="btn small" id="hiveOpen" style="float:right;margin-top:-3px">${hv.owed > 0 ? "Choose…" : "Look"}</button></div>` +
        (hv.boons.some((b) => b.have) ? `<div class="sub" style="margin-top:4px">Lasting: ${hv.boons.filter((b) => b.have).map((b) => `<span${tipAttr(`<b>${escHtml(b.name)}</b><div>${escHtml(b.text)}</div>`)}>${escHtml(b.name)}</span>`).join(", ")}</div>` : "") +
        `<div class="grid2" style="margin-top:6px">` + charges.map((b) => {
          const needsSel = b.id === "hf_alpha";
          const off = apart || !(b.charges ?? 0) || (needsSel && sel0?.side !== "enemy");
          return `<button class="btn small" data-hive="${b.id}" ${off ? "disabled" : ""}${tipAttr(`<b>${escHtml(b.name)}</b><div class="tmeta">one-fight boon · ${b.charges ?? 0} in hand</div><div>${escHtml(b.text)}</div>${needsSel ? `<div class="tsub">Select the creature first, then press this.</div>` : ""}`)}>${escHtml(b.name)} ×${b.charges ?? 0}</button>`;
        }).join("") + `</div></div>`;
    }
    if (!site) h += `<div class="card"><div class="sub">Traps (hidden) & terrain</div><div class="grid2">` +
      Object.entries(TRAP_COSTS).map(([k, t]) => `<button class="pal ${placing?.key === k ? "on" : ""}" data-trap="${k}"${tipAttr(`<b>${t.name}</b><div class="tmeta">trap · costs ${t.cost} budget · hidden</div><div>${TRAP_TIPS[k as keyof typeof TRAP_TIPS]}</div><div class="tsub">${TRAP_RULES}</div>`)}>${palThumb(k)}<span class="n">${t.name}</span><span class="c">${t.cost}</span></button>`).join("") +
      Object.entries(TERRAIN_COSTS).map(([k, t]) => `<button class="pal ${placing?.key === k ? "on" : ""}" data-terrain="${k}"${tipAttr(`<b>${t.name}</b><div class="tmeta">terrain · costs ${t.cost} budget · everyone can see it</div><div>${t.desc}</div><div class="tsub">${k === "vapor" ? "Place it anywhere but solid rock." : "Needs open floor (sand or rubble)."} Unlike monsters, terrain and traps can go down at any time, in sight of the party or not.</div>`)}>${palThumb(k)}<span class="n">${t.name}</span><span class="c">${t.cost}</span></button>`).join("") + `</div></div>`;
    h += `<div class="card"><div class="sub">Treasure (free, and adds to your budget)</div><div class="grid2">` +
      Object.entries(TREASURE_COSTS).filter(([k]) => !(site && k === "reagent")) /* reagents are Vir remains: none out here */.map(([k, t]) => `<button class="pal ${placing?.key === k ? "on" : ""}" data-treasure="${k}"${tipAttr(`<b>${t.name}</b><div class="tmeta">treasure · free · gives you +${t.gain} budget</div><div>${k === "gem" ? "A gemstone of a random kind. Knife Handle feeds gems to his sword for an element that lasts the room." : k === "reagent" ? "A Vir reagent: one tonic (35 HP, a bonus action) for whoever picks it up." : `A pouch of gold: ${treasureDice("carried", TREASURE.pouchCr)}.`} The hero who walks onto it takes it.</div><div class="tsub">A bargain with the party: more loot for them, more monsters for you to make them earn it.</div>`)}>${palThumb(k)}<span class="n">${t.name}</span><span class="c" style="color:#8fd14f">+${t.gain}</span></button>`).join("") + `</div></div>`;
    if (placing) h += `<div class="card" style="border-color:#4a7a2a">Placing <b>${placing.label}</b>. Click tiles on the map. Esc to stop.</div>`;
  }
  const u = selUnit();
  if (u && v.phase !== "lobby") {
    h += `<h3>Selected <button class="btn small" id="dmDeselect" style="float:right;margin-top:-3px"${tipAttr("<b>Deselect</b> <span class=\"tkey\">Esc</span><div>Let go of this unit, so a click on the board does not move it. Right-clicking the board does the same.</div>")}>✕ deselect</button></h3><div class="card"><b>${u.name}</b><div class="sub">${u.hp}/${u.maxHp} HP · DEF ${u.def ?? "?"} · ATK +${u.atk ?? "?"}</div>`;
    h += `<div class="sub">${Object.entries(u.status).map(([k, n]) => statusText(k, n, "(")).join(", ") || "no statuses"}</div>`;
    h += `<div class="grid2" style="margin-top:6px"><button class="btn small" data-hp="-10">−10 HP</button><button class="btn small" data-hp="10">+10 HP</button>
      <button class="btn small" id="tele">Teleport…</button><button class="btn small danger" id="rm" ${u.side === "enemy" ? "" : "disabled"}>Remove</button></div>`;
    if (u.tags.includes("program")) {
      const q = u.program ?? [];
      h += `<div style="margin-top:6px"><b>Program</b> <span class="sub">(runs when the hive's next turn begins)</span>` +
        Array.from({ length: PROGRAM_SLOTS }, (_, i) => `<div style="color:${PROGRAM_COL[i % PROGRAM_COL.length]}">${i + 1}. ${q[i] ? slotText(q[i], true) : '<span class="sub">empty: it will choose for itself</span>'}</div>`).join("") + `</div>`;
    }
    if (u.templ === "phylactery") h += `<div style="margin-top:6px;color:#e0c8ff">${u.reformIn !== undefined ? `The lich lies collapsed inside it. He reforms ${u.reformIn <= 0 ? "when the hive next moves" : `in ${u.reformIn} round${u.reformIn === 1 ? "" : "s"}`}. It takes full damage now.` : u.warded ? "Warded: half damage while its lich stands." : ""}</div>`;
    if (u.side === "enemy") h += `<div class="sub" style="margin-top:6px">${TEMPLATES[u.templ].desc}</div>`;
    h += `</div>`;
  }
  return h;
}

function bindDm(r: HTMLElement) {
  const on = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on("dmBegin", () => {
    // (the players may still be choosing where to stand: ask before the fight starts under them)
    const waiting = setupHeroes().filter((o) => !o.ready && view?.lobby?.taken[o.id] && view.lobby.taken[o.id] !== "DM");
    if (!waiting.length || !view?.room?.startBox?.length) return send({ type: "beginCombat" });
    ask("Begin combat now?", `${waiting.map((o) => escHtml(o.name)).join(", ")} ${waiting.length === 1 ? "hasn't" : "haven't"} said ${waiting.length === 1 ? "they're" : "they're"} ready yet. They will start wherever they stand now.`, [
      { label: "Begin anyway", cls: "go", fn: () => send({ type: "beginCombat" }) },
      { label: "Wait for them", hint: "Esc" },
    ]);
  });
  on("dmEndPlayers", () => send({ type: "endPlayersPhase" }));
  on("dmAuto", () => send({ type: "autoAct" }));
  on("dmAutoSel", () => { const u = selUnit(); if (u) send({ type: "autoActUnit", id: u.id }); });
  on("dmEndDm", () => send({ type: "endDmPhase" }));
  on("dmNext", () => send({ type: "nextRoom" }));
  on("dmUndo", () => send({ type: "undo" }));
  on("dmConcede", () => ask("Concede this room?", "The remaining Vir flee and the room counts as cleared.", [
    { label: "Concede room", cls: "danger", fn: () => send({ type: "concede" }) },
    { label: "Cancel" },
  ]));
  on("dmAbandon", askAbandon);
  on("dmDeselect", () => { select(null); renderAll(); });
  on("hiveOpen", hiveDialog);
  r.querySelectorAll<HTMLElement>("[data-hive]").forEach((el) => (el.onclick = () => { const u = selUnit(); send({ type: "dm", action: { type: "hiveSpend", boon: el.dataset.hive, ...(el.dataset.hive === "hf_alpha" && u ? { id: u.id } : {}) } }); }));
  on("tele", () => { placing = { kind: "teleport", key: "tp", label: "teleport target" }; renderRight(); });
  on("rm", () => { const u = selUnit(); if (u) send({ type: "dm", action: { type: "remove", id: u.id } }); });
  const amb = document.getElementById("ambush") as HTMLInputElement | null;
  if (amb) amb.onchange = () => (ambushToggle = amb.checked);
  r.querySelectorAll<HTMLElement>("[data-bud]").forEach((el) => (el.onclick = () => send({ type: "dm", action: { type: "addBudget", amount: parseInt(el.dataset.bud!, 10) } })));
  r.querySelectorAll<HTMLElement>("[data-hp]").forEach((el) => (el.onclick = () => { const u = selUnit(); if (u) send({ type: "dm", action: { type: "setHp", id: u.id, hp: u.hp + parseInt(el.dataset.hp!, 10) } }); }));
  const setPlace = (kind: any, key: string, label: string) => { armed = null; placing = placing?.key === key ? null : { kind, key, label }; renderRight(); renderBottom(); };
  r.querySelectorAll<HTMLElement>("[data-spawn]").forEach((el) => (el.onclick = () => setPlace("spawn", el.dataset.spawn!, TEMPLATES[el.dataset.spawn!].name)));
  r.querySelectorAll<HTMLElement>("[data-trap]").forEach((el) => (el.onclick = () => setPlace("trap", el.dataset.trap!, TRAP_COSTS[el.dataset.trap as keyof typeof TRAP_COSTS].name)));
  r.querySelectorAll<HTMLElement>("[data-terrain]").forEach((el) => (el.onclick = () => setPlace("terrain", el.dataset.terrain!, TERRAIN_COSTS[el.dataset.terrain as keyof typeof TERRAIN_COSTS].name)));
  r.querySelectorAll<HTMLElement>("[data-treasure]").forEach((el) => (el.onclick = () => setPlace("treasure", el.dataset.treasure!, TREASURE_COSTS[el.dataset.treasure as keyof typeof TREASURE_COSTS].name)));
}

// ------------------------------------------------------------- overlay
function ledgerText(): string {
  const v = view!;
  const hs = Object.entries(v.ledger.heroStats).filter(([k]) => v.units.some((u) => u.id === k));
  let t = `VIR HIVE DELVE REPORT — ${v.delve?.result?.toUpperCase() ?? ""}\nRooms cleared: ${v.ledger.roomsCleared}/${v.delve?.rooms}\n`;
  t += `Loot: ${v.ledger.gold.toLocaleString("en-US")} gold, ${v.ledger.reagents} Vir reagents, gems: ` + GEM_TYPES.filter((g) => v.ledger.gems[g]).map((g) => `${v.ledger.gems[g]} ${GEM_INFO[g].name}`).join(", ") + "\n";
  for (const [k, s] of hs) t += `${TEMPLATES[k].name}: ${s.damage} dmg, ${s.kills} kills, ${s.heals} healing, ${s.crits} crits, downed ${s.downs}x\n`;
  const gr = v.map?.growth;
  if (gr?.relics.length) t += "Relics found on this map:\n" + gr.relics.map((r) => `- ${r.name} (${r.rarity}, carried by ${r.holder ? TEMPLATES[r.holder].name : "nobody yet"}): ${r.tabletop}\n`).join("");
  if (gr && Object.values(gr.boons).some((b) => b.length)) t += "Boons taken:\n" + Object.entries(gr.boons).filter(([, b]) => b.length).map(([k, b]) => `- ${TEMPLATES[k].name}: ${b.map((x) => `${x.name} (${x.text})`).join("; ")}\n`).join("");
  return t;
}

let danceWait = 0;
function renderOverlay() {
  const ov = $("overlay");
  const v = view;
  if (!v) { ov.className = ""; return; }
  let key = v.phase + "|" + (v.delve?.index ?? "") + "|" + (v.delve?.result ?? "") + "|" + me.role + "|" + (me.heroId ?? "") + "|" + mine.join();
  if (v.phase === "lobby") key += JSON.stringify(v.lobby) + v.delvesCompleted + v.adaptations.length + "|" + (v.map ? `${v.map.started}${v.map.won}${v.map.nodes}${v.map.clock}` : "nomap");
  if (v.phase === "delveEnd") key += "|" + (v.mapHex ?? "");
  const seatless = v.phase !== "lobby" && v.phase !== "map" && v.phase !== "chart" && me.role === "player" && !me.heroId;
  if (seatless) key += "|seatless" + JSON.stringify(v.lobby?.taken);
  if (v.phase === "delveEnd") key += v.pendingAdaptations.length;
  // A room just won: the party's dance on the board is seen first, and the panel about the room comes up after it.
  const dancing = v.phase === "cleared" || (v.phase === "delveEnd" && v.delve?.result === "victory") ? R.dance.start + R.dance.dur - performance.now() : 0;
  if (dancing > 0) {
    key += "|dance";
    clearTimeout(danceWait);
    danceWait = window.setTimeout(renderOverlay, dancing + 60);
  }
  if (key === lastOverlayKey) return;
  lastOverlayKey = key;
  if (dancing > 0) { ov.className = ""; return; }
  // key art behind the lobby and the end-of-delve screens, when the art folder has it
  const endArt = v.delve?.result === "victory" ? (v.mapHex === "heart" && artUrl("heartwon") ? "heartwon" : "victory") : v.delve?.result === "retreat" ? (artUrl("retreat") ? "retreat" : "lobby") : "defeat";
  const backdrop = artUrl(v.phase === "lobby" ? "lobby" : v.phase === "delveEnd" ? endArt : "none");
  ov.style.backgroundImage = backdrop ? `radial-gradient(ellipse at center, rgba(8,3,2,.1), rgba(2,1,1,.6)), url('${backdrop}')` : "";
  if (v.phase === "lobby") {
    const taken = v.lobby?.taken ?? {}, away = v.lobby?.away ?? [];
    let h = `<div class="modal" style="${backdrop ? "background:linear-gradient(#1a1110d0,#0b0706e4);backdrop-filter:blur(2px)" : ""}"><h1>VIRBAND</h1><div class="sub">Raiding the hive</div>`;
    h += `<h2>${me.role === "dm" ? "You are the Dungeon Master" : "Choose your hero"}</h2>`;
    h += `<div style="margin-bottom:10px">Your name: <input type="text" id="nm" value="${myName}" maxlength="20" /></div>`;
    // A party is four at most. The four main characters are listed first, the mercenaries after them; any of them can
    // be picked until four are. Once an expedition on the hive map has begun its party is fixed, and only those are shown.
    const lock = v.lobby?.party ?? null;
    const picked = ROSTER.filter((id) => taken[id]).length;
    const full = !lock && picked >= PARTY_MAX;
    const card = (id: string, merc: boolean) => {
      const t = TEMPLATES[id];
      const takenBy = taken[id];
      const own = me.role === "dm" ? takenBy === "DM" : mine.includes(id);
      const gone = !own && takenBy !== "DM" && away.includes(id); // the player's page is closed; the seat is kept for them
      const who = escHtml(takenBy ?? "") + (gone ? ` <span style="color:#e0a05a">(away)</span>` : "");
      const shut = full && !takenBy; // four are picked already, and this is not one of them
      const label = shut ? "The party is full. Let a hero go to make room"
        : me.role === "dm"
        ? (own ? "✔ You run this hero (click to release)" : takenBy ? `Played by ${who}. Click to free the seat` : "Open. Click to run it yourself")
        : (own ? "✔ You (click to let go)" : takenBy === "DM" ? "Held by the DM. Click to take over" : takenBy ? "Taken by " + who : mine.length ? "Open. Click to play this one too" : "Click to choose");
      const pic = artUrl(id);
      const face = pic
        ? `<img src="${pic}" alt="" style="display:block;width:100%;aspect-ratio:1;object-fit:cover;object-position:center 12%;border-radius:8px;border:1px solid ${HERO_COLOR[id]}88;box-shadow:0 4px 14px #000a;margin-bottom:6px"/>`
        : `<canvas width="192" height="192" data-token="${id}"></canvas>`;
      // greyed and unclickable only for a player looking at someone else's hero; the DM can always click (to free the seat)
      const dim = shut ? ` style="opacity:.5"` : me.role === "dm" && takenBy && !own ? ` style="opacity:${gone ? 0.6 : 0.85}"` : "";
      return `<div class="hcard ${merc ? "merc" : ""} ${own ? "mine" : ""} ${takenBy && !own && me.role !== "dm" && takenBy !== "DM" ? "taken" : ""}" data-hero="${id}"${dim}>${face}<div class="htext"><div class="nm" style="color:${HERO_COLOR[id]}">${t.name}${merc ? ` <span class="mtag">mercenary</span>` : ""}</div><p>${t.desc}</p><div class="sub">${label}</div></div></div>`;
    };
    if (lock) {
      h += `<div class="sub" style="margin:-4px 0 8px">The expedition's party is fixed for this campaign. These are its heroes.</div>`;
      h += `<div class="heroes">` + lock.map((id) => card(id, false)).join("") + `</div>`;
    } else {
      // an expedition on the hive map keeps its own party, whoever is picked here for a single delve
      const exp = v.map?.started && !v.map.won ? v.map.party : null;
      if (exp) h += `<div class="sub" style="margin:-4px 0 8px">The expedition on the hive map has its own fixed party: ${exp.map((id) => TEMPLATES[id].name).join(", ")}. Pick anyone here for a single delve; a hero from outside that party steps out again when you return to the map.</div>`;
      h += `<div class="heroes">` + MAIN_HEROES.map((id) => card(id, false)).join("") + `</div>`;
      if (MERCENARIES.length) {
        h += `<h2>Mercenaries <span class="sub" style="text-transform:none;letter-spacing:0;font-size:13px">hired for a share of the gold</span></h2>`;
        h += `<div class="sub" style="margin:-4px 0 8px">A mercenary can come along in place of one of the four. A party is ${PARTY_MAX} at most: ${picked} of ${PARTY_MAX} picked.</div>`;
        h += `<div class="heroes mercs">` + MERCENARIES.map((id) => card(id, true)).join("") + `</div>`;
      }
    }
    if (me.role === "dm") {
      h += `<div class="sub" style="margin-top:8px">Playing alone or missing a player? Click a hero above to run it yourself. Players can take it over at any time before the delve starts.` +
        (Object.keys(taken).length ? ` <button class="btn small" id="clearSeats" title="Empties every seat, yours included. Everyone is back at “Choose your hero”. Nothing else changes.">Reset all seats</button>` : "") + `</div>`;
      // The campaign map: several nights of play, from the rim of the hive in to the Primordium Heart.
      const mp = v.map;
      const cht = v.chart;
      h += `<h2>The campaign: the Dune Sea and the hive</h2>`;
      if (cht && mp) {
        const won3 = cht.places.filter((x) => x.look === "dungeon" && x.cleared).length;
        h += `<div><button class="btn go" id="chartOpen">${mp.won ? "Look at the chart" : cht.started ? "Return to the " + (cht.inHive ? "hive" : "chart") : "Go on arranging the chart"}</button> <span class="sub">${mp.won ? "The Heart is claimed. The campaign is won." : cht.started ? `Day ${cht.day}. ${won3} of 3 dungeons won, ${mp.nodes} of ${mp.nodesNeeded} nodes claimed, hive generation ${mp.clock}.` : "Not begun yet."}</span>${mp.won ? ` <button class="btn small" id="chartNew">Chart a new campaign</button>` : ""}</div>`;
      } else if (mp && mp.started && !mp.won) {
        h += `<div><button class="btn" id="chartNew" disabled>Chart the Dune Sea</button> <span class="sub">An expedition into the hive is under way, and there is one expedition at a time. Finish it, or throw that map away yourself (on the map screen), and then the Dune Sea can be charted.</span></div>`;
      } else {
        h += `<div><button class="btn go" id="chartNew">Chart the Dune Sea</button> <span class="sub">Five or six nights. The Felis Margarita sails from Sanspire to Midhaven past dungeons and outcroppings, and the hive lies a short walk from home. Boons and relics are on.</span></div>`;
      }
      h += `<h2>Or the hive map alone</h2>`;
      if (cht && mp && !mp.won) h += `<div class="sub">The hive of the campaign is reached from the chart, at Sanspire.</div>`;
      else if (!mp || cht) h += `<div><button class="btn go" id="mapNew">Chart the hive</button> <span class="sub">A map of hexes joined by tunnels, two or three nights long. The party starts at the rim and works in to the Primordium Heart.</span></div>`;
      else h += `<div><button class="btn go" id="mapOpen">${mp.won ? "Look at the dead hive" : mp.started ? "Return to the map" : "Go on charting the map"}</button> <span class="sub">${mp.won ? "The Heart is claimed." : mp.started ? `${mp.nodes} of ${mp.nodesNeeded} nodes claimed, ${mp.hexes.filter((x) => x.cleared).length - 1} of ${mp.hexes.length - 1} hexes dealt with, hive generation ${mp.clock}.` : "Not begun yet."}</span>${mp.won ? ` <button class="btn small" id="mapNew">Chart a new hive</button>` : ""}</div>`;
      h += `<h2>Or a single delve</h2><div>Rooms: <select id="rooms">${[4, 5, 6, 7].map((n) => `<option ${n === 5 ? "selected" : ""}>${n}</option>`).join("")}</select> <button class="btn go" id="startDelve">Descend into the hive</button> <span class="sub">${Object.keys(taken).length} hero(es) seated</span></div>`;
      h += `<h2>Or a fight on the Dune Sea</h2>` + Object.entries(SITES).filter(([, s]) => !s.hidden).map(([k, s]) => `<div style="margin-bottom:6px"><button class="btn go" data-site="${k}"${k === "deck" ? ` id="startDeck"` : ""}>${s.button}</button> <span class="sub">${s.blurb}</span></div>`).join("")
        + `<div class="sub">Each is one fight on its own: not part of any hive map, and the hive learns nothing from it. Gold and tonics are the party's real ones.</div>`;
      if (v.delvesCompleted || v.adaptations.length) h += `<h2>The Hive Remembers</h2>` + (v.adaptations.length ? v.adaptations.map((a) => `<div class="adapt"><b>${a.name}</b>: ${a.desc}</div>`).join("") : `<div class="sub">No adaptations yet.</div>`);
      h += `<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" id="saveOut" title="Downloads the whole game as one file: the campaign, whatever is running, and the lore cards. Keep it as a backup, or load it into the game on another machine.">Download the save</button><button class="btn small" id="saveIn" title="Puts a downloaded save in place of the game that is here.">Load a save…</button><span style="flex:1"></span><button class="btn small danger" id="resetCamp">Reset campaign</button></div>`;
    } else {
      // "every open hero": the party's free heroes; with no fixed party, the free main characters first, until four are picked
      const open = (lock ?? ROSTER).filter((id) => !mine.includes(id) && (!taken[id] || taken[id] === "DM"));
      const held = open.filter((id) => taken[id] === "DM").length;
      const spare = { length: lock ? open.length : held + Math.min(open.length - held, PARTY_MAX - picked) };
      h += `<div class="sub" style="margin-top:12px">${mine.length ? `You play ${mine.map((id) => TEMPLATES[id].name).join(", ")}. Waiting for the DM to open the map or begin a delve…` : "Pick a hero above."}` +
        (spare.length > 1 || (spare.length === 1 && mine.length) ?` <button class="btn small" id="takeAll" title="One player can run several heroes, or the whole party. You take turns with each of them in a fight.">${mine.length ? "Play every open hero too" : "Play every open hero"}</button>` : "") + `</div>`;
      if (v.adaptations.length) h += `<h2>The Hive Remembers</h2>` + v.adaptations.map((a) => `<div class="adapt"><b>${a.name}</b>: ${a.desc}</div>`).join("");
    }
    h += `</div>`;
    ov.innerHTML = h;
    ov.className = "show";
    ov.querySelectorAll<HTMLCanvasElement>("canvas[data-token]").forEach((c) => {
      const g = c.getContext("2d")!;
      drawToken(g, c.dataset.token!, c.width / 2, c.height / 2 + 8, c.width * 0.95, 0, { id: c.dataset.token });
    });
    ov.querySelectorAll<HTMLElement>(".hcard").forEach((el) => {
      el.onclick = () => {
        const id = el.dataset.hero!;
        if (me.role === "dm") {
          if (taken[id] && taken[id] !== "DM") freeSeat(id, taken[id], away.includes(id));
          else send({ type: "pickHero", hero: id }); // toggles a DM-run hero
        } else if (me.role === "player") pickSeat(id, taken[id]);
      };
    });
    const ta = document.getElementById("takeAll");
    if (ta) ta.onclick = () => send({ type: "pickHero", all: true });
    const cs = document.getElementById("clearSeats");
    if (cs) cs.onclick = () => resetSeats(taken, away);
    const nm = document.getElementById("nm") as HTMLInputElement;
    nm.onchange = () => { myName = nm.value.trim() || myName; try { localStorage.setItem("virband-name", myName); } catch {} send({ type: "rename", name: myName }); };
    document.querySelectorAll<HTMLElement>("[data-site]").forEach((b) => (b.onclick = () => send({ type: "startSurface", site: b.dataset.site })));
    const sd = document.getElementById("startDelve");
    if (sd) sd.onclick = () => send({ type: "startDelve", rooms: parseInt((document.getElementById("rooms") as HTMLSelectElement).value, 10) });
    const mn = document.getElementById("mapNew"); if (mn) mn.onclick = () => send({ type: "mapNew" });
    const mo = document.getElementById("mapOpen"); if (mo) mo.onclick = () => send({ type: "mapOpen" });
    const cn = document.getElementById("chartNew"); if (cn) cn.onclick = () => send({ type: "chartNew" });
    const co = document.getElementById("chartOpen"); if (co) co.onclick = () => send({ type: "chartOpen" });
    const so = document.getElementById("saveOut"); if (so) so.onclick = downloadSave;
    const si = document.getElementById("saveIn"); if (si) si.onclick = loadSave;
    const rc = document.getElementById("resetCamp");
    if (rc) rc.onclick = () => ask("Erase the whole campaign?", "Stats, loot and the hive's memory are wiped. This can't be undone.", [
      { label: "Erase campaign", cls: "danger", fn: () => send({ type: "resetCampaign" }) },
      { label: "Cancel" },
    ]);
    return;
  }
  if (seatless) {
    const inPlay = ROSTER.filter((id) => v.units.some((u) => u.id === id));
    let h = `<div class="modal" style="width:min(760px,94vw)"><h1 style="font-size:22px">REJOIN THE DELVE</h1><div class="sub">A delve is underway. Reclaim your hero (only heroes whose player is offline, or that the DM is holding, can be taken). <button class="btn small" id="takeAll2" title="If you were playing several heroes, this gets them all back at once.">Take every free hero</button></div><div class="heroes" style="margin-top:12px">`;
    h += inPlay.map((id) => `<div class="hcard" data-hero="${id}"><canvas width="192" height="192" data-token="${id}"></canvas><div class="nm" style="color:${HERO_COLOR[id]}">${TEMPLATES[id].name}</div><div class="sub">${v.lobby?.taken[id] ? "Seat: " + escHtml(v.lobby.taken[id]) : "Open"}</div></div>`).join("");
    h += `</div></div>`;
    ov.innerHTML = h; ov.className = "show";
    ov.querySelectorAll<HTMLCanvasElement>("canvas[data-token]").forEach((c) => drawToken(c.getContext("2d")!, c.dataset.token!, c.width / 2, c.height / 2 + 8, c.width * 0.95, 0, { id: c.dataset.token }));
    ov.querySelectorAll<HTMLElement>(".hcard").forEach((el) => (el.onclick = () => send({ type: "pickHero", hero: el.dataset.hero })));
    document.getElementById("takeAll2")!.onclick = () => send({ type: "pickHero", all: true });
    return;
  }
  if (v.phase === "cleared") {
    const atSea = !!v.delve?.site; // a dungeon on the Dune Sea: three places, one after another
    let h = `<div class="modal" style="width:min(560px,92vw)"><h1 style="font-size:22px">ROOM ${(v.delve?.index ?? 0) + 1} OF ${v.delve?.rooms ?? "?"} CLEARED</h1>`;
    h += `<div class="sub">Loot ${atSea ? "here" : "this delve"} so far: ${v.ledger.gold.toLocaleString("en-US")} gold · ${v.ledger.reagents} reagents · ` + GEM_TYPES.map((g) => `${v.ledger.gems[g]} ${GEM_INFO[g].name}`).join(", ") + `</div>`;
    h += `<div class="sub" style="margin-top:8px">The party catches its breath (+40% HP, abilities refresh).</div>`;
    h += me.role === "dm" ? `<div style="margin-top:14px;display:flex;align-items:center;gap:8px"><button class="btn go" id="next">${atSea ? "On to the next room" : "Descend to the next room"}</button><span style="flex:1"></span><button class="btn small danger" id="abandon2">${atSea ? "Break off…" : "Abandon delve…"}</button></div>` : `<div class="sub" style="margin-top:14px">Waiting for the DM…</div>`;
    h += `</div>`;
    ov.innerHTML = h; ov.className = "show";
    const n = document.getElementById("next"); if (n) n.onclick = () => send({ type: "nextRoom" });
    const ab = document.getElementById("abandon2"); if (ab) ab.onclick = askAbandon;
    return;
  }
  if (v.phase === "delveEnd") {
    const win = v.delve?.result === "victory";
    const retreat = v.delve?.result === "retreat";
    const headInk = win ? "" : `background:linear-gradient(${retreat ? "#f0e6cc,#a89878 50%,#4a4030" : "#ffb0a0,#c0392b 50%,#4a0f0d"});-webkit-background-clip:text;background-clip:text`;
    // An encounter on the hive map ends differently from a stand-alone delve: the party goes back to the map.
    const onMap = v.mapHex;
    const heart = onMap === "heart" && win;
    const site = v.delve?.site;
    const sdef = site ? SITES[site] : undefined;
    const how = win ? "won" : retreat ? "fled" : "lost";
    const sea = v.delve?.sea; // a fight on the chart: its result goes back to the campaign
    const seaNote = !sea ? "" : win ? (sea === "dungeon" ? " Back on the chart every hero has a boon to choose, and the rest of the day is gone." : sea === "stranded" ? " The boiler is mended, at the cost of a day." : " The party catches its breath.")
      : retreat ? "" : " The party is left at a third of its strength, and a day is lost.";
    const siteNote = (sdef?.notes[how] ?? "") + (retreat && v.delve?.fled ? " It ran from the fight: a quarter of everyone's health, and part of what it had taken here." : "") + seaNote;
    const title = site ? sdef?.titles[how] ?? "THE FIGHT IS OVER"
      : heart ? "THE HEART IS CLAIMED"
      : onMap ? (win ? (onMap === "delve" ? "A NODE IS CLAIMED" : "THE NEST IS CLEARED") : retreat ? "THE PARTY FALLS BACK" : "DRIVEN BACK")
      : win ? "THE DELVE IS WON" : retreat ? "THE PARTY WITHDRAWS" : "THE PARTY FALLS";
    const mapNote = !onMap ? "" : heart
      ? "The device at the centre of the hive goes dark. The portal to Mechanus gutters shut, and the stolen time drains out of the tunnels like water. All through the hive the Vir stop where they stand, listless, waiting for a voice that is not coming back."
      : win ? (onMap === "delve" ? `The node's primordium is yours: ${v.map?.nodes ?? 0} of ${v.map?.nodesNeeded ?? 2} needed to unseal the Heart. The party catches its breath.` : "The way on is open. The party catches its breath.")
      : retreat ? (v.delve?.fled ? "The party runs for the tunnel mouth, bleeding, and leaves part of its takings on the floor behind it. The hive still holds this place." : "The party pulls back to the tunnel mouth with what it has. The hive still holds this place.")
      : "The party drags itself back to the tunnel mouth at a third of its strength. Half the gold and reagents from this fight are lost, and the hive has had time to breed another generation.";
    let h = `<div class="modal" style="${backdrop ? "background:linear-gradient(#1a1110e0,#0b0706ec);backdrop-filter:blur(3px)" : ""}"><h1 style="font-size:38px;${headInk}">${title}</h1>`;
    h += `<div class="sub" ${heart ? `style="font-size:17px;line-height:1.5;color:#eadcc0"` : ""}>${site ? siteNote : onMap ? mapNote : `Rooms cleared ${v.ledger.roomsCleared}/${v.delve?.rooms}. ${win ? "A primordium node lies within reach." : retreat ? (v.delve?.fled ? "The party ran from the fight, and paid for it in blood and in what it dropped." : "The party left the hive early, with everything it carried.") : "Half the delve's gold and reagents were lost in the retreat."}`}</div>`;
    h += `<h2>Spoils</h2><div>🪙 ${v.ledger.gold.toLocaleString("en-US")} gold · 🧪 ${v.ledger.reagents} reagents · ` + GEM_TYPES.filter((g) => v.ledger.gems[g]).map((g) => `<span style="color:${GEM_INFO[g].color}">◆</span> ${v.ledger.gems[g]} ${GEM_INFO[g].name}`).join(" ") + `</div>`;
    if (v.ledger.lines?.length) h += `<div class="lines">${v.ledger.lines.map((l) => `<div>${/relic|boon/.test(l) ? `<span style="color:#c9b4ff">◈</span> ` : ""}${escHtml(l)}</div>`).join("")}</div>`;
    h += `<h2>Heroes</h2><table><tr><th></th><th>damage</th><th>kills</th><th>healing</th><th>crits</th><th>harvested</th><th>downed</th><th>taken</th></tr>` +
      Object.entries(v.ledger.heroStats).filter(([k]) => TEMPLATES[k] && v.units.some((u) => u.id === k)) /* only the heroes who were in this fight */.map(([k, s]) => `<tr><td style="color:${HERO_COLOR[k]}">${TEMPLATES[k].name}</td><td>${s.damage}</td><td>${s.kills}</td><td>${s.heals}</td><td>${s.crits}</td><td>${s.harvested}</td><td>${s.downs}</td><td>${s.damageTaken}</td></tr>`).join("") + `</table>`;
    if (me.role === "dm") {
      // On the map the hive only learns from a full node delve, so small fights skip this part.
      if ((!onMap || onMap === "delve") && !site) {
        h += `<h2>The hive adapts</h2><div class="sub">Time runs fast in the hive. Based on how the party fought, the Vir propose these adaptations. Approve any you like.</div>`;
        h += v.pendingAdaptations.length ? v.pendingAdaptations.map((a) => `<div class="adapt"><label class="chk"><input type="checkbox" data-ad="${a.id}" checked /><span><b>${a.name}</b>: ${a.desc}<br/><i class="sub">${a.why}</i></span></label></div>`).join("") : `<div class="sub">The party gave the hive nothing new to learn from.</div>`;
      }
      h += `<div style="margin-top:14px;display:flex;gap:8px"><button class="btn" id="copy">Copy tabletop summary</button><button class="btn go" id="finish">${onMap ? "Return to the map" : sea ? "Back to the chart" : "Return to lobby"}</button></div>`;
    } else h += `<div class="sub" style="margin-top:14px">Waiting for the DM…</div>`;
    h += `</div>`;
    ov.innerHTML = h; ov.className = "show";
    const cp = document.getElementById("copy"); if (cp) cp.onclick = () => { navigator.clipboard?.writeText(ledgerText()); toast("Copied."); };
    const fin = document.getElementById("finish");
    if (fin) fin.onclick = () => {
      const ids = [...ov.querySelectorAll<HTMLInputElement>("input[data-ad]")].filter((i) => i.checked).map((i) => i.dataset.ad!);
      send({ type: "approveAdaptations", ids });
      send({ type: "endDelve" });
    };
    return;
  }
  ov.className = "";
}

// ------------------------------------------------------------- tooltip
function updateTip() {
  const tip = $("tip");
  if (!view?.room || !hoverTile) { tip.style.display = "none"; return; }
  const u = view.units.find((o) => o.pos.x === hoverTile!.x && o.pos.y === hoverTile!.y && !o.burrowed);
  const item = view.room.items.find((i) => i.pos.x === hoverTile!.x && i.pos.y === hoverTile!.y);
  const trap = view.room.traps.find((t) => t.pos.x === hoverTile!.x && t.pos.y === hoverTile!.y);
  let h = "";
  let hasPic = false, hasAbil = false;
  if (u) {
    const t = TEMPLATES[u.templ];
    const pic = artUrl(lookOf(u)) ?? artUrl(u.templ);
    if (pic) { hasPic = true; h += `<img src="${pic}" alt="" style="display:block;width:220px;height:220px;object-fit:cover;border-radius:8px;border:1px solid #5a4a30;margin-bottom:6px"/>`; }
    h += `<b>${u.name}</b>${u.down ? " (down)" : ""}<br/>`;
    h += u.exact ? `HP ${u.hp}/${u.maxHp} · DEF ${u.def} · ATK +${u.atk}<br/>` : `HP ~${u.hp}% <span class="sub">(use Scholar's Insight to learn more)</span><br/>`;
    if (u.exact && u.resist) {
      const rs = Object.entries(u.resist).map(([k, m]) => (m === 0 ? `<span class="res">immune ${k}</span>` : m < 1 ? `<span class="res">resists ${k}</span>` : `<span class="vul">weak ${k}</span>`));
      if (rs.length) h += rs.join(", ") + "<br/>";
    }
    if (u.hiredLeft) h += `<span style="color:#8fd8ff"><b>Fighting for the party</b> (the bargain): ${u.hiredLeft === 1 ? "this is his last turn" : `${u.hiredLeft} turns, this one included`}, then he goes. Any player may move him; his breath spares the party.</span><br/>`;
    if (u.heads) h += `<span style="color:#ffb070"><b>${u.heads} of ${headCount(u.templ)} heads</b>: ${u.heads} bite${u.heads === 1 ? "" : "s"} a turn. ${u.status.frostbitten ? `<span style="color:#9bdcff">Its stumps are frozen: nothing grows back when its turn begins.</span>` : `When its turn begins it grows back ${regrowOf(u.templ)} health, and a head with every ${TEMPLATES[u.templ].hp / headCount(u.templ)}, unless it took <span style="color:#9bdcff">cold</span> damage since its last turn.`}</span><br/>`;
    const st = Object.entries(u.status).filter(([k]) => k !== "frostbitten").map(([k, n]) => statusText(k, n, "(")).join(", ");
    if (st) h += `Status: ${st}<br/>`;
    if (u.hots?.length) h += `<span style="color:#9bf07a">${u.hots.map((o) => `${o.name}: +${o.amt} at the end of each round, ${o.turns} more round${o.turns === 1 ? "" : "s"}`).join("; ")}.</span><br/>`;
    if (u.status.rooted) h += `<span style="color:#8fe060">Held by Entangling Roots: cannot move, 2 easier to hit, and crushed for ${ABILITIES.entanglingRoots.param.dmg} each time the hive's turn begins.</span><br/>`;
    if (u.side === "hero" && u.status.restrained && !u.down) h += `<span style="color:#d9a8ff">Held fast: cannot move, 2 easier to hit. An ally beside them can spend an action to pull them free.</span><br/>`;
    if (u.templ === "phylactery") h += `<span style="color:#e0c8ff">${u.reformIn !== undefined ? `The lich lies collapsed inside it and reforms ${u.reformIn <= 0 ? "when the hive next moves" : `in ${u.reformIn} round${u.reformIn === 1 ? "" : "s"}`}. It takes full damage now: break it and he is gone for good.` : u.warded ? "Warded: it takes half damage while the lich stands. Break it and he dies at once." : ""}</span><br/>`;
    const prog = view.programs?.find((p) => p.id === u.id);
    if (prog) h += `<span style="color:#ffd27a">Announced: ${prog.slots.length ? prog.slots.map((sl, i) => `${i + 1} ${slotText(sl, me.role === "dm")}`).join(", ") : "nothing yet"}.</span><br/>`;
    const shape = kitOf(u).form;
    if (shape) h += `<span style="color:#bfe8a0">${shape.name}</span><br/>`;
    if (isSpiritTempl(u.templ)) {
      const owner = view.units.find((o) => o.id === u.owner)?.name.split(" ")[0] ?? "its caller", ward = u.ward ? view.units.find((o) => o.id === u.ward)?.name : undefined, prey = u.prey ? view.units.find((o) => o.id === u.prey)?.name : undefined;
      const strike = ABILITIES[t.abilities[0]]?.param;
      h += `<span style="color:#9ff0dc">${escHtml(owner)}'s spirit: nobody steers it. Once a round it goes for ${ward ? `whatever comes within ${ABILITIES.sendPack.param.near} tiles of ${escHtml(ward)}, whom it guards` : prey ? `the ${escHtml(prey)} it was set on` : "the nearest enemy the party has seen"} and strikes${strike ? ` for ${strike.dmg} ${strike.type}${strike.more ? `, and up to ${strike.more} more enemies beside it` : ""} (DC ${strike.dc}: half, and slowed${strike.hold ? "; a failed save is held until the round ends" : ""})` : ""}: at once if it has not struck this round, otherwise when the party's turn ends.${u.until !== undefined ? ` It walks ${u.until - view.round <= 1 ? "this round only" : `${u.until - view.round} more rounds`}.` : ""} The hive can hurt it and kill it; healing mends it; it goes when ${escHtml(owner)} goes down.</span><br/>`;
    }
    h += `<span class="sub">${shape ? shape.desc : t.desc}</span>`;
    // what a Vir can do, once its numbers are known (the DM always sees this; players after Scholar's Insight)
    if (u.side === "enemy" && u.exact && t.abilities.length) {
      hasAbil = true;
      h += `<div class="tabil">` + t.abilities.map((id) => {
        const def = ABILITIES[id], stl = iconStyle(id);
        return `<div>${stl ? `<span class="pic" style="${stl}"></span>` : ""}<span><b>${def.name}</b><br/><span class="sub">${abilityTip(def)}</span></span></div>`;
      }).join("") + `</div>`;
    }
  } else if (item) {
    h += `<b>${item.kind === "gem" ? GEM_INFO[item.gem!].name + " gem" : item.kind === "remains" ? "Vir remains" : item.kind}</b><br/><span class="sub">${item.kind === "remains" ? `Spend a bonus action next to it to harvest (${item.ttl} rounds left).` : "Walk onto it to take it."}</span>`;
  } else if (trap) {
    h += `<b>Trap: ${trap.kind}</b>`;
  } else {
    const c = tileCode(hoverTile.x, hoverTile.y);
    // who in this fight can get up a tall wall (Zaxon; Muddle while he is a spider monkey)
    const climbers = view.units.filter((o) => o.side === "hero" && o.templ !== "echo" && (TEMPLATES[o.templ].tags.includes("climber") || Object.values(TEMPLATES[o.templ].forms ?? {}).some((f) => f.tags?.includes("climber"))))
      .map((o) => o.name + (TEMPLATES[o.templ].tags.includes("climber") ? "" : " in beast shape"));
    const names: Record<string, string> = { s: "Sand", w: "Rock", c: `Tall wall with bone rungs. Only a climber can get onto it${climbers.length ? " (" + climbers.join(", ") + ")" : " (nobody in this party)"}. Up there a climber has the high ground: +2 to hit and +2 defense, and nothing on the floor can follow. It blocks sight like any wall.`, r: "Rubble (costs 2)", q: "Quicksand (ends movement)", a: "Acid (2d6 damage)", l: "Magma: 2d10 fire to whoever steps in, or stands here as a round ends. Things of fire, and whatever flies, are not hurt. A frost flask's blast cools it to rock, and it all cools when the efreet dies.", g: "Glass: open sand that lightning fused. Anyone can stand on it, and nothing can swim under it.", p: "Pit (shove victims fall)", m: "Vir tunnel mouth", "?": "Unexplored" };
    const sdef = view.delve?.site ? SITES[view.delve.site] : undefined;
    if (sdef) Object.assign(names, sdef.look === "rock"
      ? { s: "Bare rock", w: "A boulder: it blocks the way and the view", r: "Scree (costs 2)" }
      : { s: "Deck", w: "Brass and iron: it blocks the way and the view", r: "Cargo (costs 2)" },
      { m: `Where more can arrive once the fight is on: ${sdef.boarding}`, d: "Open sand. Nothing on foot can stand on it: a monster that goes in is gone, and a hero is hauled straight back, 6d6 damage, prone. What flies crosses it." });
    h = `<span class="sub">${names[c] ?? ""}</span>`;
  }
  // a tile the Warden has marked: what lands there, and when
  for (const p of view.programs ?? []) p.slots.forEach((sl, i) => {
    if (!sl.id || !sl.tiles?.some((q) => q.x === hoverTile!.x && q.y === hoverTile!.y)) return;
    const d = ABILITIES[sl.id], pr = d?.param ?? {};
    if (pr.op === "broadside") { h += `<div style="margin-top:5px;color:#ffb040">${p.name}: its gun is laid on this line. When the pirates' next turn begins it fires: ${pr.dmg} ${pr.type} to everyone standing on these tiles, pirates too (DC ${pr.dc} for half). Kill the crew and the gun is silent.</div>`; return; }
    const what = pr.op === "assemble" ? "a drone is built here, unless someone is standing on the tile" : pr.op === "clamp" ? `the nearest hero in this square is seized: ${pr.dmg} ${pr.type} and restrained (DC ${pr.dc}: no hold)` : `${pr.dmg} ${pr.type} to every hero on these tiles (DC ${pr.dc} for half)${pr.op === "slam" ? ", and thrown back on a failed save" : pr.op === "march" ? ", knocked aside, and prone on a failed save" : ""}`;
    h += `<div style="margin-top:5px;color:${PROGRAM_COL[i % PROGRAM_COL.length]}">${p.name}, instruction ${i + 1}: <b>${(sl.name ?? "").toUpperCase()}</b>. When the hive's next turn begins, ${what}.${sl.hidden ? " The players cannot read this one." : ""}</div>`;
  });
  // a patch of Entheranax's hoard that is charged
  if (view.room.charged?.some((pt) => pt.some((q) => q.x === hoverTile!.x && q.y === hoverTile!.y))) {
    h += `<div style="margin-top:5px;color:#8fd8ff">The air crackles here. When his side's next turn begins, lightning strikes this patch: ${CHARGE.dmg} lightning to everyone standing in it, his own too (DC ${CHARGE.dc} for half). It mends a sentinel, and it fuses open sand into glass.</div>`;
  }

  // a hero's plant spell on this tile: say what it does, whatever else is here
  for (const kind of new Set(view.room.fx.filter((f) => f.pos.x === hoverTile!.x && f.pos.y === hoverTile!.y && ZONES[f.kind]).map((f) => f.kind))) {
    const left = Math.max(...view.room.fx.filter((f) => f.kind === kind && f.pos.x === hoverTile!.x && f.pos.y === hoverTile!.y).map((f) => f.turns));
    h += `<div style="margin-top:5px;color:#bfe8a0">${ZONES[kind].tip} <span class="sub">(${left} more round${left === 1 ? "" : "s"})</span></div>`;
  }
  const touched = lastPointer === "touch";
  if (touched) { const what = tapWhat(hoverTile); if (what) h += `<div class="tapagain">${what}</div>`; }
  tip.innerHTML = h;
  tip.style.display = "block";
  // keep all of the card on screen, however tall it is (a picture that has not loaded yet is allowed for)
  const tall = Math.max(tip.offsetHeight, hasPic ? 330 : 0);
  if (touched) { // beside the finger and above it, where the hand is not
    const right = mouse.x + 40 + 290 < window.innerWidth;
    tip.style.left = Math.max(4, right ? mouse.x + 40 : mouse.x - 40 - 290) + "px";
    tip.style.top = Math.max(4, Math.min(window.innerHeight - tall - 6, mouse.y - tall / 2)) + "px";
  } else {
    tip.style.left = Math.min(window.innerWidth - 300, mouse.x + 16) + "px";
    tip.style.top = Math.max(4, Math.min(window.innerHeight - tall - 6, mouse.y + 16)) + "px";
  }
}

// ------------------------------------------------------------- hover cards for buttons
// Anything carrying data-tip gets the game's own hover card: it appears at once, it survives the panels being redrawn
// (which happens whenever anyone at the table does anything), and it works on greyed-out buttons too.
let uiMouse: { x: number; y: number } | null = null;
function tipTarget(x: number, y: number): HTMLElement | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const hit = el?.closest<HTMLElement>("[data-tip]");
  if (hit) return hit;
  // a disabled button lets the mouse through to the panel behind it: find it by where it sits
  const host = el?.closest<HTMLElement>("#bottom, #right, #left");
  if (!host) return null;
  for (const b of host.querySelectorAll<HTMLElement>("[data-tip]")) {
    const r = b.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return b;
  }
  return null;
}
function updateUiTip() {
  const tip = $("uitip");
  const el = uiMouse && !askOpen() ? tipTarget(uiMouse.x, uiMouse.y) : null;
  const abil = el?.dataset.abil ?? null;
  if (abil !== hoverAbility) hoverAbility = abil; // the board previews the reach of the ability under the mouse
  if (!el || !uiMouse) { tip.style.display = "none"; return; }
  if (tip.dataset.for !== el.dataset.tip) { tip.innerHTML = el.dataset.tip!; tip.dataset.for = el.dataset.tip!; }
  tip.style.display = "block";
  const r = el.getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
  let left: number, top: number;
  if (el.closest("#bottom")) { left = r.left + r.width / 2 - w / 2; top = r.top - hgt - 10; } // above the bar
  else if (el.closest("#right")) { left = r.left - w - 12; top = r.top; } // beside the DM's panel
  else { left = uiMouse.x + 16; top = uiMouse.y + 16; }
  tip.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, left)) + "px";
  tip.style.top = Math.max(6, Math.min(window.innerHeight - hgt - 6, top)) + "px";
}
document.addEventListener("mousemove", (e) => { if (lastPointer === "touch") return; uiMouse = { x: e.clientX, y: e.clientY }; updateUiTip(); });
document.addEventListener("mouseleave", () => { uiMouse = null; updateUiTip(); });
window.addEventListener("blur", () => { uiMouse = null; updateUiTip(); });

/**
 * The hive's own boons (shared/hive.ts), for the DM alone: a pick each time the party is handed theirs. A lasting boon
 * changes the hive for good; a one-fight boon is a charge he holds and spends in whichever fight he likes.
 */
let hiveStay = false; // (keep the window open while picks are still owed)
function hiveDialog() {
  const hv = view?.map?.growth?.hive;
  if (!hv || me.role !== "dm") return;
  const btn = (b: ViewHiveBoon): AskBtn => ({
    label: `${b.have ? "✔ " : ""}${escHtml(b.name)}${b.kind === "fight" ? ` <span style="opacity:.7">×${b.charges ?? 0} in hand</span>` : ""}`,
    cls: b.why ? "" : "go",
    hint: `<span style="opacity:.75">${b.kind === "lasting" ? "Lasting." : "One fight."}</span> ${escHtml(b.text)}${b.have ? " <b>The hive has it.</b>" : b.why && hv.owed > 0 ? ` <span style="color:#e08a70">${escHtml(b.why)}</span>` : ""}`,
    fn: () => { if (b.why) { toast(b.why); return; } hiveStay = true; send({ type: "hiveBoon", boon: b.id }); },
  });
  ask("The hive's boons",
    `${hv.owed > 0 ? `<b style="color:#ffd25a">${hv.owed} pick${hv.owed === 1 ? "" : "s"} to make.</b>` : "Nothing to pick right now."} The hive gets one pick each time the party is handed boons (${hv.picks} taken so far). Only you see this. A one-fight boon is spent from the panel on the right while a fight is on the board.`,
    [...hv.boons.map(btn), { label: "Close", hint: "Esc", fn: () => { hiveStay = false; } }]);
}
/** A button for it on the map and the chart, where there is no DM panel (in a fight the panel has its own card). */
function renderHiveFab() {
  const hv = me.role === "dm" ? view?.map?.growth?.hive : undefined;
  const show = !!hv && (view!.phase === "map" || view!.phase === "chart") && !!view!.map?.started;
  let el = document.getElementById("hiveFab");
  if (!show) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("button");
    el.id = "hiveFab";
    el.className = "btn small";
    el.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:60;box-shadow:0 2px 10px #000a";
    el.onclick = hiveDialog;
    document.body.appendChild(el);
  }
  const txt = `🪲 Hive boons${hv!.owed > 0 ? ` · ${hv!.owed} to pick` : ""}`;
  if (el.textContent !== txt) el.textContent = txt;
  el.style.borderColor = hv!.owed > 0 ? "#ffd25a" : "";
  el.style.color = hv!.owed > 0 ? "#ffd25a" : "";
  el.title = "Only you see this. The hive gets a pick each time the party is handed boons.";
}

function renderAll() {
  renderHiveFab();
  if (hiveStay) { hiveStay = false; if ((view?.map?.growth?.hive?.owed ?? 0) > 0) hiveDialog(); }
  renderTop(); renderLeft(); renderRight(); renderBottom(); renderOverlay(); renderMap(view, me); renderChart(view, me); updateHint();
  // a hover card left over from the board must not sit on top of a window
  if (hoverTile && $("overlay").classList.contains("show")) { hoverTile = null; updateTip(); }
}

// ============================================================== guidance bar
let lastHint = "", lastHintH = -1;
function hintText(): { html: string; tone: "act" | "wait" | "" } {
  const v = view;
  if (!v || v.phase === "lobby" || v.phase === "map" || v.phase === "chart" || v.phase === "delveEnd") return { html: "", tone: "" };
  if (me.role === "spectator") return { html: "Spectating.", tone: "wait" };
  const u = selUnit();
  if (placing) return { html: `<b>Placing: ${placing.label}</b> — click a tile on the map. Right-click or Esc to cancel.`, tone: "act" };
  if (v.phase === "setup") {
    if (me.role === "dm") return { html: "<b>Setup:</b> spend your budget on enemies and traps in the right panel (treasure is free and adds budget), then press <b>Begin combat</b>. The players are placing their heroes in the gold square meanwhile.", tone: "act" };
    const own = setupHeroes().filter((o) => mine.includes(o.id));
    if (!v.room?.startBox?.length || !own.length) return { html: "The DM is preparing the room…", tone: "wait" };
    if (partyReadyC()) return { html: "The party is in position. The DM is still preparing the room…", tone: "wait" };
    const todo = own.find((o) => !o.ready);
    if (!todo) return { html: "You're ready. Waiting for the rest of the party (and the DM)…", tone: "wait" };
    return { html: `<b>Place ${own.length > 1 ? escHtml(todo.name) : "your hero"}:</b> ${touchUi ? "tap" : "click"} a square inside the <b style="color:#e8c46a">gold square</b> to stand there (no sharing a square), then press <b>Ready</b> in the right panel. You can move again until the whole party is ready.`, tone: "act" };
  }
  if (v.phase === "cleared") return { html: "Room cleared.", tone: "wait" };
  const heroGuide = (h: ViewUnit, own: boolean): { html: string; tone: "act" | "wait" | "" } => {
    if (armed && armed.ability !== "feed") {
      const def = ABILITIES[armed.ability];
      if (def.kind === "sunbeam") return { html: `<b>${def.name}</b>: move the mouse over one of the four lanes to see what it burns, then click. It passes over the party, and carries on past the outline into any dark beyond, as far as the wall. Right-click or Esc cancels.`, tone: "act" };
      if (def.kind === "gunLine") return { html: `<b>${def.name}</b>: stand at the gun, move the mouse over one of its four lines to see what the shot goes through, then click. One shot a fight, whoever fires it. Right-click or Esc cancels.`, tone: "act" };
      if (def.kind === "grapple") return { html: `<b>${def.name}</b>: click any highlighted tile to swing there. The hook needs a high place within 7 tiles and lands you within 7 of that. Right-click or Esc cancels.`, tone: "act" };
      if (def.kind === "jump") return { html: `<b>${def.name}</b>: click a highlighted tile to leap there, over anything in between. It costs 1 movement a tile. Right-click or Esc cancels.`, tone: "act" };
      if (def.kind === "wave" || def.kind === "gaze") return { html: `<b>${def.name}</b>: move the mouse to one of the four sides to see what it covers, then click. Right-click or Esc cancels.`, tone: "act" };
      if (def.kind === "hurl") return { html: armed.first ? `<b>${def.name}</b>: now click <b>where to throw it</b>, within ${hurlReach(def, armed.first)} tiles: another enemy or an empty tile you can see, a wall, a pit or open sand. Right-click or Esc cancels.` : `<b>${def.name}</b>: click an <b>enemy beside you</b> to pick it up (anything but a boss). Right-click or Esc cancels.`, tone: "act" };
      if (def.kind === "translocate") return { html: `<b>${def.name}</b>: click any highlighted tile to step out of the air there. ${h.uses.translocate ?? 0} left this delve. Right-click or Esc cancels.`, tone: "act" };
      const what = def.target === "enemy" ? "click an <b>enemy</b>" : def.target === "tile" ? "click a <b>tile</b>" : def.target === "downedAlly" ? "click a <b>downed ally</b>" : "click an <b>ally</b>";
      return { html: `<b>${def.name}</b>: ${what} in the highlighted range${def.radius ? ` (blast radius ${def.radius})` : ""}. Right-click or Esc cancels.`, tone: "act" };
    }
    if (armed?.ability === "feed") return { html: "<b>Choose a gem</b> in the bar below.", tone: "act" };
    if (echoSel) return { html: `<b>Echo selected.</b> Click a <b>tile</b> to move it (free). Click an <b>enemy next to it</b> to strike from the echo (uses one of your attacks). Click <b>${h.name}</b> to go back.`, tone: "act" };
    const who = own ? "Your turn." : `${h.name}'s turn.`;
    // standing where the Warden's next instruction lands, or held fast: say so before anything else
    const marked = (v.programs ?? []).flatMap((p) => p.slots.filter((sl) => sl.tiles?.some((q) => q.x === h.pos.x && q.y === h.pos.y)).map((sl) => (sl.name ?? "").toUpperCase()));
    const warn = (marked.length ? ` <span style="color:#ff9a80"><b>${own ? "You are" : h.name + " is"} standing in the Warden's ${marked.join(" and ")}:</b> it lands when the hive moves.</span>` : "") +
      (h.status.restrained ? ` <span style="color:#d9a8ff"><b>Held fast:</b> ${own ? "you" : "they"} cannot move until an ally beside ${own ? "you" : "them"} spends an action to pull ${own ? "you" : "them"} free.</span>` : "");
    if (warn) { // (the strip is two lines: the warning replaces the routine reminder instead of being cut off after it)
      const atkW = h.actions > 0 ? `${h.actions} attack${h.actions === 1 ? "" : "s"} left` : "no attacks left";
      return { html: `<b>${who}</b>${warn} <span style="opacity:.8">${h.moveLeft} move, ${atkW}.</span>`, tone: "act" };
    }
    const echoTip = v.units.some((x) => x.templ === "echo" && x.owner === h.id) ? " Click the <b>echo</b> to command it." : "";
    // say how many attacks are left: some heroes get two or three a turn, each one click on any enemy in reach
    const atk = h.actions > 1 ? ` (<b>${h.actions} attacks</b> left)` : h.actions === 1 ? " (1 attack left)" : " (no attacks left)";
    if (h.moveLeft > 0) return { html: `<b>${who}</b> Click a <b>glowing tile</b> to move (${h.moveLeft} left). Click an <b>enemy</b> to attack it${atk}, or pick an ability below.${echoTip} <b>E</b> ends the turn.`, tone: "act" };
    const dashTip = h.actions > 0 && !h.status.restrained ? " <b>Dash</b> trades your attacks for another move." : "";
    return { html: `<b>${who}</b> No movement left. Click an <b>enemy</b> to attack${atk}, use an ability below, or End turn.${dashTip}${echoTip}`, tone: "act" };
  };
  // Who the table is waiting on, with who plays them, so nobody has to ask over voice: "Fahar (Sam), Zaxon (DM)".
  const stillToAct = (skip: string[] = []) => {
    const taken = v.lobby?.taken ?? {};
    // (the same units the server waits for before the hive moves: every standing party unit but echoes)
    const left = v.units.filter((x) => x.side === "hero" && x.templ !== "echo" && !isSpiritTempl(x.templ) && !x.done && !x.down && !skip.includes(x.id));
    const who = (id: string) => taken[id] ?? (ROSTER.includes(id) ? "no player" : "anyone"); // (Entheranax, while hired, is anyone's to move)
    return left.map((x) => `${escHtml(x.name)} <span style="opacity:.75">(${escHtml(who(x.id))})</span>`).join(", ");
  };
  if (me.role === "player") {
    if (!mine.length) return { html: "You have no hero. Pick one in the lobby.", tone: "wait" };
    if (v.phase === "dm") return { html: "The hive is moving…", tone: "wait" };
    const own = v.units.filter((x) => mine.includes(x.id));
    const left = own.filter((x) => !x.done && !x.down);
    if (mine.length === 1) {
      const me_ = own[0];
      if (!me_ || me_.down) return { html: "Your hero is down.", tone: "wait" };
      if (me_.done) { const w = stillToAct(); return { html: w ? `Your turn is over. Still to act: ${w}.` : "Your turn is over. Waiting for the other heroes…", tone: "wait" }; }
      return heroGuide(me_, true);
    }
    // several heroes in one pair of hands: say whose turn is on screen and who is still to go
    if (!left.length) {
      if (own.every((x) => x.down)) return { html: "Your heroes are down.", tone: "wait" };
      const w = stillToAct();
      return { html: w ? `All your heroes have acted. Still to act: ${w}.` : "All your heroes have acted. Waiting for the hive…", tone: "wait" };
    }
    const cur = u && left.some((x) => x.id === u.id) ? u : left[0];
    const g0 = heroGuide(cur, false);
    const others = left.filter((x) => x.id !== cur.id).map((x) => x.name);
    return { html: g0.html + (others.length ? ` <span style="opacity:.8">Still to act: ${others.join(", ")} (click a hero to switch).</span>` : ""), tone: g0.tone };
  }
  // DM
  if (v.phase === "players") {
    if (u && u.side === "hero" && controllable(u)) {
      const g0 = heroGuide(u, false);
      // the DM is holding a hero: say how to let go of it, so a click on the board does not move it by accident
      return { html: g0.html + (armed || echoSel ? "" : ` <span style="opacity:.8"><b>Esc</b> or a right-click lets go of ${u.name}.</span>`), tone: g0.tone };
    }
    const w = stillToAct();
    return { html: w ? `Heroes' turn. Still to act: ${w}. <b>Click a hero</b> to play it yourself.` : "Heroes' turn: everyone has acted.", tone: w ? "act" : "wait" };
  }
  if (v.phase === "dm") {
    if (armed && u) {
      const def = ABILITIES[armed.ability];
      if (def.kind === "program") return { html: `<b>${def.name}</b>: ${def.param.op === "assemble" ? "click a highlighted tile to build on" : "click one of the four highlighted lines to pick the direction"}. It is queued, not fired: it runs when the hive's next turn begins. Right-click or Esc cancels.`, tone: "act" };
      return { html: `<b>${def.name}</b>: click a target in the highlighted range.`, tone: "act" };
    }
    if (u?.tags.includes("program") && controllable(u)) {
      const left = PROGRAM_SLOTS - (u.program?.length ?? 0);
      return { html: `<b>${u.name}:</b> ${u.moveLeft > 0 && !u.program?.length ? `step first if you want (${u.moveLeft} tiles), then ` : ""}${left > 0 ? `queue <b>${left} instruction${left === 1 ? "" : "s"}</b> from the bar below` : "its program is written (<b>Rewrite</b> to change it)"}. Everyone sees them painted on the floor; they run when the hive's next turn begins. An empty slot fills itself.`, tone: "act" };
    }
    return { html: "<b>Hive phase:</b> press <b>Auto-act minions</b> (right panel), or click an enemy to move it and use its abilities yourself. Then press <b>End hive phase</b>.", tone: "act" };
  }
  return { html: "", tone: "" };
}
function updateHint() {
  const h = $("hint");
  const { html: said, tone } = hintText();
  const html = touchUi ? touchWords(said) : said;
  const key = html + tone;
  if (key !== lastHint) {
    lastHint = key;
    h.innerHTML = html ? `<span>${html}</span>` : "";
    h.className = tone;
    h.style.display = html ? "flex" : "none";
    h.title = html ? h.textContent ?? "" : ""; // all of it on hover, should a narrow screen cut it short
  }
  // The guidance sits in a strip of its own above the board, never over it: the board is laid out in what is left.
  // (the strip's height is fixed, so this changes only when the strip comes or goes, not with its wording)
  const hh = html ? h.offsetHeight : 0;
  if (hh !== lastHintH) {
    lastHintH = hh;
    $("stage").style.setProperty("--hint-h", hh + "px");
    resize();
  }
  const eb = $("endbtn");
  const u = selUnit();
  const show = !!(view && view.phase === "players" && u && u.side === "hero" && controllable(u));
  eb.style.display = show ? "block" : "none";
  // a tablet has no Esc and no right button: these stand in for them
  $("cancelbtn").style.display = touchUi && view?.room && (armed || placing || echoSel || pingMode) ? "block" : "none";
  $("fitbtn").style.display = touchUi && view?.room && zoom.k > 1.01 ? "block" : "none";
}
/** The guidance strip in a tablet's words: taps, the Cancel button, no keys. */
function touchWords(h: string): string {
  return h
    .replace(/Right-click or Esc (cancels|to cancel)\.?/g, "<b>Cancel</b> (bottom right) stops.")
    .replace(/<b>Esc<\/b> or a right-click lets go of ([^.<]+)\./g, "<b>✕ deselect</b> (right) lets go of $1.")
    .replace(/move the mouse over one of (the four lanes|its four lines) to see (what it burns|what the shot goes through), then click/g, "tap one of $1 to see $2, then tap it again")
    .replace(/ <b>E<\/b> ends the turn\./g, "")
    .replace(/\bClick\b/g, "Tap").replace(/\bclick\b/g, "tap");
}
$("cancelbtn").onclick = () => cancelArmed();
$("fitbtn").onclick = () => { zoom.k = 1; zoom.tx = 0; zoom.ty = 0; };
setInterval(updateHint, 120);
$("endbtn").onclick = () => { const u = selUnit(); if (u && controllable(u)) endTurn(u); };

// ============================================================== render loop
let dpr = window.devicePixelRatio || 1;
function resize() {
  // (the canvas, not the stage: the guidance strip takes the top of the stage for itself)
  const w = cv.clientWidth, h = cv.clientHeight;
  dpr = window.devicePixelRatio || 1;
  cv.width = Math.floor(w * dpr);
  cv.height = Math.floor(h * dpr);
}
window.addEventListener("resize", resize);

/** The area an ability covers, as the board draws it: where, how big, in what colour, and whom to mark inside it. */
function aoeOf(u: ViewUnit, def: AbilityDef, center: Pos): NonNullable<Ui["aoe"]> {
  const blast = def.kind === "aoe" || def.kind === "aoeSelf";
  const helps = ["heal", "massHeal", "bless"].includes(def.kind);
  const color = blast ? DAMAGE_COLORS[def.param?.type] ?? "#ff7a32"
    : def.kind === "callSpirit" ? (def.param?.spirit === "earthspirit" ? "#e0b070" : "#7fe8d0") : def.kind === "zone" ? "#62c44c"
    : def.kind === "lore" ? "#8ee8ff" : helps ? "#9fe88a" : "#ffe9a0";
  // a hero's blast burns friend and foe alike; the Vir's own blasts pass over the Vir
  const hero = u.side === "hero";
  return { center, radius: def.radius ?? (def.kind === "aoeSelf" ? 4 : 1), color, side: u.side, mark: blast && hero ? "all" : helps ? "friends" : "foes", warnFriends: blast && hero };
}

function buildUi(): Ui {
  const ui: Ui = { sel, hover: hoverTile, role: me.role, myHeroId: me.heroId };
  if (!view?.room) return ui;
  // a new room starts fitted to the screen again
  const rk = (view.delve?.site ?? "") + "|" + view.room.name;
  if (rk !== zoomRoom) { zoomRoom = rk; zoom.k = 1; zoom.tx = 0; zoom.ty = 0; }
  ui.zoom = zoom;
  ui.programs = programsUi();
  const u = selUnit();
  // setup: the party's start square, washed gold for everyone (where the heroes may stand, where the DM may not build)
  if (view.phase === "setup" && view.room.startBox?.length) {
    const w = view.room.w;
    ui.startBox = new Set(view.room.startBox.map((p) => p.y * w + p.x));
  }
  if (placing) { return ui; }
  const myEcho = u && echoSel ? view.units.find((o) => o.templ === "echo" && o.owner === u.id) : undefined;
  if (u && myEcho && !armed) {
    // commanding the echo: ring on the echo, where it may go, and which enemies it can strike
    ui.sel = myEcho.id;
    if (controllable(u)) {
      ui.range = validTargetTiles(u, ABILITIES["echoPlace"]).targets;
      const tg = new Set<number>();
      for (const o of view.units) if (o.side !== u.side && !o.down && !o.burrowed && dist(o.pos, myEcho.pos) <= 1) tg.add(o.pos.y * view.room.w + o.pos.x);
      ui.targets = tg;
    }
    return ui;
  }
  // The DM has a monster selected: any hidden hero it cannot notice from where it stands pulses red (2026-12-22).
  if (me.role === "dm" && u && u.side === "enemy" && !u.isObject) {
    const detect = view.detect ?? 2;
    const unseen = view.units.filter((h) => h.side === "hero" && h.hidden && !h.down && dist(h.pos, u.pos) > detect).map((h) => h.id);
    if (unseen.length) ui.unseen = new Set(unseen);
  }
  // The mouse is over an ability button: show on the board how far it reaches, or the area it covers, before it is used.
  const peek = u && !armed && hoverAbility && kitOf(u).abilities.includes(hoverAbility) ? ABILITIES[hoverAbility] : null;
  if (u && peek && isBand(peek)) { ui.range = validTargetTiles(u, peek).range; return ui; } // the four lanes it could take
  if (u && peek && peek.kind === "program") {
    // an instruction of the Warden: the lines or tiles it can be aimed at, or (Slam, Clamp) the shape itself
    if (peek.target === "tile") ui.range = validTargetTiles(u, peek).range;
    else ui.aoe = programAoe(u, peek);
    return ui;
  }
  if (u && peek && (peek.range || peek.kind === "aoeSelf")) {
    if (peek.kind === "aoeSelf") ui.aoe = aoeOf(u, peek, u.pos);
    else if (peek.target === "none" || peek.target === "self") ui.aoe = { ...aoeOf(u, peek, u.pos), radius: peek.range, square: true };
    else { const { range, targets } = validTargetTiles(u, peek); ui.range = range; ui.targets = peek.target === "tile" && peek.radius ? null : targets; }
    return ui;
  }
  if (u && controllable(u)) {
    if (armed && armed.ability !== "feed") {
      const def = ABILITIES[armed.ability];
      const { range, targets } = validTargetTiles(u, def);
      // An area spell can be aimed at any tile in range: boxing every one of them in red buried the blast itself.
      // The range is washed gold, and the area under the mouse gets its own bright outline.
      ui.range = range; ui.targets = def.kind === "program" || isBand(def) || (def.target === "tile" && def.radius) ? null : targets;
      if (def.kind === "program") { if (hoverTile && range.has(hoverTile.y * view.room.w + hoverTile.x)) ui.aoe = programAoe(u, def, hoverTile); }
      else if (isBand(def)) { if (hoverTile && range.has(hoverTile.y * view.room.w + hoverTile.x)) ui.aoe = sunbeamAoe(u, def, hoverTile); }
      else if (def.kind === "breathLine" || def.kind === "glassRoad") { if (hoverTile && range.has(hoverTile.y * view.room.w + hoverTile.x)) { const tl = breathLineC(u.pos, hoverTile, def.param.len); if (tl.length) ui.aoe = { center: u.pos, radius: 0, tiles: tl, color: "#8fd8ff", side: u.side, mark: "foes" }; } }
      else if (def.radius && hoverTile && range.has(hoverTile.y * view.room.w + hoverTile.x)) ui.aoe = aoeOf(u, def, hoverTile);
      if (def.kind === "aoeSelf") ui.aoe = aoeOf(u, def, u.pos);
    } else if (!armed && u.moveLeft > 0) {
      const map = reachC(u);
      ui.reach = new Map([...map].filter(([i]) => !occupied({ x: i % view!.room!.w, y: (i / view!.room!.w) | 0 }, u.id)).map(([i, n]) => [i, n.cost]));
      if (hoverTile) {
        const hi = hoverTile.y * view.room.w + hoverTile.x;
        if (map.has(hi) && !occupied(hoverTile, u.id)) ui.path = pathSteps(map, hi, view.room.w).map((s) => ({ x: s.x, y: s.y }));
      }
    }
  }
  return ui;
}

let lastDrawErr = 0;
let lastFrameAt = 0;
function drawOnce(t: number) {
  lastFrameAt = performance.now();
  try {
    layout = draw(cv, view, buildUi(), t, dpr);
  } catch (e) {
    const now = Date.now();
    if (now - lastDrawErr > 3000) { lastDrawErr = now; console.error("draw failed", e); }
    // drop any effect that might be poisoned so the board comes back
    try { R.fx.length = 0; } catch {}
  }
}
function frame(t: number) {
  requestAnimationFrame(frame); // schedule first: a drawing error must never stop the loop
  drawOnce(t);
}
// Browsers pause animation frames for tabs in the background. Keep the board (and click positions) current anyway.
setInterval(() => {
  const st = $("stage");
  if (st.clientWidth > 0 && Math.abs(Math.floor(st.clientWidth * dpr) - cv.width) > 1) resize(); // a missed resize notification
  if (performance.now() - lastFrameAt > 400) drawOnce(performance.now());
}, 250);

// ============================================================== boot
resize();
new ResizeObserver(resize).observe($("stage"));
renderAll();
/** Painted surfaces for the interface: leather on the side panels, old wood on the top and bottom bars (art/panel.jpg, art/bar.jpg). */
function applyTextures() {
  const root = document.documentElement;
  for (const k of ["panel", "bar", "frame"]) {
    const url = k === "frame" ? frameUrl() : artUrl(k);
    if (url && texSet[k] !== url) { texSet[k] = url; root.style.setProperty("--tex-" + k, `url('${url}')`); }
    root.classList.toggle("tex-" + k, !!url);
  }
}
const texSet: Record<string, string> = {};
initMap({ send, toast, ask, freeSeat, resetSeats, pickSeat, mine: () => mine, pingArmed: () => pingMode, pingDone: () => { if (pingMode) setPing(false); } });
loadArt(() => { lastOverlayKey = ""; try { applyTextures(); renderAll(); } catch {} }); // portraits redraw once a picture arrives
loadSounds(); // recordings in the sounds/ folder replace the built-in sounds of the same name
loadMusic(); // tracks in the music/ folder
setMusic(...musicFor(null));
connect();
requestAnimationFrame(frame);
// Debug/test hook: lets an automated click-bot drive the real UI (real DOM clicks at real pixel positions).
(window as any).__virband = {
  get view() { return view; }, get me() { return me; }, send,
  get sel() { return sel; }, set sel(v: string | null) { sel = v; echoSel = false; armed = null; renderAll(); },
  get armed() { return armed?.ability ?? null; }, get echoSel() { return echoSel; },
  tileClient(x: number, y: number) {
    if (!layout) return null;
    const r = cv.getBoundingClientRect();
    return { x: r.left + layout.ox + (x + 0.5) * layout.ts, y: r.top + layout.oy + (y + 0.5) * layout.ts };
  },
  clickTile(x: number, y: number) {
    const c = (window as any).__virband.tileClient(x, y);
    if (!c) return false;
    cv.dispatchEvent(new MouseEvent("click", { clientX: c.x, clientY: c.y, bubbles: true }));
    return true;
  },
  toast() { return $("toast").lastElementChild?.textContent ?? ""; },
  /** Test hook: no "end the turn with attacks left?" question (the bots end turns on purpose). */
  noEndTurnAsk() { endTurnNoAsk = true; },
  /** Test hook: the tiles the selected unit could aim this ability at right now (what the board outlines). */
  targetTiles(ability: string) { const u = selUnit(); const def = ABILITIES[ability]; return u && def && view?.room ? [...validTargetTiles(u, def).targets].map((i) => ({ x: i % view!.room!.w, y: (i / view!.room!.w) | 0 })) : []; },
  ABILITIES, TEMPLATES, drawToken, R, playEvents, mapClick, get mapState() { return mapState(); }, chartClick, get chartState() { return chartState(); },
  sfx, sfxLog, get sounds() { return soundNames(); }, soundInfo, outputPeak, musicState, setMusicOn, setMuted, setMusic, ignoredFiles,
};
