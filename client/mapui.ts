// The overworld map screen: hexes joined by paths, the party's marker, and a side panel for whatever is selected.
// It is plain SVG and HTML laid over the game board while the game is in its "map" phase.
import type { View, ViewHex, ViewMap } from "../shared/view";
import type { LoreCard, MapPath, PathKind } from "../shared/types";
import { HEX_INFO, PATH_INFO, LORE_OUTCOMES, pathOpeners } from "../shared/mapinfo";
import { MERCENARIES, PARTY_MAX, ROSTER, TEMPLATES } from "../shared/data";
import { relicById } from "../shared/growth";
import { artUrl, HERO_COLOR, drawToken } from "./render";
import { sfx } from "./sfx";

type Me = { role: string; heroId?: string };
type AskBtn = { label: string; cls?: string; hint?: string; fn?: () => void };
interface Deps {
  send: (m: any) => void;
  toast: (t: string) => void;
  ask: (title: string, text: string, buttons: AskBtn[]) => void;
  freeSeat: (hero: string, by: string, gone: boolean) => void;
  resetSeats: (taken: Record<string, string>, away: string[]) => void;
  pickSeat: (hero: string, takenBy?: string) => void;
  mine: () => string[]; // a player's own heroes (one player may run several)
  pingArmed: () => boolean; // the Ping button was pressed: the next click marks a hex for everyone
  pingDone: () => void;
}
let deps: Deps;
export function initMap(d: Deps) { deps = d; }

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const para = (s: unknown) => esc(s).replace(/\n/g, "<br/>");

// ------------------------------------------------------------ state
let view: View | null = null;
let me: Me = { role: "player" };
let selHex: number | null = null;
let swapFrom: number | null = null; // DM, before the expedition: the first hex of a swap
let downHex: number | null = null; // for drag-to-swap
let library: LoreCard[] = [];
let fresh = new Map<number, number>(); // hex -> time it was revealed (for the flash)
let floats: { hex: number; text: string; color: string; until: number; ping?: number }[] = [];
let lastSvg = "", lastPanel = "", lastHead = "", lastLore = "";
let built = false;

export function setLoreLibrary(cards: LoreCard[]) { library = cards; lastPanel = ""; if (view) renderMap(view, me); }
export const mapState = () => ({ selHex, swapFrom, library: library.length });

// ------------------------------------------------------------ geometry
const S = 76; // distance scale: neighbouring hexes are S * sqrt(3) apart
const HR = 43; // drawn radius of a hex, small enough that the roads between them show
const center = (h: { q: number; r: number }) => ({ x: S * Math.sqrt(3) * (h.q + h.r / 2), y: S * 1.5 * h.r });
const hexPoints = (r: number) => Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 180) * (60 * i - 30);
  return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
}).join(" ");

const KIND_LOOK: Record<string, { glyph: string; fill: string; rim: string }> = {
  unknown: { glyph: "?", fill: "#14100e", rim: "#4a3a2c" },
  entrance: { glyph: "⌂", fill: "#2a2116", rim: "#c9a24a" },
  cache: { glyph: "◆", fill: "#3a2a10", rim: "#e0b84a" },
  fight: { glyph: "⚔", fill: "#3a1410", rim: "#d0402e" },
  lore: { glyph: "❦", fill: "#241a3a", rim: "#a884e8" },
  delve: { glyph: "❖", fill: "#16300f", rim: "#9ad84f" },
  heart: { glyph: "♥", fill: "#3a0d1c", rim: "#ff6a8a" },
};
const PATH_LOOK: Record<PathKind, { glyph: string; color: string }> = {
  open: { glyph: "", color: "#8a6a3e" },
  gate: { glyph: "▒", color: "#7fd0a0" },
  rubble: { glyph: "▲", color: "#c9a06a" },
  dark: { glyph: "☾", color: "#a884e8" },
  climb: { glyph: "⇣", color: "#8ab4e0" },
};

const isCombat = (h: ViewHex) => h.kind === "fight" || h.kind === "delve" || h.kind === "heart";
const pathOf = (m: ViewMap, a: number, b: number) => m.paths.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
const canAct = () => me.role === "dm" || (me.role === "player" && deps.mine().length > 0);
const seated = () => Object.keys(view?.lobby?.taken ?? {});
/** May this client choose a boon for that hero? Whoever plays them; a hero nobody plays tonight, anyone at the table. */
function mayPick(hero: string): boolean {
  const by = view?.lobby?.taken?.[hero];
  if (me.role === "dm") return !by || by === "DM";
  return me.role === "player" && deps.mine().length > 0 && (deps.mine().includes(hero) || !by);
}
/** A boon or relic as a small tag: the name, with what it does on hover. */
const gainChip = (x: { kind: string; name: string; text: string }, extra = "") =>
  `<span class="chip ${x.kind === "relic" ? "relic" : "boon"}" title="${esc(x.name)}: ${esc(x.text)}"${extra}>${x.kind === "relic" ? "◈" : "✦"} ${esc(x.name)}</span>`;

// ------------------------------------------------------------ events (sound and small effects)
export function playMapEvents(events: any[]) {
  const now = performance.now();
  for (const e of events) {
    if (e.t !== "map") continue;
    switch (e.what) {
      case "move": [0, 260, 520].forEach((d) => setTimeout(() => sfx("step", "map-move"), d)); break;
      case "reveal": fresh.set(e.hex, now); setTimeout(() => sfx("pages", "map-reveal"), 600); break;
      case "loot": {
        const bits = [];
        if (e.gold) bits.push(`+${Number(e.gold).toLocaleString("en-US")} gold`);
        if (e.reagents) bits.push(`+${e.reagents} reagent${e.reagents > 1 ? "s" : ""}`);
        if (e.gem) bits.push(`a ${e.gem}`);
        floats.push({ hex: e.hex, text: bits.join(", "), color: "#ffd98a", until: now + 3200 });
        setTimeout(() => sfx("loot", "map-loot"), 700);
        break;
      }
      case "path": {
        const k = e.kind as PathKind;
        if (e.how === "force") sfx("collapse", "map-force");
        else if (k === "gate") sfx("thud", "map-gate");
        else if (k === "rubble") sfx("boom", "map-rubble");
        else if (k === "dark") sfx("cast", ["map-bolt", "guidingbolt"]);
        else sfx("dash", "map-climb");
        break;
      }
      case "camp": sfx("heal", "map-camp"); break;
      case "mend": sfx("heal"); break;
      case "tonic": sfx("tonic"); break;
      case "stir": sfx("spawn", "map-stir"); break;
      case "lore": setTimeout(() => sfx("pages", "map-lore"), 700); break;
      case "begin": sfx("banner", "map-begin"); break;
      case "relic": // found in a cache: said a beat after the gold
        floats.push({ hex: e.hex, text: "a relic: " + String(e.name ?? ""), color: "#c9b4ff", until: now + 5200 });
        setTimeout(() => sfx("loot", "map-relic"), 1500);
        break;
      case "boon": {
        const at = view?.map?.at;
        if (at !== undefined) floats.push({ hex: at, text: `${TEMPLATES[e.hero]?.name ?? ""}: ${String(e.name ?? "")}`, color: (e.hero && HERO_COLOR[e.hero]) || "#ffd98a", until: now + 3600 });
        sfx("banner", "map-boon");
        break;
      }
      case "relicGive": sfx("click", "map-relic"); break;
      case "ping": // "look at this hex", from a player or the DM
        floats = floats.filter((f) => !(f.ping && f.hex === e.hex));
        floats.push({ hex: e.hex, text: "▼ " + String(e.by ?? ""), color: (e.hero && HERO_COLOR[e.hero]) || "#ffe9a0", until: now + 3400, ping: now });
        sfx("ping");
        break;
    }
  }
}

