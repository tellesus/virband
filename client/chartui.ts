// The chart of the Dune Sea: the campaign's top screen. Sanspire on the left, Midhaven on the right, the Widebloom
// between them, and six marks scattered over the sand. Plain SVG and HTML laid over the board while the game is in
// its "chart" phase, built like the hive map's screen (mapui.ts) and sharing its party list.
import type { View, ViewChart, ViewMap, ViewPlace } from "../shared/view";
import type { LoreCard } from "../shared/types";
import { PARTY_MAX, ROSTER, TEMPLATES } from "../shared/data";
import { HIVE_AT, lakeAt, riverCurve } from "../shared/chart";
import { artUrl, HERO_COLOR } from "./render";
import { sfx, hasSound } from "./sfx";
import { mapDeps, partyHtml, setPartyContext, wireParty } from "./mapui";
import type { Me } from "./mapui";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const para = (s: unknown) => esc(s).replace(/\n/g, "<br/>");

// ------------------------------------------------------------ state
let view: View | null = null;
let me: Me = { role: "player" };
let sel: number | null = null; // the place the panel is about
let swapFrom: number | null = null; // DM, before the expedition: the first mark of a swap
let downAt: number | null = null; // for drag-to-swap
let cardKey = "queen"; // DM: which of his cards the editor shows
let floats: { place: number; text: string; color: string; until: number; ping?: number; ship?: boolean }[] = [];
let roll: { n: number; die: number; broke: boolean; until: number; house?: number; stake?: number; won?: boolean; crave?: number } | null = null;
let lastSvg = "", lastPanel = "", lastHead = "", lastLore = "", lastRoll = "";
let built = false;

export const chartState = () => ({ sel, swapFrom, cardKey });
/** What sailing from where the ship lies to a place costs. (A server from before 2026-11-30 sends no `trips`: its lanes then.) */
function tripTo(ch: ViewChart, id: number): { days: number; cards: number; lane: boolean; river: boolean; breeds: number } | null {
  const t = ch.trips?.[id];
  if (t) return t;
  const lane = ch.lanes.find((l) => (l.a === ch.at && l.b === id) || (l.b === ch.at && l.a === id));
  return lane && ch.moves.includes(id) ? { days: lane.days, cards: 1, lane: true, river: !!lane.river, breeds: 0 } : null;
}
const daysText = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const deps = () => mapDeps();
const canAct = () => me.role === "dm" || (me.role === "player" && deps().mine().length > 0);
const seated = () => Object.keys(view?.lobby?.taken ?? {});

const LOOK: Record<string, { glyph: string; fill: string; rim: string; art?: string }> = {
  home: { glyph: "⌂", fill: "#2a2116", rim: "#e0b84a" },
  port: { glyph: "⚓", fill: "#16242e", rim: "#7fc0e0" },
  dungeon: { glyph: "☠", fill: "#3a1410", rim: "#e0503a" },
  outcrop: { glyph: "▲", fill: "#33270f", rim: "#d8b04a" },
  sand: { glyph: "·", fill: "#2a2218", rim: "#7a6a52" },
  unknown: { glyph: "?", fill: "#1a1410", rim: "#6a5a44" },
};
/** A dungeon shows the face of what lives there once it has been sighted. */
const DUNGEON_ART: Record<string, string> = { anchorage: "captain", hydra: "hydra", burning: "fireel" };

// ------------------------------------------------------------ events (sound and small effects)
export function playChartEvents(events: any[]) {
  const now = performance.now();
  let wrecks = 0, sailed = false;
  for (const e of events) {
    if (e.t !== "chart") continue;
    switch (e.what) {
      case "sail": // her paddlewheels if that is recorded, else the marching steps of the hive map
        if (hasSound("map-sail")) sfx("step", "map-sail"); else [0, 300, 600].forEach((d) => setTimeout(() => sfx("step", "map-move"), d));
        wrecks = 0; sailed = true; break;
      case "card":
        if (e.card === "wreck") {
          // (a long voyage can pass more than one: each is heard in its turn)
          floats.push({ place: view?.chart?.at ?? 0, text: `a wreck: +${Number(e.gold ?? 0).toLocaleString("en-US")} gold${e.gem ? ", a " + e.gem : ""}`, color: "#ffd98a", until: now + 4200 + wrecks * 700, ship: true });
          setTimeout(() => sfx("loot", "map-loot"), 900 + wrecks++ * 700);
        } else if (e.card === "pirates" || e.card === "brood") setTimeout(() => sfx("spawn", "map-stir"), 900);
        else if (e.card === "sight") setTimeout(() => sfx("pages", "map-lore"), 900);
        else if (e.card === "dragon") setTimeout(() => sfx("erupt", ["spawn-entheranax", "spawn-hydra"]), 700);
        break;
      case "roll":
        roll = { n: e.n, die: e.die, broke: !!e.broke, until: now + (e.broke ? 5200 : 4200) };
        sfx("click");
        setTimeout(() => (e.broke ? sfx("boom", ["map-boiler", "map-rubble"]) : sfx("dash", ["map-sail", "map-climb"])), 700);
        break;
      case "crave": // a second dose of royal jelly in one day: does it take hold?
        roll = { n: e.n, die: e.die, broke: !!e.addicted, until: now + 6000, crave: e.on };
        sfx("click");
        setTimeout(() => (e.addicted ? sfx("down") : sfx("heal", "map-camp")), 700);
        break;
      case "buy": sfx("loot", "map-loot"); break;
      case "jelly": sfx("heal", "map-camp"); break;
      case "dice": // Midhaven's tables: the party's throw and the house's, for everyone to see
        roll = { n: e.you, die: e.die, broke: !e.won, until: now + 5200, house: e.house, stake: e.stake, won: !!e.won };
        sfx("click");
        setTimeout(() => (e.won ? sfx("loot", "map-loot") : sfx("whiff")), 700);
        break;
      case "loot": {
        const bits = [];
        if (e.gold) bits.push(`+${Number(e.gold).toLocaleString("en-US")} gold`);
        if (e.reagents) bits.push(`+${e.reagents} reagents`);
        if (e.gem) bits.push(`a ${e.gem}`);
        floats.push({ place: view?.chart?.at ?? 0, text: bits.join(", "), color: "#ffd98a", until: now + 3200, ship: true });
        sfx("loot", "map-loot");
        break;
      }
      case "arrive": if (!sailed) setTimeout(() => sfx("step", "map-move"), 500); break; // (she was stopped on the way, and has now come in)
      case "shift": setTimeout(() => sfx("collapse", "map-force"), 1200); break;
      case "rest": case "church": case "mend": sfx("heal", "map-camp"); break;
      case "show": sfx("pages", "map-lore"); break;
      case "begin": sfx("banner", "map-begin"); break;
      case "hive": sfx("step", "map-move"); break;
      case "ping":
        floats = floats.filter((f) => !(f.ping && f.place === e.place));
        floats.push({ place: e.place, text: "▼ " + String(e.by ?? ""), color: (e.hero && HERO_COLOR[e.hero]) || "#ffe9a0", until: now + 3400, ping: now });
        sfx("ping");
        break;
    }
  }
}