// ------------------------------------------------------------ drawing
function build() {
  const el = $("mapScreen");
  el.innerHTML = `
    <div id="mHead"></div>
    <div id="mBody">
      <div id="mStage">
        <svg id="mSvg" viewBox="-360 -300 720 620" preserveAspectRatio="xMidYMid meet">
          <defs>
            <clipPath id="hexclip"><polygon points="${hexPoints(HR - 2)}"/></clipPath>
            <clipPath id="heartclip"><polygon points="${hexPoints(HR + 9)}"/></clipPath>
            <radialGradient id="mGlow"><stop offset="0" stop-color="#ffcf7a" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf7a" stop-opacity="0"/></radialGradient>
            <filter id="mGrey"><feColorMatrix type="saturate" values="0.15"/><feComponentTransfer><feFuncR type="linear" slope=".55"/><feFuncG type="linear" slope=".55"/><feFuncB type="linear" slope=".55"/></feComponentTransfer></filter>
          </defs>
          <g id="mPaths"></g><g id="mHexes"></g><g id="mParty"></g><g id="mFloat"></g>
        </svg>
        <div id="mBanner"></div>
        <div id="mLegend"></div>
      </div>
      <div id="mPanel"></div>
    </div>
    <div id="mLore"></div>`;
  const svg = $("mSvg");
  const hexOf = (t: EventTarget | null) => {
    const g = (t as Element | null)?.closest?.("[data-hex]") as HTMLElement | null;
    return g ? parseInt(g.dataset.hex!, 10) : null;
  };
  svg.addEventListener("pointerdown", (e) => { downHex = hexOf(e.target); });
  svg.addEventListener("pointerup", (e) => {
    const up = hexOf(e.target), from = downHex;
    downHex = null;
    const m = view?.map;
    if (!m || up === null) return;
    // Alt+click, or a click after pressing Ping: everyone sees a marker on that hex
    if (e.altKey || deps.pingArmed()) { deps.send({ type: "ping", hex: up }); deps.pingDone(); return; }
    // the DM, before the expedition begins, drags one hex onto another to swap what they hold
    if (me.role === "dm" && !m.started && from !== null && from !== up) { deps.send({ type: "mapSwap", a: from, b: up }); selHex = up; swapFrom = null; return; }
    clickHex(up);
  });
  built = true;
}

function clickHex(id: number) {
  const m = view?.map;
  if (!m) return;
  if (me.role === "dm" && !m.started && swapFrom !== null) {
    if (swapFrom !== id) deps.send({ type: "mapSwap", a: swapFrom, b: id });
    swapFrom = null; selHex = id;
  } else if (selHex === id && m.moves.includes(id) && canAct() && m.lore === null) {
    travel(id); // a second click on a hex you can walk to goes there
    return;
  } else selHex = id;
  sfx("click");
  lastPanel = ""; lastSvg = "";
  renderMap(view!, me);
}
function travel(id: number) { deps.send({ type: "mapMove", to: id }); selHex = null; }

/** Test and click-bot hook: act on a hex as a real click would. */
export function mapClick(id: number) { clickHex(id); }

function drawSvg(m: ViewMap) {
  const here = m.hexes[m.at];
  const sealed = m.nodes < m.nodesNeeded;
  const blockedHere = isCombat(here) && !here.cleared;
  const now = performance.now();
  for (const [k, t] of fresh) if (now - t > 2600) fresh.delete(k);
  floats = floats.filter((f) => f.until > now);
  // (pictures arrive one by one after the page opens, so which of them are in is part of the key)
  const arts = ["hex_unknown", "hex_entrance", "hex_cache", "hex_fight", "hex_lore", "hex_delve", "hex_heart", "path_gate", "path_rubble", "path_dark", "path_climb"].map((k) => (artUrl(k) ? 1 : 0)).join("");
  const key = JSON.stringify([m, selHex, swapFrom, me.role, [...fresh.keys()], floats.map((f) => f.text + (f.ping ?? "")), arts]);
  if (key === lastSvg) return;
  lastSvg = key;

  // paths
  let ps = "";
  for (const p of m.paths) {
    const A = center(m.hexes[p.a]), B = center(m.hexes[p.b]);
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len, off = HR - 5;
    const x1 = A.x + ux * off, y1 = A.y + uy * off, x2 = B.x - ux * off, y2 = B.y - uy * off;
    const toHeart = m.hexes[p.a].kind === "heart" || m.hexes[p.b].kind === "heart";
    const fromHere = p.a === m.at || p.b === m.at;
    const other = p.a === m.at ? p.b : p.a;
    const go = fromHere && m.moves.includes(other);
    const cls = ["road", !p.open ? "barred" : "", toHeart && sealed ? "sealed" : "", go ? "go" : "", fromHere ? "" : "far"].filter(Boolean).join(" ");
    ps += `<g class="${cls}"><line class="edge" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><line class="bed" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    if (go) ps += `<line class="march" x1="${p.a === m.at ? x1 : x2}" y1="${p.a === m.at ? y1 : y2}" x2="${p.a === m.at ? x2 : x1}" y2="${p.a === m.at ? y2 : y1}"/>`;
    // A badge sits on the road. On a sloping road it slides toward the lower hex, because the upper hex's name is
    // written just below it, right where the middle of the road is.
    const slope = Math.abs(y2 - y1) > 20;
    const tb = !slope ? 0.5 : y2 > y1 ? 0.74 : 0.26;
    const mx = x1 + (x2 - x1) * tb, my = y1 + (y2 - y1) * tb;
    if (!p.open) {
      const look = PATH_LOOK[p.kind], info = PATH_INFO[p.kind];
      const pic = artUrl("path_" + p.kind);
      // who in the party (before it is fixed: who at all) opens this kind of path for free
      const who = pathOpeners(p.kind, m.party ?? ROSTER);
      const whoText = who.length ? who.map((id) => TEMPLATES[id].name).join(" or ") + " can open it." : "Nobody in the party has the knack for it: it has to be forced.";
      ps += `<g class="badge" transform="translate(${mx},${my})"><title>${esc(info.name)}: ${esc(whoText)} ${esc(info.desc)}</title><circle r="17" fill="#0b0706" stroke="${look.color}" stroke-width="2.5"/>` +
        (pic ? `<clipPath id="bc${p.a}_${p.b}"><circle r="15"/></clipPath><image href="${pic}" x="-15" y="-15" width="30" height="30" preserveAspectRatio="xMidYMid slice" clip-path="url(#bc${p.a}_${p.b})" opacity=".8"/>` : "") +
        // the sign is drawn over the little picture too: at this size the picture alone is hard to read
        `<text y="6" text-anchor="middle" font-size="17" font-weight="bold" fill="${look.color}" stroke="#000" stroke-width="3" paint-order="stroke">${look.glyph}</text>` +
        `<circle r="5.5" cx="13" cy="-13" fill="${(who[0] && HERO_COLOR[who[0]]) || "#5a5048"}" stroke="#000" stroke-width="1.2"/></g>`;
    } else if (toHeart && sealed) {
      ps += `<g class="badge" transform="translate(${mx.toFixed(1)},${my.toFixed(1)})"><title>Sealed. Claim ${m.nodesNeeded - m.nodes} more primordium node(s) to open the way to the Heart.</title><circle r="15" fill="#1a0508" stroke="#ff6a8a" stroke-width="2.5"/><text y="5" text-anchor="middle" font-size="14" fill="#ff9ab0">⛓</text></g>`;
    }
    ps += `</g>`;
  }
  $("mPaths").innerHTML = ps;

  // hexes
  const seenNear = new Set<number>();
  for (const p of m.paths) { seenNear.add(p.a); seenNear.add(p.b); }
  let hs = "";
  for (const h of m.hexes) {
    const c = center(h), look = KIND_LOOK[h.kind], heart = h.kind === "heart";
    const r = heart ? HR + 11 : HR;
    const isHere = h.id === m.at, go = m.moves.includes(h.id);
    const cls = ["hex", "k-" + h.kind, h.cleared && h.kind !== "entrance" ? "cleared" : "", isHere ? "here" : "", go ? "go" : "", selHex === h.id ? "sel" : "", swapFrom === h.id ? "swap" : "",
      fresh.has(h.id) ? "fresh" : "", h.kind === "unknown" && !seenNear.has(h.id) ? "faint" : "", heart && sealed ? "sealed" : ""].filter(Boolean).join(" ");
    const info = HEX_INFO[h.kind];
    const pic = artUrl("hex_" + h.kind);
    const name = h.kind === "lore" && h.lore ? h.lore.title : info.name;
    hs += `<g class="${cls}" data-hex="${h.id}" transform="translate(${c.x.toFixed(1)},${c.y.toFixed(1)})"><title>${esc(name)}${h.cleared && h.kind !== "entrance" ? " (done)" : ""}</title>`;
    if (go) hs += `<circle class="halo" r="${r + 16}" fill="url(#mGlow)"/>`;
    hs += `<polygon class="bg" points="${hexPoints(r)}" fill="${look.fill}"/>`;
    if (pic) hs += `<image class="pic" href="${pic}" x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${heart ? "heartclip" : "hexclip"})"/>`;
    else hs += `<text class="glyph" y="${heart ? 15 : 12}" text-anchor="middle" font-size="${heart ? 44 : 34}" fill="${look.rim}">${look.glyph}</text>`;
    hs += `<polygon class="rim" points="${hexPoints(r)}" stroke="${look.rim}"/>`;
    if (h.cleared && h.kind !== "entrance") hs += `<g class="tick" transform="translate(${r - 12},${-r + 14})"><circle r="10" fill="#10220c" stroke="#9ad84f" stroke-width="2"/><path d="M-5 0 l3.5 4 l6.5 -8" fill="none" stroke="#c8f08a" stroke-width="2.6" stroke-linecap="round"/></g>`;
    // the DM sees which caches hold a relic (players never get a hex's loot)
    if (h.loot?.relic && m.growth && !h.cleared) hs += `<g transform="translate(${-r + 13},${-r + 14})"><title>Holds a relic: ${esc(relicById(h.loot.relic)?.name ?? "")}</title><circle r="9.5" fill="#1a1230" stroke="#c9b4ff" stroke-width="2"/><text y="4.5" text-anchor="middle" font-size="12" fill="#c9b4ff">◈</text></g>`;
    // (the Heart's lines are kept short: its lower neighbours sit close under it)
    const sub = heart && sealed ? `sealed ${m.nodes}/${m.nodesNeeded}` : h.rooms && !h.cleared ? `${h.rooms} room${h.rooms > 1 ? "s" : ""}` : "";
    hs += `<text class="label" y="${r + 15}" text-anchor="middle">${esc(h.kind === "unknown" ? "?" : heart ? "The Heart" : info.name)}</text>`;
    if (sub) hs += `<text class="${heart && sealed ? "lock" : "sublabel"}" y="${r + 28}" text-anchor="middle">${sub}</text>`;
    hs += `</g>`;
  }
  $("mHexes").innerHTML = hs;

  // the party's marker: a pennant planted on the hex it stands on
  const pc = center(here);
  const party = $("mParty");
  // one dot for each hero of the party (while it is still being chosen: for each hero picked so far)
  const dots = (m.party ?? ROSTER.filter((id) => view?.lobby?.taken[id])).slice(0, PARTY_MAX);
  if (party.dataset.dots !== dots.join()) {
    const first = !party.innerHTML;
    party.dataset.dots = dots.join();
    party.innerHTML = `<g class="pennant"><title>The party is here</title><ellipse cx="0" cy="3" rx="11" ry="4" fill="#000a"/><path d="M0 2 V-46" stroke="#e8c98a" stroke-width="3" stroke-linecap="round"/><path d="M1 -46 L30 -37 L1 -27 Z" fill="#b8281d" stroke="#ffd98a" stroke-width="1.6" stroke-linejoin="round"/>` +
      dots.map((id, i) => `<circle cx="${-4 * (dots.length - 1) + i * 8}" cy="12" r="3.4" fill="${HERO_COLOR[id]}" stroke="#000" stroke-width="1"/>`).join("") + `</g>`;
    if (first) party.style.transition = "none";
  } else party.style.transition = "transform .75s cubic-bezier(.3,.1,.3,1)";
  party.style.transform = `translate(${(pc.x + (here.kind === "heart" ? 34 : 24)).toFixed(1)}px,${(pc.y - 14).toFixed(1)}px)`;

  $("mFloat").innerHTML = floats.map((f) => {
    const c = center(m.hexes[f.hex]);
    // a ping also rings the hex itself, so the eye finds it at once
    const ring = f.ping ? `<circle class="mping" cx="${c.x}" cy="${c.y}" r="${HR + 4}" fill="none" stroke="${f.color}" stroke-width="4"/><circle class="mping late" cx="${c.x}" cy="${c.y}" r="${HR + 4}" fill="none" stroke="${f.color}" stroke-width="3"/>` : "";
    return ring + `<text class="float" x="${c.x}" y="${c.y - HR - 6}" text-anchor="middle" fill="${f.color}">${esc(f.text)}</text>`;
  }).join("");
}

function drawHead(v: View, m: ViewMap) {
  const inv = v.inventory;
  const nodes = Array.from({ length: Math.max(m.nodesNeeded, m.nodes) }, (_, i) => `<span style="color:${i < m.nodes ? "#9ad84f" : "#4a4038"}">◆</span>`).join("");
  let h = `<div class="mtitle">THE HIVE</div>`;
  h += `<div class="pill" title="Claim ${m.nodesNeeded} primordium nodes to unseal the Heart.">Nodes ${nodes} ${m.nodes}/${m.nodesNeeded}</div>`;
  h += `<div class="pill" title="Time runs fast in the hive. Every rest, every defeat and every path forced the slow way lets it breed another generation, and each one makes every later room harder.">Hive generations <b>${m.clock}</b>${me.role === "dm" && m.clock ? ` <span class="sub">(+${m.clock} budget a room)</span>` : ""}</div>`;
  h += `<div class="pill">🪙 ${inv.gold.toLocaleString("en-US")} &nbsp; 🧪 ${inv.reagents}</div>`;
  if (m.growth) h += `<div class="pill" title="Boons and relics are in play on this map. Each primordium node the party claims teaches every hero a boon of their choice, and the hive answers a party that grows: every round of boons makes every later room harder. Relics lie in caches and in boss hoards; a hero carries three at most.">Boons <b>${m.growth.rounds}</b> · Relics <b>${m.growth.relics.length}</b>${me.role === "dm" && m.growth.budget ? ` <span class="sub">(+${m.growth.budget} budget a room)</span>` : ""}</div>`;
  h += `<span style="flex:1"></span>`;
  if (v.chart && !v.chart.started && me.role === "dm") h += `<button class="btn small go" id="mOut2" title="The expedition begins from the chart. Come back here whenever you like before then.">Back to the chart</button>`;
  if (me.role === "dm") h += `<button class="btn small" id="mUndo" title="Take back the last thing done on the map.">Undo</button><button class="btn small" id="mAway" title="Back to the lobby. The map is kept exactly as it is.">Put the map away</button>`;
  if (h === lastHead) return;
  lastHead = h;
  const el = $("mHead");
  el.innerHTML = h;
  const b = (id: string, fn: () => void) => { const x = document.getElementById(id); if (x) x.onclick = fn; };
  b("mAway", () => deps.send({ type: "mapClose" }));
  b("mOut2", () => deps.send({ type: "hiveToChart" }));
  b("mUndo", () => deps.send({ type: "undo" }));
}