// ------------------------------------------------------------ drawing
function build() {
  const el = $("chartScreen");
  el.innerHTML = `
    <div id="cHead"></div>
    <div id="cBody">
      <div id="cStage">
        <svg id="cSvg" viewBox="0 0 1000 640" preserveAspectRatio="xMidYMid meet">
          <defs>
            <clipPath id="cRound"><circle r="27"/></clipPath>
            <radialGradient id="cGlow"><stop offset="0" stop-color="#ffcf7a" stop-opacity=".6"/><stop offset="1" stop-color="#ffcf7a" stop-opacity="0"/></radialGradient>
            <radialGradient id="cVig" cx=".5" cy=".5" r=".72"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".78"/></radialGradient>
          </defs>
          <g id="cBack"></g><g id="cLanes"></g><g id="cPlaces"></g><g id="cShip"></g><g id="cFloat"></g>
        </svg>
        <div id="cBanner"></div>
      </div>
      <div id="cPanel"></div>
    </div>
    <div id="cLore"></div>`;
  const svg = $("cSvg");
  const placeOf = (t: EventTarget | null) => {
    const g = (t as Element | null)?.closest?.("[data-place]") as HTMLElement | null;
    return g ? parseInt(g.dataset.place!, 10) : null;
  };
  svg.addEventListener("pointerdown", (e) => { downAt = placeOf(e.target); });
  svg.addEventListener("pointerup", (e) => {
    const up = placeOf(e.target), from = downAt;
    downAt = null;
    const ch = view?.chart;
    if (!ch) return;
    if ((e.target as Element | null)?.closest?.("[data-hive]")) { sel = 0; lastPanel = lastSvg = ""; renderChart(view, me); return; }
    if (up === null) return;
    if (e.altKey || deps().pingArmed()) { deps().send({ type: "ping", place: up }); deps().pingDone(); return; }
    // the DM, before the expedition begins, drags one mark onto another to swap what they hold
    if (me.role === "dm" && !ch.started && from !== null && from !== up) { deps().send({ type: "chartSwap", a: from, b: up }); sel = up; swapFrom = null; return; }
    clickPlace(up);
  });
  built = true;
}

function clickPlace(id: number) {
  const ch = view?.chart;
  if (!ch) return;
  if (me.role === "dm" && !ch.started && swapFrom !== null) {
    if (swapFrom !== id) deps().send({ type: "chartSwap", a: swapFrom, b: id });
    swapFrom = null; sel = id;
  } else if (sel === id && ch.moves.includes(id) && canAct()) {
    sail(id); // a second click on a place the ship can reach sails there
    return;
  } else sel = id;
  sfx("click");
  lastPanel = ""; lastSvg = "";
  renderChart(view!, me);
}
function sail(id: number) { deps().send({ type: "chartSail", to: id }); sel = null; }
/** Test and click-bot hook: act on a place as a real click would. */
export function chartClick(id: number) { clickPlace(id); }