function bannerText(m: ViewMap): string {
  const here = m.hexes[m.at];
  if (m.won) return "<b>The Heart is claimed.</b> The portal is shut, time has slowed, and the Vir stand listless in their tunnels. The hive is dead.";
  if (!m.started && view?.chart) return me.role === "dm"
    ? "<b>Arrange the hive.</b> Drag one hex onto another to swap what they hold, or click a hex to change it. This hive lies on your chart of the Dune Sea: go <b>back to the chart</b> (top right) to begin the expedition."
    : "The DM is arranging the hive…";
  if (!m.started) return me.role === "dm"
    ? "<b>Arrange the map.</b> Drag one hex onto another to swap what they hold, or click a hex to change it. The players see only fog. Begin when it looks right."
    : "The DM is charting the hive… <b>Pick your hero on the right.</b> Whoever is seated when the expedition begins is the party for the whole campaign.";
  if (m.lore !== null) return "Something is here. Listen.";
  const picks = Object.keys(m.growth?.owed ?? {}).filter(mayPick);
  if (picks.length) {
    const names = picks.map((id) => TEMPLATES[id].name);
    return `<b>${names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] + " have" : names[0] + " has"} a boon to choose.</b> Pick one on the right, under the hero.`;
  }
  if (isCombat(here) && !here.cleared) return `<b>${HEX_INFO[here.kind].name}.</b> The way on is held against you: win here, or go back the way you came.`;
  if (!canAct()) return "Pick a hero on the right to join the party.";
  return "<b>Where to?</b> Glowing hexes can be reached from here. Click one, then click it again to go.";
}

function drawPanel(v: View, m: ViewMap) {
  const el = $("mPanel");
  const key = JSON.stringify([m, selHex, swapFrom, me, deps.mine(), v.lobby?.taken, v.lobby?.away, v.inventory, library.map((c) => c.id + c.title), v.log.slice(-6), artUrl("knife") ? 1 : 0]);
  if (key === lastPanel) return;
  // never wipe what the DM is typing: while a text box in the panel has the cursor, only a change of hex redraws it
  const act = document.activeElement as HTMLElement | null;
  if (act && el.contains(act) && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName) && el.dataset.hex === String(selHex ?? m.at) && lastPanel) return;
  lastPanel = key;
  el.dataset.hex = String(selHex ?? m.at);

  const h = m.hexes[selHex ?? m.at] ?? m.hexes[m.at];
  const hereHex = m.hexes[m.at];
  const here = h.id === m.at;
  const info = HEX_INFO[h.kind];
  const dm = me.role === "dm";
  const sealed = m.nodes < m.nodesNeeded;
  const party = seated();
  let s = "";

  // ---- the selected hex
  const look = KIND_LOOK[h.kind];
  s += `<div class="card mhex" style="box-shadow:0 0 0 1px ${look.rim}aa, inset 0 1px 0 #5c432628, 0 3px 10px #0008">`;
  s += `<div class="nm" style="font-size:17px;color:${look.rim}">${esc(h.kind === "lore" && h.lore ? h.lore.title : info.name)}</div>`;
  s += `<div class="sub" style="margin:3px 0 6px">${esc(info.blurb)}</div>`;
  if (h.cleared && h.kind !== "entrance") s += `<div class="chips"><span class="chip" style="color:#c8f08a;border-color:#4a7a2e">done</span></div>`;
  if (dm && h.loot && !h.cleared) s += `<div class="sub">Holds ${h.loot.gold.toLocaleString("en-US")} gold${h.loot.reagents ? `, ${h.loot.reagents} reagent${h.loot.reagents > 1 ? "s" : ""}` : ""}${h.loot.gem ? `, a ${h.loot.gem}` : ""}${h.loot.relic && m.growth ? `, and a relic: <b style="color:#c9b4ff">${esc(relicById(h.loot.relic)?.name ?? "?")}</b> (${esc(relicById(h.loot.relic)?.text ?? "")})` : ""}.</div>`;
  if (m.started && !m.won && m.lore === null) {
    if (here) {
      if (isCombat(h) && !h.cleared) {
        const label = h.kind === "fight" ? "Fight" : h.kind === "delve" ? `Descend (${h.rooms} rooms)` : `Enter the Heart (${h.rooms} rooms)`;
        s += `<button class="btn go big" id="mEnter" ${canAct() && party.length ? "" : "disabled"}>${label}</button>`;
        if (!party.length) s += `<div class="sub">Nobody is seated. Pick heroes below first.</div>`;
        else if (m.party && party.length < m.party.length) s += `<div class="sub">${party.length} of the party's ${m.party.length} heroes are seated. The rest still fight: you or a player can run them.</div>`;
      } else s += `<div class="sub"><i>The party is here.</i></div>`;
      if (v.chart && h.kind === "entrance") s += `<button class="btn go big" id="mOut" ${canAct() ? "" : "disabled"} title="The hive lies a short walk east of Sanspire. The party can only leave it by the hex it came in at.">Walk back to Sanspire</button>`;
    } else {
      const p = pathOf(m, m.at, h.id);
      if (!p) s += `<div class="sub"><i>No path leads there from where the party stands.</i></div>`;
      else if (isCombat(hereHex) && !hereHex.cleared && h.id !== m.prev) s += `<div class="sub"><i>The way on is held against you. Win here first.</i></div>`;
      else if (!p.open) {
        const pi = PATH_INFO[p.kind];
        // the hero with the knack for this: one who is seated if there is one, else one of the party who is not at the table
        const knack = pathOpeners(p.kind, m.party ?? ROSTER);
        const has = pathOpeners(p.kind, party.filter((id) => (m.party ?? ROSTER).includes(id)))[0];
        const hero = TEMPLATES[has ?? knack[0]];
        s += `<div class="mbar" style="border-color:${PATH_LOOK[p.kind].color}"><b style="color:${PATH_LOOK[p.kind].color}">${esc(pi.name)}</b><div class="sub">${esc(pi.desc)}</div>`;
        if (hero) s += `<button class="btn go" id="mHero" ${canAct() && has ? "" : "disabled"} title="Free: this is what ${esc(hero.name)} is for.">${esc(hero.name)}: ${esc(pi.act)}</button>`;
        if (!hero) s += `<div class="sub">Nobody in the party has the knack for this. It can only be forced.</div>`;
        else if (!has) s += `<div class="sub">${esc(hero.name)} is not at the table.</div>`;
        s += `<button class="btn" id="mForce" ${canAct() ? "" : "disabled"} title="Anyone can get through in the end, but it takes long hours, and the hive breeds another generation meanwhile.">Force a way through (+1 hive generation)</button></div>`;
      } else if (h.kind === "heart" && sealed) s += `<div class="sub"><i>Sealed. Claim ${m.nodesNeeded - m.nodes} more primordium node${m.nodesNeeded - m.nodes > 1 ? "s" : ""} first.</i></div>`;
      else if (m.moves.includes(h.id)) s += `<button class="btn go big" id="mGo" ${canAct() ? "" : "disabled"}>Travel here</button>`;
    }
  }
  // ---- DM: arranging, and the lore editor
  if (dm && !m.started && h.kind !== "heart") {
    s += `<h3>Arrange</h3>`;
    if (h.kind !== "entrance") s += `<div style="margin-bottom:6px">This hex is a <select id="mKind">${["cache", "fight", "lore", "delve"].map((k) => `<option value="${k}" ${h.kind === k ? "selected" : ""}>${HEX_INFO[k as "cache"].name}</option>`).join("")}</select></div>`;
    s += `<button class="btn ${swapFrom === h.id ? "go" : ""}" id="mSwap">${swapFrom === h.id ? "Now click the hex to swap with…" : "Swap with another hex"}</button> <span class="sub">or just drag it there</span>`;
  }
  if (dm && h.kind === "lore" && !h.cleared && h.lore) {
    s += `<h3>What happens here</h3>`;
    s += `<select id="mCard" style="width:100%;margin-bottom:6px"><option value="">Swap in a card from the library…</option>${library.map((c) => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join("")}</select>`;
    s += `<input type="text" id="mLT" maxlength="80" style="width:100%;margin-bottom:5px" value="${esc(h.lore.title)}" placeholder="Title"/>`;
    s += `<textarea id="mLX" rows="6" placeholder="What everyone reads when the party arrives">${esc(h.lore.text)}</textarea>`;
    s += `<textarea id="mLD" rows="4" placeholder="Notes for you alone">${esc(h.lore.dm ?? "")}</textarea>`;
    s += `<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn go" id="mLSave">Put on this hex</button><button class="btn" id="mLLib" title="Adds this card to lore.json so you can use it on other maps. A card with the same title is replaced.">Save to library</button><button class="btn small" id="mLNew" title="Empty the boxes to write a new one.">Blank</button></div>`;
    s += `<div class="sub" style="margin-top:4px">The library is the file lore.json next to start.bat. You can edit it in Notepad too.</div>`;
  }
  s += `</div>`;

  // ---- the party (shared with the chart of the Dune Sea)
  const taken = v.lobby?.taken ?? {}, away = v.lobby?.away ?? [];
  const list = m.party ?? ROSTER;
  s += partyHtml(v, m);
  if (m.started && !m.won) {
    const gift = list.find((id) => TEMPLATES[id].tags.includes("godgift"));
    const anyHurt = list.some((id) => m.heroes[id] && m.heroes[id].hp < m.heroes[id].maxHp) || (!!gift && m.resurrectUsed) || !!m.growth?.spent.length;
    const hooked = !!m.jelly?.addicted, dry = hooked && !v.inventory.jelly;
    s += `<button class="btn" id="mCamp" style="width:100%" ${canAct() && anyHurt && m.lore === null && !dry ? "" : "disabled"} title="Everyone back to full${gift ? `, and ${TEMPLATES[gift].name}'s gift returns` : ""}. But time runs fast in here: the hive breeds another generation while you sleep, and every later room is harder for it.${hooked ? " Addicted to royal jelly, the party cannot sleep without a dose: the camp uses one up, and the week of withdrawal starts again." : ""}">Make camp: full rest (+1 hive generation${hooked ? ", and a dose of royal jelly" : ""})</button>`;
    if (dry) s += `<div class="sub" style="margin-top:4px">Addicted, the party cannot rest without royal jelly, and has none.</div>`;
  }
  // ---- DM controls
  if (dm) {
    s += `<h3>Dungeon Master</h3>`;
    if (!m.started && v.chart) s += `<div class="sub" style="margin-bottom:6px">This hive lies on a chart of the Dune Sea, so boons and relics are on, and the expedition begins from the chart.</div><button class="btn" id="mReroll" style="width:100%">Roll a different hive</button>`;
    else if (!m.started) s += `<label class="chk mgrow" title="Off: the map plays exactly as it always has. On: each claimed primordium node teaches every hero a boon (their pick of three), three caches and every boss hoard hold a relic, and the hive gets +2 budget a room for every round of boons. It cannot be changed once the expedition has begun."><input type="checkbox" id="mGrowth" ${m.growth ? "checked" : ""}/><span><b>Boons and relics</b><br/><span class="sub">${m.growth ? "On for this map. Caches marked ◈ hold a relic." : "Off: the hive map as it has always been."}</span></span></label>` +
      `<button class="btn go big" id="mBegin">Begin the expedition</button><button class="btn" id="mReroll" style="width:100%;margin-top:6px">Roll a different map</button>`;
    s += `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">` +
      (Object.keys(taken).length ? `<button class="btn small" id="mSeats" title="Empties every seat, yours included. Everyone picks a hero again. The map is not touched.">Reset all seats</button>` : "") +
      (v.chart ? "" : `<button class="btn small danger" id="mDiscard">Throw this map away…</button>`) + `</div>`;
  }
  s += `<h3>Journal</h3><div id="mLog">${v.log.slice(-7).map((l) => `<div>${esc(l)}</div>`).join("")}</div>`;
  el.innerHTML = s;
  wireParty(el, v, m);

  const b = (id: string, fn: () => void) => { const x = document.getElementById(id); if (x) x.onclick = fn; };
  b("mGo", () => travel(h.id));
  b("mEnter", () => deps.send({ type: "mapEnter" }));
  b("mOut", () => deps.send({ type: "hiveToChart" }));
  b("mHero", () => deps.send({ type: "mapClear", to: h.id, how: "hero" }));
  // These two cost the whole table a hive generation, and anyone seated can press them: ask first.
  b("mForce", () => deps.ask("Force a way through?", "Anyone can get through in the end, but it takes long hours, and the hive breeds another generation meanwhile: every later room is harder.", [
    { label: "Force it (+1 generation)", cls: "danger", fn: () => deps.send({ type: "mapClear", to: h.id, how: "force" }) }, { label: "Not now" },
  ]));
  b("mCamp", () => {
    const gift = list.find((id) => TEMPLATES[id].tags.includes("godgift"));
    const hooked = !!m.jelly?.addicted;
    deps.ask("Make camp?", `Everyone back to full${gift ? `, and ${TEMPLATES[gift].name}'s gift returns` : ""}. The hive breeds another generation while you sleep, and every later room is harder for it.${hooked ? " Addicted, the party also uses up a dose of royal jelly." : ""}`, [
      { label: "Make camp (+1 generation)", cls: "go", fn: () => deps.send({ type: "mapCamp" }) }, { label: "Not now" },
    ]);
  });
  b("mBegin", () => {
    // the party is fixed from here on, so say who it is before it happens
    const p = ROSTER.filter((id) => taken[id]);
    if (!p.length) return deps.toast("Nobody has picked a hero yet. Whoever is seated when the expedition begins is the party. Click a hero to hold a seat yourself.");
    deps.ask("Begin with this party?", `${p.map((id) => TEMPLATES[id].name).join(", ")}. ` +
      (p.length < PARTY_MAX ? `That is ${p.length} of ${PARTY_MAX}. Rooms are balanced for four, so a smaller party will have a hard time. ` : "") +
      "The party is fixed for the whole campaign: nobody can be swapped in or out once the expedition has begun, and the whole party goes into every fight. Players keep their seats from here on (you can still free one). A hero whose player is missing can be run by you or by another player. " +
      (m.growth ? "Boons and relics are ON for this map, and that is fixed too." : "Boons and relics are off for this map, and that is fixed too."), [
      { label: "Begin the expedition", fn: () => deps.send({ type: "mapBegin" }) }, { label: "Not yet" },
    ]);
  });
  b("mReroll", () => { selHex = null; swapFrom = null; deps.send({ type: "mapNew" }); });
  const grow = document.getElementById("mGrowth") as HTMLInputElement | null;
  if (grow) grow.onchange = () => deps.send({ type: "mapGrowth", on: grow.checked });
  b("mSwap", () => { swapFrom = swapFrom === h.id ? null : h.id; lastPanel = ""; lastSvg = ""; renderMap(view!, me); });
  b("mSeats", () => deps.resetSeats(taken, away));
  b("mDiscard", () => deps.ask("Throw this map away?", "The map and everything done on it are gone. Loot already found is kept.", [
    { label: "Throw it away", cls: "danger", fn: () => deps.send({ type: "mapDiscard" }) }, { label: "Cancel" },
  ]));
  const kind = document.getElementById("mKind") as HTMLSelectElement | null;
  if (kind) kind.onchange = () => { kind.blur(); deps.send({ type: "mapSetKind", hex: h.id, kind: kind.value }); };
  // lore editor
  const lt = document.getElementById("mLT") as HTMLInputElement | null;
  if (lt) {
    const lx = document.getElementById("mLX") as HTMLTextAreaElement, ld = document.getElementById("mLD") as HTMLTextAreaElement;
    const card = (): LoreCard => ({ title: lt.value.trim(), text: lx.value, dm: ld.value });
    const sel = document.getElementById("mCard") as HTMLSelectElement;
    sel.onchange = () => {
      const c = library.find((x) => x.id === sel.value);
      sel.blur();
      if (c) deps.send({ type: "mapSetLore", hex: h.id, card: c });
    };
    b("mLSave", () => { (document.activeElement as HTMLElement | null)?.blur(); deps.send({ type: "mapSetLore", hex: h.id, card: card() }); deps.toast("This hex now holds “" + (card().title || "A strange place") + "”."); });
    b("mLLib", () => { if (!card().title) return deps.toast("Give the card a title first."); deps.send({ type: "loreSave", card: card() }); });
    b("mLNew", () => { lt.value = ""; lx.value = ""; ld.value = ""; lt.focus(); });
  }
}