function drawSvg(v: View, ch: ViewChart) {
  const now = performance.now();
  floats = floats.filter((f) => f.until > now);
  const bg = artUrl("chart");
  const key = JSON.stringify([ch.places, ch.at, ch.moves, ch.trips, ch.voyage, ch.started, sel, swapFrom, floats.map((f) => f.text + f.place), bg ? 1 : 0, v.map?.won, artUrl("hydra") ? 1 : 0]);
  if (key === lastSvg) return;
  lastSvg = key;
  const P = ch.places;
  // ---- the paper, the river and the lake (the river is drawn, so it always meets the two ports)
  let back = bg
    ? `<image href="${bg}" x="0" y="0" width="1000" height="640" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect width="1000" height="640" fill="#b89460"/>` + Array.from({ length: 26 }, (_, i) => { const x = 140 + ((i * 197) % 780), y = 60 + ((i * 113) % 520); return `<path d="M${x} ${y} q 26 -20 52 0 q -14 -6 -24 6" fill="none" stroke="#6a4a26" stroke-width="1.6" opacity=".45"/>`; }).join("");
  const home = P[0], port = P[1];
  // (the same curve the chart's maker keeps the marks clear of)
  const river = riverCurve(home, port).map(([a, b, c, d], i) => `${i ? "" : `M${a.x} ${a.y}`} C ${b.x} ${b.y}, ${c.x} ${c.y}, ${d.x} ${d.y}`).join(" ");
  const lake = lakeAt(port);
  back += `<path d="${river}" fill="none" stroke="#1d2f3a" stroke-width="9" stroke-linecap="round" opacity=".55"/><path d="${river}" fill="none" stroke="#6fa6c4" stroke-width="5" stroke-linecap="round"/>`;
  back += `<ellipse cx="${lake.x}" cy="${lake.y}" rx="${lake.rx}" ry="${lake.ry}" fill="#6fa6c4" stroke="#1d2f3a" stroke-width="2"/>`;
  back += `<text x="${port.x - 70}" y="${port.y - 17}" class="cname small">Lake Desire</text><text x="470" y="${home.y + 150}" class="cname small" transform="rotate(-4 470 ${home.y + 150})">The Widebloom</text>`;
  back += `<rect width="1000" height="640" fill="url(#cVig)" pointer-events="none"/>`;
  $("cBack").innerHTML = back;

  // ---- how far a day carries her: rings round the ship, on a chart with no lanes (the river is quicker than they say)
  const laned = ch.lanes.some((l) => !l.river);
  let lanes = "";
  if (ch.reach && ch.started && !ch.voyage && !v.map?.won) {
    const at0 = P[ch.at];
    for (const n of [1, 2]) {
      const r = Math.round(ch.reach * (n + 0.5));
      // (its name sits on the ring, on the side toward the middle of the chart, where there is room for it)
      const dx = 500 - at0.x, dy = 320 - at0.y, far = Math.hypot(dx, dy);
      const ux = far > 60 ? dx / far : 1, uy = far > 60 ? dy / far : 0;
      lanes += `<circle cx="${at0.x}" cy="${at0.y}" r="${r}" class="cring"/><text x="${Math.round(at0.x + ux * (r - 12))}" y="${Math.round(at0.y + uy * (r - 12))}" class="cname small cringname">${n === 1 ? "a day" : "two days"}</text>`;
    }
  }
  // ---- lanes (only a chart drawn before 2026-11-30 has any besides the river)
  for (const l of ch.lanes) {
    const a = P[l.a], b = P[l.b];
    const live = ch.started && ((l.a === ch.at && ch.moves.includes(l.b)) || (l.b === ch.at && ch.moves.includes(l.a)));
    if (l.river) continue; // (the river is its own lane, drawn above)
    lanes += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="clane ${live ? "live" : ""}"/>`;
  }
  // a course across open sand to the place the table is looking at
  const course = sel !== null && sel !== ch.at && ch.moves.includes(sel) ? tripTo(ch, sel) : null;
  if (course && !course.lane) lanes += `<line x1="${P[ch.at].x}" y1="${P[ch.at].y}" x2="${P[sel!].x}" y2="${P[sel!].y}" class="clane live course"/>`;
  // the walk to the hive
  lanes += `<line x1="${home.x + 24}" y1="${home.y - 14}" x2="${HIVE_AT.x - 18}" y2="${HIVE_AT.y + 10}" class="cwalk"/>`;
  $("cLanes").innerHTML = lanes;

  // ---- places
  let s = "";
  const won = !!v.map?.won;
  s += `<g data-hive="1" class="chive ${won ? "dead" : ""}" transform="translate(${HIVE_AT.x} ${HIVE_AT.y})"><polygon points="0,-24 21,-12 21,12 0,24 -21,12 -21,-12" fill="${won ? "#1c2414" : "#2a0d14"}" stroke="${won ? "#9ad84f" : "#ff6a8a"}" stroke-width="2.5"/><text y="7" class="cglyph" fill="${won ? "#9ad84f" : "#ff8aa0"}">♥</text><text y="42" class="cname">The hive</text></g>`;
  for (const p of P) {
    const look = LOOK[p.look] ?? LOOK.unknown;
    const here = p.id === ch.at, can = ch.moves.includes(p.id);
    const trip = can ? tripTo(ch, p.id) : null;
    const art = p.dungeon ? artUrl(DUNGEON_ART[p.dungeon] ?? "") : undefined;
    const big = p.kind !== "mark";
    const r = big ? 30 : 24;
    s += `<g data-place="${p.id}" class="cplace k-${p.look} ${here ? "here" : ""} ${can ? "can" : ""} ${trip?.days === 1 ? "near" : ""} ${sel === p.id ? "sel" : ""} ${swapFrom === p.id ? "swap" : ""} ${p.cleared ? "done" : ""}" transform="translate(${p.x} ${p.y})">`;
    if (trip?.days === 1) s += `<circle r="${r + 20}" fill="url(#cGlow)"/>`; // (what is a day's sail away glows; every place can be made for)
    s += `<circle r="${r}" fill="${look.fill}" stroke="${look.rim}" stroke-width="${big ? 3.5 : 2.5}" class="rim"/>`;
    if (art && !p.cleared) s += `<image href="${art}" x="-27" y="-27" width="54" height="54" clip-path="url(#cRound)" preserveAspectRatio="xMidYMid slice" transform="scale(${(r - 2) / 27})"/><circle r="${r}" fill="none" stroke="${look.rim}" stroke-width="2.5"/>`;
    else s += `<text y="${big ? 10 : 8}" class="cglyph ${big ? "big" : ""}" fill="${look.rim}">${p.cleared ? "✓" : look.glyph}</text>`;
    s += `<text y="${r + 19}" class="cname ${big ? "port" : ""}">${esc(p.name)}</text>`;
    // how many days away it is from where the ship lies
    if (trip) s += `<g class="cdays ${trip.breeds ? "breeds" : ""}" transform="translate(${Math.round(r * 0.82)} ${-Math.round(r * 0.82)})"><title>${daysText(trip.days)} from here${trip.river ? ", along the Widebloom" : trip.lane || !laned ? "" : ", across open sand"}${trip.breeds ? ". The hive breeds on the way." : ""}</title><circle r="11"/><text y="4">${trip.days}d</text></g>`;
    s += `</g>`;
  }
  $("cPlaces").innerHTML = s;

  // ---- the ship: where she lies, or where on a voyage she was met
  const at = P[ch.at];
  const vy = ch.voyage && P[ch.voyage.from] && P[ch.voyage.to] ? ch.voyage : null;
  const sx = vy ? Math.round(P[vy.from].x + (P[vy.to].x - P[vy.from].x) * vy.f) : at.x;
  const sy = vy ? Math.round(P[vy.from].y + (P[vy.to].y - P[vy.from].y) * vy.f) - 6 : at.y - (at.kind === "mark" ? 40 : 46);
  if (vy) $("cLanes").innerHTML += `<line x1="${P[vy.from].x}" y1="${P[vy.from].y}" x2="${P[vy.to].x}" y2="${P[vy.to].y}" class="clane course"/>`;
  $("cShip").innerHTML = ch.started
    ? `<g transform="translate(${sx} ${sy})"><g class="cship"><path d="M-17 0 L13 0 L20 -5 L13 -5 L11 -11 L4 -11 L4 -16 L0 -16 L0 -11 L-9 -11 L-11 -5 L-17 -5 Z" fill="#c9923a" stroke="#1a0f08" stroke-width="1.6"/><circle cx="-3" cy="1" r="5.5" fill="#3a2414" stroke="#c9923a" stroke-width="1.4"/><text y="-22" class="cname small">Felis Margarita</text></g></g>`
    : "";
  $("cFloat").innerHTML = floats.map((f, i) => { const p = f.ship && vy ? { x: sx, y: sy + 46 } : P[f.place]; return p ? `<text x="${p.x}" y="${p.y - 62 - i * 18}" class="cfloat" fill="${f.color}">${esc(f.text)}</text>` : ""; }).join("");
}

function drawHead(v: View, ch: ViewChart, m: ViewMap) {
  const inv = v.inventory;
  const dm = me.role === "dm";
  let h = `<div class="mtitle">THE DUNE SEA</div>`;
  h += `<div class="pill" id="cDay" title="A voyage takes as long as it is far: the rings round the ship are a day's sail and two. The river run between the ports is two days. A rest in port, a dungeon, a fight lost at sea and a broken boiler each cost a day too.">Day <b>${ch.day}</b></div>`;
  h += `<div class="pill" id="cGen" title="Time runs fast inside the hive. For every ${ch.perGeneration} days the party is away it breeds another generation, and each one makes every room of the hive harder.">Hive generations <b>${m.clock}</b> · next in <b>${ch.toGeneration}</b> day${ch.toGeneration === 1 ? "" : "s"}${dm && m.clock ? ` <span class="sub">(+${m.clock} budget a hive room)</span>` : ""}</div>`;
  h += `<div class="pill" title="The party's one purse and pack: gold, reagents (a tonic each)${inv.flasks ? ", frost flasks" : ""}${inv.jelly ? ", royal jelly" : ""}.">🪙 ${inv.gold.toLocaleString("en-US")} &nbsp; 🧪 ${inv.reagents}${inv.flasks ? ` &nbsp; ❄ ${inv.flasks}` : ""}${inv.jelly ? ` &nbsp; 🍯 ${inv.jelly}` : ""}</div>`;
  if (m.growth) h += `<div class="pill" title="Each dungeon won on the Dune Sea, and each primordium node claimed in the hive, teaches every hero a boon of their choice. Relics lie in dungeons, in the hive's caches and in its hoards; a hero carries three at most.">Boons <b>${m.growth.rounds}</b> · Relics <b>${m.growth.relics.length}</b></div>`;
  if (m.jelly?.addicted && m.jelly.wait) h += `<div class="pill" id="cCrave" style="border-color:#a04a3a;color:#ffb0a0" title="The party is addicted to royal jelly. Until a week has gone by with no dose, every hero is poisoned in a fight, the party cannot rest without a dose, and a dose is only a short rest.">Withdrawal <b>${m.jelly.wait.days}</b>d</div>`;
  if (ch.lastRoll) h += `<div class="pill" id="cLast" title="The last boiler roll. Outrunning something rolls a d${ch.die}: on ${ch.breaks === 1 ? "a 1" : ch.breaks + " or lower"} the boiler breaks.">Boiler roll <b>${ch.lastRoll.n}</b></div>`;
  h += `<span style="flex:1"></span>`;
  if (dm) h += `<button class="btn small" id="cUndo" title="Take back the last thing done on the chart. A card or a roll taken back comes out the same again.">Undo</button><button class="btn small" id="cAway" title="Back to the lobby. The chart is kept exactly as it is.">Put the chart away</button>`;
  if (h === lastHead) return;
  lastHead = h;
  const el = $("cHead");
  el.innerHTML = h;
  const b = (id: string, fn: () => void) => { const x = el.querySelector<HTMLElement>("#" + id); if (x) x.onclick = fn; };
  b("cAway", () => deps().send({ type: "chartClose" }));
  b("cUndo", () => deps().send({ type: "undo" }));
}

function bannerText(ch: ViewChart, m: ViewMap): string {
  if (m.won) return "<b>The Heart is claimed.</b> The portal is shut and the hive is dead. The Felis Margarita lies at Sanspire with nothing left to run from.";
  if (!ch.started) return me.role === "dm"
    ? "<b>Arrange the chart.</b> Drag one mark onto another to swap what they hold. The players see only uncharted marks. You can look over the hive too. Begin when it looks right."
    : "The DM is drawing the chart… <b>Pick your hero on the right.</b> Whoever is seated when the expedition begins is the party for the whole campaign.";
  if (ch.event) {
    const day = ch.voyage?.days && ch.voyage.days > 1 ? `<span id="cVoyDay">Day ${ch.voyage.day} of ${ch.voyage.days} out.</span> ` : "";
    return day + (ch.event.card === "sight" ? "Something is out there. Listen." : `<b>${esc(ch.event.name)}.</b> ${esc(ch.event.text)}`);
  }
  if (ch.showing) return "Listen.";
  const owed = Object.keys(m.growth?.owed ?? {});
  if (owed.length) return `<b>${owed.map((id) => TEMPLATES[id].name).join(", ")} ${owed.length > 1 ? "have" : "has"} a boon to choose.</b> Pick one on the right, under the hero.`;
  if (!canAct()) return "Pick a hero on the right to come aboard.";
  const here = ch.places[ch.at];
  if (here.land) return `<b>${esc(here.name)} lies off the bow.</b> Go ashore, or sail on to any place on the chart.`;
  return "<b>Where to?</b> She can make for any place on the chart: the number on each is the days it takes. Click one, then click it again to sail.";
}

function drawPanel(v: View, ch: ViewChart, m: ViewMap) {
  const el = $("cPanel");
  const key = JSON.stringify([ch, m, sel, swapFrom, cardKey, me, deps().mine(), v.lobby?.taken, v.lobby?.away, v.inventory, v.log.slice(-6), artUrl("knife") ? 1 : 0]);
  if (key === lastPanel) return;
  // never wipe what the DM is typing
  const act = document.activeElement as HTMLElement | null;
  if (act && el.contains(act) && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName) && el.dataset.at === String(sel ?? ch.at) + cardKey && lastPanel) return;
  lastPanel = key;
  el.dataset.at = String(sel ?? ch.at) + cardKey;

  const dm = me.role === "dm";
  const p: ViewPlace = ch.places[sel ?? ch.at] ?? ch.places[ch.at];
  const here = p.id === ch.at;
  const look = LOOK[p.look] ?? LOOK.unknown;
  const party = seated();
  const live = ch.started && !m.won && !ch.event && !ch.showing;
  let s = "";

  // ---- what was met on the lane: it has to be answered first
  // ---- Entheranax: his offer, met on the way or standing off his lair (the table's choice, like buying in port)
  const dr = ch.dragon;
  if (dr?.offer) {
    const short = v.inventory.gold < dr.price;
    const price = dr.price.toLocaleString("en-US");
    s += `<div class="card cevent" style="box-shadow:0 0 0 1px #5aa8ffaa"><div class="nm" style="font-size:17px;color:#8fd8ff">${dr.offer === "met" ? esc(ch.event?.name ?? "Entheranax") : "Entheranax's offer"}</div>`;
    s += `<div class="sub" style="margin:3px 0 8px">${dr.offer === "met" ? esc(ch.event?.text ?? "") : "The Brotherhood's banners hang over the rock. The offer still stands: pay him here and his faithful let the ship go by, or go ashore and take it from him."}</div>`;
    s += `<button class="btn go big" id="cDragonPay" ${canAct() && !short ? "" : "disabled"} title="Once in the whole campaign, any hero can call him into a fight, anywhere: he comes up where they ask and fights for the party for four rounds, and any player may move him. Once he is paid, his lair cannot be raided.">Pay him ${price} gold${short ? ` <span style="opacity:.8">(the party has ${v.inventory.gold.toLocaleString("en-US")})</span>` : ""}</button>`;
    if (dr.offer === "met") s += `<button class="btn big" id="cDragonNo" ${canAct() ? "" : "disabled"} title="He goes, and the lookout charts where his wake leads: his lair. The party can pay him there later, or raid it: three rooms, and his hoard at the end.">Send him off <span style="opacity:.8">(his lair is charted)</span></button>`;
    s += `</div>`;
  } else if (dr?.paid && !dr.called && !dr.dead) s += `<div class="sub" style="color:#8fd8ff;margin-bottom:6px">Entheranax is paid: any hero can call him into one fight (the button "Call Entheranax" in every fight).</div>`;
  if (ch.event && ch.event.card !== "sight" && ch.event.card !== "dragon") {
    const st = ch.event.card === "stranded";
    s += `<div class="card cevent"><div class="nm" style="font-size:17px;color:#ff9a7a">${esc(ch.event.name)}</div><div class="sub" style="margin:3px 0 8px">${esc(ch.event.text)}</div>`;
    s += `<button class="btn go big" id="cFight" ${canAct() && party.length ? "" : "disabled"}>${st ? "Hold the deck: three waves" : ch.event.card === "pirates" ? "Fight them on the deck" : "Fight them off the deck"}</button>`;
    if (!st) s += `<button class="btn big" id="cOutrun" ${canAct() && party.length ? "" : "disabled"} title="The Felis Margarita is faster than anything under sail, but she is experimental. The game rolls a d${ch.die} for everyone to see: on ${ch.breaks === 1 ? "a 1" : ch.breaks + " or lower"} the boiler was pushed too hard, and while it is mended the party must hold the deck against three waves of attackers, each harder than the last.">Outrun them <span style="opacity:.8">(d${ch.die}: ${ch.breaks === 1 ? "a 1" : ch.breaks + " or lower"} breaks the boiler)</span></button>`;
    if (!party.length) s += `<div class="sub">Nobody is seated. Pick heroes below first.</div>`;
    s += `</div>`;
  }

  // ---- the selected place
  s += `<div class="card mhex" style="box-shadow:0 0 0 1px ${look.rim}aa, inset 0 1px 0 #5c432628, 0 3px 10px #0008">`;
  s += `<div class="nm" style="font-size:17px;color:${look.rim}">${esc(p.name)}</div>`;
  s += `<div class="sub" style="margin:3px 0 6px">${esc(p.blurb)}</div>`;
  if (p.cleared) s += `<div class="chips"><span class="chip" style="color:#c8f08a;border-color:#4a7a2e">${p.id === dr?.lair && dr?.paid ? "paid" : p.look === "dungeon" ? "won" : "picked clean"}</span></div>`;
  if (live) {
    if (here) {
      if (p.land) {
        s += `<button class="btn go big" id="cLand" ${canAct() && party.length ? "" : "disabled"}>${p.look === "dungeon" ? "Go ashore: a dungeon" : "Go ashore"}</button>`;
        if (!party.length) s += `<div class="sub">Nobody is seated. Pick heroes below first.</div>`;
        else if (m.party && party.length < m.party.length) s += `<div class="sub">${party.length} of the party's ${m.party.length} heroes are seated. The rest still fight: you or a player can run them.</div>`;
      } else if (p.kind === "mark") s += `<div class="sub"><i>The Felis Margarita lies here.</i></div>`;
      if (p.kind !== "mark") {
        const hurt = (m.party ?? []).some((id) => m.heroes[id] && m.heroes[id].hp < m.heroes[id].maxHp);
        const tired = hurt || m.resurrectUsed || !!m.growth?.spent.length;
        if (p.kind === "port") s += `<button class="btn go big" id="cChurch" ${canAct() && hurt ? "" : "disabled"} title="The church of Celenthia gives free care to anyone on the island. Every wound is mended and it takes no time. It restores nothing else.">The church of Celenthia: mend every wound <span style="opacity:.8">(free)</span></button>`;
        const hooked = !!m.jelly?.addicted, dry = hooked && !v.inventory.jelly;
        s += `<button class="btn big" id="cRest" ${canAct() && tired && !dry ? "" : "disabled"} title="Everyone back to full, and whatever is once between camps comes back. It costs a day, and days are what the hive breeds on.${hooked ? " Addicted to royal jelly, the party cannot sleep without a dose: the rest uses one up, and the week of withdrawal starts again." : ""}">A day ashore: full rest <span style="opacity:.8">(+1 day${hooked ? ", and a dose of royal jelly" : ""})</span></button>`;
        if (dry) s += `<div class="sub">Addicted, the party cannot rest without royal jelly, and has none. Wait out the withdrawal (in the party list), or bring Primordia the reagents.</div>`;
        if (p.kind === "home") s += `<button class="btn go big" id="cHive" ${canAct() ? "" : "disabled"} title="The hive lies a few miles east of Sanspire, on stable ground. It is open from the first day, and it is where the campaign ends.">Walk to the hive</button>`;
        if (dm) s += `<button class="btn" id="cShow" style="width:100%;margin-top:8px" title="Holds your card up for everyone to read. Write it below, under Your cards.">Hold up ${p.kind === "home" ? "the Queen's audience" : "Midhaven's card"}</button>`;
        s += tradeHtml(v, ch, p);
      }
    } else if (ch.moves.includes(p.id)) {
      const trip = tripTo(ch, p.id) ?? { days: 1, cards: 1, lane: true, river: false, breeds: 0 };
      s += `<button class="btn go big" id="cGo" ${canAct() ? "" : "disabled"}>Sail here <span style="opacity:.8">(${daysText(trip.days)}${trip.river ? ", along the Widebloom" : trip.lane || !ch.lanes.some((l) => !l.river) ? "" : " across open sand"})</span></button>`;
      // what the voyage risks, before anyone clicks
      const notes: string[] = [];
      if (trip.river) notes.push("The river is the quiet road: one travel card for both days.");
      else if (trip.cards > 1) notes.push(`A longer voyage meets more: ${trip.cards} travel cards, one each day, each answered before the next day begins.`);
      if (trip.breeds) notes.push(`The hive breeds ${trip.breeds > 1 ? trip.breeds + " more generations" : "another generation"} before she arrives.`);
      if (notes.length) s += `<div class="sub" id="cTrip" style="margin-top:5px">${notes.join(" ")}</div>`;
    }
  }
  if (dm && !ch.started && p.kind === "mark") {
    s += `<h3>Arrange</h3><button class="btn ${swapFrom === p.id ? "go" : ""}" id="cSwap">${swapFrom === p.id ? "Now click the mark to swap with…" : "Swap with another mark"}</button> <span class="sub">or just drag it there</span>`;
  }
  if (dm && p.kind === "mark") s += `<div style="display:flex;gap:6px;margin-top:8px"><input type="text" id="cName" maxlength="60" style="flex:1;min-width:0" value="${esc(p.name)}" placeholder="Name"/><button class="btn small" id="cRename" title="Names are yours: the ones on a new chart are placeholders.">Rename</button></div>`;
  s += `</div>`;

  // ---- the party (the same list the hive map shows)
  s += partyHtml(v, m);

  // ---- DM controls
  if (dm) {
    const taken = v.lobby?.taken ?? {};
    s += `<h3>Dungeon Master</h3>`;
    if (!ch.started) s += `<button class="btn go big" id="cBegin">Begin the expedition</button><div style="display:flex;gap:6px;margin-top:6px"><button class="btn" id="cArrHive" style="flex:1" title="Look over the hive's hex map and move its hexes about, as on a stand-alone hive map. Come back here to begin.">Arrange the hive</button><button class="btn" id="cReroll" style="flex:1">Roll a different chart</button></div>`;
    // his cards
    const cards = ch.cards;
    if (cards) {
      const opts: [string, string][] = [["queen", "The Queen's audience (Sanspire)"], ["midhaven", "Midhaven"], ...cards.sights.map((c, i) => ["sight" + i, "Sight at sea: " + c.title] as [string, string])];
      if (cards.sights.length < 12) opts.push(["sight" + cards.sights.length, "A new sight at sea…"]);
      if (!opts.some(([k]) => k === cardKey)) cardKey = "queen";
      const n = /^sight(\d+)$/.exec(cardKey);
      const cur: LoreCard = cardKey === "queen" ? cards.queen : cardKey === "midhaven" ? cards.midhaven : cards.sights[parseInt(n![1], 10)] ?? { title: "", text: "", dm: "" };
      s += `<h3>Your cards</h3><div class="sub" style="margin:-2px 0 6px">Everything here is yours to write. The two ports start blank, and the sights at sea are placeholders.</div>`;
      s += `<select id="cCard" style="width:100%;margin-bottom:6px">${opts.map(([k, label]) => `<option value="${k}" ${k === cardKey ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
      s += `<input type="text" id="cCT" maxlength="80" style="width:100%;margin-bottom:5px" value="${esc(cur.title)}" placeholder="Title"/>`;
      s += `<textarea id="cCX" rows="5" placeholder="What everyone reads">${esc(cur.text)}</textarea>`;
      s += `<textarea id="cCD" rows="3" placeholder="Notes for you alone">${esc(cur.dm ?? "")}</textarea>`;
      s += `<button class="btn go" id="cCSave">Save this card</button>`;
    }
    s += `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">` +
      (Object.keys(taken).length ? `<button class="btn small" id="cSeats" title="Empties every seat, yours included. Everyone picks a hero again. The chart is not touched.">Reset all seats</button>` : "") +
      `<button class="btn small danger" id="cDiscard">Throw this chart away…</button></div>`;
  }
  s += `<h3>Journal</h3><div id="cLog" class="mlog">${v.log.slice(-7).map((l) => `<div>${esc(l)}</div>`).join("")}</div>`;
  el.innerHTML = s;
  wireParty(el, v, m);

  const b = (id: string, fn: () => void) => { const x = el.querySelector<HTMLElement>("#" + id); if (x) x.onclick = fn; };
  const send = (msg: any) => deps().send(msg);
  b("cGo", () => sail(p.id));
  el.querySelectorAll<HTMLElement>("[data-buy]").forEach((x) => (x.onclick = () => {
    const gd = ch.shop?.goods.find((q) => q.id === x.dataset.buy);
    if (!gd) return;
    deps().ask(`Buy ${gd.name}?`, `${gd.text} It costs ${gd.price.toLocaleString("en-US")} gold of the party's ${v.inventory.gold.toLocaleString("en-US")}. ${gd.kind === "worn" ? "It goes in the pack for a hero to carry, as a relic does. " : ""}Gold spent is not given back.`, [
      { label: "Buy it", fn: () => send({ type: "chartBuy", id: gd.id }) }, { label: "Not now" },
    ]);
  }));
  el.querySelectorAll<HTMLElement>("[data-stake]").forEach((x) => (x.onclick = () => send({ type: "chartGamble", stake: Number(x.dataset.stake) })));
  b("cJelly", () => deps().ask("Bring Primordia the reagents?", `${ch.shop?.jellyCost ?? 100} reagents for a single dose of royal jelly. The party has ${v.inventory.reagents}.`, [
    { label: "Lay them before her", fn: () => send({ type: "chartJelly" }) }, { label: "Not now" },
  ]));
  b("cLand", () => send({ type: "chartLand" }));
  b("cDragonPay", () => deps().ask(`Pay Entheranax ${(dr?.price ?? 0).toLocaleString("en-US")} gold?`, `Of the party's ${v.inventory.gold.toLocaleString("en-US")}. Once in the whole campaign any hero can call him into a fight, anywhere, for four rounds, and any player may move him. Once he is paid his lair cannot be raided. Gold paid is not given back.`, [
    { label: "Pay him", fn: () => send({ type: "chartDragon", what: "pay" }) }, { label: "Not now" },
  ]));
  b("cDragonNo", () => send({ type: "chartDragon", what: "refuse" }));
  b("cFight", () => send({ type: "chartFight" }));
  b("cOutrun", () => send({ type: "chartOutrun" }));
  // a day costs the whole table (the hive breeds on days), and anyone seated can press it: ask first
  b("cRest", () => deps().ask("A day ashore?", `Everyone back to full, and whatever is once between camps comes back. It costs a day, and days are what the hive breeds on.${m.jelly?.addicted ? " Addicted, the party also uses up a dose of royal jelly." : ""}`, [
    { label: "Rest a day (+1 day)", cls: "go", fn: () => send({ type: "chartRest" }) }, { label: "Not now" },
  ]));
  b("cChurch", () => send({ type: "chartChurch" }));
  b("cHive", () => send({ type: "chartToHive" }));
  b("cArrHive", () => send({ type: "chartToHive" }));
  b("cShow", () => send({ type: "chartShow", which: p.kind === "home" ? "queen" : "midhaven" }));
  b("cSwap", () => { swapFrom = swapFrom === p.id ? null : p.id; lastPanel = ""; lastSvg = ""; renderChart(view!, me); });
  b("cRename", () => { const x = el.querySelector<HTMLInputElement>("#cName"); if (x?.value.trim()) { x.blur(); send({ type: "chartRename", place: p.id, name: x.value }); } });
  b("cReroll", () => { sel = null; swapFrom = null; send({ type: "chartNew" }); });
  b("cBegin", () => {
    const taken = v.lobby?.taken ?? {};
    const pty = ROSTER.filter((id) => taken[id]);
    if (!pty.length) return deps().toast("Nobody has picked a hero yet. Whoever is seated when the expedition begins is the party. Click a hero to hold a seat yourself.");
    deps().ask("Begin with this party?", `${pty.map((id) => TEMPLATES[id].name).join(", ")}. ` +
      (pty.length < PARTY_MAX ? `That is ${pty.length} of ${PARTY_MAX}. Fights are balanced for four, so a smaller party will have a hard time. ` : "") +
      "The party is fixed for the whole campaign, at sea and in the hive: nobody can be swapped in or out once the expedition has begun, and the whole party goes into every fight. The chart and the hive are fixed too. Your cards and the names of places stay yours to change.", [
      { label: "Begin the expedition", fn: () => send({ type: "chartBegin" }) }, { label: "Not yet" },
    ]);
  });
  b("cSeats", () => deps().resetSeats(v.lobby?.taken ?? {}, v.lobby?.away ?? []));
  b("cDiscard", () => deps().ask("Throw this chart away?", "The chart, its hive and everything done on them are gone: days sailed, boons, relics, and whatever was bought to wear or fitted to the ship. Gold spent is not given back. Gold, gems, reagents, flasks and royal jelly still in the pack are kept.", [
    { label: "Throw it away", cls: "danger", fn: () => send({ type: "chartDiscard" }) }, { label: "Cancel" },
  ]));
  const csel = el.querySelector<HTMLSelectElement>("#cCard");
  if (csel) {
    csel.onchange = () => { cardKey = csel.value; csel.blur(); lastPanel = ""; renderChart(view!, me); };
    b("cCSave", () => {
      (document.activeElement as HTMLElement | null)?.blur();
      const t = el.querySelector<HTMLInputElement>("#cCT")!, x = el.querySelector<HTMLTextAreaElement>("#cCX")!, d = el.querySelector<HTMLTextAreaElement>("#cCD")!;
      if (!t.value.trim()) return deps().toast("Give the card a title first.");
      send({ type: "chartSetCard", key: cardKey, card: { title: t.value, text: x.value, dm: d.value } });
      deps().toast("Saved “" + t.value.trim() + "”.");
    });
  }
}

/**
 * What the port the ship lies in has to sell (shop.ts), the tables at Midhaven, and Primordia's royal jelly at
 * Sanspire. Drawn only when the server sends a shop (one from before 2026-11-30 does not).
 */
function tradeHtml(v: View, ch: ViewChart, p: ViewPlace): string {
  const shop = ch.shop;
  if (!shop) return "";
  const gp = (n: number) => n.toLocaleString("en-US");
  const here = shop.goods.filter((gd) => gd.here), other = shop.goods.filter((gd) => !gd.here);
  let s = `<h3 id="cTrade">Trade at ${esc(p.name)} <span class="sub" style="text-transform:none;letter-spacing:0">the party has 🪙 ${gp(v.inventory.gold)}</span></h3>`;
  for (const gd of here) {
    const kind = gd.kind === "ship" ? "fitted to the ship" : gd.kind === "worn" ? "worn: takes a relic slot" : `used up · ${gd.left} left here`;
    s += `<div class="card cgood ${gd.bought ? "got" : ""}" data-good="${gd.id}"><div class="nm">${esc(gd.name)} <span class="cprice">${gp(gd.price)} gold</span></div><div class="sub">${esc(gd.text)} <i>(${kind})</i></div>`;
    if (gd.bought) s += `<div class="chips"><span class="chip" style="color:#c8f08a;border-color:#4a7a2e">bought</span></div>`;
    else s += `<button class="btn small ${gd.why ? "" : "go"}" data-buy="${gd.id}" ${canAct() && !gd.why ? "" : "disabled"}>Buy</button>${gd.why ? ` <span class="sub">${esc(gd.why)}</span>` : ""}`;
    s += `</div>`;
  }
  if (p.kind === "home") {
    const have = v.inventory.reagents, need = shop.jellyCost;
    s += `<div class="card cgood"><div class="nm">Royal jelly <span class="cprice">${need} reagents</span></div><div class="sub">Not for sale. Primordia has a single dose brought out for whoever lays ${need} reagents before her. Shared out on the chart or in the hive, it makes the whole party whole and brings back whatever is once between camps, and no time passes.</div>` +
      `<div class="sub" style="margin-top:4px">More than one dose in a day can create addiction.</div>` +
      `<button class="btn small ${have >= need ? "go" : ""}" id="cJelly" ${canAct() && have >= need ? "" : "disabled"}>Bring her ${need} reagents</button>${have < need ? ` <span class="sub">The party has ${have}.</span>` : ""}</div>`;
  }
  if (p.kind === "port") {
    s += `<div class="card cgood"><div class="nm">The tables</div><div class="sub">One throw each time the ship makes port here. The game rolls a d${shop.die} for the party and one for the house, for everyone to see: the higher wins the stake, and a tie is the house's.</div>`;
    if (shop.gambled) s += `<div class="sub"><i>The party has had its throw this port call.</i></div>`;
    else s += `<div class="give">` + shop.stakes.map((n) => `<button class="btn small" data-stake="${n}" ${canAct() && v.inventory.gold >= n ? "" : "disabled"}>Stake ${gp(n)}</button>`).join("") + `</div>`;
    s += `</div>`;
  }
  const fitted = [shop.ship.glass ? "the lookout's long glass" : "", shop.ship.gun ? "a swivel gun" : ""].filter(Boolean);
  if (fitted.length) s += `<div class="sub" id="cFitted" style="margin:2px 0 6px">Fitted to the Felis Margarita: ${fitted.join(", ")}.</div>`;
  if (other.length) s += `<div class="sub" style="margin:2px 0 8px;opacity:.8">At ${esc(ch.places.find((q) => q.kind !== "mark" && q.id !== p.id)?.name ?? "the other port")}: ${other.map((gd) => `${esc(gd.name)} (${gp(gd.price)})${gd.bought ? " ✓" : ""}`).join(", ")}.</div>`;
  return s;
}

/** A card held up over the chart: a strange sight met at sea, or a port's card. */
function drawLore(ch: ViewChart) {
  const el = $("cLore");
  const sight = ch.event?.card === "sight" ? ch.event.sight : undefined;
  const c = sight ?? ch.showing ?? null;
  const key = JSON.stringify([c, me.role, !!sight, artUrl("lore") ? 1 : 0]);
  if (key === lastLore) return;
  lastLore = key;
  if (!c) { el.className = ""; el.innerHTML = ""; return; }
  const pic = artUrl(sight ? "lore_sea" : "lore_" + (ch.showing?.key ?? "")) || artUrl("dunesea") || artUrl("lore");
  let s = `<div class="lorecard">${pic ? `<div class="lorepic" style="background-image:url('${pic}')"></div>` : ""}<div class="lorebody"><h1>${esc(c.title)}</h1><div class="loretext">${c.text ? para(c.text) : "<i>The DM tells it.</i>"}</div>`;
  if (me.role === "dm") {
    if (c.dm) s += `<div class="loredm"><b>For you alone</b><br/>${para(c.dm)}</div>`;
    if (sight) {
      const outs: [string, string, string][] = [["gold", "Gold", ""], ["gem", "A gemstone", ""], ["reagents", "2 reagents", ""], ["mend", "Mend the party (half)", ""], ["delay", "It costs a day", "danger"], ["done", "Sail on", "go"]];
      s += `<div class="sub" style="margin:10px 0 6px">Tell it your way. Hand out whatever it earns, then sail on.</div><div class="loreouts">` + outs.map(([k, label, cls]) => `<button class="btn ${cls}" data-out="${k}">${label}</button>`).join("") + `</div>`;
    } else s += `<div class="loreouts" style="margin-top:12px"><button class="btn go" data-put="1">Put the card down</button></div>`;
  } else s += `<div class="sub" style="margin-top:14px">The DM takes it from here.</div>`;
  s += `</div></div>`;
  el.innerHTML = s;
  el.className = "show";
  el.querySelectorAll<HTMLElement>("[data-out]").forEach((x) => (x.onclick = () => deps().send({ type: "chartSight", what: x.dataset.out })));
  el.querySelectorAll<HTMLElement>("[data-put]").forEach((x) => (x.onclick = () => deps().send({ type: "chartShow", which: null })));
}

/**
 * The boiler roll, shown to everyone for a few seconds. It is laid over whatever is on screen, because a 1 starts the
 * stranded ship's fight at once and the chart is gone by the time the die would be read.
 */
function drawRoll() {
  const now = performance.now();
  if (roll && roll.until <= now) roll = null;
  const key = roll ? `${roll.n}/${roll.house}/${roll.crave}/${roll.until}` : "";
  if (key === lastRoll) return;
  lastRoll = key;
  let el = document.getElementById("cRoll");
  if (!el) { el = document.createElement("div"); el.id = "cRoll"; document.body.appendChild(el); }
  const breaks = view?.chart?.breaks ?? 1;
  if (!roll) { el.className = ""; el.innerHTML = ""; return; }
  el.className = "show" + (roll.broke ? " broke" : "");
  if (roll.crave !== undefined) { // a second dose of royal jelly in one day
    el.innerHTML = `<div class="die">${roll.n}</div><div class="what">${roll.broke ? "ADDICTED" : "NO HARM DONE"}</div><div class="sub">a second dose of royal jelly in one day, on a d${roll.die}: ${roll.crave} or lower takes hold</div>`;
    return;
  }
  if (roll.house !== undefined) { // a throw at Midhaven's tables
    el.innerHTML = `<div style="display:flex;gap:26px;justify-content:center"><div><div class="die">${roll.n}</div><div class="sub">the party</div></div><div><div class="die" style="opacity:.8">${roll.house}</div><div class="sub">the house</div></div></div>` +
      `<div class="what">${roll.won ? "THE PARTY WINS" : roll.n === roll.house ? "A TIE: THE HOUSE'S" : "THE HOUSE WINS"}</div><div class="sub">${roll.won ? "+" : "−"}${Number(roll.stake ?? 0).toLocaleString("en-US")} gold, at the tables</div>`;
    return;
  }
  el.innerHTML = `<div class="die">${roll.n}</div><div class="what">${roll.broke ? "THE BOILER'S BLOWN" : "SHE RUNS"}</div><div class="sub">the boiler roll, on a d${roll.die}: ${breaks === 1 ? "a 1" : breaks + " or lower"} breaks it</div>`;
}

/** Draw (or hide) the chart screen for this view. Cheap to call on every update. */
export function renderChart(v: View | null, who: Me) {
  view = v; me = who;
  const el = document.getElementById("chartScreen");
  if (!el) return;
  const ch = v && v.phase === "chart" ? v.chart : null, m = v?.map ?? null;
  drawRoll();
  if (!ch || !m) {
    if (el.className) { el.className = ""; lastSvg = lastPanel = lastHead = lastLore = ""; }
    return;
  }
  setPartyContext(v, who);
  if (!built) build();
  el.className = "show" + (m.won ? " won" : "") + (!ch.started ? " charting" : "");
  if (sel !== null && !ch.places[sel]) sel = null;
  if (ch.started) swapFrom = null;
  drawHead(v!, ch, m);
  drawSvg(v!, ch);
  const bt = bannerText(ch, m);
  const ban = $("cBanner");
  if (ban.innerHTML !== bt) ban.innerHTML = bt;
  drawPanel(v!, ch, m);
  drawLore(ch);
}

// floating words and the die need one more draw to clear
setInterval(() => {
  const n = performance.now();
  if (roll && roll.until <= n) drawRoll();
  if (view?.phase === "chart" && floats.some((f) => f.until <= n)) { lastSvg = ""; renderChart(view, me); }
}, 500);