/**
 * The party as a list of cards: who plays whom, health, tonics, boons taken and on offer, relics. The hive map's panel
 * and the chart's panel both show it; `setPartyContext` tells it who is looking when the chart draws it.
 */
export function partyHtml(v: View, m: ViewMap): string {
  const dm = me.role === "dm";
  let s = "";
  // Once the expedition has begun the party is fixed. Before that, everyone who could come is listed and the table
  // picks up to four of them.
  const taken = v.lobby?.taken ?? {}, away = v.lobby?.away ?? [];
  const list = m.party ?? ROSTER;
  const picked = ROSTER.filter((id) => taken[id]).length;
  const full = !m.party && picked >= PARTY_MAX;
  s += `<h3>The party${m.party ? "" : ` <span class="sub" style="text-transform:none;letter-spacing:0">${picked} of ${PARTY_MAX} picked</span>`}</h3>`;
  if (!m.party) s += `<div class="sub" style="margin:-2px 0 6px">Whoever is picked when the expedition begins is the party for the whole campaign.</div>`;
  for (const id of list) {
    const t = TEMPLATES[id], hp = m.heroes[id] ?? { hp: t.hp, maxHp: t.hp }, by = taken[id];
    const mine = dm ? by === "DM" : deps.mine().includes(id);
    const who = esc(by) + (!mine && by !== "DM" && away.includes(id) ? ` <span style="color:#e0a05a">(away)</span>` : "");
    const shut = full && !by; // four are picked already and this is not one of them
    const seat = (MERCENARIES.includes(id) ? `<span style="color:#d8b56a">Mercenary</span> · ` : "") + (shut ? "The party is full"
      : dm ? (mine ? "You run this hero" : by ? `Played by ${who}: click to free the seat` : "Open: click to run it")
      : (mine ? (m.started && !m.won ? "You" : "You: click to let go") : by === "DM" ? "Held by the DM: click to take over" : by ? "Played by " + who : deps.mine().length ? "Open: click to play this one too" : "Open: click to play"));
    const pic = artUrl(id);
    const face = pic ? `<img src="${pic}" alt="" style="width:44px;height:44px;object-fit:cover;object-position:center 12%;border-radius:3px;box-shadow:0 0 0 1px #000,0 0 0 2px ${HERO_COLOR[id]}88"/>` : `<canvas width="88" height="88" data-token="${id}" style="width:44px;height:44px"></canvas>`;
    const hurt = hp.hp < hp.maxHp;
    s += `<div class="card mhero ${mine ? "sel" : ""} ${by ? "" : "open"}" data-seat="${id}"${shut ? ` style="opacity:.55"` : ""} title="${esc(t.desc)}"><div class="hrow">${face}<div style="flex:1;min-width:0"><div class="nm" style="color:${HERO_COLOR[id]}">${t.name}</div><div class="sub">${seat}</div>` +
      `<div class="bar ally"><i style="width:${Math.round((hp.hp / hp.maxHp) * 100)}%"></i></div><div class="sub">${hp.hp} / ${hp.maxHp}${t.tags.includes("godgift") ? (m.resurrectUsed ? " · gift spent" : " · gift ready") : ""}</div></div>` +
      (hurt && v.inventory.reagents > 0 && m.started && !m.won && canAct() ? `<button class="btn small" data-tonic="${id}" title="Spend a reagent: +35 HP">🧪 tonic</button>` : "") + `</div>` + gainsRow(m, id) + `</div>`;
    s += offerBlock(m, id);
  }
  s += relicsBlock(m, list);
  s += packBlock(v, m);
  if (me.role === "player") {
    // one player can run several heroes, or the whole party
    // (with no fixed party yet this takes the free main characters first, and stops when four are picked)
    const spare = list.filter((id) => !deps.mine().includes(id) && (!taken[id] || taken[id] === "DM"));
    const room = m.party ? spare.length : Math.min(spare.length, PARTY_MAX - picked + spare.filter((id) => taken[id] === "DM").length);
    if (room > 1 || (room === 1 && deps.mine().length)) s += `<button class="btn small" id="mTakeAll" style="width:100%;margin-bottom:6px" title="One player can run several heroes, or the whole party. You take a turn with each of them in a fight.">Play every open hero${deps.mine().length ? " too" : ""}</button>`;
  }
  return s;
}
/** Hook up what partyHtml drew inside `el` (looked up inside it, so two screens can each hold one). */
export function wireParty(el: HTMLElement, v: View, m: ViewMap) {
  const dm = me.role === "dm";
  const taken = v.lobby?.taken ?? {}, away = v.lobby?.away ?? [];
  const b = (id: string, fn: () => void) => { const x = el.querySelector<HTMLElement>("#" + id); if (x) x.onclick = fn; };
  el.querySelectorAll<HTMLCanvasElement>("canvas[data-token]").forEach((c) => drawToken(c.getContext("2d")!, c.dataset.token!, c.width / 2, c.height / 2 + 4, c.width * 0.95, 0, { id: c.dataset.token }));
  el.querySelectorAll<HTMLElement>("[data-boon]").forEach((x) => (x.onclick = () => {
    const hero = x.dataset.hero!, name = x.dataset.name!;
    deps.ask(`${TEMPLATES[hero].name}: take ${name}?`, `${x.dataset.text} A boon cannot be changed once it is taken.`, [
      { label: "Take " + name, fn: () => deps.send({ type: "mapBoon", hero, boon: x.dataset.boon }) }, { label: "Not yet" },
    ]);
  }));
  el.querySelectorAll<HTMLElement>("[data-give]").forEach((x) => (x.onclick = (e) => { e.stopPropagation(); deps.send({ type: "mapRelic", index: Number(x.dataset.give), hero: x.dataset.to || null }); }));
  b("mRelicCopy", () => {
    const lines = (m.growth?.relics ?? []).map((r) => `${r.name} (${r.rarity}, carried by ${r.holder ? TEMPLATES[r.holder].name : "nobody yet"}): ${r.tabletop}`);
    navigator.clipboard?.writeText("VIR HIVE: RELICS FOUND\n" + lines.join("\n"));
    deps.toast("Copied: each relic, its rarity, who carries it, and what it would do at the table.");
  });
  b("mTakeAll", () => deps.send({ type: "pickHero", all: true }));
  b("mJelly", () => {
    const j = m.jelly;
    const body = j?.addicted
      ? `The party is addicted, so a dose is only a short rest: every hero gets back ${Math.round(j.shortRest * 100)}% of their health and nothing else. It also starts the week of withdrawal again. The dose is gone.`
      : "One dose goes round the whole party: every wound closes, and whatever is once between camps comes back, as after a full rest. No time passes. The dose is gone."
        + (j && j.today >= 1 ? ` THIS WOULD BE THE SECOND DOSE TODAY. More than one in a day can create addiction: the game rolls a d${j.die} for everyone to see, and on ${j.addictOn} or lower the party is addicted. Then it cannot rest without a dose, a dose is only a short rest, and everyone is poisoned (${j.toHit} worse to hit) until a week has gone by with none.` : "");
    deps.ask("Share out the royal jelly?", body, [{ label: j && !j.addicted && j.today >= 1 ? "Share it out anyway" : "Share it out", cls: j && !j.addicted && j.today >= 1 ? "danger" : undefined, fn: () => deps.send({ type: "shareJelly" }) }, { label: "Keep it" }]);
  });
  b("mWait", () => {
    const wt = m.jelly?.wait;
    if (!wt) return;
    deps.ask("Wait out the withdrawal?", `The party lies up for ${wt.days} day${wt.days === 1 ? "" : "s"} and the addiction is broken. It mends nobody. ${wt.breeds ? `The hive breeds ${wt.breeds === 1 ? "another generation" : wt.breeds + " more generations"} meanwhile, and every one makes its rooms harder.` : "The hive breeds nothing in that time."}`, [
      { label: "Wait it out", fn: () => deps.send({ type: "waitWithdrawal" }) }, { label: "Not yet" },
    ]);
  });
  el.querySelectorAll<HTMLElement>("[data-tonic]").forEach((x) => (x.onclick = (e) => { e.stopPropagation(); deps.send({ type: "mapTonic", hero: x.dataset.tonic }); }));
  el.querySelectorAll<HTMLElement>("[data-seat]").forEach((x) => (x.onclick = () => {
    const id = x.dataset.seat!;
    if (dm) {
      if (taken[id] && taken[id] !== "DM") deps.freeSeat(id, taken[id], away.includes(id));
      else deps.send({ type: "pickHero", hero: id });
    } else if (me.role === "player") deps.pickSeat(id, taken[id]);
  }));
}
export function setPartyContext(v: View | null, who: Me) { view = v; me = who; }
export type { Me, AskBtn, Deps };
export const mapDeps = () => deps;

/** Under a hero's card: the boons they have taken and the relics they carry. A relic can be clicked back into the pack. */
function gainsRow(m: ViewMap, id: string): string {
  const gr = m.growth;
  if (!gr) return "";
  const boons = gr.boons[id] ?? [], relics = gr.relics.filter((r) => r.holder === id);
  if (!boons.length && !relics.length) return "";
  const can = canAct() && m.started;
  return `<div class="chips mgains">${boons.map((b) => gainChip(b)).join("")}${relics.map((r) => gainChip({ ...r, text: r.text + (can ? " Click to put it back in the pack." : "") }, can ? ` data-give="${r.index}" data-to=""` : "")).join("")}</div>`;
}

/** A hero who is owed a pick: the three boons on offer, as buttons for whoever may choose and as plain text for the rest. */
function offerBlock(m: ViewMap, id: string): string {
  const gr = m.growth, offer = gr?.offers[id];
  if (!gr || !offer?.length) return "";
  const can = mayPick(id), n = gr.owed[id] ?? 1, name = TEMPLATES[id].name;
  let s = `<div class="mboon" style="border-color:${HERO_COLOR[id]}"><div class="sub"><b style="color:${HERO_COLOR[id]}">${esc(name)} chooses a boon</b>${n > 1 ? ` (${n} to choose, one at a time)` : ""}${can ? "" : ` <i>(${view?.lobby?.taken?.[id] === "DM" ? "the DM's" : esc(view?.lobby?.taken?.[id] ?? "their player") + "'s"} pick)</i>`}</div>`;
  // someone else's pick: one line saying what they are choosing between, not three dead buttons
  if (!can) return s + `<div class="sub">${offer.map((b) => `<span title="${esc(b.text)}">${esc(b.name)}</span>`).join(" · ")}</div></div>`;
  for (const b of offer) s += `<button class="btn boonpick" ${can ? "" : "disabled"} data-boon="${b.id}" data-hero="${id}" data-name="${esc(b.name)}" data-text="${esc(b.text)}"><b>${esc(b.name)}</b><span>${esc(b.text)}</span></button>`;
  return s + `</div>`;
}

/** What else is in the pack besides reagents: frost flasks bought at Midhaven, and royal jelly from Primordia (shop.ts). */
function packBlock(v: View, m: ViewMap): string {
  const inv = v.inventory, j = m.jelly;
  if (!m.started || (!inv.flasks && !inv.jelly && !j?.addicted)) return "";
  let s = "";
  if (j?.addicted && j.wait) {
    // the DM's rule: no rest without a dose, a dose is only a short rest, poisoned for a week of withdrawal
    const wt = j.wait;
    s += `<h3 style="color:#ff9a7a">Addicted to royal jelly</h3><div class="card mpack" id="mAddict" style="box-shadow:0 0 0 1px #a04a3a, 0 3px 10px #0008"><div class="sub">Until a week has gone by with no dose (<b>${wt.days} day${wt.days === 1 ? "" : "s"} to go</b>): every hero is poisoned in a fight (${j.toHit} worse to hit), the party cannot rest without a dose, and a dose is only a short rest. Any dose starts the week again.</div>` +
      `<div class="give"><button class="btn small" id="mWait" ${canAct() && !wt.why && !m.won ? "" : "disabled"}>Wait out the withdrawal (${wt.days} day${wt.days === 1 ? "" : "s"}${wt.breeds ? `, +${wt.breeds} hive generation${wt.breeds === 1 ? "" : "s"}` : ""})</button></div>${wt.why ? `<div class="sub" style="margin-top:4px">${esc(wt.why)}</div>` : ""}</div>`;
  }
  if (!inv.flasks && !inv.jelly) return s;
  s += `<h3>In the pack</h3>`;
  if (inv.flasks) s += `<div class="card mpack" id="mFlasks"><div class="nm">❄ Frost flask × ${inv.flasks}</div><div class="sub">Any hero can throw one in a fight: an action, 6 tiles, 3d6 cold to everything within 1 tile of where it breaks.</div></div>`;
  if (inv.jelly) {
    const hurt = (m.party ?? []).some((id) => m.heroes[id] && m.heroes[id].hp < m.heroes[id].maxHp);
    const need = j?.addicted ? hurt : hurt || m.resurrectUsed || !!m.growth?.spent.length;
    const words = j?.addicted ? `A dose from Primordia. While the party is addicted it is only a short rest: ${Math.round(j.shortRest * 100)}% of everyone's health back, and the week of withdrawal starts again.`
      : `A dose from Primordia. Shared out, it makes the whole party whole and brings back whatever is once between camps. No time passes. More than one in a day can create addiction${j && j.today >= 1 ? ": <b>the party has had one today</b>" : ""}.`;
    s += `<div class="card mpack"><div class="nm">🍯 Royal jelly × ${inv.jelly}</div><div class="sub">${words}</div>` +
      `<div class="give"><button class="btn small ${need ? "go" : ""}" id="mJelly" ${canAct() && need && !m.won ? "" : "disabled"} title="${need ? "" : "Nobody needs it yet."}">Share it out</button></div></div>`;
  }
  return s;
}

/** The relics found so far that nobody carries yet, with a button for each hero who has room. */
function relicsBlock(m: ViewMap, party: string[]): string {
  const gr = m.growth;
  if (!gr || !m.started) return "";
  const pack = gr.relics.filter((r) => !r.holder);
  const load = (id: string) => gr.relics.filter((r) => r.holder === id).length;
  let s = `<h3>Relics <span class="sub" style="text-transform:none;letter-spacing:0">${gr.relics.length ? `${gr.relics.length} found · ${gr.cap} to a hero` : ""}</span></h3>`;
  if (!gr.relics.length) return s + `<div class="sub" style="margin:-2px 0 8px">None found yet. Some caches hold one, and so does every boss's hoard. A hero carries ${gr.cap} at most.</div>`;
  if (!pack.length) s += `<div class="sub" style="margin:-2px 0 6px">Every relic is carried. Click one under a hero to put it back in the pack.</div>`;
  for (const r of pack) {
    s += `<div class="card mrelic"><div class="nm">◈ ${esc(r.name)}</div><div class="sub">${esc(r.text)}</div><div class="sub" style="opacity:.75">From ${esc(r.from)}. In the pack: it does nothing until someone carries it.</div><div class="give">` +
      party.map((id) => `<button class="btn small" data-give="${r.index}" data-to="${id}" ${canAct() && load(id) < gr.cap ? "" : "disabled"} title="${load(id) >= gr.cap ? `${TEMPLATES[id].name} already carries ${gr.cap}.` : `${TEMPLATES[id].name} carries ${load(id)} of ${gr.cap}.`}" style="color:${HERO_COLOR[id]}">${esc(TEMPLATES[id].name.split(" ")[0])}</button>`).join("") + `</div></div>`;
  }
  if (me.role === "dm") s += `<button class="btn small" id="mRelicCopy" style="margin-bottom:6px" title="Copies every relic found, its rarity, who carries it, and a line on what it would do at your table.">Copy relics for the table</button>`;
  return s;
}

function drawLore(m: ViewMap) {
  const el = $("mLore");
  const h = m.lore !== null ? m.hexes[m.lore] : null;
  const key = JSON.stringify([h, me.role, artUrl("lore") ? 1 : 0]);
  if (key === lastLore) return;
  lastLore = key;
  if (!h) { el.className = ""; el.innerHTML = ""; return; }
  const c = h.lore ?? { title: "A strange place", text: "" };
  const pic = (c.id && artUrl("lore_" + c.id)) || artUrl("lore");
  let s = `<div class="lorecard">${pic ? `<div class="lorepic" style="background-image:url('${pic}')"></div>` : ""}<div class="lorebody"><h1>${esc(c.title)}</h1><div class="loretext">${para(c.text)}</div>`;
  if (me.role === "dm") {
    if (c.dm) s += `<div class="loredm"><b>For you alone</b><br/>${para(c.dm)}</div>`;
    s += `<div class="sub" style="margin:10px 0 6px">Tell it your way. Hand out whatever it earns, then close it.</div><div class="loreouts">` +
      Object.entries(LORE_OUTCOMES).map(([k, label]) => `<button class="btn ${k === "done" ? "go" : k === "ambush" || k === "stir" ? "danger" : ""}" data-out="${k}">${esc(label)}</button>`).join("") + `</div>`;
  } else s += `<div class="sub" style="margin-top:14px">The DM takes it from here.</div>`;
  s += `</div></div>`;
  el.innerHTML = s;
  el.className = "show";
  el.querySelectorAll<HTMLElement>("[data-out]").forEach((x) => (x.onclick = () => deps.send({ type: "mapLore", what: x.dataset.out })));
}

function drawLegend(m: ViewMap) {
  const el = $("mLegend");
  const among = m.party ?? ROSTER;
  if (el.dataset.party === among.join()) return; // who opens what depends on who came
  el.dataset.party = among.join();
  const hexes = (["cache", "fight", "lore", "delve", "heart"] as const).map((k) => `<span><i style="color:${KIND_LOOK[k].rim}">⬢</i> ${HEX_INFO[k].name}</span>`).join("");
  const paths = (["gate", "rubble", "dark", "climb"] as const).map((k) => {
    const who = pathOpeners(k, among);
    return `<span><i style="color:${PATH_LOOK[k].color}">●</i> ${PATH_INFO[k].name} ` + (who.length ? who.map((id) => `<em style="color:${HERO_COLOR[id]}">${TEMPLATES[id].name}</em>`).join(" / ") : `<em style="color:#8a7a6a">force only</em>`) + `</span>`;
  }).join("");
  el.innerHTML = `<div>${hexes}</div><div><b>Barred paths</b> ${paths}</div>`;
}

/** Draw (or hide) the map screen for this view. Cheap to call on every update. */
export function renderMap(v: View | null, who: Me) {
  view = v; me = who;
  const el = document.getElementById("mapScreen");
  if (!el) return;
  const m = v && v.phase === "map" ? v.map : null;
  if (!m) {
    if (el.className) { el.className = ""; lastSvg = lastPanel = lastHead = lastLore = ""; }
    return;
  }
  if (!built) build();
  el.className = "show" + (m.won ? " won" : "") + (!m.started ? " charting" : "");
  const bg = artUrl("map_bg");
  $("mStage").style.backgroundImage = bg ? `radial-gradient(ellipse at center, rgba(6,3,2,.25), rgba(3,1,1,.86)), url('${bg}')` : "";
  if (selHex !== null && !m.hexes[selHex]) selHex = null;
  if (m.started) swapFrom = null;
  drawHead(v!, m);
  drawSvg(m);
  const bt = bannerText(m);
  const ban = $("mBanner");
  if (ban.innerHTML !== bt) ban.innerHTML = bt;
  drawLegend(m);
  drawPanel(v!, m);
  drawLore(m);
}

// effects that run on a timer (the reveal flash and floating words) need one more draw to clear
setInterval(() => { if (view?.phase === "map" && (fresh.size || floats.length)) { const n = performance.now(); if ([...fresh.values()].some((t) => n - t > 2600) || floats.some((f) => f.until <= n)) renderMap(view, me); } }, 700);
