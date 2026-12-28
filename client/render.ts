import type { Pos } from "../shared/types";
import type { View, ViewUnit } from "../shared/view";
import { GEM_INFO, DAMAGE_COLORS, TEMPLATES, BOSS_ROOM_NAMES, SITE_ROOM_NAMES, SITES, siteOfRoom, ROSTER, HYDRA, headCount, heroColor } from "../shared/data";
import { sfx } from "./sfx";

// ------------------------------------------------------------------ small helpers
const TAU = Math.PI * 2;
/** Append a hex alpha to a color, expanding #rgb shorthand (an invalid color string crashes the canvas loop). */
const hexA = (c: string, a: string) => (/^#[0-9a-f]{3}$/i.test(c) ? "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] + a : /^#[0-9a-f]{6}$/i.test(c) ? c + a : c);
function hash(x: number, y: number, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function hid(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h % 1000) / 1000;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Each hero's colour (name, token rim, map marker). It is set on the hero in shared/data.ts. */
export const HERO_COLOR: Record<string, string> = Object.fromEntries(ROSTER.map((id) => [id, heroColor(id)]));

// ------------------------------------------------------------------ effect state
interface Anim { path: Pos[]; start: number; per: number; hop?: number; }
interface Floater { x: number; y: number; text: string; color: string; start: number; big?: boolean; }
interface Fx { kind: string; start: number; dur: number; [k: string]: any }

export const R = {
  anim: new Map<string, Anim>(),
  floaters: [] as Floater[],
  fx: [] as Fx[],
  flash: new Map<string, number>(), // unit id -> time of flash
  hiddenUntil: new Map<string, number>(),
  ghosts: [] as { u: ViewUnit; at: number }[],
  shake: { amount: 0, until: 0 },
  banner: { text: "", start: 0 },
  prevUnits: new Map<string, ViewUnit>(),
  parts: [] as Part[], // loose particles (sparks, ichor, embers)
  decals: [] as Decal[], // stains left on the floor until the party leaves the room
  nudge: new Map<string, Nudge>(), // short lunges and recoils per unit
  screenFlash: { color: "255,255,255", start: 0, dur: 0, alpha: 0 },
  roomKey: "",
  lastT: 0,
  hpLater: [] as { id: string; at: number; delta: number }[], // wounds and healing already in the view but not yet played
  downAt: new Map<string, number>(), // unit id -> the moment its fall is played
  blink: new Map<string, number>(), // unit id -> the moment it teleports (a standing figure winks out and back)
  dance: { start: 0, dur: 0 }, // a room won: the heroes' tokens hop and shake for a moment
};
/** The pause before each next monster acts when the hive's turn is played back (the DM asked for half a second). */
export const MONSTER_BEAT = 500;

interface Part { x: number; y: number; vx: number; vy: number; born: number; life: number; color: string; size: number; grav: number; glow?: boolean; drag?: number; }
interface Decal { x: number; y: number; r: number; color: string; seed: number; }
interface Nudge { dx: number; dy: number; start: number; dur: number; }

const now = () => performance.now();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Throw `n` particles from a tile. `dir` (radians) with `spread` aims them; omit dir for all directions. */
function spray(x: number, y: number, n: number, color: string | string[], o: { speed?: number; dir?: number; spread?: number; life?: number; size?: number; grav?: number; glow?: boolean; drag?: number; up?: number } = {}) {
  const t = now();
  for (let i = 0; i < n; i++) {
    const a = o.dir === undefined ? Math.random() * TAU : o.dir + (Math.random() - 0.5) * (o.spread ?? 1.2);
    const sp = (o.speed ?? 3) * rnd(0.35, 1);
    R.parts.push({
      x: x + rnd(-0.12, 0.12), y: y + rnd(-0.12, 0.12), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up ?? 0),
      born: t, life: (o.life ?? 500) * rnd(0.6, 1), color: Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color,
      size: (o.size ?? 0.07) * rnd(0.6, 1.3), grav: o.grav ?? 0, glow: o.glow, drag: o.drag ?? 2.5,
    });
  }
  if (R.parts.length > 900) R.parts.splice(0, R.parts.length - 900);
}
function stain(x: number, y: number, r: number, color: string) {
  R.decals.push({ x: x + rnd(-0.2, 0.2), y: y + rnd(-0.15, 0.2), r, color, seed: Math.random() * 1000 });
  if (R.decals.length > 140) R.decals.shift();
}
/** Run something at a scheduled moment of the event timeline (effects are queued ahead of time). */
function later(at: number, fn: () => void) {
  R.fx.push({ kind: "call", start: at, dur: 60, fn });
}
/** Monsters that share one death sound: "death-undead" covers the three hollow dead, "death-unfurled" both Unfurled. */
const DEATH_FAMILY: Record<string, string> = { archer: "undead", priest: "undead", mage: "undead", soldier: "unfurled", champion: "unfurled" };
/** Banner texts with a sound of their own. */
const BANNER_SOUND: Record<string, string> = {
  "COMBAT BEGINS": "banner-combat", "THE HIVE MOVES": "banner-hive", "THE PIRATES COME ON": "banner-combat",
  "TIME SURGE": "banner-surge", "THE DEVICE WINDS UP": "banner-windup", "THE DEVICE FALLS SILENT": "banner-silent",
};
function sfxAt(name: string, at: number, special?: string | string[]) {
  const d = at - now();
  if (d <= 8) sfx(name, special); else setTimeout(() => sfx(name, special), d);
}
/**
 * Shake the board at the moment an event is played. (It used to be set the moment the event was queued, with its end
 * time in the future: a light hit four seconds down a long monster turn shook the board at once, fourteen times too
 * hard, until its moment came.) A weaker shake never cuts a stronger one short.
 */
function shakeAt(at: number, amount: number, dur: number) {
  later(at, () => {
    const t = now();
    const left = R.shake.until > t ? R.shake.amount * (R.shake.until - t) : 0;
    if (amount * dur >= left) R.shake = { amount, until: t + dur };
  });
}
function flashScreen(at: number, color: string, alpha: number, dur = 220) {
  later(at, () => { R.screenFlash = { color, start: now(), dur, alpha }; });
}
const PARTICLE_COLORS: Record<string, string[]> = {
  fire: ["#ffd27a", "#ff8a3a", "#ff5a2a", "#ffe9b0"], cold: ["#d8f4ff", "#9bdcff", "#ffffff"], radiant: ["#fff6c0", "#ffe27a", "#ffffff"],
  acid: ["#c8ff60", "#8fe03a", "#e8ff9a"], poison: ["#a8e060", "#6fb03a"], force: ["#d8c0ff", "#a070ff", "#ffffff"], necrotic: ["#8a6ab0", "#3a2a50", "#c0a0e0"],
  lightning: ["#fff9b0", "#ffffff", "#b0d8ff"], psychic: ["#ff9ae0", "#d070ff"],
};
const ICHOR = ["#b8e04a", "#8fc030", "#dff08a", "#5f8a1e"];
const BLOOD = ["#c8302a", "#8a1814", "#e05a4a"];
/**
 * What a creature is, for how it sounds and what flies off it when it is hit. The hive's own bleed ichor and make wet
 * insect noises; people (the sand pirates) walk in boots and bleed red; a beast of the Dune Sea (the fire hydra and
 * its young) bleeds dark red with embers in it and makes no insect noise at all.
 */
type Kin = "hive" | "folk" | "beast" | "stone" | "flame";
/** An ability with no recording of its own yet sounds like these (the first that has one). */
const ALSO_SOUNDS: Record<string, string[]> = {
  yearlingBite: ["hydraBite"], relicFlag: ["rally"], relicHurlFlame: ["hurlFlame"], hurlFlame: ["fireball"], efreetScimitar: ["flameTouch"], pillarOfFire: ["hellfire"],
  dragonRend: ["hydraBite", "bite"], wyrmlingBite: ["hydraBite", "bite"], koboldSpear: ["harpoon", "slash"], fanaticGlaive: ["slash"], sentinelBlade: ["progslam", "maul"],
  lightningBreath: ["eldritchblast"], wyrmlingBreath: ["lightningBreath", "eldritchblast"], fanaticBreath: ["lightningBreath", "eldritchblast"], relicGlass: ["lightningBreath", "eldritchblast"],
  sandflight: ["sandDive", "burrow"], koboldSnare: ["snare"], callEntheranax: ["spawn-hydra"],
  auditorBite: ["hydraBite", "bite"], // the Auditor's Maw closes like the hydra's jaws
};
export function kinOf(templ: string | undefined): Kin {
  const tg = TEMPLATES[templ ?? ""]?.tags ?? [];
  // (stone: things of the plane of earth, which chip and crumble; flame: things of the plane of fire, which gutter out)
  // (the Brotherhood of the Scale are people; an Arcanomechanic Sentinel is iron, and rings and breaks like stone)
  return tg.includes("vir") ? "hive" : tg.includes("pirate") || tg.includes("scale") ? "folk" : tg.includes("earthborn") || tg.includes("sentinel") ? "stone" : tg.includes("fireborn") ? "flame" : tg.includes("sandswim") ? "beast" : "hive";
}
const EMBER_BLOOD = ["#8a1c10", "#c8401a", "#ff9a3a", "#3a0c06"];
const STONE_CHIPS = ["#8a7a62", "#5a4e3e", "#b8a888", "#3a322a"];
const FLAME_SPARKS = ["#ffe9b0", "#ffb040", "#ff6a2a", "#fff6d8"];
/** What flies off each kind when it is hit or dies. */
const KIN_GORE: Record<Kin, string[]> = { hive: ICHOR, folk: BLOOD, beast: EMBER_BLOOD, stone: STONE_CHIPS, flame: FLAME_SPARKS };
/** The light under a drawn token and the colour of its last burst, for what is not of the hive. */
const KIN_HUE: Record<Kin, string> = { hive: "140,255,80", folk: "20,10,4", beast: "255,130,40", stone: "190,160,110", flame: "255,120,30" };
const KIN_BURST: Record<Kin, string> = { hive: "#9be04a", folk: "#e8c98a", beast: "#ff9a3a", stone: "#c9b38a", flame: "#ff8a3a" };

export function playEvents(events: any[], units: ViewUnit[]) {
  let cursor = 0;
  const t0 = now();
  const byId = new Map(units.map((u) => [u.id, u]));
  const sideOf = (id: string) => (byId.get(id) ?? R.prevUnits.get(id))?.side;
  /** People, not Vir (the sand pirates): they walk in boots and their blades ring like steel. */
  const kin = (id: string) => kinOf((byId.get(id) ?? R.prevUnits.get(id))?.templ);
  const folk = (id: string) => kin(id) === "folk";
  let dir = 0, hasDir = false; // direction of the most recent attack, so hits spray away from the attacker
  let lastActor = ""; // the Vir whose move or attack was played last
  for (const e of events) {
    // The hive's turn reads one monster at a time: a beat before each next Vir starts to move or attack. (Only what
    // this player can see is in the list, so monsters acting in the dark add no dead time.)
    const actor: string | undefined = (e.t === "move" && !e.slide) || e.t === "cast" ? e.id : undefined;
    if (actor && sideOf(actor) === "enemy") {
      if (lastActor && lastActor !== actor) cursor += MONSTER_BEAT;
      lastActor = actor;
    }
    const at = t0 + cursor;
    // The view already holds the outcome; the board shows wounds, and heroes dropping, at the moment they are played.
    if (cursor > 0 && e.id && (e.t === "hit" || e.t === "heal")) R.hpLater.push({ id: e.id, at, delta: e.t === "hit" ? e.amount : -e.amount });
    if (cursor > 0 && e.id && e.t === "down") R.downAt.set(e.id, at);
    switch (e.t) {
      case "move": {
        const per = e.leap ? 300 : e.slide ? 55 : 95; // (leap: Knife Handle's jump, one high arc)
        R.anim.set(e.id, { path: e.path, start: at, per, ...(e.leap ? { hop: 0.75 } : {}) });
        const dur = Math.max(1, e.path.length - 1) * per;
        for (let i = 1; i < e.path.length; i++) R.fx.push({ kind: "dust", x: e.path[i].x, y: e.path[i].y, start: at + i * per, dur: 400 });
        // movement is heard only with recordings: boot steps for heroes, one wet scuttle for the Vir
        if (!e.slide && sideOf(e.id) === "enemy" && kin(e.id) === "hive") sfxAt("skitter", at + per);
        else if (!e.slide && sideOf(e.id) === "enemy" && ["beast", "stone", "flame"].includes(kin(e.id))) { /* it slides through sand, grinds or drifts: no boots, no scuttle */ }
        else if (!e.slide) for (let i = 1; i < e.path.length && i <= 8; i += 2) sfxAt("step", at + i * per);
        cursor += dur * 0.55;
        break;
      }
      case "tele": {
        R.anim.set(e.id, { path: [e.from, e.to], start: at + 120, per: 1 });
        R.blink.set(e.id, at);
        R.fx.push({ kind: "ring", x: e.from.x, y: e.from.y, start: at, dur: 450, color: "#8ee", r: 1.2 });
        R.fx.push({ kind: "ring", x: e.to.x, y: e.to.y, start: at + 120, dur: 450, color: "#8ee", r: 1.2 });
        sfx("tele", e.ability); // an ability that moves its caster can have its own recording (Phylactery's Call)
        cursor += 160;
        break;
      }
      case "cast": {
        const gun = ["rifle", "precision", "tripShot", "menaceShot", "revolvers", "archer", "musket", "captainPistol"].includes(e.ability);
        R.fx.push({ kind: "cast", from: e.from, to: e.to, books: e.books ?? 0, ranged: e.ranged, melee: e.melee, aoe: e.aoe, radius: e.radius, heal: e.heal, type: e.type, id: e.id, gun, start: at, dur: e.aoe ? 380 : gun ? 200 : 420 });
        if (e.ability === "silverBeam") R.fx.push({ kind: "pillar", x: e.to.x, y: e.to.y, start: at + 160, dur: 560, color: "#dfe6ff" }); // it comes down from above
        const ddx = e.to.x - e.from.x, ddy = e.to.y - e.from.y;
        const len = Math.hypot(ddx, ddy) || 1;
        dir = Math.atan2(ddy, ddx); hasDir = len > 0.1;
        if (e.id && hasDir) {
          // the attacker lunges into a melee blow, or kicks back from a shot
          const amt = e.melee ? 0.38 : gun ? -0.14 : -0.06;
          R.nudge.set(e.id, { dx: (ddx / len) * amt, dy: (ddy / len) * amt, start: at, dur: e.melee ? 230 : 170 });
        }
        if (gun && e.ability !== "archer") {
          const big = e.ability !== "revolvers";
          later(at, () => {
            spray(e.from.x + Math.cos(dir) * 0.45, e.from.y + Math.sin(dir) * 0.45, big ? 14 : 8, ["#fff6c0", "#ffd27a", "#ff9a3a"], { dir, spread: 0.7, speed: big ? 7 : 5, life: 180, size: 0.06, glow: true });
            spray(e.from.x + Math.cos(dir) * 0.3, e.from.y + Math.sin(dir) * 0.3, 5, ["#b8b0a0", "#8a8478"], { speed: 0.8, life: 700, size: 0.14, up: 0.6, drag: 1 });
          });
          shakeAt(at, big ? 4 : 2, 140);
        }
        sfxAt(e.heal ? "heal" : e.ability === "revolvers" || e.ability === "captainPistol" ? "revolver" : gun && e.ability !== "archer" ? "rifle" : e.ability === "archer" || e.ability === "harpoon" ? "arrow" : e.ability === "thrownKnife" ? "whiff" : e.aoe ? "whoosh" : e.books ? "pages" : e.ranged ? "cast"
          : sideOf(e.id) === "enemy" && kin(e.id) === "beast" ? "bite"
          : sideOf(e.id) === "enemy" && kin(e.id) === "stone" ? "thud"
          : sideOf(e.id) === "enemy" && kin(e.id) === "flame" ? "whoosh"
          : sideOf(e.id) === "enemy" && !folk(e.id) && !["blade2", "cleave3"].includes(e.ability) ? "claw" : "slash", at,
          e.ability === "fireBreath" ? ["fireBreath", "hellfire"] : ALSO_SOUNDS[e.ability] ? [e.ability, ...ALSO_SOUNDS[e.ability]] : e.ability); // only the Vir with blades ring like steel (the hydra's breath borrows the fiend's fire until it has its own)
        cursor += e.melee ? 170 : gun ? 110 : e.aoe ? 330 : 260;
        break;
      }
      case "hit": {
        const col = DAMAGE_COLORS[e.type] ?? "#fff";
        R.floaters.push({ x: e.pos.x + (Math.random() - 0.5) * 0.5, y: e.pos.y, text: String(e.amount) + (e.crit ? "!" : ""), color: e.crit ? "#ffe45a" : col, start: at, big: e.crit });
        R.flash.set(e.id, at);
        const enemy = sideOf(e.id) === "enemy";
        const d0 = dir, aimed = hasDir;
        const heavy = e.crit || e.amount >= 30;
        later(at, () => {
          // gore flies away from the blow; elemental damage adds its own sparks
          const k = enemy ? kin(e.id) : "folk";
          spray(e.pos.x, e.pos.y, heavy ? 22 : 11, KIN_GORE[k], { dir: aimed ? d0 : undefined, spread: 1.5, speed: heavy ? 6 : 4, life: 520, size: 0.075, grav: k === "flame" ? -1 : 6, up: 1.5, glow: k === "flame" });
          const pc = PARTICLE_COLORS[e.type];
          if (pc) spray(e.pos.x, e.pos.y, heavy ? 16 : 9, pc, { speed: 3.5, life: 460, size: 0.06, glow: true, up: e.type === "fire" ? 2.2 : 0.4, grav: e.type === "fire" ? -2 : 0 });
          else spray(e.pos.x, e.pos.y, 6, ["#fff", "#f4ecd6"], { dir: aimed ? d0 + Math.PI : undefined, spread: 2, speed: 5, life: 160, size: 0.045, glow: true });
          if (e.amount >= 12) stain(e.pos.x + (aimed ? Math.cos(d0) * 0.35 : 0), e.pos.y + (aimed ? Math.sin(d0) * 0.35 : 0), heavy ? 0.36 : 0.22, !enemy ? "#7a1612" : kin(e.id) === "hive" ? "#6f9a24" : kin(e.id) === "stone" ? "#4a4034" : kin(e.id) === "flame" ? "#1a1410" : "#7a1612");
        });
        if (aimed) R.nudge.set(e.id, { dx: Math.cos(d0) * (heavy ? 0.24 : 0.14), dy: Math.sin(d0) * (heavy ? 0.24 : 0.14), start: at, dur: 220 });
        R.fx.push({ kind: "impact", x: e.pos.x, y: e.pos.y, start: at, dur: heavy ? 260 : 180, color: col, r: heavy ? 0.75 : 0.5 });
        shakeAt(at, e.crit ? 9 : heavy ? 5 : 2.2, e.crit ? 300 : 150);
        if (e.crit) flashScreen(at, "255,240,200", 0.16, 200);
        sfxAt(e.crit ? "crit" : enemy && kin(e.id) === "hive" ? "squelch" : "thud", at); // (a blade in a grub is wet; a blow on a person or a beast is not)
        if (e.type) sfxAt("hit-" + e.type, at + 30); // fire, frost, acid... crackle over the blow (recordings only)
        cursor += e.crit ? 150 : 80; // a beat of hit-stop on big blows
        break;
      }
      case "miss":
        R.floaters.push({ x: e.pos.x, y: e.pos.y, text: "miss", color: "#a89f88", start: at });
        if (e.id && hasDir) R.nudge.set(e.id, { dx: -Math.sin(dir) * 0.2, dy: Math.cos(dir) * 0.2, start: at, dur: 240 }); // sidestep
        sfxAt("whiff", at);
        cursor += 60;
        break;
      case "heal":
        R.floaters.push({ x: e.pos.x, y: e.pos.y, text: "+" + e.amount, color: "#7fe06a", start: at, big: false });
        R.fx.push({ kind: "ring", x: e.pos.x, y: e.pos.y, start: at, dur: 500, color: "#7fe06a", r: 0.9 });
        later(at, () => spray(e.pos.x, e.pos.y + 0.2, 18, ["#bfffa8", "#7fe06a", "#ffffff"], { speed: 0.9, life: 900, size: 0.055, glow: true, up: 1.8, drag: 0.6 }));
        cursor += 60;
        break;
      case "text":
        R.floaters.push({ x: e.pos.x, y: e.pos.y - 0.35, text: e.msg, color: e.color ?? "#fff", start: at, big: true });
        cursor += 30;
        break;
      case "burst": {
        const r = e.radius ?? 1;
        R.fx.push({ kind: "burst", x: e.pos.x, y: e.pos.y, start: at, dur: 650, color: e.color ?? "#fff", r });
        const blast = ["#ff7a3a", "#9b6ad8"].includes((e.color ?? "").toLowerCase()); // only damaging blasts, not shouts or blessings
        if (r >= 2 && !blast) R.fx.push({ kind: "ring", x: e.pos.x, y: e.pos.y, start: at, dur: 600, color: e.color ?? "#fff", r });
        if ((r >= 2 || e.boom) && blast) { // a small blast can still be a real one (dynamite)
          // a real explosion: fireball core, shockwave, embers, scorch mark
          const fire = (e.color ?? "").toLowerCase() === "#ff7a3a";
          const pal = fire ? PARTICLE_COLORS.fire : ["#d8c0ff", "#9b6ad8", "#c8ff60", "#ffffff"];
          R.fx.push({ kind: "explode", x: e.pos.x, y: e.pos.y, start: at, dur: 520, r, fire });
          R.fx.push({ kind: "ring", x: e.pos.x, y: e.pos.y, start: at, dur: 420, color: fire ? "#ffd27a" : "#d8c0ff", r: r + 0.8 });
          later(at, () => {
            spray(e.pos.x, e.pos.y, 46, pal, { speed: 2.2 * r + 2, life: 800, size: 0.09, glow: true, up: 1.2, grav: fire ? -1.5 : 1 });
            spray(e.pos.x, e.pos.y, 14, ["#3a3028", "#5a4a3a"], { speed: r + 1, life: 1100, size: 0.2, up: 0.8, drag: 1.2 });
            stain(e.pos.x, e.pos.y, r * 0.42, fire ? "#140f0a" : "#1c1626");
          });
          shakeAt(at, 10, 420);
          flashScreen(at, fire ? "255,170,90" : "200,160,255", 0.22, 260);
          sfxAt("boom", at);
        }
        cursor += 40;
        break;
      }
      case "arc":
        R.fx.push({ kind: "arc", from: e.from, to: e.to, start: at, dur: 300 });
        break;
      case "zap": {
        // a spell that lights up a set of tiles: Borc's Sunbeam (op "sun")
        const sun = e.op === "sun", gun = e.op === "gun"; // (gun: the Felis Margarita's swivel gun)
        if (e.op === "wave" || e.op === "gaze") {
          // the efreet's Wave of Fire rolls out from him row by row; the Auditor's Rotting Gaze is a sick light that hangs
          const fire = e.op === "wave";
          const far = (p: Pos) => Math.abs(p.x - e.from.x) + Math.abs(p.y - e.from.y);
          const rows = new Map<number, Pos[]>();
          for (const p of e.tiles as Pos[]) { const d = Math.max(Math.abs(p.x - e.from.x), Math.abs(p.y - e.from.y)); rows.set(d, [...(rows.get(d) ?? []), p]); }
          for (const [d, tl] of rows) R.fx.push({ kind: "zap", tiles: tl, from: e.from, op: e.op, start: at + (fire ? d * 70 : 0), dur: fire ? 520 : 1100, color: e.color ?? (fire ? "#ff7a2a" : "#9be04a") });
          if (fire) {
            shakeAt(at, 8, 700);
            flashScreen(at + 80, "255,150,70", 0.2, 380);
            for (const p of e.tiles as Pos[]) later(at + far(p) * 60, () => { if (Math.random() < 0.7) spray(p.x, p.y, 4, PARTICLE_COLORS.fire, { speed: 2, life: 620, size: 0.07, glow: true, up: 1.4, grav: -1.2 }); });
          }
          cursor += fire ? 620 : 420;
          break;
        }
        const bolt = e.op === "breath" || e.op === "strike"; // (a blue dragon's lightning, and the lightning of his hoard)
        R.fx.push({ kind: "zap", tiles: e.tiles, from: e.from, op: e.op, start: at + 120, dur: sun ? 900 : bolt ? 560 : 460, color: e.color ?? "#ffffff" });
        if (bolt) {
          if (e.big) { shakeAt(at + 120, e.op === "strike" ? 6 : 8, 360); flashScreen(at + 120, "190,232,255", 0.22, 240); }
          later(at + 140, () => { for (const p of e.tiles) if (Math.random() < 0.5) spray(p.x, p.y, 3, ["#ffffff", "#bfe8ff", "#5aa8ff"], { speed: 2.4, life: 380, size: 0.05, glow: true, up: 0.4 }); });
          cursor += 360;
          break;
        }
        if (gun) {
          shakeAt(at + 120, 7, 300);
          flashScreen(at + 120, "255,220,160", 0.16, 220);
          later(at + 120, () => spray(e.from.x, e.from.y, 16, ["#fff6c0", "#ffd27a", "#b8b0a0"], { speed: 5, life: 420, size: 0.08, glow: true, up: 0.6 }));
        }
        if (sun) {
          shakeAt(at, 10, 900);
          flashScreen(at + 120, "255,225,150", 0.22, 320);
          later(at + 160, () => { for (const p of e.tiles) if (Math.random() < 0.45) spray(p.x, p.y, 3, PARTICLE_COLORS.fire, { speed: 1.4, life: 700, size: 0.06, glow: true, up: 1.6, grav: -1.5 }); });
        }
        sfxAt(sun ? "sunbeam" : gun ? "boom" : "whoosh", at, gun ? (e.big ? ["broadside", "swivelGun"] : "swivelGun") : undefined); // (big: a flagship's broadside)
        cursor += sun ? 620 : 300;
        break;
      }
      case "program": {
        // the Clockwork Warden runs an instruction: its name over the machine, then its tiles light up
        const col = PROGRAM_COL[e.slot % PROGRAM_COL.length];
        R.floaters.push({ x: e.from.x, y: e.from.y - 0.7, text: `${e.slot + 1}: ${String(e.name).toUpperCase()}`, color: col, start: at, big: true });
        R.fx.push({ kind: "zap", tiles: e.tiles, from: e.from, op: e.op, start: at + 200, dur: e.op === "beam" ? 620 : 460, color: col });
        if (e.op === "beam" || e.op === "slam" || e.op === "march") shakeAt(at, e.op === "slam" ? 9 : 6, 640);
        if (e.op === "beam") flashScreen(at + 200, "255,220,160", 0.14, 240);
        sfxAt("prog" + e.op, at + 180);
        cursor += 560;
        break;
      }
      case "shake":
        shakeAt(at, e.amount, 360);
        break;
      case "spawn":
        R.hiddenUntil.set(e.id, at + 200);
        R.fx.push({ kind: "burst", x: e.pos.x, y: e.pos.y, start: at, dur: e.reform ? 800 : 500, color: e.templ === "echo" ? "#8ee" : e.reform || e.templ === "phylactery" ? "#b58ae8" : kinOf(e.templ) === "beast" ? "#e8c98a" : KIN_BURST[kinOf(e.templ)], r: e.reform ? 2 : 0.9 });
        if (e.reform) { // the lich pours back together
          later(at, () => spray(e.pos.x, e.pos.y, 40, ["#c9a0ff", "#efe6a8", "#7a4ab0"], { speed: 3, life: 900, size: 0.07, glow: true, up: 1.6 }));
          sfxAt("spawn", at, "spawn-lich");
        } else if (kinOf(e.templ) === "folk") sfx("step", ["spawn-" + e.templ, "spawn-pirate"]); // people arrive on their feet, not out of wet ground
        else if (kinOf(e.templ) === "beast") sfx("erupt", ["spawn-" + e.templ, "spawn-beast"]); // it comes up out of the sand
        else if (kinOf(e.templ) === "stone") sfx("erupt", ["spawn-" + e.templ, "spawn-stone"]); // the rock opens
        else if (kinOf(e.templ) === "flame") sfx("whoosh", ["spawn-" + e.templ, "spawn-flame"]); // fire out of a crack
        else
        sfx("spawn");
        cursor += 80;
        break;
      case "death": {
        const u = R.prevUnits.get(e.id) ?? byId.get(e.id);
        if (u && !e.silent) R.ghosts.push({ u, at });
        else if (u) R.ghosts.push({ u, at });
        const machine = !!CONDUIT_LOOK[e.templ] || e.templ === "phylactery" || e.templ === "drone"; // a conduit of the Heart's device (or a jar, or a drone): brass and sparks, not ichor
        const dk = kinOf(e.templ);
        R.fx.push({ kind: "burst", x: e.pos.x, y: e.pos.y, start: at, dur: 600, color: machine ? "#ffcf7a" : KIN_BURST[dk], r: e.big ? 3 : 1 });
        if (!e.silent) {
          const echo = e.templ === "echo";
          later(at + 60, () => {
            if (echo) { spray(e.pos.x, e.pos.y, 26, ["#bff", "#8ee", "#fff"], { speed: 4, life: 600, size: 0.06, glow: true, up: 1 }); return; }
            if (e.collapse) { // the lich comes apart into grubs and dust, and something of him streams off to the phylactery
              spray(e.pos.x, e.pos.y, 44, ["#efe6a8", "#c9a0ff", "#5a3a7a", "#d8d0c0"], { speed: 4, life: 900, size: 0.07, grav: 5, up: 2 });
              stain(e.pos.x, e.pos.y, 0.5, "#241a30");
              return;
            }
            if (machine) {
              spray(e.pos.x, e.pos.y, 34, ["#fff3c8", "#ffcf7a", "#e0962a"], { speed: 6, life: 700, size: 0.07, glow: true, grav: 6, up: 2.2 });
              spray(e.pos.x, e.pos.y, 12, ["#6a4a1c", "#8a6a2a", "#3a2a12"], { speed: 4, life: 900, size: 0.13, grav: 8, up: 1.6 });
              stain(e.pos.x, e.pos.y, 0.45, "#1a1208");
              return;
            }
            if (dk !== "hive") { // not of the hive: it bleeds, and a beast of the fire sands goes out in embers
              spray(e.pos.x, e.pos.y, e.big ? 70 : 22, KIN_GORE[dk], { speed: e.big ? 8 : 4, life: 800, size: e.big ? 0.11 : dk === "stone" ? 0.11 : 0.08, grav: dk === "flame" ? -1 : 7, up: 2.2, glow: dk === "flame" });
              if (dk === "stone") { stain(e.pos.x, e.pos.y, 0.5, "#4a4034"); for (let i = 0; i < 4; i++) stain(e.pos.x + rnd(-0.6, 0.6), e.pos.y + rnd(-0.6, 0.6), rnd(0.1, 0.2), "#5a4e3e"); return; } // a heap of rubble
              if (dk === "flame") { stain(e.pos.x, e.pos.y, 0.45, "#1a1410"); return; } // a scorch mark
              if (dk === "beast") spray(e.pos.x, e.pos.y, e.big ? 60 : 12, ["#ffd27a", "#ff8a3a", "#ff5a2a"], { speed: e.big ? 5 : 2.5, life: 1100, size: 0.06, glow: true, up: 2.4, grav: -2 });
              stain(e.pos.x, e.pos.y, e.big ? 1.3 : 0.45, "#5a120c");
              return;
            }
            // the body bursts: chunks of ichor, a spreading pool, a puff of vapor
            spray(e.pos.x, e.pos.y, e.big ? 90 : 30, ICHOR, { speed: e.big ? 9 : 5, life: 800, size: e.big ? 0.12 : 0.09, grav: 7, up: 2.5 });
            spray(e.pos.x, e.pos.y, e.big ? 30 : 8, ["#9ad060", "#c8f090"], { speed: 1.2, life: 1500, size: 0.22, up: 0.7, drag: 0.8 });
            stain(e.pos.x, e.pos.y, e.big ? 1.5 : 0.5, "#5f8a1e");
            for (let i = 0; i < (e.big ? 8 : 3); i++) stain(e.pos.x + rnd(-1, 1) * (e.big ? 2 : 0.8), e.pos.y + rnd(-1, 1) * (e.big ? 2 : 0.8), rnd(0.12, 0.28), "#6f9a24");
          });
          if (e.big) {
            for (let i = 1; i <= 4; i++) {
              const bx = e.pos.x + rnd(-1.5, 1.5), by = e.pos.y + rnd(-1.5, 1.5);
              R.fx.push({ kind: "explode", x: bx, y: by, start: at + i * 160, dur: 480, r: 1.5, fire: dk === "beast" });
              later(at + i * 160, () => spray(bx, by, 26, dk === "beast" ? EMBER_BLOOD : ICHOR, { speed: 6, life: 700, size: 0.1, grav: 6, up: 2 }));
              sfxAt("boom", at + i * 160);
            }
            shakeAt(at, 16, 900);
            flashScreen(at, dk === "beast" ? "255,170,90" : "190,255,120", 0.3, 500);
          } else shakeAt(at, 4, 200);
        }
        if (machine) sfxAt("boom", at, ["death-" + e.templ, "death-conduit", "collapse"]); // metal and stone giving way, not a creature's cry
        else if (e.collapse) sfxAt("death", at, ["lichcollapse", "death-undead"]); // the lich coming apart is not his death
        else if (dk === "folk") sfxAt("thud", at, ["death-" + e.templ, "death-pirate"]); // (the shared death cry is an insect's)
        else if (dk === "beast") sfxAt(e.big ? "boom" : "thud", at, e.big ? ["death-" + e.templ, "death-pitfiend"] : ["death-" + e.templ, "death-beast"]); // (the fiend's roar stands in for the hydra's until it has its own)
        else if (dk === "stone") sfxAt("thud", at, ["death-" + e.templ, "death-stone", "collapse"]); // stone giving way (the cave-in recording, until it has its own)
        else if (dk === "flame") sfxAt("whoosh", at, ["death-" + e.templ, "death-flame"]); // a fire going out
        else sfxAt(e.big ? "bossdeath" : e.templ === "echo" ? "tele" : "death", at,
          e.templ === "echo" ? undefined : ["death-" + e.templ, "death-" + (DEATH_FAMILY[e.templ] ?? e.templ)]);
        cursor += e.big ? 500 : 140;
        break;
      }
      case "down":
        R.floaters.push({ x: e.pos.x, y: e.pos.y - 0.4, text: "DOWN!", color: "#ff6a5a", start: at, big: true });
        later(at, () => { spray(e.pos.x, e.pos.y, 24, BLOOD, { speed: 4, life: 700, size: 0.08, grav: 6, up: 2 }); stain(e.pos.x, e.pos.y, 0.5, "#7a1612"); });
        shakeAt(at, 8, 350);
        flashScreen(at, "255,60,40", 0.2, 350);
        sfxAt("down", at);
        break;
      case "revive":
        R.fx.push({ kind: "ring", x: e.pos.x, y: e.pos.y, start: at, dur: 800, color: e.big ? "#ffd25a" : "#fff3a8", r: e.big ? 3 : 1.4 });
        R.floaters.push({ x: e.pos.x, y: e.pos.y - 0.4, text: e.big ? "RESURRECTED!" : "Up!", color: "#ffe9a0", start: at, big: true });
        sfx("heal");
        break;
      case "loot":
        // (quiet: the coin a dead monster was carrying. A small number over the body, no fanfare for every kill.)
        R.floaters.push({ x: e.pos.x, y: e.pos.y - 0.3, text: e.kind === "gold" ? "+" + Number(e.amount).toLocaleString("en-US") + "g" : e.kind === "gem" ? "+gem" : "+reagent", color: "#ffd25a", start: at + (e.quiet ? 350 : 0), big: !e.quiet });
        if (!e.quiet) {
          R.fx.push({ kind: "ring", x: e.pos.x, y: e.pos.y, start: at, dur: 500, color: "#ffd25a", r: 1 });
          sfx("loot");
        }
        break;
      case "banner":
        R.banner = { text: e.text, start: at };
        sfxAt("banner", at, BANNER_SOUND[e.text]); // at its own moment, so two banners in one update both sound
        if (e.text === "COMBAT BEGINS") {
          // a boss this player can see answers the war horn with its own roar (recordings only)
          const boss = units.find((u) => u.side === "enemy" && u.hp > 0 && u.tags.includes("boss"));
          if (boss) sfxAt("roar", at + 1100, "spawn-" + boss.templ);
        }
        cursor += 300;
        break;
      case "cleared":
        // the party's tokens dance for a moment: they hop and shake where they stand (the DM's ask of 2026-12-22)
        R.dance = { start: at + 250, dur: 2600 };
        for (const h of units) if (h.side === "hero" && !h.down && h.templ !== "echo") later(at + 250 + Math.random() * 500, () => spray(h.pos.x, h.pos.y, 10, ["#ffe9a0", "#ffd25a", "#fff6d8", HERO_COLOR[h.templ] ?? "#8ee"], { speed: 3, life: 900, size: 0.06, glow: true, up: 2.2 }));
        R.banner = { text: "ROOM CLEARED", start: at };
        sfxAt("banner", at, "banner-cleared");
        break;
      case "sfx": // a sound the engine asks for by name (an ability flourish, a trap); silent without a recording
        sfxAt(e.name, at, e.special); // `special`: a more exact recording tried first (Recycle over the tonic, Tree of Life over the shape change)
        break;
      case "pack": // the spirit pack arrives somewhere: a ring where it lands, and a swish when it was sent from elsewhere
        R.fx.push({ kind: "ring", x: e.to.x, y: e.to.y, start: at, dur: 650, color: "#7fe8d0", r: 1.6 });
        if (e.from) sfxAt("whiff", at);
        break;
      case "ping": // "look here" from a player or the DM: rings, a bright tile and their name, for a few seconds
        R.fx.push({ kind: "ping", x: e.pos.x, y: e.pos.y, start: at, dur: 3400, color: HERO_COLOR[e.hero] ?? "#ffe9a0", label: String(e.by ?? "") });
        sfxAt("ping", at);
        break;
      case "surge": { // the Heart's device pulses: stolen time washes over the room from every conduit still standing
        flashScreen(at, "255,205,110", 0.3, 520);
        shakeAt(at, 7, 520);
        for (const p of (e.from ?? []) as Pos[]) {
          R.fx.push({ kind: "ring", x: p.x, y: p.y, start: at, dur: 1000, color: "#ffcf7a", r: 5 });
          R.fx.push({ kind: "ring", x: p.x, y: p.y, start: at + 180, dur: 1000, color: "#fff3c8", r: 3 });
        }
        // the sound is the TIME SURGE banner's own ("banner-surge"), which follows at once
        cursor += 120;
        break;
      }
    }
  }
}

export function displayPos(u: ViewUnit, t: number): { x: number; y: number; done: boolean } {
  const a = R.anim.get(u.id);
  if (!a) return { x: u.pos.x, y: u.pos.y, done: true };
  const n = a.path.length - 1;
  const elapsed = t - a.start;
  if (elapsed < 0) return { x: a.path[0].x, y: a.path[0].y, done: false };
  const f = elapsed / a.per;
  if (f >= n) { R.anim.delete(u.id); return { x: u.pos.x, y: u.pos.y, done: true }; }
  const i = Math.floor(f);
  const k = f - i;
  const p0 = a.path[i], p1 = a.path[i + 1];
  return { x: lerp(p0.x, p1.x, k), y: lerp(p0.y, p1.y, k) - Math.sin(k * Math.PI) * (a.hop ?? 0.12), done: false };
}

// ------------------------------------------------------------------ tiles
const SAND = ["#5a4930", "#5f4e35", "#54442c", "#665339", "#584831"];

// ---- painted props: art/terrain.jpg is a 3 x 3 sheet of objects on black, cut out once per cell
const PROP_CELLS = ["rubble1", "rubble2", "rubble3", "mouth", "barbs", "spores", "collapse", "bones", "lantern"];
const PROPS = new Map<string, HTMLCanvasElement | null>();
/** One object from the terrain sheet with the black background removed, or null when there is no sheet. */
function prop(name: string, biome: string): HTMLCanvasElement | null {
  const sheet = ART.get(`terrain_${biome}`) ?? ART.get("terrain");
  if (!sheet) return null;
  const key = sheet.src + "|" + name;
  if (PROPS.has(key)) return PROPS.get(key)!;
  let out: HTMLCanvasElement | null = null;
  const i = PROP_CELLS.indexOf(name);
  if (i >= 0) {
    try {
      const S = 256, cw = sheet.naturalWidth / 3, ch = sheet.naturalHeight / 3;
      const cv = document.createElement("canvas");
      cv.width = cv.height = S;
      const g = cv.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(sheet, (i % 3) * cw, ((i / 3) | 0) * ch, cw, ch, 0, 0, S, S);
      const img = g.getImageData(0, 0, S, S), d = img.data;
      for (let p = 0; p < d.length; p += 4) {
        const px = (p / 4) % S, py = (p / 4 / S) | 0;
        const m = Math.max(d[p], d[p + 1], d[p + 2]);
        // black becomes clear; the cell's outer edge fades so a neighbouring cell can never show
        const edge = Math.min(px, py, S - 1 - px, S - 1 - py) / S;
        d[p + 3] = Math.round(255 * clamp01((m - 16) / 30) * clamp01(edge / 0.035));
      }
      g.putImageData(img, 0, 0);
      out = cv;
    } catch { out = null; }
  }
  PROPS.set(key, out);
  return out;
}
/** Draws a cut-out object centered on (cx, cy) with a soft contact shadow under it. */
function drawProp(ctx: CanvasRenderingContext2D, im: HTMLCanvasElement, cx: number, cy: number, size: number, rot = 0, flip = false, shadow = 0.55) {
  if (shadow > 0) {
    const g = ctx.createRadialGradient(cx, cy + size * 0.04, size * 0.12, cx, cy + size * 0.04, size * 0.52);
    g.addColorStop(0, `rgba(0,0,0,${shadow})`); g.addColorStop(0.7, `rgba(0,0,0,${shadow * 0.75})`); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(cx - size * 0.55, cy - size * 0.55, size * 1.1, size * 1.1);
  }
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); if (flip) ctx.scale(-1, 1);
  ctx.drawImage(im, -size / 2, -size / 2, size, size);
  ctx.restore();
}
/** Picture name for a liquid tile, if the art folder has one for this room's look. */
function liquidArt(code: string, biome: string): HTMLImageElement | undefined {
  const slot = code === "a" ? "acid" : code === "q" ? "quicksand" : "";
  return slot ? ART.get(`${slot}_${biome}`) ?? ART.get(slot) : undefined;
}

/** `overlay`: the textured cave is already painted underneath; draw only this tile's special feature.
 *  `noPool`: the pool itself is already painted (liquid picture); draw only the moving ripples and glow. */
function drawTile(ctx: CanvasRenderingContext2D, code: string, x: number, y: number, ts: number, t: number, nb: (dx: number, dy: number) => string, overlay = false, noPool = false) {
  const px = x * ts, py = y * ts;
  const h = hash(x, y);
  const floorLike = (c: string) => c !== "w" && c !== "c" && c !== "?";
  if (code === "?") { ctx.fillStyle = "#000"; ctx.fillRect(px, py, ts, ts); return; }
  if (overlay && code === "c") {
    // climbable rock: rungs of old bone hammered into the wall
    ctx.strokeStyle = "#1a100c"; ctx.lineWidth = Math.max(2, ts * 0.11); ctx.lineCap = "round";
    for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(px + ts * 0.18, py + (ts * i) / 4 + 1); ctx.lineTo(px + ts * 0.82, py + (ts * i) / 4 + (h - 0.5) * ts * 0.1 + 1); ctx.stroke(); }
    ctx.strokeStyle = "#c9b98e"; ctx.lineWidth = Math.max(1.5, ts * 0.06);
    for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(px + ts * 0.18, py + (ts * i) / 4); ctx.lineTo(px + ts * 0.82, py + (ts * i) / 4 + (h - 0.5) * ts * 0.1); ctx.stroke(); }
    return;
  }
  if (overlay && !noPool && (code === "q" || code === "a" || code === "p")) {
    // soft-edged pools so neighbouring tiles merge into one shape
    const cx = px + ts / 2, cy = py + ts / 2, rr = ts * 0.86;
    const g = ctx.createRadialGradient(cx, cy, ts * 0.1, cx, cy, rr);
    if (code === "p") { g.addColorStop(0, "#000"); g.addColorStop(0.72, "rgba(0,0,0,0.96)"); g.addColorStop(1, "rgba(20,8,6,0)"); }
    else if (code === "q") { g.addColorStop(0, "#1c160d"); g.addColorStop(0.7, "rgba(46,36,22,0.92)"); g.addColorStop(1, "rgba(60,46,28,0)"); }
    else { g.addColorStop(0, "#3f7a1c"); g.addColorStop(0.7, "rgba(38,74,24,0.92)"); g.addColorStop(1, "rgba(30,60,20,0)"); }
    ctx.fillStyle = g; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    if (code === "p") return;
  }
  if (code === "w" || code === "c") {
    ctx.fillStyle = "#171010";
    ctx.fillRect(px, py, ts, ts);
    // fleshy mottling
    ctx.fillStyle = h < 0.5 ? "#1a1010" : "#160e0d";
    ctx.fillRect(px + ts * 0.1, py + ts * 0.15, ts * 0.5, ts * 0.45);
    // veins
    ctx.strokeStyle = `rgba(150, 50, 70, ${0.18 + 0.12 * Math.sin(t / 700 + h * 9)})`;
    ctx.lineWidth = Math.max(1, ts * 0.04);
    ctx.beginPath();
    ctx.moveTo(px + h * ts, py);
    ctx.quadraticCurveTo(px + ts * 0.5, py + ts * (0.3 + h * 0.4), px + (1 - h) * ts, py + ts);
    ctx.stroke();
    // edge lighting toward the floor
    ctx.fillStyle = "#5a3a30";
    const e = ts * 0.16;
    if (floorLike(nb(0, 1))) ctx.fillRect(px, py + ts - e, ts, e);
    if (floorLike(nb(0, -1))) ctx.fillRect(px, py, ts, e * 0.7);
    if (floorLike(nb(1, 0))) ctx.fillRect(px + ts - e, py, e, ts);
    if (floorLike(nb(-1, 0))) ctx.fillRect(px, py, e, ts);
    if (code === "c") {
      ctx.strokeStyle = "#9c8a62";
      ctx.lineWidth = Math.max(1, ts * 0.05);
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(px + ts * 0.15, py + (ts * i) / 4);
        ctx.lineTo(px + ts * 0.85, py + (ts * i) / 4 + (h - 0.5) * ts * 0.1);
        ctx.stroke();
      }
    }
    return;
  }
  if (!overlay) {
    // floor base
    ctx.fillStyle = SAND[Math.floor(h * SAND.length)];
    ctx.fillRect(px, py, ts, ts);
    // sand speckle
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    for (let i = 0; i < 3; i++) ctx.fillRect(px + hash(x, y, i + 1) * ts * 0.9, py + hash(x, y, i + 7) * ts * 0.9, ts * 0.06, ts * 0.06);
    ctx.fillStyle = "rgba(255,230,180,0.06)";
    for (let i = 0; i < 2; i++) ctx.fillRect(px + hash(x, y, i + 11) * ts * 0.9, py + hash(x, y, i + 17) * ts * 0.9, ts * 0.07, ts * 0.05);
    if (h > 0.93) { // bone chip
      ctx.fillStyle = "#b9ad90";
      ctx.fillRect(px + ts * 0.3, py + ts * 0.6, ts * 0.28, ts * 0.07);
    }
  }
  if (code === "r") {
    // rubble: a heap of shaded boulders
    for (let i = 0; i < 4; i++) {
      const rx = px + ts * (0.2 + hash(x, y, 20 + i) * 0.6), ry = py + ts * (0.25 + hash(x, y, 30 + i) * 0.55), rr = ts * (0.13 + 0.09 * hash(x, y, 40 + i));
      ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.beginPath(); ctx.ellipse(rx + rr * 0.25, ry + rr * 0.45, rr * 1.15, rr * 0.7, 0, 0, TAU); ctx.fill();
      const g = ctx.createRadialGradient(rx - rr * 0.35, ry - rr * 0.4, rr * 0.1, rx, ry, rr * 1.1);
      g.addColorStop(0, "#9a8e80"); g.addColorStop(0.6, "#5e554c"); g.addColorStop(1, "#2c2622");
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(rx, ry, rr * 1.1, rr * 0.85, hash(x, y, 50 + i) * 3, 0, TAU); ctx.fill();
      ctx.strokeStyle = "rgba(10,6,4,0.7)"; ctx.lineWidth = 1; ctx.stroke();
    }
  } else if (code === "q") {
    if (!overlay) { ctx.fillStyle = "#2a2217"; ctx.fillRect(px, py, ts, ts); }
    ctx.strokeStyle = noPool ? "rgba(225,190,130,0.16)" : "rgba(210,170,110,0.35)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const rr = ((t / 1200 + i / 3 + h) % 1) * ts * 0.5;
      ctx.beginPath();
      ctx.ellipse(px + ts / 2, py + ts / 2, rr, rr * 0.55, 0, 0, TAU);
      ctx.stroke();
    }
  } else if (code === "a") {
    if (!overlay) { ctx.fillStyle = "#23401a"; ctx.fillRect(px, py, ts, ts); }
    const g = ctx.createRadialGradient(px + ts / 2, py + ts / 2, 1, px + ts / 2, py + ts / 2, ts * 0.7);
    g.addColorStop(0, `rgba(160,230,70,${(noPool ? 0.14 : 0.35) + 0.15 * Math.sin(t / 400 + h * 6)})`);
    g.addColorStop(1, "rgba(60,120,30,0)");
    ctx.fillStyle = g;
    ctx.fillRect(px, py, ts, ts);
    ctx.fillStyle = "rgba(210,255,120,0.5)";
    const by = ((t / 900 + h) % 1);
    ctx.beginPath();
    ctx.arc(px + ts * (0.25 + h * 0.5), py + ts * (1 - by), ts * 0.05, 0, TAU);
    ctx.fill();
  } else if (code === "p") {
    const g = ctx.createRadialGradient(px + ts / 2, py + ts / 2, 1, px + ts / 2, py + ts / 2, ts * 0.75);
    g.addColorStop(0, "#000");
    g.addColorStop(1, "#14090a");
    ctx.fillStyle = g;
    ctx.fillRect(px, py, ts, ts);
    ctx.strokeStyle = "rgba(180,90,60,0.25)";
    ctx.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1);
  } else if (code === "m") {
    const pulse = 0.85 + 0.15 * Math.sin(t / 500 + h * 10);
    ctx.fillStyle = "#0a0605";
    ctx.beginPath();
    ctx.ellipse(px + ts / 2, py + ts / 2, ts * 0.42 * pulse, ts * 0.34 * pulse, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#cfc6a8";
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      const cx = px + ts / 2 + Math.cos(a) * ts * 0.42 * pulse, cy = py + ts / 2 + Math.sin(a) * ts * 0.34 * pulse;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - Math.cos(a) * ts * 0.14 + Math.sin(a) * ts * 0.04, cy - Math.sin(a) * ts * 0.12);
      ctx.lineTo(cx - Math.cos(a) * ts * 0.14 - Math.sin(a) * ts * 0.04, cy - Math.sin(a) * ts * 0.12);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = `rgba(150,230,80,${0.12 + 0.1 * Math.sin(t / 300)})`;
    ctx.beginPath();
    ctx.arc(px + ts / 2, py + ts / 2, ts * 0.3, 0, TAU);
    ctx.fill();
  }
}

// ------------------------------------------------------------------ unit tokens
function circ(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string, lw = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

function maggot(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, t: number, o: { segs: number; col: string; dark: string; scale?: number; face: number; ph: number; maw?: boolean; sz?: number }) {
  const sc = (o.scale ?? 1) * s;
  for (let i = o.segs - 1; i >= 0; i--) {
    const k = i / o.segs;
    const wob = Math.sin(t / 260 + i * 0.9 + o.ph * 7) * 0.05 * sc;
    const x = cx - o.face * i * 0.2 * sc;
    const y = cy + wob + 0.06 * sc;
    const r = (o.sz ?? 0.22) * sc * (1 - k * 0.28);
    const sg = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
    sg.addColorStop(0, "#fffbe0"); sg.addColorStop(0.35, i % 2 ? o.col : o.dark); sg.addColorStop(1, "#3a3418");
    circ(ctx, x, y, r, sg as unknown as string, "#0a0605", 1);
    // glistening ridge + infected green spot
    ctx.strokeStyle = "rgba(60,40,10,0.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r * 0.7, 0.3, Math.PI - 0.3); ctx.stroke();
    if (i % 3 === 1) circ(ctx, x + r * 0.2, y + r * 0.15, r * 0.22, "rgba(120,200,60,0.45)");
  }
  // head at front
  const hx = cx + o.face * 0.12 * sc, hy = cy + 0.06 * sc;
  const hr = (o.sz ?? 0.22) * sc * 1.05;
  const hg = ctx.createRadialGradient(hx - hr * 0.3, hy - hr * 0.4, hr * 0.1, hx, hy, hr);
  hg.addColorStop(0, "#fffbe8"); hg.addColorStop(0.4, o.col); hg.addColorStop(1, "#4a4220");
  circ(ctx, hx, hy, hr, hg as unknown as string, "#0a0605", 1);
  circ(ctx, hx + o.face * hr * 0.1, hy - hr * 0.55, hr * 0.14, "#b8ff60"); // glowing sensory pit
  if (o.maw) {
    const open = 0.5 + 0.5 * Math.sin(t / 220 + o.ph * 5);
    circ(ctx, hx + o.face * hr * 0.2, hy, hr * (0.45 + 0.2 * open), "#2a0a10");
    ctx.fillStyle = "#efe6cf";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      ctx.fillRect(hx + o.face * hr * 0.2 + Math.cos(a) * hr * 0.5 - 1, hy + Math.sin(a) * hr * 0.5 - 1, 2, 2);
    }
  }
}

// ------------------------------------------------------------------ room looks
/** Every room belongs to one of five looks, picked from its name, so rooms feel like different places. */
export type Biome = "sand" | "flesh" | "bone" | "chapel" | "heart" | "deck";
const BIOME_BY_NAME: Record<string, Biome> = {
  "Weeping Warrens": "sand", "Larval Pits": "sand", "Wormwalk": "sand", "The Sagging Hall": "sand",
  "The Gaping Larder": "flesh", "Brood Nursery": "flesh", "Maw Gallery": "flesh", "The Dripping Throat": "flesh", "The Soap-Slick Gallery": "flesh",
  "Bone-Salt Vault": "bone", "The Gnawed Crypt": "bone", "Hollow Reliquary": "bone",
  "Chitin Cathedral": "chapel", "Spawning Chancel": "chapel", "The Buried Undercroft": "chapel", "Sanspire's Undercroft": "chapel" /* its name before 2026-11-29, for a room saved under it */,
};
export function biomeOf(roomName: string): Biome {
  if (BOSS_ROOM_NAMES.includes(roomName)) return "heart";
  if (SITE_ROOM_NAMES.includes(roomName)) return "deck"; // a ship's deck on the Dune Sea
  return BIOME_BY_NAME[roomName] ?? "sand";
}
export const BIOME_INFO: Record<Biome, { label: string; rim: string; rimDark: string }> = {
  sand: { label: "The Sand Warrens", rim: "#7a5246", rimDark: "#2a1614" },
  flesh: { label: "The Living Hive", rim: "#9a4040", rimDark: "#2a0c0c" },
  bone: { label: "The Bone Vaults", rim: "#b8ac90", rimDark: "#2a2620" },
  chapel: { label: "The Buried Cathedral", rim: "#8a8a94", rimDark: "#1c1c22" },
  heart: { label: "The Primordium Heart", rim: "#c9a24a", rimDark: "#2a1c08" },
  deck: { label: "The Dune Sea", rim: "#b08a4a", rimDark: "#2a1a0c" },
};

// ------------------------------------------------------------------ custom art (pictures in the art/ folder)
const ART = new Map<string, HTMLImageElement>();
export function loadArt(onLoaded?: () => void) {
  fetch("/art-list").then((r) => r.json()).then((files: string[]) => {
    // A few pictures at a time, and a failed one is asked for again a little later. Asking for every picture at once
    // is fine at home, but a free Cloudflare tunnel refuses most of them (429) and the far player gets a bare game.
    // the big full-screen backdrops go last, so tokens, portraits, icons and hexes are on screen first on a slow line
    const late = (f: string) => (/^(splash_|lobby|victory|defeat|retreat|heartwon)/i.test(f) ? 1 : 0);
    const queue = [...files].sort((a, b) => late(a) - late(b)).map((f) => ({ f, tries: 0 }));
    const next = () => {
      const job = queue.shift();
      if (!job) return;
      const key = job.f.replace(/\.[^.]+$/, "").toLowerCase();
      const im = new Image();
      im.onload = () => { ART.set(key, im); onLoaded?.(); next(); };
      im.onerror = () => {
        if (++job.tries < 5) setTimeout(() => { queue.push(job); next(); }, 500 * job.tries);
        else next();
      };
      im.src = "/art/" + encodeURIComponent(job.f) + (job.tries ? "?r=" + job.tries : "");
    };
    for (let i = 0; i < 6; i++) next();
  }).catch(() => {});
}
/** Address of the picture for a unit, if the art folder has one (used for the hover tooltip). */
export function artUrl(templ: string): string | null {
  const im = ART.get(artKey(templ));
  return im ? im.src : null;
}
/**
 * The window frame picture with its black inside made see-through, as a data address (null when the art folder has no frame).
 * Only the black that is connected to the middle of the picture is removed, so the dark iron of the frame itself stays solid.
 */
let FRAME: { src: string; url: string } | null = null;
export function frameUrl(): string | null {
  const im = ART.get("frame");
  if (!im) return null;
  if (FRAME?.src === im.src) return FRAME.url;
  let url = im.src;
  try {
    const W = Math.min(900, im.naturalWidth), H = Math.max(1, Math.round((W * im.naturalHeight) / im.naturalWidth));
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const cx = c.getContext("2d", { willReadFrequently: true })!;
    cx.drawImage(im, 0, 0, W, H);
    const img = cx.getImageData(0, 0, W, H), d = img.data;
    const dark = (p: number) => Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) < 20;
    const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
    let n = 0;
    const start = ((H / 2) | 0) * W + ((W / 2) | 0);
    if (dark(start)) { stack[n++] = start; seen[start] = 1; }
    while (n) {
      const p = stack[--n], x = p % W;
      d[p * 4 + 3] = 0;
      if (x > 0 && !seen[p - 1] && dark(p - 1)) { seen[p - 1] = 1; stack[n++] = p - 1; }
      if (x < W - 1 && !seen[p + 1] && dark(p + 1)) { seen[p + 1] = 1; stack[n++] = p + 1; }
      if (p >= W && !seen[p - W] && dark(p - W)) { seen[p - W] = 1; stack[n++] = p - W; }
      if (p < W * (H - 1) && !seen[p + W] && dark(p + W)) { seen[p + W] = 1; stack[n++] = p + W; }
    }
    cx.putImageData(img, 0, 0);
    url = c.toDataURL("image/png");
  } catch {}
  FRAME = { src: im.src, url };
  return url;
}
/**
 * Where the cell borders of a 3 x 3 sheet really are, as fractions of its width and height.
 * Generated sheets are rarely cut into exact thirds, so the dark border lines are looked for near each third.
 */
const GRIDS = new Map<string, { xs: number[]; ys: number[] }>();
export function sheetGrid(key: string): { xs: number[]; ys: number[] } | null {
  const im = ART.get(key);
  if (!im) return null;
  const hit = GRIDS.get(im.src);
  if (hit) return hit;
  const g = { xs: [0, 1 / 3, 2 / 3, 1], ys: [0, 1 / 3, 2 / 3, 1] };
  try {
    const N = 600;
    const c = document.createElement("canvas"); c.width = N; c.height = N;
    const cx = c.getContext("2d", { willReadFrequently: true })!;
    cx.drawImage(im, 0, 0, N, N);
    const d = cx.getImageData(0, 0, N, N).data;
    const rows = new Float32Array(N), cols = new Float32Array(N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4, v = Math.max(d[i], d[i + 1], d[i + 2]);
      rows[y] += v / N; cols[x] += v / N;
    }
    const line = (a: Float32Array, k: number): number => {
      const mid = (k / 3) * N, span = N * 0.09;
      let best = -1, bv = Infinity;
      for (let p = Math.round(mid - span); p <= Math.round(mid + span); p++) {
        const v = a[p] + Math.abs(p - mid) * 0.01; // ties go to the line nearest the exact third
        if (v < bv) { bv = v; best = p; }
      }
      // only trust a line that is really a dark border: near black, and darker than the rows beside it
      const beside = (a[Math.max(0, best - 6)] + a[Math.min(N - 1, best + 6)]) / 2;
      return best >= 0 && a[best] < 16 && a[best] < beside * 0.75 ? (best + 0.5) / N : k / 3;
    };
    g.xs = [0, line(cols, 1), line(cols, 2), 1];
    g.ys = [0, line(rows, 1), line(rows, 2), 1];
  } catch {}
  GRIDS.set(im.src, g);
  return g;
}
/** Draws a picture as a round token with a colored rim. Returns false when there is no picture for this unit. */
/** The three conduits of the Heart's device share one picture; each has its own colour and sign so they can be told apart. */
export const CONDUIT_LOOK: Record<string, { color: string; glyph: string }> = {
  conduitHaste: { color: "#ffd25a", glyph: "»" }, conduitBrood: { color: "#9be04a", glyph: "✣" }, conduitMend: { color: "#7fd0ff", glyph: "✚" },
};
/** Shapes the game can draw by hand when the art folder has no picture for them (see drawToken). */
const DRAWN_LOOKS = new Set(["muddle_monkey", "muddle_mounted", "borc_tree"]);
/** Which picture in the art folder stands for a unit. */
// (pictures are stored by lower-case file name: gunCrew.jpg is "guncrew")
const artKey = (templ: string) => (templ === "echo" ? "knife" : CONDUIT_LOOK[templ] ? "conduit" : templ.toLowerCase());
/**
 * A unit in another shape has its own picture: `<hero>_<form>` (muddle_monkey), or `<hero>_mounted` while something
 * carries it (muddle_mounted). Without that file the hero's ordinary picture is used.
 */
export const lookOf = (u: { templ: string; form?: string; mounted?: boolean }) => (u.mounted ? u.templ + "_mounted" : u.form ? u.templ + "_" + u.form : u.templ);
function drawArtToken(ctx: CanvasRenderingContext2D, templ: string, s: number, t: number, look?: string, ally = false): boolean {
  const echo = templ === "echo";
  const im = (look && ART.get(look)) || ART.get(artKey(templ));
  if (!im) return false;
  const tpl = TEMPLATES[templ];
  const boss = !!tpl?.tags?.includes("boss");
  const conduit = CONDUIT_LOOK[templ];
  const r = s * (boss ? 0.78 : conduit ? 0.44 : 0.4);
  const hero = tpl?.side === "hero" || ally; // (ally: Entheranax fighting for the party, in his own colour)
  const rim = echo ? "#8eeeee" : hero ? HERO_COLOR[templ] ?? tpl?.color ?? "#e8dcc0" : conduit ? conduit.color : boss ? "#ff5a3a" : "#d0483a";
  if (conduit) {
    // a slow pulse of its own colour: these are the things to break
    const pulse = 0.5 + 0.5 * Math.sin(t / 420);
    ctx.strokeStyle = hexA(conduit.color, "88"); ctx.lineWidth = Math.max(1.5, s * 0.04);
    ctx.beginPath(); ctx.arc(0, 0, r * (1.18 + 0.16 * pulse), 0, TAU); ctx.stroke();
  }
  // soft glow behind
  const gl = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.5);
  gl.addColorStop(0, hexA(rim.length === 7 ? rim : "#8fd14f", "55")); gl.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, TAU); ctx.fill();
  ctx.save();
  if (echo) ctx.globalAlpha = 0.5 + 0.12 * Math.sin(t / 250);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip();
  // Heroes on the board zoom in on the face (upper middle of a portrait); creatures show their whole body.
  const full = Math.min(im.naturalWidth, im.naturalHeight);
  const small = s < 110;
  const zoom = hero || echo ? (small ? 0.6 : 0.86) : boss ? 0.9 : small ? 0.76 : 0.94;
  const sq = full * zoom;
  const sx = (im.naturalWidth - sq) / 2;
  // small creature tokens lean toward the upper part of the picture, where the head and jaws usually are
  const sy = hero || echo ? (im.naturalHeight - full) * 0.1 + full * 0.04 : (im.naturalHeight - sq) * (small && !boss ? 0.28 : 0.5);
  ctx.drawImage(im, sx, sy, sq, sq, -r, -r, r * 2, r * 2);
  if (echo) { ctx.fillStyle = "rgba(110,230,230,0.4)"; ctx.fillRect(-r, -r, r * 2, r * 2); }
  ctx.restore();
  // inner shadow so the picture sits inside the frame
  const ish = ctx.createRadialGradient(0, 0, r * 0.7, 0, 0, r);
  ish.addColorStop(0, "rgba(0,0,0,0)"); ish.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = ish; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  // beveled metal frame: dark edge, bright metal band, thin team-colored inlay
  const fw = Math.max(2.5, s * 0.085);
  ctx.strokeStyle = "#060403"; ctx.lineWidth = fw + 2;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  const metal = ctx.createLinearGradient(-r, -r, r, r);
  if (hero) { metal.addColorStop(0, "#fff0b8"); metal.addColorStop(0.45, "#b8862a"); metal.addColorStop(0.55, "#7a5414"); metal.addColorStop(1, "#e8c060"); }
  else { metal.addColorStop(0, "#c8ccd0"); metal.addColorStop(0.45, "#5a6068"); metal.addColorStop(0.55, "#2a2e34"); metal.addColorStop(1, "#9aa0a8"); }
  ctx.strokeStyle = metal; ctx.lineWidth = fw;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  ctx.strokeStyle = rim; ctx.lineWidth = Math.max(1, fw * 0.28);
  ctx.beginPath(); ctx.arc(0, 0, r - fw * 0.05, 0, TAU); ctx.stroke();
  if (conduit) {
    // its sign on a small disc at the lower right
    const br = Math.max(6, r * 0.36), bx = r * 0.72, by = r * 0.72;
    ctx.fillStyle = "#0c0806"; ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.fill();
    ctx.strokeStyle = conduit.color; ctx.lineWidth = Math.max(1, br * 0.18); ctx.stroke();
    ctx.fillStyle = conduit.color; ctx.font = `700 ${Math.round(br * 1.3)}px Georgia, serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(conduit.glyph, bx, by + br * 0.06);
  }
  return true;
}

// ---- standing figures
// A unit with a cut-out picture (art/fig_<unit>.png: the whole body, see-through around it, facing right, feet at the
// bottom) stands on its base like a painted miniature instead of showing the round token, and the code moves it: it
// breathes, rocks from foot to foot as it walks, leans into its blows and reels back from hits, winks out and back
// when it teleports, and topples over when it falls. Another shape needs its own file (fig_muddle_monkey); a unit
// without one keeps its round token. Nothing is drawn frame by frame: one picture per unit, so the download stays small.
const FIG_CACHE = new Map<string, HTMLCanvasElement>();
const FIG_BOX = new Map<HTMLImageElement, { x: number; y: number; w: number; h: number }>();
const fellAt = new Map<string, number>();
function figureOf(u: ViewUnit): HTMLImageElement | undefined {
  if (CONDUIT_LOOK[u.templ]) return undefined; // (the Heart's conduits keep their round tokens, with their colour and sign)
  const look = lookOf(u);
  return look !== u.templ ? ART.get("fig_" + look.toLowerCase()) : ART.get("fig_" + artKey(u.templ));
}
/**
 * How tall a figure stands, in tiles (the base is about four tenths of a tile across). A grub is knee-high to a
 * paladin, a brute towers over him, and a boss stands nearly two tiles tall. Long, low creatures are held to a width.
 */
const FIG_TALL: Record<string, number> = {
  maggotling: 0.62, eggsac: 0.62, imp: 0.72, hatchling: 0.7, dustmephit: 0.72, magmin: 0.7, scalekobold: 0.74, drone: 0.66,
  muddle: 0.74, muddle_monkey: 0.7, bluewyrmling: 0.9, phylactery: 0.66, burrower: 0.9, spitter: 0.95, salamander: 1.0,
  brute: 1.3, champion: 1.22, earthel: 1.35, xorn: 1.12, borc: 1.22, borc_tree: 1.45, arcsentinel: 1.32, yearling: 1.3,
  captain: 1.12, fireel: 1.3, guncrew: 1.1, muddle_mounted: 1.1, scalefanatic: 1.14, sutha: 1.12,
  lich: 1.6, commodore: 1.55, warden: 1.8,
};
function figSize(u: ViewUnit, im: HTMLImageElement, ts: number): { H: number; boss: boolean } {
  const boss = u.tags.includes("boss");
  const look = lookOf(u).toLowerCase();
  let H = ts * (FIG_TALL[look] ?? FIG_TALL[artKey(u.templ)] ?? (boss ? 1.9 : 1.08));
  const b = figBox(im), maxW = ts * (boss ? 2.7 : 1.55); // (a worm or a hydra is long, not tall)
  if ((H * b.w) / b.h > maxW) H = (maxW * b.h) / b.w;
  return { H, boss };
}
/** How far above the centre of its tile the top of a unit's figure is (for the health bar over its head), or null. */
function figTop(u: ViewUnit, ts: number): number | null {
  const im = figureOf(u);
  if (!im || !im.naturalWidth) return null;
  const { H, boss } = figSize(u, im, ts);
  return H - ts * (boss ? 0.34 : 0.3);
}
/** Where the body is in the picture: the box round everything that is not see-through (found once per picture). */
function figBox(im: HTMLImageElement) {
  let b = FIG_BOX.get(im);
  if (b) return b;
  b = { x: 0, y: 0, w: im.naturalWidth, h: im.naturalHeight };
  try {
    const W = Math.min(256, im.naturalWidth), k = W / im.naturalWidth, H = Math.max(1, Math.round(im.naturalHeight * k));
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(im, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 >= x0) b = { x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
  } catch {}
  FIG_BOX.set(im, b);
  return b;
}
/**
 * The figure at a given height in device pixels, with a dark outline so it reads on any floor. "white" is a hit's
 * flash; "echo" is Knife Handle's echo, his own figure washed in pale blue light.
 */
function figCanvas(im: HTMLImageElement, h: number, mode: "" | "white" | "echo" = ""): HTMLCanvasElement {
  const white = mode === "white";
  h = Math.max(16, Math.min(720, Math.ceil(h / 8) * 8));
  const key = im.src + "|" + h + "|" + mode;
  let out = FIG_CACHE.get(key);
  if (out) return out;
  const b = figBox(im), w = Math.max(1, Math.round((b.w * h) / b.h)), pad = Math.max(1, Math.round(h * 0.012));
  const body = document.createElement("canvas"); body.width = w; body.height = h;
  const bg = body.getContext("2d")!;
  bg.imageSmoothingQuality = "high";
  bg.drawImage(im, b.x, b.y, b.w, b.h, 0, 0, w, h);
  if (mode === "echo") { bg.globalCompositeOperation = "source-atop"; bg.fillStyle = "rgba(110,230,230,0.5)"; bg.fillRect(0, 0, w, h); }
  const ink = document.createElement("canvas"); ink.width = w; ink.height = h;
  const ig = ink.getContext("2d")!;
  ig.drawImage(body, 0, 0); ig.globalCompositeOperation = "source-in"; ig.fillStyle = white ? "#fff" : "#050302"; ig.fillRect(0, 0, w, h);
  out = document.createElement("canvas"); out.width = w + pad * 2; out.height = h + pad; out.dataset.pad = String(pad);
  const og = out.getContext("2d")!;
  if (white) og.drawImage(ink, pad, pad);
  else {
    for (let a = 0; a < 8; a++) og.drawImage(ink, pad + Math.round(Math.cos((a * TAU) / 8) * pad), pad + Math.round(Math.sin((a * TAU) / 8) * pad));
    og.drawImage(body, pad, pad);
  }
  if (FIG_CACHE.size > 120) FIG_CACHE.clear();
  FIG_CACHE.set(key, out);
  return out;
}
/** Draw a unit as its standing figure; false when it has no figure picture (the caller draws the round token). */
function drawFigure(ctx: CanvasRenderingContext2D, u: ViewUnit, cx: number, cy: number, ts: number, t: number, face: number, down: boolean): boolean {
  const im = figureOf(u);
  if (!im || !im.naturalWidth) return false;
  const { H, boss } = figSize(u, im, ts), feet = cy + ts * (boss ? 0.34 : 0.3);
  const echo = u.templ === "echo";
  const ph = hid(u.id);
  let rot = 0, sx = 1, sy = 1, alpha = echo ? 0.55 + 0.12 * Math.sin(t / 250) : 1;
  // breathing, and a slow sway on the feet
  const br = Math.sin(t / 650 + ph * 6);
  sy += br * 0.014; sx -= br * 0.007;
  rot += Math.sin(t / 1400 + ph * 4) * 0.018;
  // walking: it rocks from one foot to the other with each tile and settles a little as it lands
  const a = R.anim.get(u.id);
  if (a && a.per > 1) {
    const f = (t - a.start) / a.per;
    if (f >= 0 && f < a.path.length - 1) {
      const k = f % 1, land = 1 - Math.sin(k * Math.PI);
      const step = a.path[Math.floor(f) + 1].x - a.path[Math.floor(f)].x;
      if (step) face = Math.sign(step); // it looks where it is going
      rot += Math.sin(f * Math.PI) * 0.14;
      sy *= 1 - land * 0.05; sx *= 1 + land * 0.035;
    }
  }
  // a lunge into a blow, or a recoil from one: it leans with the push (sideways is a tilt, up or down a squash)
  const nd = nudgeOf(u.id, t);
  rot += nd.x * 0.9;
  sy *= 1 - Math.abs(nd.y) * 0.25;
  // teleporting: it thins to a line, and steps out of one at the far end
  const bl = R.blink.get(u.id);
  if (bl !== undefined) {
    const dt = t - bl;
    if (dt > 300) R.blink.delete(u.id);
    else if (dt >= 0) { const k = Math.min(1, Math.abs(dt - 140) / 140); sx *= k; sy *= 1 + (1 - k) * 0.3; alpha *= 0.25 + 0.75 * k; }
  }
  // falling: it topples away from the foe with a small bounce, and lies there
  if (down) {
    const da = R.downAt.get(u.id); // (the moment the fall is played; an old one from earlier in the room does not count)
    if (!fellAt.has(u.id)) fellAt.set(u.id, da !== undefined && da > t - 600 ? da : t);
    const k = clamp01((t - fellAt.get(u.id)!) / 420);
    rot = -face * (Math.PI / 2) * (1 - (1 - k) ** 3 + Math.sin(k * Math.PI * 2) * 0.06 * (1 - k));
    sx = 1; sy = 1;
  } else fellAt.delete(u.id);
  const dpr = Math.abs(ctx.getTransform().d) || 1;
  const fig = figCanvas(im, H * dpr, echo ? "echo" : "");
  const k = H / (fig.height - Number(fig.dataset.pad ?? 0)), w = fig.width * k, h = fig.height * k;
  ctx.save();
  ctx.translate(cx, feet);
  ctx.rotate(rot);
  ctx.scale(sx * face, sy);
  ctx.globalAlpha *= alpha;
  ctx.drawImage(fig, -w / 2, -h, w, h);
  // struck: a white flash over the whole body
  const fl = R.flash.get(u.id);
  if (fl !== undefined && t - fl >= 0 && t - fl < 160) {
    ctx.globalAlpha *= 0.75 * (1 - (t - fl) / 160);
    ctx.drawImage(figCanvas(im, H * dpr, "white"), -w / 2, -h, w, h);
  }
  ctx.restore();
  return true;
}

export function drawToken(ctx: CanvasRenderingContext2D, templ: string, cx: number, cy: number, s: number, t: number, opts: { face?: number; id?: string; burrowed?: boolean; down?: boolean; look?: string } = {}) {
  const face = opts.face ?? 1;
  const ph = hid(opts.id ?? templ);
  const bob = Math.sin(t / 500 + ph * 6) * s * 0.02;
  ctx.save();
  ctx.translate(cx, cy + bob);
  if (opts.down) ctx.rotate(Math.PI / 2);
  if (drawArtToken(ctx, templ, s, t, opts.look, opts.id === "entheranax")) { ctx.restore(); return; }
  const o = { face, ph };
  // sickly glow under every Vir creature so they read clearly against the dark
  if (!TEMPLATES[templ]?.tags?.includes("hero") && templ !== "echo") {
    const big = !!TEMPLATES[templ]?.tags?.includes("boss");
    const gr = s * (big ? 1.5 : 0.62);
    const gg = ctx.createRadialGradient(0, s * 0.1, 1, 0, s * 0.1, gr);
    // each boss in its own light: the fiend red, the lich violet, the Warden brass, the rest hive-green
    const pirate = kinOf(templ) === "folk"; // not Vir: a plain dark footing, no hive glow
    const hue = TEMPLATES[templ]?.tags?.includes("dragon") ? "90,170,255" : kinOf(templ) !== "hive" ? KIN_HUE[kinOf(templ)] : templ === "pitfiend" ? "255,80,55" : templ === "lich" || templ === "phylactery" ? "180,120,255" : templ === "warden" || templ === "drone" ? "255,190,90" : "140,255,80";
    gg.addColorStop(0, `rgba(${hue},${pirate ? 0.45 : 0.28})`); gg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, s * 0.1, gr, 0, TAU); ctx.fill();
    if (big) { // slow breathing aura ring
      ctx.strokeStyle = `rgba(${hue},0.35)`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, s * 0.1, gr * (0.7 + 0.08 * Math.sin(t / 400)), 0, TAU); ctx.stroke();
    }
  }
  // (no picture in the art folder: drawn by hand. A shape with a drawing of its own below uses it.)
  switch (opts.look && DRAWN_LOOKS.has(opts.look) ? opts.look : templ) {
    case "borc": {
      // firbolg druid: a big gentle shape in earth-brown robes, grey-blue skin, and a great cloud of green hair
      ctx.fillStyle = "#6b4a2c"; ctx.strokeStyle = "#1a0f06"; ctx.lineWidth = 1.5; // robe, wide at the hem
      ctx.beginPath(); ctx.moveTo(-s * 0.17, -s * 0.06); ctx.quadraticCurveTo(-s * 0.3, s * 0.2, -s * 0.27, s * 0.34); ctx.lineTo(s * 0.27, s * 0.34); ctx.quadraticCurveTo(s * 0.3, s * 0.2, s * 0.17, -s * 0.06); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#c9a468"; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.14); ctx.lineTo(s * 0.2, s * 0.14); ctx.stroke(); // rope belt
      ctx.strokeStyle = "#3f5a2a"; ctx.lineWidth = s * 0.035; ctx.beginPath(); ctx.moveTo(0, -s * 0.04); ctx.lineTo(0, s * 0.32); ctx.stroke(); // green trim
      for (let i = 0; i < 9; i++) { // the hair: a ring of green puffs, drawn behind the face
        const a = (i / 9) * TAU + 0.3, rr = s * 0.17;
        circ(ctx, face * s * 0.02 + Math.cos(a) * rr, -s * 0.24 + Math.sin(a) * rr * 0.92, s * 0.105, i % 2 ? "#4fbf4a" : "#3aa23a", "#16401a", 1);
      }
      circ(ctx, face * s * 0.02, -s * 0.24, s * 0.17, "#46b244");
      circ(ctx, face * s * 0.03, -s * 0.16, s * 0.105, "#9fb0c0", "#22303a", 1); // face
      circ(ctx, face * s * 0.05, -s * 0.13, s * 0.03, "#c99a9a", "#5a3a3a", 0.8); // the big soft nose
      circ(ctx, face * s * 0.0, -s * 0.18, s * 0.014, "#14202a"); circ(ctx, face * s * 0.075, -s * 0.18, s * 0.014, "#14202a");
      ctx.strokeStyle = "#5a4326"; ctx.lineWidth = s * 0.04; ctx.lineCap = "round"; // a living staff with a leaf at the top
      ctx.beginPath(); ctx.moveTo(-face * s * 0.3, s * 0.34); ctx.lineTo(-face * s * 0.3, -s * 0.2); ctx.stroke();
      circ(ctx, -face * s * 0.3, -s * 0.24, s * 0.05, "#8fe060", "#1d5a22", 1);
      break;
    }
    case "borc_tree": {
      // Borc as a Tree of Life: a stout trunk with a kind face in the bark, roots, and the same green hair for a crown
      const sway = Math.sin(t / 700 + ph * 6) * s * 0.012;
      ctx.strokeStyle = "#4a321a"; ctx.lineWidth = s * 0.05; ctx.lineCap = "round"; // roots
      for (const k of [-1, 1]) { ctx.beginPath(); ctx.moveTo(k * s * 0.08, s * 0.28); ctx.quadraticCurveTo(k * s * 0.2, s * 0.3, k * s * 0.3, s * 0.36); ctx.stroke(); }
      ctx.fillStyle = "#6b4a2c"; ctx.strokeStyle = "#1a0f06"; ctx.lineWidth = 1.5; // trunk
      ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.12); ctx.quadraticCurveTo(-s * 0.14, s * 0.14, -s * 0.17, s * 0.34); ctx.lineTo(s * 0.17, s * 0.34); ctx.quadraticCurveTo(s * 0.14, s * 0.14, s * 0.1, -s * 0.12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#3a2612"; ctx.lineWidth = 1; for (const x of [-0.05, 0.06]) { ctx.beginPath(); ctx.moveTo(s * x, s * 0.14); ctx.lineTo(s * (x - 0.01), s * 0.32); ctx.stroke(); } // bark
      circ(ctx, -s * 0.045, s * 0.02, s * 0.016, "#14202a"); circ(ctx, s * 0.045, s * 0.02, s * 0.016, "#14202a"); // eyes in the bark
      ctx.strokeStyle = "#14202a"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, s * 0.07, s * 0.045, 0.2, Math.PI - 0.2); ctx.stroke(); // a small smile
      for (let i = 0; i < 11; i++) { // the crown
        const a = (i / 11) * TAU, rr = s * 0.21;
        circ(ctx, sway + Math.cos(a) * rr, -s * 0.26 + Math.sin(a) * rr * 0.8, s * 0.115, i % 2 ? "#4fbf4a" : "#3aa23a", "#16401a", 1);
      }
      circ(ctx, sway, -s * 0.26, s * 0.2, "#46b244");
      for (let i = 0; i < 4; i++) circ(ctx, sway + Math.sin(t / 900 + i * 1.7) * s * 0.16, -s * 0.28 + Math.cos(t / 800 + i * 2.3) * s * 0.1, s * 0.022, "#fff3a8"); // motes of light in the leaves
      break;
    }
    case "muddle": {
      // gnome druid: blue vest over a tattered shirt, blue beard, a battered red pointed hat, a knotted staff
      circ(ctx, 0, s * 0.08, s * 0.25, "#6a5a3a", "#1a140a", 2); // shirt
      ctx.fillStyle = "#2f6fc8"; ctx.beginPath(); ctx.arc(0, s * 0.08, s * 0.22, 0.25, Math.PI - 0.25); ctx.lineTo(-s * 0.1, -s * 0.02); ctx.lineTo(s * 0.1, -s * 0.02); ctx.fill(); // vest
      circ(ctx, face * s * 0.02, -s * 0.1, s * 0.12, "#e0b890", "#1a0e08", 1); // face
      ctx.fillStyle = "#3f8ae8"; ctx.beginPath(); ctx.arc(face * s * 0.02, -s * 0.06, s * 0.13, 0.1, Math.PI - 0.1); ctx.lineTo(face * s * 0.02, s * 0.14); ctx.fill(); // beard
      circ(ctx, face * s * 0.06, -s * 0.12, s * 0.016, "#1a1008"); circ(ctx, face * s * -0.02, -s * 0.12, s * 0.016, "#1a1008");
      ctx.fillStyle = "#c0392b"; ctx.strokeStyle = "#5a140e"; ctx.lineWidth = 1.2; // the hat, its tip flopped over
      ctx.beginPath(); ctx.moveTo(-s * 0.16, -s * 0.17); ctx.quadraticCurveTo(-s * 0.02, -s * 0.5, face * s * 0.16, -s * 0.44); ctx.quadraticCurveTo(s * 0.06, -s * 0.36, s * 0.17, -s * 0.17); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#5a3a1a"; ctx.lineWidth = s * 0.045; // staff
      ctx.beginPath(); ctx.moveTo(-face * s * 0.26, s * 0.3); ctx.lineTo(-face * s * 0.3, -s * 0.34); ctx.stroke();
      circ(ctx, -face * s * 0.3, -s * 0.36, s * 0.05, "#8fe060", "#1d5a22", 1);
      break;
    }
    case "muddle_monkey":
    case "muddle_mounted": {
      const riding = opts.look === "muddle_mounted";
      if (riding) {
        // Bill the Bird: a falcon, wings beating, under the rider
        const flap = Math.sin(t / 130 + ph * 6) * 0.35;
        for (const side of [-1, 1]) {
          ctx.save(); ctx.rotate(side * (0.25 + flap));
          ctx.fillStyle = "#7a5a3a"; ctx.strokeStyle = "#2a1a0c"; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(side * s * 0.08, s * 0.1); ctx.quadraticCurveTo(side * s * 0.34, -s * 0.12, side * s * 0.52, s * 0.04); ctx.quadraticCurveTo(side * s * 0.34, s * 0.16, side * s * 0.08, s * 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = "#e8dcc0"; ctx.beginPath(); ctx.ellipse(0, s * 0.16, s * 0.15, s * 0.2, 0, 0, TAU); ctx.fill(); // breast
        circ(ctx, face * s * 0.16, s * 0.02, s * 0.085, "#6a4a2c", "#1a0e06", 1); // head
        ctx.fillStyle = "#f0c040"; ctx.beginPath(); ctx.moveTo(face * s * 0.23, s * 0.0); ctx.lineTo(face * s * 0.33, s * 0.05); ctx.lineTo(face * s * 0.22, s * 0.07); ctx.fill(); // beak
        circ(ctx, face * s * 0.18, s * 0.0, s * 0.018, "#100804");
      }
      const up = riding ? -s * 0.12 : 0;
      // spider monkey: lanky, long tail, and still wearing the hat
      ctx.strokeStyle = "#5a3a22"; ctx.lineWidth = s * 0.04; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-face * s * 0.1, s * 0.12 + up); ctx.bezierCurveTo(-face * s * 0.42, s * 0.2 + up, -face * s * 0.42, -s * 0.2 + up, -face * s * 0.26, -s * 0.16 + up); ctx.stroke(); // tail
      circ(ctx, 0, s * 0.04 + up, s * 0.15, "#6a4428", "#1a0e06", 1.5); // body
      circ(ctx, face * s * 0.03, -s * 0.14 + up, s * 0.1, "#6a4428", "#1a0e06", 1); // head
      circ(ctx, face * s * 0.05, -s * 0.12 + up, s * 0.06, "#d8b088"); // face
      circ(ctx, face * s * 0.075, -s * 0.135 + up, s * 0.014, "#100804"); circ(ctx, face * s * 0.025, -s * 0.135 + up, s * 0.014, "#100804");
      ctx.fillStyle = "#c0392b"; ctx.beginPath(); ctx.moveTo(-s * 0.07, -s * 0.2 + up); ctx.lineTo(face * s * 0.05, -s * 0.4 + up); ctx.lineTo(s * 0.11, -s * 0.2 + up); ctx.closePath(); ctx.fill(); // hat
      ctx.strokeStyle = "#5a3a1a"; ctx.lineWidth = s * 0.035; // the staff, now a lance
      ctx.beginPath(); ctx.moveTo(-face * s * 0.12, s * 0.14 + up); ctx.lineTo(face * s * 0.46, -s * 0.2 + up); ctx.stroke();
      ctx.fillStyle = "#dfe8c0"; ctx.beginPath(); ctx.moveTo(face * s * 0.56, -s * 0.26 + up); ctx.lineTo(face * s * 0.44, -s * 0.24 + up); ctx.lineTo(face * s * 0.47, -s * 0.15 + up); ctx.fill();
      break;
    }
    case "sutha": {
      // half-orc berserker: broad green shoulders, dark scale armour with a red sash, a mane of dark locks, tusks,
      // and the shark-tooth sword
      circ(ctx, 0, s * 0.05, s * 0.33, "#2a1612", "#0a0504", 2); // (a little broader than the others)
      const sg = ctx.createRadialGradient(-s * 0.08, -s * 0.1, s * 0.03, 0, 0, s * 0.3);
      sg.addColorStop(0, "#6a4a3a"); sg.addColorStop(0.6, "#3e2a22"); sg.addColorStop(1, "#1e1210");
      circ(ctx, 0, s * 0.01, s * 0.28, sg as unknown as string, "#120a08", 1.5);
      ctx.strokeStyle = "#8a6a52"; ctx.lineWidth = 1; // rows of scales
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, -s * 0.02 + i * s * 0.07, s * 0.2, 0.5, Math.PI - 0.5); ctx.stroke(); }
      ctx.strokeStyle = "#b0261c"; ctx.lineWidth = s * 0.05; // red sash
      ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.17); ctx.lineTo(s * 0.2, s * 0.17); ctx.stroke();
      circ(ctx, -s * 0.25, -s * 0.03, s * 0.1, "#7f9a4e", "#1c2a10", 1.5); // bare shoulders
      circ(ctx, s * 0.25, -s * 0.03, s * 0.1, "#7f9a4e", "#1c2a10", 1.5);
      for (let i = 0; i < 7; i++) { // the mane, behind the head
        const a = Math.PI * (0.95 + (i / 6) * 1.1);
        circ(ctx, face * s * 0.02 + Math.cos(a) * s * 0.13, -s * 0.17 + Math.sin(a) * s * 0.12, s * 0.06, i % 2 ? "#2a1a16" : "#3a241c", "#0a0504", 1);
      }
      ctx.fillStyle = "#7f9a4e"; // ears
      ctx.beginPath(); ctx.moveTo(-s * 0.09, -s * 0.15); ctx.lineTo(-s * 0.2, -s * 0.2); ctx.lineTo(-s * 0.09, -s * 0.2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.09, -s * 0.15); ctx.lineTo(s * 0.2, -s * 0.2); ctx.lineTo(s * 0.09, -s * 0.2); ctx.fill();
      circ(ctx, face * s * 0.02, -s * 0.15, s * 0.11, "#8aa655", "#0a0a0a", 1);
      ctx.fillStyle = "#2a1a16"; ctx.beginPath(); ctx.arc(face * s * 0.02, -s * 0.18, s * 0.11, Math.PI, TAU); ctx.fill();
      circ(ctx, face * s * 0.06, -s * 0.14, s * 0.016, "#1a1008"); circ(ctx, face * s * -0.01, -s * 0.14, s * 0.016, "#1a1008");
      ctx.fillStyle = "#f4ecd8"; // tusks
      for (const dx of [-0.025, 0.065]) { ctx.beginPath(); ctx.moveTo(face * s * dx, -s * 0.08); ctx.lineTo(face * s * (dx + 0.013), -s * 0.115); ctx.lineTo(face * s * (dx + 0.026), -s * 0.08); ctx.fill(); }
      // the shark-tooth sword: a dark flat blade with a row of white teeth down each edge
      ctx.lineCap = "round";
      ctx.strokeStyle = "#0e0a08"; ctx.lineWidth = s * 0.11;
      ctx.beginPath(); ctx.moveTo(face * s * 0.18, s * 0.14); ctx.lineTo(face * s * 0.5, -s * 0.26); ctx.stroke();
      ctx.strokeStyle = "#5a4636"; ctx.lineWidth = s * 0.06;
      ctx.beginPath(); ctx.moveTo(face * s * 0.18, s * 0.14); ctx.lineTo(face * s * 0.5, -s * 0.26); ctx.stroke();
      ctx.fillStyle = "#fffaf0";
      for (let i = 1; i <= 5; i++) {
        const k = i / 6, bx = face * s * (0.18 + 0.32 * k), by = s * 0.14 - s * 0.4 * k;
        for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(bx + side * face * s * 0.034, by + side * s * 0.027, s * 0.015, 0, TAU); ctx.fill(); }
      }
      break;
    }
    case "knife": {
      // half-elf echo knight: teal plate with a bright trim, dark hair, pointed ears, living mimic sword
      const kg = ctx.createRadialGradient(-s * 0.08, -s * 0.1, s * 0.03, 0, 0, s * 0.32);
      kg.addColorStop(0, "#7fe8da"); kg.addColorStop(0.55, "#2f9a8e"); kg.addColorStop(1, "#124a44");
      circ(ctx, 0, s * 0.04, s * 0.31, "#0d2f2b", "#050d0c", 2);
      circ(ctx, 0, 0, s * 0.26, kg as unknown as string, "#0a2a26", 1.5);
      ctx.strokeStyle = "#c8fff4"; ctx.lineWidth = 1; // plate seams
      ctx.beginPath(); ctx.arc(0, 0, s * 0.19, 0.4, Math.PI - 0.4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.04); ctx.lineTo(0, s * 0.22); ctx.stroke();
      // pauldrons
      circ(ctx, -s * 0.22, -s * 0.03, s * 0.09, "#1f7a70", "#061a18", 1.5);
      circ(ctx, s * 0.22, -s * 0.03, s * 0.09, "#1f7a70", "#061a18", 1.5);
      // head: ears, hair, face
      ctx.fillStyle = "#c9946a";
      ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.15); ctx.lineTo(-s * 0.19, -s * 0.22); ctx.lineTo(-s * 0.09, -s * 0.2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.1, -s * 0.15); ctx.lineTo(s * 0.19, -s * 0.22); ctx.lineTo(s * 0.09, -s * 0.2); ctx.fill();
      circ(ctx, face * s * 0.02, -s * 0.15, s * 0.11, "#d2a078", "#0a0a0a", 1);
      ctx.fillStyle = "#2a1c14"; ctx.beginPath(); ctx.arc(face * s * 0.02, -s * 0.18, s * 0.11, Math.PI, TAU); ctx.fill();
      circ(ctx, face * s * 0.06, -s * 0.14, s * 0.016, "#1a1008"); circ(ctx, face * s * -0.01, -s * 0.14, s * 0.016, "#1a1008");
      // mimic sword: pale blade with teeth along the edge and a watching eye in the guard
      ctx.strokeStyle = "#1a1210"; ctx.lineWidth = s * 0.1;
      ctx.beginPath(); ctx.moveTo(face * s * 0.16, s * 0.12); ctx.lineTo(face * s * 0.48, -s * 0.24); ctx.stroke();
      ctx.strokeStyle = "#efe6d0"; ctx.lineWidth = s * 0.065;
      ctx.beginPath(); ctx.moveTo(face * s * 0.16, s * 0.12); ctx.lineTo(face * s * 0.48, -s * 0.24); ctx.stroke();
      ctx.fillStyle = "#fffaf0";
      for (let i = 1; i <= 3; i++) { const k = i / 4; ctx.beginPath(); ctx.arc(face * s * (0.16 + 0.32 * k) + face * s * 0.03, s * 0.12 - s * 0.36 * k + s * 0.03, s * 0.016, 0, TAU); ctx.fill(); }
      circ(ctx, face * s * 0.2, s * 0.08, s * 0.05, "#f0d8e0", "#1a0810", 1);
      circ(ctx, face * s * 0.2, s * 0.08, s * 0.025, "#c02070");
      break;
    }
    case "fahar": {
      // long cream coat with silver embroidery
      circ(ctx, 0, s * 0.04, s * 0.3, "#9c8660", "#2a1c0c", 2);
      circ(ctx, 0, 0, s * 0.25, "#f1e6c8", "#6a5a3a", 1.5);
      ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, -s * 0.2); ctx.lineTo(0, s * 0.22); ctx.stroke();
      circ(ctx, -s * 0.1, s * 0.06, s * 0.03, "#fff"); circ(ctx, s * 0.1, -s * 0.04, s * 0.025, "#fff");
      // crimson scarf
      ctx.fillStyle = "#a02838"; ctx.beginPath(); ctx.roundRect(-s * 0.14, -s * 0.1, s * 0.28, s * 0.07, 3); ctx.fill();
      ctx.fillRect(face * s * 0.02, -s * 0.05, s * 0.06, s * 0.2);
      // face + wide-brim cowboy hat
      circ(ctx, face * s * 0.03, -s * 0.15, s * 0.1, "#c08c64", "#0a0a0a", 1);
      ctx.fillStyle = "#f6edd2"; ctx.strokeStyle = "#7a6a48"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(face * s * 0.02, -s * 0.23, s * 0.25, s * 0.08, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(-s * 0.1 + face * s * 0.02, -s * 0.38, s * 0.2, s * 0.17, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#8a2030"; ctx.fillRect(-s * 0.1 + face * s * 0.02, -s * 0.26, s * 0.2, s * 0.04);
      ctx.fillStyle = "#e0b040"; for (let i = 0; i < 3; i++) ctx.fillRect(-s * 0.08 + face * s * 0.02 + i * s * 0.07, -s * 0.275, s * 0.03, s * 0.05); // bullet band
      // scoped rifle: dark wood, brass fittings, faint fel-green glow
      ctx.strokeStyle = "#3a2420"; ctx.lineWidth = s * 0.07;
      ctx.beginPath(); ctx.moveTo(face * s * 0.02, s * 0.06); ctx.lineTo(face * s * 0.52, -s * 0.12); ctx.stroke();
      ctx.strokeStyle = "#d9b25a"; ctx.lineWidth = s * 0.025;
      ctx.beginPath(); ctx.moveTo(face * s * 0.3, -s * 0.02); ctx.lineTo(face * s * 0.36, -s * 0.045); ctx.stroke();
      ctx.strokeStyle = "#7ad050"; ctx.lineWidth = s * 0.02;
      ctx.beginPath(); ctx.moveTo(face * s * 0.4, -s * 0.07); ctx.lineTo(face * s * 0.52, -s * 0.12); ctx.stroke();
      break;
    }
    case "zaxon": {
      // warforged blade-paladin: hulking dark iron plate, spiked shoulders, horned skull-helm, burning eyes
      const zg = ctx.createLinearGradient(-s * 0.3, -s * 0.3, s * 0.3, s * 0.3);
      zg.addColorStop(0, "#8e9aa8"); zg.addColorStop(0.5, "#4a535e"); zg.addColorStop(1, "#1e242b");
      ctx.fillStyle = "#14181d"; ctx.strokeStyle = "#05070a"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-s * 0.33, -s * 0.24, s * 0.66, s * 0.58, s * 0.12); ctx.fill(); ctx.stroke();
      ctx.fillStyle = zg;
      ctx.beginPath(); ctx.roundRect(-s * 0.26, -s * 0.2, s * 0.52, s * 0.48, s * 0.09); ctx.fill();
      ctx.strokeStyle = "#0c0f13"; ctx.lineWidth = 1.5; // chest plates and rivets
      ctx.beginPath(); ctx.moveTo(-s * 0.26, s * 0.02); ctx.lineTo(0, s * 0.12); ctx.lineTo(s * 0.26, s * 0.02); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.12); ctx.lineTo(0, s * 0.28); ctx.stroke();
      for (const [rx, ry] of [[-0.18, -0.1], [0.18, -0.1], [-0.18, 0.18], [0.18, 0.18]]) circ(ctx, s * rx, s * ry, s * 0.02, "#c8d4e0");
      // spiked pauldrons
      ctx.fillStyle = "#2a3038"; ctx.strokeStyle = "#05070a";
      for (const sd of [-1, 1]) {
        ctx.beginPath(); ctx.arc(sd * s * 0.3, -s * 0.12, s * 0.12, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#aab4c0";
        ctx.beginPath(); ctx.moveTo(sd * s * 0.3, -s * 0.2); ctx.lineTo(sd * s * 0.42, -s * 0.36); ctx.lineTo(sd * s * 0.37, -s * 0.16); ctx.fill();
        ctx.fillStyle = "#2a3038";
      }
      // horned helm with a skull faceplate
      ctx.fillStyle = "#d4dde6"; ctx.strokeStyle = "#05070a"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-s * 0.13, -s * 0.4, s * 0.26, s * 0.22, s * 0.05); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#8a94a0";
      ctx.beginPath(); ctx.moveTo(-s * 0.12, -s * 0.36); ctx.lineTo(-s * 0.24, -s * 0.5); ctx.lineTo(-s * 0.08, -s * 0.4); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.12, -s * 0.36); ctx.lineTo(s * 0.24, -s * 0.5); ctx.lineTo(s * 0.08, -s * 0.4); ctx.fill();
      ctx.fillStyle = "#05070a"; for (let i = -1; i <= 1; i++) ctx.fillRect(i * s * 0.05 - s * 0.012, -s * 0.25, s * 0.024, s * 0.06); // grille
      const glow = 0.6 + 0.4 * Math.sin(t / 300);
      circ(ctx, -s * 0.06, -s * 0.31, s * 0.045, `rgba(255,60,40,${glow * 0.35})`);
      circ(ctx, s * 0.06, -s * 0.31, s * 0.045, `rgba(255,60,40,${glow * 0.35})`);
      circ(ctx, -s * 0.06, -s * 0.31, s * 0.026, `rgba(255,70,50,${glow})`);
      circ(ctx, s * 0.06, -s * 0.31, s * 0.026, `rgba(255,70,50,${glow})`);
      ctx.strokeStyle = "#8fd8ff"; ctx.lineWidth = s * 0.06;
      ctx.beginPath(); ctx.moveTo(face * s * 0.22, s * 0.12); ctx.lineTo(face * s * 0.5, -s * 0.28); ctx.stroke(); // frostbrand
      ctx.strokeStyle = "rgba(160,230,255,0.4)"; ctx.lineWidth = s * 0.12;
      ctx.beginPath(); ctx.moveTo(face * s * 0.22, s * 0.12); ctx.lineTo(face * s * 0.5, -s * 0.28); ctx.stroke();
      break;
    }
    case "zidrani": {
      // emerald hooded cloak, silver trim, rainbow-streaked hair, owl familiar
      circ(ctx, 0, s * 0.04, s * 0.31, "#0c3a28", "#c9d8d0", 2);
      circ(ctx, 0, 0, s * 0.25, "#1b8a5a", "#0a2a1a", 1.5);
      ctx.strokeStyle = "#cfe0d8"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, s * 0.19, 0.3, Math.PI - 0.3); ctx.stroke();
      // crescent emblem
      ctx.fillStyle = "#d8fff0"; ctx.beginPath(); ctx.arc(0, s * 0.08, s * 0.06, 0, TAU); ctx.fill();
      ctx.fillStyle = "#14683f"; ctx.beginPath(); ctx.arc(s * 0.025, s * 0.07, s * 0.055, 0, TAU); ctx.fill();
      // hair strands (rainbow) peeking from the hood
      const hair = ["#ff9a2a", "#3a7aff", "#b04aff"];
      hair.forEach((c, i) => { ctx.strokeStyle = c; ctx.lineWidth = s * 0.035; ctx.beginPath(); ctx.arc(-s * 0.02 + i * s * 0.03, -s * 0.12, s * (0.15 + i * 0.012), Math.PI * 0.9, Math.PI * 2.1); ctx.stroke(); });
      circ(ctx, face * s * 0.02, -s * 0.12, s * 0.095, "#d8c8e0", "#0a0a0a", 1);
      circ(ctx, face * s * 0.05, -s * 0.13, s * 0.022, "#40ff90"); // glowing green eyes
      circ(ctx, face * s * -0.02, -s * 0.13, s * 0.022, "#40ff90");
      circ(ctx, 0, -s * 0.22, s * 0.035, "#8ec8ff"); // circlet gem
      // owl on the shoulder
      circ(ctx, -face * s * 0.27, -s * 0.1, s * 0.09, "#b8bcc0", "#3a3a40", 1);
      circ(ctx, -face * s * 0.295, -s * 0.12, s * 0.03, "#7aff90"); circ(ctx, -face * s * 0.245, -s * 0.12, s * 0.03, "#7aff90");
      break;
    }
    case "echo": {
      ctx.globalAlpha = 0.55 + 0.15 * Math.sin(t / 250);
      circ(ctx, 0, 0, s * 0.3, "rgba(120,230,230,0.35)", "#8ee", 2);
      circ(ctx, 0, -s * 0.12, s * 0.1, "rgba(180,255,255,0.6)");
      ctx.strokeStyle = "#bff"; ctx.lineWidth = s * 0.05;
      ctx.beginPath(); ctx.moveTo(face * s * 0.15, s * 0.08); ctx.lineTo(face * s * 0.4, -s * 0.2); ctx.stroke();
      break;
    }
    case "maggotling":
      maggot(ctx, 0, 0, s, t, { ...o, segs: 4, col: "#d9cf9a", dark: "#b8ac74", maw: true, scale: 0.95 });
      break;
    case "soldier": {
      maggot(ctx, 0, s * 0.1, s, t, { ...o, segs: 4, col: "#cfc58e", dark: "#a89b66", scale: 0.85 });
      ctx.fillStyle = "#d9b8a0"; // torso
      ctx.beginPath(); ctx.roundRect(face * s * 0.05 - s * 0.1, -s * 0.34, s * 0.2, s * 0.32, s * 0.05); ctx.fill();
      circ(ctx, face * s * 0.05, -s * 0.4, s * 0.1, "#e0c8b0", "#2a1a10", 1);
      circ(ctx, face * s * 0.08, -s * 0.41, s * 0.02, "#1a0a0a");
      ctx.strokeStyle = "#8fd870"; ctx.lineWidth = s * 0.05;
      ctx.beginPath(); ctx.moveTo(face * s * 0.14, -s * 0.2); ctx.lineTo(face * s * 0.46, -s * 0.42); ctx.stroke();
      break;
    }
    case "champion": {
      maggot(ctx, 0, s * 0.12, s, t, { ...o, segs: 5, col: "#a9a066", dark: "#7c7444", scale: 1.0 });
      ctx.fillStyle = "#6a7a52";
      ctx.beginPath(); ctx.roundRect(face * s * 0.06 - s * 0.16, -s * 0.38, s * 0.32, s * 0.4, s * 0.06); ctx.fill();
      ctx.fillStyle = "#3a4a2a"; ctx.fillRect(face * s * 0.06 - s * 0.16, -s * 0.2, s * 0.32, s * 0.06);
      circ(ctx, face * s * 0.06, -s * 0.46, s * 0.12, "#d8c8a8", "#1a1008", 1.5);
      ctx.fillStyle = "#6a8a3a"; ctx.beginPath(); ctx.moveTo(face * s * 0.06 - s * 0.1, -s * 0.52); ctx.lineTo(face * s * 0.06, -s * 0.66); ctx.lineTo(face * s * 0.06 + s * 0.1, -s * 0.52); ctx.fill();
      ctx.strokeStyle = "#a6f070"; ctx.lineWidth = s * 0.07;
      ctx.beginPath(); ctx.moveTo(face * s * 0.22, -s * 0.18); ctx.lineTo(face * s * 0.54, -s * 0.5); ctx.stroke();
      break;
    }
    case "spitter": {
      circ(ctx, 0, s * 0.05, s * 0.3, "#6a8a2a", "#0c1404", 2);
      circ(ctx, -face * s * 0.12, s * 0.12, s * 0.2, "#7ea030", "#0c1404", 1.5);
      const open = 0.5 + 0.5 * Math.sin(t / 300 + ph * 6);
      circ(ctx, face * s * 0.2, -s * 0.02, s * (0.1 + 0.06 * open), "#20300a");
      circ(ctx, face * s * 0.38 + open * face * s * 0.05, -s * 0.02, s * 0.05, "#c6f060");
      for (let i = 0; i < 3; i++) circ(ctx, -s * 0.1 + i * s * 0.12, -s * 0.12, s * 0.04, "#c6f060");
      break;
    }
    case "burrower": {
      for (let i = 5; i >= 0; i--) circ(ctx, -face * i * s * 0.14, s * 0.1 + Math.sin(t / 200 + i) * s * 0.04, s * (0.2 - i * 0.012), i % 2 ? "#a88a58" : "#8c7044", "#1a1008", 1);
      circ(ctx, face * s * 0.1, s * 0.08, s * 0.22, "#c4a46c", "#1a1008", 1.5);
      circ(ctx, face * s * 0.14, s * 0.08, s * 0.14, "#2a0a0a");
      ctx.fillStyle = "#efe6cf";
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; ctx.fillRect(face * s * 0.14 + Math.cos(a) * s * 0.14 - 1, s * 0.08 + Math.sin(a) * s * 0.14 - 1, 2, 2); }
      break;
    }
    case "archer": {
      circ(ctx, 0, -s * 0.22, s * 0.13, "#e8e0cc", "#1a1408", 1.5); // skull
      circ(ctx, -s * 0.045, -s * 0.23, s * 0.03, "#101010");
      circ(ctx, s * 0.045, -s * 0.23, s * 0.03, "#101010");
      ctx.strokeStyle = "#d8d0bc"; ctx.lineWidth = s * 0.035;
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-s * 0.14, -s * 0.08 + i * s * 0.07); ctx.lineTo(s * 0.14, -s * 0.08 + i * s * 0.07); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(0, -s * 0.1); ctx.lineTo(0, s * 0.22); ctx.stroke();
      ctx.strokeStyle = "#6a4a2a"; ctx.lineWidth = s * 0.04;
      ctx.beginPath(); ctx.arc(face * s * 0.3, -s * 0.02, s * 0.28, -1.0, 1.0); ctx.stroke();
      for (let i = 0; i < 3; i++) circ(ctx, Math.sin(t / 300 + i * 2) * s * 0.1, -s * 0.05 + i * s * 0.07, s * 0.03, "#d9cf9a");
      break;
    }
    case "priest":
    case "mage": {
      const mage = templ === "mage";
      ctx.fillStyle = mage ? "#2a3a22" : "#3a2230";
      ctx.beginPath(); ctx.moveTo(0, -s * 0.3); ctx.lineTo(s * 0.3, s * 0.32); ctx.lineTo(-s * 0.3, s * 0.32); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#0a0806"; ctx.lineWidth = 2; ctx.stroke();
      circ(ctx, 0, -s * 0.34, s * 0.11, "#d8cfb0", "#1a1408", 1.5);
      circ(ctx, -s * 0.04, -s * 0.35, s * 0.025, "#101010"); circ(ctx, s * 0.04, -s * 0.35, s * 0.025, "#101010");
      ctx.strokeStyle = "#6a5a3a"; ctx.lineWidth = s * 0.04;
      ctx.beginPath(); ctx.moveTo(face * s * 0.3, s * 0.3); ctx.lineTo(face * s * 0.3, -s * 0.3); ctx.stroke();
      const gc = mage ? "#9be04a" : "#c080ff";
      circ(ctx, face * s * 0.3, -s * 0.34, s * (0.07 + 0.02 * Math.sin(t / 200)), gc);
      for (let i = 0; i < 4; i++) circ(ctx, Math.sin(t / 350 + i * 1.7) * s * 0.18, s * 0.05 + Math.cos(t / 300 + i * 2.3) * s * 0.14, s * 0.03, "#e8dfae");
      break;
    }
    case "brute": {
      ctx.save(); ctx.scale(1.25, 1.25);
      circ(ctx, 0, s * 0.05, s * 0.32, "#6a4a38", "#140a06", 2);
      circ(ctx, face * s * 0.18, -s * 0.05, s * 0.2, "#7a5a44", "#140a06", 2);
      ctx.fillStyle = "#e0d4b0";
      ctx.beginPath(); ctx.moveTo(face * s * 0.22, -s * 0.2); ctx.lineTo(face * s * 0.3, -s * 0.42); ctx.lineTo(face * s * 0.14, -s * 0.22); ctx.fill();
      circ(ctx, face * s * 0.24, -s * 0.06, s * 0.035, "#9be04a");
      for (let i = 0; i < 5; i++) circ(ctx, Math.sin(t / 240 + i * 1.3) * s * 0.2, s * 0.1 + Math.cos(t / 280 + i) * s * 0.14, s * 0.035, "#e8dfae");
      ctx.restore();
      break;
    }
    case "imp": {
      ctx.fillStyle = "#6a1018";
      const fl = Math.sin(t / 90) * 0.25;
      ctx.beginPath(); ctx.moveTo(-s * 0.05, -s * 0.05); ctx.lineTo(-s * 0.42, -s * (0.25 + fl)); ctx.lineTo(-s * 0.2, s * 0.08); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.05, -s * 0.05); ctx.lineTo(s * 0.42, -s * (0.25 + fl)); ctx.lineTo(s * 0.2, s * 0.08); ctx.fill();
      circ(ctx, 0, 0, s * 0.18, "#c02a30", "#1a0406", 1.5);
      circ(ctx, 0, -s * 0.17, s * 0.1, "#d03a3a", "#1a0406", 1.5);
      ctx.fillStyle = "#1a0406"; ctx.beginPath(); ctx.moveTo(-s * 0.08, -s * 0.24); ctx.lineTo(-s * 0.04, -s * 0.34); ctx.lineTo(0, -s * 0.24); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.08, -s * 0.24); ctx.lineTo(s * 0.04, -s * 0.34); ctx.lineTo(0, -s * 0.24); ctx.fill();
      circ(ctx, -s * 0.035, -s * 0.18, s * 0.02, "#ffe060"); circ(ctx, s * 0.035, -s * 0.18, s * 0.02, "#ffe060");
      break;
    }
    case "conduitHaste": case "conduitBrood": case "conduitMend": {
      // without a picture: a squat brass pylon with a glowing core in the conduit's colour
      const look = CONDUIT_LOOK[templ];
      ctx.fillStyle = "#6a4a1c"; ctx.strokeStyle = "#1a1006"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.3); ctx.lineTo(-s * 0.13, -s * 0.3); ctx.lineTo(s * 0.13, -s * 0.3); ctx.lineTo(s * 0.2, s * 0.3); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#b8862a"; ctx.fillRect(-s * 0.22, s * 0.24, s * 0.44, s * 0.08); ctx.fillRect(-s * 0.16, -s * 0.34, s * 0.32, s * 0.07);
      circ(ctx, 0, -s * 0.02, s * (0.09 + 0.015 * Math.sin(t / 300)), look.color, "#1a1006", 1.5);
      ctx.fillStyle = "#0c0806"; ctx.font = `700 ${Math.round(s * 0.14)}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(look.glyph, 0, -s * 0.015);
      break;
    }
    case "eggsac": {
      const p = 1 + 0.06 * Math.sin(t / 380 + ph * 6);
      ctx.beginPath(); ctx.ellipse(0, s * 0.04, s * 0.27 * p, s * 0.34 * p, 0, 0, TAU);
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, s * 0.35);
      g.addColorStop(0, "#d8d49a"); g.addColorStop(1, "#7a7a3a");
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = "#2a2a10"; ctx.lineWidth = 2; ctx.stroke();
      for (let i = 0; i < 3; i++) circ(ctx, Math.sin(t / 500 + i * 2) * s * 0.1, Math.cos(t / 450 + i * 2.4) * s * 0.14, s * 0.05, "rgba(60,80,20,0.6)");
      break;
    }
    case "pitfiend": {
      ctx.save(); ctx.scale(1.9, 1.9);
      ctx.fillStyle = "#4a0a10";
      const fl = Math.sin(t / 220) * 0.1;
      ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.1); ctx.lineTo(-s * 0.5, -s * (0.3 + fl)); ctx.lineTo(-s * 0.26, s * 0.1); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.1, -s * 0.1); ctx.lineTo(s * 0.5, -s * (0.3 + fl)); ctx.lineTo(s * 0.26, s * 0.1); ctx.fill();
      circ(ctx, 0, 0.04 * s, s * 0.26, "#8a1820", "#14040a", 2);
      circ(ctx, 0, -s * 0.2, s * 0.14, "#9a2028", "#14040a", 2);
      ctx.fillStyle = "#14040a";
      ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.3); ctx.lineTo(-s * 0.16, -s * 0.46); ctx.lineTo(-s * 0.02, -s * 0.32); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 0.1, -s * 0.3); ctx.lineTo(s * 0.16, -s * 0.46); ctx.lineTo(s * 0.02, -s * 0.32); ctx.fill();
      circ(ctx, -s * 0.05, -s * 0.22, s * 0.025, "#9be04a"); circ(ctx, s * 0.05, -s * 0.22, s * 0.025, "#9be04a");
      for (let i = 0; i < 12; i++) circ(ctx, Math.sin(t / 300 + i * 1.1) * s * 0.28, Math.cos(t / 260 + i * 1.7) * s * 0.28 + s * 0.05, s * 0.025, "#efe6a8");
      ctx.restore();
      break;
    }
    case "matriarch": {
      ctx.save(); ctx.scale(1.9, 1.9);
      for (let i = 5; i >= 0; i--) circ(ctx, -face * i * s * 0.16, s * 0.12 + Math.sin(t / 400 + i) * s * 0.03, s * (0.3 - i * 0.02), i % 2 ? "#d9cf9a" : "#b8ac74", "#0a0605", 1.5);
      ctx.fillStyle = "#d9b8a0"; ctx.beginPath(); ctx.roundRect(face * s * 0.1 - s * 0.16, -s * 0.46, s * 0.32, s * 0.5, s * 0.08); ctx.fill();
      circ(ctx, face * s * 0.1, -s * 0.54, s * 0.13, "#e0c8b0", "#2a1a10", 1.5);
      ctx.strokeStyle = "#8fd870"; ctx.lineWidth = s * 0.05;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(face * s * 0.2, -s * 0.3 + i * s * 0.08); ctx.quadraticCurveTo(face * s * 0.5, -s * (0.5 - i * 0.1) + Math.sin(t / 250 + i) * s * 0.1, face * s * 0.7, -s * 0.1 + i * s * 0.1); ctx.stroke(); }
      ctx.restore();
      break;
    }
    case "lich": {
      // a robed corpse with a crown, a staff with a grub-light, and the hive circling him
      ctx.save(); ctx.scale(1.55, 1.55);
      const sway = Math.sin(t / 600 + ph * 6) * s * 0.015;
      ctx.fillStyle = "#2a1838"; ctx.strokeStyle = "#0c0612"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-s * 0.19, -s * 0.12); ctx.lineTo(-s * 0.3 + sway, s * 0.34);
      for (let i = 0; i < 5; i++) ctx.lineTo(-s * 0.3 + (i + 0.5) * s * 0.12 + sway, s * (i % 2 ? 0.34 : 0.26));
      ctx.lineTo(s * 0.3 + sway, s * 0.34); ctx.lineTo(s * 0.19, -s * 0.12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#d8cf9a"; ctx.lineWidth = s * 0.035; ctx.lineCap = "round"; // a sash of pale grubs
      ctx.beginPath(); ctx.moveTo(-s * 0.17, -s * 0.04); ctx.quadraticCurveTo(0, s * 0.12, s * 0.22, s * 0.2); ctx.stroke();
      ctx.strokeStyle = "#5a4a3a"; ctx.lineWidth = s * 0.035; // staff
      ctx.beginPath(); ctx.moveTo(-face * s * 0.28, s * 0.33); ctx.lineTo(-face * s * 0.28, -s * 0.36); ctx.stroke();
      circ(ctx, -face * s * 0.28, -s * 0.41, s * (0.05 + 0.012 * Math.sin(t / 200)), "#9bff5a", "#1d3a12", 1);
      circ(ctx, 0, -s * 0.2, s * 0.165, "#1c1026", "#0c0612", 1.5); // hood
      circ(ctx, face * s * 0.02, -s * 0.2, s * 0.105, "#e4dcc0", "#2a2418", 1); // skull
      ctx.fillStyle = "#e4dcc0"; ctx.fillRect(face * s * 0.02 - s * 0.055, -s * 0.14, s * 0.11, s * 0.065);
      ctx.strokeStyle = "#2a2418"; ctx.lineWidth = 1; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(face * s * 0.02 + i * s * 0.03, -s * 0.125); ctx.lineTo(face * s * 0.02 + i * s * 0.03, -s * 0.08); ctx.stroke(); }
      for (const k of [-1, 1]) { circ(ctx, face * s * 0.02 + k * s * 0.042, -s * 0.21, s * 0.03, "#0c0612"); circ(ctx, face * s * 0.02 + k * s * 0.042, -s * 0.21, s * 0.016, "#9bff5a"); }
      ctx.fillStyle = "#b8962a"; ctx.strokeStyle = "#3a2a08"; ctx.lineWidth = 1; // crown
      ctx.beginPath(); ctx.moveTo(-s * 0.11, -s * 0.29);
      for (let i = 0; i < 4; i++) { ctx.lineTo(-s * 0.11 + i * s * 0.073, -s * 0.4); ctx.lineTo(-s * 0.11 + (i + 0.5) * s * 0.073, -s * 0.33); }
      ctx.lineTo(s * 0.11, -s * 0.29); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (let i = 0; i < 6; i++) circ(ctx, Math.sin(t / 420 + i * 1.05) * s * 0.3, Math.cos(t / 380 + i * 1.6) * s * 0.2 + s * 0.05, s * 0.02, "#efe6a8");
      ctx.restore();
      break;
    }
    case "phylactery": {
      // a jar with his soul in it, banded in gold, grubs on the glass
      const pulse = 0.5 + 0.5 * Math.sin(t / 320 + ph * 6);
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, s * 0.5);
      g.addColorStop(0, `rgba(190,130,255,${0.35 + 0.25 * pulse})`); g.addColorStop(1, "rgba(120,60,200,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, TAU); ctx.fill();
      ctx.fillStyle = "#3a2a4a"; ctx.strokeStyle = "#0c0612"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.2); ctx.quadraticCurveTo(-s * 0.27, -s * 0.02, -s * 0.16, s * 0.26); ctx.lineTo(s * 0.16, s * 0.26); ctx.quadraticCurveTo(s * 0.27, -s * 0.02, s * 0.1, -s * 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
      circ(ctx, 0, s * 0.05, s * (0.1 + 0.02 * pulse), "#c9a0ff", "#5a2a9a", 1);
      circ(ctx, 0, s * 0.05, s * 0.04, "#ffffff");
      ctx.fillStyle = "#b8962a"; ctx.fillRect(-s * 0.13, -s * 0.27, s * 0.26, s * 0.08); ctx.fillRect(-s * 0.2, s * 0.17, s * 0.4, s * 0.035);
      for (let i = 0; i < 4; i++) circ(ctx, Math.sin(t / 500 + i * 1.7) * s * 0.14, Math.cos(t / 430 + i * 2.1) * s * 0.14 + s * 0.05, s * 0.018, "#efe6a8");
      break;
    }
    case "warden": {
      // a brass block on piston legs with one lens for an eye, a gear on its shoulder, a clamp arm, and the hive in its seams
      ctx.save(); ctx.scale(1.75, 1.75);
      ctx.translate(0, Math.floor(t / 500) % 2 ? 0 : s * 0.008); // it moves in ticks, not breaths
      ctx.strokeStyle = "#3a2a12"; ctx.lineWidth = s * 0.06; ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (const k of [-1, 1]) { ctx.beginPath(); ctx.moveTo(k * s * 0.12, s * 0.14); ctx.lineTo(k * s * 0.2, s * 0.26); ctx.lineTo(k * s * 0.14, s * 0.36); ctx.stroke(); }
      const bg = ctx.createLinearGradient(-s * 0.26, -s * 0.3, s * 0.26, s * 0.2);
      bg.addColorStop(0, "#d0a040"); bg.addColorStop(0.5, "#9a6e22"); bg.addColorStop(1, "#5a3c10");
      ctx.fillStyle = bg; ctx.strokeStyle = "#1a1006"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-s * 0.26, -s * 0.32, s * 0.52, s * 0.5, s * 0.06); ctx.fill(); ctx.stroke();
      for (const [rx, ry] of [[-0.21, -0.27], [0.21, -0.27], [-0.21, 0.13], [0.21, 0.13]]) circ(ctx, s * rx, s * ry, s * 0.018, "#e8c878");
      circ(ctx, face * s * 0.03, -s * 0.1, s * 0.13, "#1a1006", "#e8c878", 2);
      circ(ctx, face * s * 0.05, -s * 0.1, s * 0.075, "#ffcf7a");
      circ(ctx, face * s * 0.065, -s * 0.1, s * 0.03, "#1a1006");
      ctx.save(); ctx.translate(-face * s * 0.26, -s * 0.3); ctx.rotate(t / 700);
      ctx.fillStyle = "#b8862a"; for (let i = 0; i < 8; i++) { ctx.rotate(TAU / 8); ctx.fillRect(-s * 0.02, -s * 0.11, s * 0.04, s * 0.05); }
      circ(ctx, 0, 0, s * 0.075, "#b8862a", "#1a1006", 1.5); circ(ctx, 0, 0, s * 0.025, "#1a1006");
      ctx.restore();
      ctx.strokeStyle = "#6a4a1c"; ctx.lineWidth = s * 0.05;
      ctx.beginPath(); ctx.moveTo(face * s * 0.26, -s * 0.02); ctx.lineTo(face * s * 0.4, s * 0.04); ctx.stroke();
      ctx.lineWidth = s * 0.035;
      ctx.beginPath(); ctx.moveTo(face * s * 0.47, -s * 0.04); ctx.lineTo(face * s * 0.4, s * 0.04); ctx.lineTo(face * s * 0.47, s * 0.12); ctx.stroke();
      ctx.strokeStyle = "#9be04a"; ctx.lineWidth = s * 0.02; // the crack the hive got in by
      ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.0); ctx.lineTo(-s * 0.08, s * 0.07); ctx.lineTo(-s * 0.14, s * 0.16); ctx.stroke();
      for (let i = 0; i < 5; i++) circ(ctx, -s * 0.12 + Math.sin(t / 360 + i * 1.3) * s * 0.1, s * 0.09 + Math.cos(t / 300 + i * 1.9) * s * 0.06, s * 0.02, "#efe6a8");
      ctx.restore();
      break;
    }
    case "drone": {
      // a brass ball on two legs with a green lens and a spinning saw
      ctx.strokeStyle = "#3a2a12"; ctx.lineWidth = s * 0.045; ctx.lineCap = "round";
      const step = Math.sin(t / 160 + ph * 6) * s * 0.03;
      for (const k of [-1, 1]) { ctx.beginPath(); ctx.moveTo(k * s * 0.1, s * 0.12); ctx.lineTo(k * s * 0.18, s * 0.3 + k * step); ctx.stroke(); }
      circ(ctx, 0, 0, s * 0.2, "#a87a26", "#1a1006", 2);
      circ(ctx, face * s * 0.05, -s * 0.02, s * 0.09, "#1a1006", "#e8c878", 1.5);
      circ(ctx, face * s * 0.07, -s * 0.02, s * 0.045, "#9be04a");
      ctx.strokeStyle = "#6a4a1c"; ctx.lineWidth = s * 0.04;
      ctx.beginPath(); ctx.moveTo(face * s * 0.16, s * 0.06); ctx.lineTo(face * s * 0.3, s * 0.02); ctx.stroke();
      ctx.save(); ctx.translate(face * s * 0.33, s * 0.02); ctx.rotate(t / 60);
      ctx.fillStyle = "#d8d0c0";
      for (let i = 0; i < 6; i++) { ctx.rotate(TAU / 6); ctx.beginPath(); ctx.moveTo(-s * 0.012, -s * 0.03); ctx.lineTo(s * 0.012, -s * 0.085); ctx.lineTo(s * 0.03, -s * 0.03); ctx.fill(); }
      circ(ctx, 0, 0, s * 0.04, "#d8d0c0", "#1a1006", 1);
      ctx.restore();
      break;
    }
    case "commodore": case "gunCrew": {
      // the Commodore: a long red coat, a plumed hat, a sabre; a gun crew: a gun barrel and a powder-blackened sailor
      const com = templ === "commodore";
      if (!com) { ctx.fillStyle = "#2a2622"; ctx.strokeStyle = "#0a0806"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(-s * 0.36, s * 0.06, s * 0.5, s * 0.16, s * 0.06); ctx.fill(); ctx.stroke(); circ(ctx, -s * 0.36, s * 0.14, s * 0.07, "#14110e"); }
      ctx.fillStyle = com ? "#8a1a16" : "#4a4238"; ctx.strokeStyle = "#140c06"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-s * 0.17, -s * 0.08); ctx.lineTo(-s * (com ? 0.26 : 0.18), s * 0.34); ctx.lineTo(s * (com ? 0.26 : 0.18), s * 0.34); ctx.lineTo(s * 0.17, -s * 0.08); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (com) { ctx.strokeStyle = "#e0b84a"; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(0, -s * 0.06); ctx.lineTo(0, s * 0.32); ctx.stroke(); }
      circ(ctx, face * s * 0.02, -s * 0.18, s * 0.11, "#c9966a", "#3a2416", 1);
      ctx.fillStyle = com ? "#14100c" : "#5a2a1e"; ctx.beginPath();
      if (com) { ctx.moveTo(-s * 0.26, -s * 0.22); ctx.quadraticCurveTo(0, -s * 0.46, s * 0.26, -s * 0.22); ctx.quadraticCurveTo(0, -s * 0.28, -s * 0.26, -s * 0.22); ctx.fill(); ctx.strokeStyle = "#e8e0d0"; ctx.lineWidth = s * 0.04; ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.32); ctx.quadraticCurveTo(-s * 0.3, -s * 0.48, -s * 0.36, -s * 0.3); ctx.stroke(); }
      else { ctx.arc(face * s * 0.02, -s * 0.2, s * 0.115, Math.PI, 0); ctx.fill(); }
      circ(ctx, face * s * 0.06, -s * 0.18, s * 0.014, "#140c06");
      if (com) { ctx.strokeStyle = "#dfe4ea"; ctx.lineWidth = s * 0.04; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(face * s * 0.2, s * 0.12); ctx.quadraticCurveTo(face * s * 0.4, -s * 0.02, face * s * 0.38, -s * 0.3); ctx.stroke(); }
      break;
    }
    case "efreet": {
      // a genie of fire: a broad bare chest the colour of a forge, horns, and a body that ends in flame
      const fl = Math.sin(t / 120 + o.ph * 5) * 0.04;
      for (const [c, w] of [["#c8401a", 1], ["#ff8a3a", 0.7], ["#ffe27a", 0.38]] as [string, number][]) {
        ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-s * 0.12 * w, s * 0.05); ctx.quadraticCurveTo(-s * 0.2 * w, s * 0.3, (fl * 2) * s, s * 0.42); ctx.quadraticCurveTo(s * 0.2 * w, s * 0.3, s * 0.12 * w, s * 0.05); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = "#a8341a"; ctx.strokeStyle = "#2a0804"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * 0.1); ctx.quadraticCurveTo(0, -s * 0.2, s * 0.3, -s * 0.1); ctx.lineTo(s * 0.16, s * 0.1); ctx.lineTo(-s * 0.16, s * 0.1); ctx.closePath(); ctx.fill(); ctx.stroke();
      circ(ctx, 0, -s * 0.24, s * 0.12, "#c84a22", "#2a0804", 1.5);
      ctx.strokeStyle = "#1a0c08"; ctx.lineWidth = s * 0.04; ctx.lineCap = "round";
      for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * s * 0.08, -s * 0.32); ctx.quadraticCurveTo(sd * s * 0.2, -s * 0.42, sd * s * 0.16, -s * 0.5); ctx.stroke(); }
      circ(ctx, -s * 0.045, -s * 0.25, s * 0.022, "#fff2a0"); circ(ctx, s * 0.045, -s * 0.25, s * 0.022, "#fff2a0");
      ctx.strokeStyle = "#e8d8a0"; ctx.lineWidth = s * 0.035; ctx.beginPath(); ctx.moveTo(face * s * 0.3, -s * 0.08); ctx.quadraticCurveTo(face * s * 0.46, -s * 0.24, face * s * 0.38, -s * 0.42); ctx.stroke();
      break;
    }
    case "pirate": case "musketeer": case "harpooner": case "grenadier": case "captain": {
      const cap = templ === "captain";
      const coat = cap ? "#7a1f1c" : templ === "musketeer" ? "#3a4a5a" : templ === "harpooner" ? "#4a5a3a" : templ === "grenadier" ? "#5a4a2a" : "#6a5a44";
      ctx.fillStyle = coat; ctx.strokeStyle = "#140c06"; ctx.lineWidth = 1.5; // coat
      ctx.beginPath(); ctx.moveTo(-s * 0.16, -s * 0.08); ctx.lineTo(-s * 0.2, s * 0.3); ctx.lineTo(s * 0.2, s * 0.3); ctx.lineTo(s * 0.16, -s * 0.08); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#c9a24a"; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(-s * 0.18, s * 0.1); ctx.lineTo(s * 0.18, s * 0.1); ctx.stroke(); // sash
      circ(ctx, face * s * 0.02, -s * 0.18, s * 0.11, "#c9966a", "#3a2416", 1); // face
      ctx.fillStyle = cap ? "#1a1210" : "#8a2a22"; ctx.beginPath(); // a headscarf, or the captain's hat
      if (cap) { ctx.moveTo(-s * 0.22, -s * 0.22); ctx.quadraticCurveTo(0, -s * 0.42, s * 0.22, -s * 0.22); ctx.quadraticCurveTo(0, -s * 0.27, -s * 0.22, -s * 0.22); }
      else { ctx.arc(face * s * 0.02, -s * 0.2, s * 0.115, Math.PI, 0); ctx.lineTo(face * -s * 0.18, -s * 0.14); }
      ctx.fill();
      circ(ctx, face * s * 0.06, -s * 0.18, s * 0.014, "#140c06");
      ctx.strokeStyle = "#cfd4da"; ctx.lineWidth = s * 0.035; ctx.lineCap = "round"; ctx.beginPath(); // what they carry
      if (templ === "musketeer") { ctx.strokeStyle = "#3a2a1a"; ctx.moveTo(face * s * 0.05, s * 0.05); ctx.lineTo(face * s * 0.36, -s * 0.08); }
      else if (templ === "harpooner") { ctx.moveTo(face * s * 0.24, s * 0.3); ctx.lineTo(face * s * 0.24, -s * 0.36); ctx.lineTo(face * s * 0.19, -s * 0.28); ctx.moveTo(face * s * 0.24, -s * 0.36); ctx.lineTo(face * s * 0.29, -s * 0.28); }
      else if (templ === "grenadier") { ctx.stroke(); circ(ctx, face * s * 0.26, s * 0.02, s * 0.07, "#1a1a1e", "#000", 1); ctx.strokeStyle = "#ffb040"; ctx.lineWidth = s * 0.02; ctx.beginPath(); ctx.moveTo(face * s * 0.26, -s * 0.05); ctx.lineTo(face * s * 0.3, -s * 0.12); }
      else { ctx.moveTo(face * s * 0.18, s * 0.08); ctx.quadraticCurveTo(face * s * 0.36, -s * 0.02, face * s * 0.34, -s * 0.24); }
      ctx.stroke();
      break;
    }
    case "dustmephit": case "xorn": case "earthel": {
      // stone and grit: a winged scrap of dust, a barrel with a mouth on top, a heap of boulders with eyes
      const col = templ === "dustmephit" ? "#c9b38a" : templ === "xorn" ? "#6a5642" : "#8a7458";
      ctx.fillStyle = col; ctx.strokeStyle = "#1a140c"; ctx.lineWidth = 1.5;
      if (templ === "dustmephit") {
        for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * s * 0.06, -s * 0.05); ctx.lineTo(sd * s * 0.36, -s * 0.26 + Math.sin(t / 140 + o.ph) * s * 0.04); ctx.lineTo(sd * s * 0.24, s * 0.06); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        circ(ctx, 0, 0, s * 0.14, col, "#1a140c", 1.5);
      } else {
        const k = templ === "earthel" ? 1.25 : 1;
        ctx.beginPath(); ctx.moveTo(-s * 0.2 * k, s * 0.28); ctx.lineTo(-s * 0.24 * k, -s * 0.05); ctx.lineTo(-s * 0.1 * k, -s * 0.24 * k); ctx.lineTo(s * 0.12 * k, -s * 0.24 * k); ctx.lineTo(s * 0.24 * k, -s * 0.02); ctx.lineTo(s * 0.2 * k, s * 0.28); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (templ === "xorn") { ctx.fillStyle = "#1a0c08"; ctx.beginPath(); ctx.ellipse(0, -s * 0.2, s * 0.1, s * 0.05, 0, 0, TAU); ctx.fill(); }
      }
      circ(ctx, -s * 0.05, -s * 0.03, s * 0.022, "#ffd27a"); circ(ctx, s * 0.05, -s * 0.03, s * 0.022, "#ffd27a");
      break;
    }
    case "magmin": case "fireel": case "salamander": {
      // fire: a tongue of flame that flickers, taller for the elemental; the salamander has a coil and a spear
      const k = templ === "fireel" ? 1.3 : templ === "magmin" ? 0.8 : 1, fl = Math.sin(t / 110 + o.ph * 5) * 0.04;
      if (templ === "salamander") { ctx.strokeStyle = "#a83a1a"; ctx.lineWidth = s * 0.09; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-s * 0.05, s * 0.1); ctx.quadraticCurveTo(-s * 0.34, s * 0.34, s * 0.2, s * 0.28); ctx.stroke(); }
      for (const [c, w] of [["#c8401a", 1], ["#ff8a3a", 0.72], ["#ffe27a", 0.4]] as [string, number][]) {
        ctx.fillStyle = templ === "magmin" && w === 1 ? "#2a1a14" : c;
        ctx.beginPath(); ctx.moveTo(-s * 0.2 * k * w, s * 0.26); ctx.quadraticCurveTo(-s * 0.26 * k * w, -s * 0.02, (fl - 0.02) * s, -s * 0.34 * k * w); ctx.quadraticCurveTo(s * 0.26 * k * w, -s * 0.02, s * 0.2 * k * w, s * 0.26); ctx.closePath(); ctx.fill();
      }
      circ(ctx, -s * 0.05, -s * 0.02, s * 0.02, "#fff"); circ(ctx, s * 0.05, -s * 0.02, s * 0.02, "#fff");
      if (templ === "salamander") { ctx.strokeStyle = "#3a2a1a"; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(face * s * 0.24, s * 0.3); ctx.lineTo(face * s * 0.24, -s * 0.36); ctx.stroke(); circ(ctx, face * s * 0.24, -s * 0.36, s * 0.03, "#ffb040"); }
      break;
    }
    case "hydra": case "hatchling": case "yearling": {
      // a coiled body the colour of hot iron, and necks that sway: five for the parent, two for a yearling, one for its young
      const big = templ === "hydra", n = big ? 5 : templ === "yearling" ? 2 : 1, k = big ? 1.5 : templ === "yearling" ? 1.2 : 1;
      ctx.fillStyle = "#7a2a14"; ctx.strokeStyle = "#1a0804"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(0, s * 0.16 * k, s * 0.26 * k, s * 0.15 * k, 0, 0, TAU); ctx.fill(); ctx.stroke();
      for (let i = 0; i < n; i++) {
        const a = n === 1 ? 0 : (i / (n - 1) - 0.5) * 1.5, sway = Math.sin(t / 380 + i * 1.7 + o.ph) * 0.12;
        const hx = Math.sin(a + sway) * s * 0.34 * k, hy = -s * (0.1 + 0.26 * Math.cos(a)) * k;
        ctx.strokeStyle = "#9a3418"; ctx.lineWidth = s * 0.075 * k; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(Math.sin(a) * s * 0.1 * k, s * 0.1 * k); ctx.quadraticCurveTo(Math.sin(a) * s * 0.3 * k, -s * 0.05 * k, hx, hy); ctx.stroke();
        circ(ctx, hx, hy, s * 0.065 * k, "#c8481c", "#1a0804", 1);
        circ(ctx, hx + face * s * 0.02 * k, hy - s * 0.01 * k, s * 0.016 * k, "#ffe27a");
      }
      break;
    }
    case "entheranax": case "blueWyrmling": {
      // a blue dragon (drawn until there is a picture): a horned head on a long neck, scales catching the light
      const k = templ === "entheranax" ? 1.2 : 0.78;
      const bg = ctx.createLinearGradient(-s * 0.3 * k, -s * 0.3 * k, s * 0.3 * k, s * 0.3 * k);
      bg.addColorStop(0, "#7cc4ff"); bg.addColorStop(0.5, "#2a6ab8"); bg.addColorStop(1, "#0e2a52");
      ctx.fillStyle = bg; ctx.strokeStyle = "#06121f"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(-face * s * 0.08 * k, s * 0.12 * k, s * 0.26 * k, s * 0.17 * k, 0, 0, TAU); ctx.fill(); ctx.stroke(); // body
      for (const sd of [-1, 1]) { // wings folded
        ctx.fillStyle = "#1c4a86"; ctx.beginPath(); ctx.moveTo(-face * s * 0.05 * k, s * 0.02 * k); ctx.lineTo(-face * s * (0.32 + 0.06 * sd) * k, -s * (0.22 + 0.06 * sd) * k); ctx.lineTo(-face * s * 0.24 * k, s * 0.12 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.strokeStyle = bg; ctx.lineWidth = s * 0.11 * k; ctx.lineCap = "round"; // neck
      ctx.beginPath(); ctx.moveTo(face * s * 0.05 * k, s * 0.06 * k); ctx.quadraticCurveTo(face * s * 0.2 * k, -s * 0.06 * k, face * s * 0.2 * k, -s * 0.2 * k); ctx.stroke();
      ctx.fillStyle = "#3a86d8"; ctx.strokeStyle = "#06121f"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(face * s * 0.26 * k, -s * 0.24 * k, s * 0.13 * k, s * 0.08 * k, face * 0.2, 0, TAU); ctx.fill(); ctx.stroke(); // head
      ctx.fillStyle = "#e8e0c8"; ctx.beginPath(); ctx.moveTo(face * s * 0.2 * k, -s * 0.3 * k); ctx.lineTo(face * s * 0.27 * k, -s * 0.42 * k); ctx.lineTo(face * s * 0.26 * k, -s * 0.3 * k); ctx.fill(); // the horn on his snout
      circ(ctx, face * s * 0.27 * k, -s * 0.26 * k, s * 0.022 * k, "#ffe27a");
      break;
    }
    case "scaleKobold": case "scaleFanatic": {
      // the Brotherhood of the Scale: a blue robe, a scaled head, a spear or a glaive
      const k = templ === "scaleFanatic" ? 1.05 : 0.72;
      ctx.fillStyle = "#24427a"; ctx.strokeStyle = "#0a1220"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-s * 0.15 * k, -s * 0.06 * k); ctx.lineTo(-s * 0.2 * k, s * 0.32 * k); ctx.lineTo(s * 0.2 * k, s * 0.32 * k); ctx.lineTo(s * 0.15 * k, -s * 0.06 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
      circ(ctx, face * s * 0.03 * k, -s * 0.17 * k, s * 0.11 * k, templ === "scaleFanatic" ? "#3a78c0" : "#7a6a4a", "#0a1220", 1.5);
      ctx.fillStyle = templ === "scaleFanatic" ? "#3a78c0" : "#7a6a4a"; ctx.beginPath(); ctx.moveTo(face * s * 0.08 * k, -s * 0.2 * k); ctx.lineTo(face * s * 0.2 * k, -s * 0.15 * k); ctx.lineTo(face * s * 0.08 * k, -s * 0.11 * k); ctx.fill(); // snout
      circ(ctx, face * s * 0.08 * k, -s * 0.19 * k, s * 0.018 * k, "#ffe27a");
      ctx.strokeStyle = "#8a6a3a"; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(face * s * 0.22, s * 0.3 * k); ctx.lineTo(face * s * 0.3, -s * 0.36 * k); ctx.stroke();
      ctx.fillStyle = "#d8d8e0"; ctx.beginPath(); ctx.moveTo(face * s * 0.3, -s * 0.36 * k); ctx.lineTo(face * s * (templ === "scaleFanatic" ? 0.4 : 0.34), -s * 0.46 * k); ctx.lineTo(face * s * 0.27, -s * 0.42 * k); ctx.fill();
      break;
    }
    case "arcSentinel": {
      // an Arcanomechanic Sentinel: an iron giant with a brass-bound eye and a blade as long as itself
      ctx.fillStyle = "#4a4e56"; ctx.strokeStyle = "#0c0e12"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-s * 0.24, -s * 0.18, s * 0.48, s * 0.5, s * 0.05); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#5a606a"; ctx.beginPath(); ctx.roundRect(-s * 0.14, -s * 0.4, s * 0.28, s * 0.22, s * 0.04); ctx.fill(); ctx.stroke();
      circ(ctx, face * s * 0.04, -s * 0.29, s * 0.06, "#1a1006", "#c9a24a", 1.5);
      circ(ctx, face * s * 0.04, -s * 0.29, s * 0.032, "#8fd8ff");
      for (const [rx, ry] of [[-0.19, -0.13], [0.19, -0.13], [-0.19, 0.27], [0.19, 0.27]]) circ(ctx, s * rx, s * ry, s * 0.02, "#c9a24a");
      ctx.strokeStyle = "#dfe4ea"; ctx.lineWidth = s * 0.05; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(face * s * 0.28, s * 0.3); ctx.lineTo(face * s * 0.42, -s * 0.46); ctx.stroke();
      break;
    }
    case "auditor": {
      // the hive's assessor: a great pale head hanging in the air, hollow-eyed, and ten tentacles out of the back of
      // it that never stop moving, each ending in a small head of its own with a ray's colour in its eyes
      ctx.save(); ctx.scale(1.8, 1.8);
      const fl = Math.sin(t / 600) * s * 0.03;
      ctx.translate(0, -s * 0.04 + fl); // it floats
      const RAYS = ["#e79bff", "#e8e3d0", "#b07cff", "#8fb24a", "#7d5aa8", "#cfe8ff", "#9bb8ff", "#c9a25a", "#9be04a", "#d24a6a"];
      for (let i = 0; i < 10; i++) {
        // (fanned out round the back and the top of the head, the two ends of the fan hanging lowest)
        const a = Math.PI * 0.14 - (i / 9) * Math.PI * 1.28, sw = Math.sin(t / 380 + i * 1.3) * 0.14;
        const reach = s * (0.42 + (i % 3) * 0.04);
        const x0 = Math.cos(a) * s * 0.2, y0 = Math.sin(a) * s * 0.22;
        const x1 = Math.cos(a + sw) * reach, y1 = Math.sin(a + sw) * reach;
        ctx.strokeStyle = "#6b5a4a"; ctx.lineWidth = s * 0.04; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2 + Math.sin(t / 300 + i) * s * 0.06, (y0 + y1) / 2 + Math.cos(t / 340 + i) * s * 0.03, x1, y1); ctx.stroke();
        // the lesser head: a small pale face, two lit eyes and a mouth
        ctx.fillStyle = "#d8cdb8"; ctx.strokeStyle = "#1c1612"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(x1, y1, s * 0.042, s * 0.052, 0, 0, TAU); ctx.fill(); ctx.stroke();
        circ(ctx, x1 - s * 0.016, y1 - s * 0.008, s * 0.011, RAYS[i]);
        circ(ctx, x1 + s * 0.016, y1 - s * 0.008, s * 0.011, RAYS[i]);
        ctx.fillStyle = "#1c1612"; ctx.fillRect(x1 - s * 0.012, y1 + s * 0.022, s * 0.024, s * 0.006);
      }
      // the great head: a long pale face, taller than it is wide, a heavy brow of chitin, and no neck under it
      ctx.fillStyle = "#cfc3ab"; ctx.strokeStyle = "#1c1612"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.21, s * 0.27, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#8a6a3a"; // the brow
      ctx.beginPath(); ctx.ellipse(0, -s * 0.17, s * 0.19, s * 0.09, 0, Math.PI, TAU); ctx.fill();
      for (const e of [-1, 1]) { // hollow sockets, and the hive's green a long way down in them
        ctx.fillStyle = "#14100c"; ctx.beginPath(); ctx.ellipse(e * s * 0.085 + face * s * 0.012, -s * 0.05, s * 0.05, s * 0.04, e * 0.25, 0, TAU); ctx.fill();
        circ(ctx, e * s * 0.085 + face * s * 0.024, -s * 0.05, s * 0.018, "#9be04a");
      }
      ctx.strokeStyle = "#5a4a3a"; ctx.lineWidth = s * 0.012; // the nose: two slits
      ctx.beginPath(); ctx.moveTo(-s * 0.014 + face * s * 0.012, s * 0.03); ctx.lineTo(-s * 0.014 + face * s * 0.012, s * 0.07); ctx.moveTo(s * 0.014 + face * s * 0.012, s * 0.03); ctx.lineTo(s * 0.014 + face * s * 0.012, s * 0.07); ctx.stroke();
      ctx.fillStyle = "#1a0a0a"; ctx.beginPath(); ctx.ellipse(face * s * 0.012, s * 0.15, s * 0.1, s * 0.03 + Math.abs(Math.sin(t / 700)) * s * 0.02, 0, 0, TAU); ctx.fill(); // the maw
      ctx.fillStyle = "#efe6a8";
      for (let i = 0; i < 5; i++) { const tx = face * s * 0.012 - s * 0.072 + i * s * 0.036; ctx.beginPath(); ctx.moveTo(tx - s * 0.012, s * 0.125); ctx.lineTo(tx + s * 0.012, s * 0.125); ctx.lineTo(tx, s * 0.165); ctx.fill(); }
      ctx.restore();
      break;
    }
    default:
      circ(ctx, 0, 0, s * 0.3, "#888");
  }
  ctx.restore();
}

/**
 * The floor layer of a place under the open sky: the Dune Sea everywhere, ships' decks as planked shapes with a hull
 * line and a shadow on the sand, and what stands on them (boilers, a wheelhouse, a mast) as dark brass blocks. Edges
 * are crisp: this is carpentry, not a cave. Pictures from the art folder are used when they are there
 * (dunesea.jpg, floor_deck.jpg, wall_deck.jpg); otherwise everything is drawn.
 */
function drawSurfaceBase(b: CanvasRenderingContext2D, room: NonNullable<View["room"]>, ts: number) {
  // (glass is fused sand: the decks and the rock are drawn round it as round the sea, and the glass goes on top)
  const tiles = room.tiles.replace(/g/g, "d"), W = room.w * ts, H = room.h * ts;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= room.w || y >= room.h ? "d" : tiles[y * room.w + x]);
  const fillPic = (pic: HTMLImageElement, across: number) => {
    const p = b.createPattern(pic, "repeat")!;
    const sc = (ts * across) / pic.naturalWidth;
    p.setTransform(new DOMMatrix().scale(sc, sc));
    b.fillStyle = p; b.fillRect(0, 0, W, H);
  };
  // 1. the Dune Sea
  const sea = ART.get("dunesea");
  if (sea) fillPic(sea, 8);
  else {
    const g = b.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#c8a469"); g.addColorStop(0.5, "#b89058"); g.addColorStop(1, "#a37c47");
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    b.lineWidth = Math.max(1, ts * 0.05);
    for (let i = 0; i < room.h * 3; i++) { // long wind ripples
      const y0 = ((i + 0.5) * ts) / 3;
      b.strokeStyle = i % 2 ? "rgba(90,60,25,0.20)" : "rgba(255,235,190,0.16)";
      b.beginPath();
      for (let x = 0; x <= W; x += ts / 2) { const yy = y0 + Math.sin(x / (ts * 1.7) + i * 1.3) * ts * 0.13; if (x === 0) b.moveTo(x, yy); else b.lineTo(x, yy); }
      b.stroke();
    }
  }
  if (SITES[siteOfRoom(room.name) ?? ""]?.look === "rock") { drawRockBase(b, { ...room, tiles }, ts, fillPic); drawGlass(b, room, ts); return; }
  // 2. the decks: a shadow on the sand, then planks, then the hull line
  const deck = new Path2D();
  for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) if (at(x, y) !== "d") deck.rect(x * ts, y * ts, ts, ts);
  b.save();
  try { b.filter = `blur(${Math.max(2, ts * 0.28)}px)`; } catch {}
  b.translate(ts * 0.14, ts * 0.2); b.fillStyle = "rgba(45,25,6,0.6)"; b.fill(deck);
  b.restore(); b.filter = "none";
  b.save(); b.clip(deck);
  const planks = ART.get("floor_deck");
  if (planks) fillPic(planks, 5);
  else {
    b.fillStyle = "#6b4a2b"; b.fillRect(0, 0, W, H);
    const ph = ts / 3; // three planks to a tile, running fore and aft
    for (let i = 0; i < room.h * 3; i++) {
      b.fillStyle = ["#73502e", "#684829", "#6f4c2c", "#614327"][Math.floor(hash(i, 3) * 4)];
      b.fillRect(0, i * ph, W, ph);
      b.fillStyle = "rgba(20,10,2,0.55)"; b.fillRect(0, i * ph, W, Math.max(1, ts * 0.03)); // seam
      for (let x = Math.floor(hash(i, 9) * 4); x < room.w; x += 4) b.fillRect(x * ts + ts * hash(i, x), i * ph, Math.max(1, ts * 0.03), ph); // butt joints
    }
  }
  b.fillStyle = "rgba(10,5,0,0.16)"; b.fillRect(0, 0, W, H); // a little shade, so tokens and outlines read on it
  b.restore();
  b.lineJoin = "round";
  b.strokeStyle = "#241408"; b.lineWidth = Math.max(3, ts * 0.16); b.stroke(deck);
  b.strokeStyle = "#b08a4a"; b.lineWidth = Math.max(1, ts * 0.045); b.stroke(deck); // brass trim on the rail
  // 3. what stands on a deck, and the faint grid
  const brass = ART.get("wall_deck");
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      const c = tiles[y * room.w + x], px = x * ts, py = y * ts, h = hash(x, y, 61);
      if (c === "d") continue;
      if (c === "w" || c === "c") {
        b.save(); b.beginPath(); b.rect(px, py, ts, ts); b.clip();
        if (brass) fillPic(brass, 4);
        else {
          const g = b.createLinearGradient(px, py, px + ts, py + ts);
          g.addColorStop(0, "#6a5230"); g.addColorStop(0.5, "#4a381f"); g.addColorStop(1, "#2e2212");
          b.fillStyle = g; b.fillRect(px, py, ts, ts);
        }
        b.restore();
        const edge = (dx: number, dy: number) => at(x + dx, y + dy) !== "w" && at(x + dx, y + dy) !== "c";
        b.strokeStyle = "#1a1006"; b.lineWidth = Math.max(2, ts * 0.09); b.beginPath(); // a dark edge wherever the block ends
        if (edge(0, -1)) { b.moveTo(px, py); b.lineTo(px + ts, py); }
        if (edge(0, 1)) { b.moveTo(px, py + ts); b.lineTo(px + ts, py + ts); }
        if (edge(-1, 0)) { b.moveTo(px, py); b.lineTo(px, py + ts); }
        if (edge(1, 0)) { b.moveTo(px + ts, py); b.lineTo(px + ts, py + ts); }
        b.stroke();
        b.fillStyle = "rgba(230,190,110,0.75)"; // rivets
        for (const [rx, ry] of [[0.18, 0.18], [0.82, 0.18], [0.18, 0.82], [0.82, 0.82]]) { b.beginPath(); b.arc(px + ts * rx, py + ts * ry, Math.max(1, ts * 0.045), 0, TAU); b.fill(); }
        continue;
      }
      b.strokeStyle = "rgba(0,0,0,0.2)"; b.lineWidth = 1; b.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1); // tactical grid
      if (c === "r") { // cargo: a lashed crate
        const m = ts * 0.14;
        b.fillStyle = "rgba(0,0,0,0.4)"; b.fillRect(px + m + ts * 0.06, py + m + ts * 0.08, ts - m * 2, ts - m * 2);
        b.fillStyle = h > 0.5 ? "#8a6a3c" : "#7a5c34"; b.fillRect(px + m, py + m, ts - m * 2, ts - m * 2);
        b.strokeStyle = "#2a1a0a"; b.lineWidth = Math.max(1.5, ts * 0.06); b.strokeRect(px + m, py + m, ts - m * 2, ts - m * 2);
        b.beginPath(); b.moveTo(px + m, py + m); b.lineTo(px + ts - m, py + ts - m); b.moveTo(px + ts - m, py + m); b.lineTo(px + m, py + ts - m); b.stroke();
      } else if (c === "m") { // a hatch: where more of them come up from below
        const m = ts * 0.12;
        b.fillStyle = "#0c0704"; b.fillRect(px + m, py + m, ts - m * 2, ts - m * 2);
        b.strokeStyle = "#b08a4a"; b.lineWidth = Math.max(1.5, ts * 0.07); b.strokeRect(px + m, py + m, ts - m * 2, ts - m * 2);
        b.strokeStyle = "#5a4326"; b.lineWidth = Math.max(1, ts * 0.05); b.beginPath(); // a ladder going down
        b.moveTo(px + ts * 0.38, py + m); b.lineTo(px + ts * 0.38, py + ts - m); b.moveTo(px + ts * 0.62, py + m); b.lineTo(px + ts * 0.62, py + ts - m);
        for (const k of [0.32, 0.5, 0.68]) { b.moveTo(px + ts * 0.38, py + ts * k); b.lineTo(px + ts * 0.62, py + ts * k); }
        b.stroke();
      }
    }
  drawGlass(b, room, ts);
}

/** Open sand a blue dragon's lightning fused: a pale sheet of glass, cracked, with a glint on it. */
function drawGlass(b: CanvasRenderingContext2D, room: NonNullable<View["room"]>, ts: number) {
  for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
    if (room.tiles[y * room.w + x] !== "g") continue;
    const px = x * ts, py = y * ts;
    const gr = b.createLinearGradient(px, py, px + ts, py + ts);
    gr.addColorStop(0, "rgba(220,240,255,0.78)"); gr.addColorStop(0.5, "rgba(150,190,215,0.72)"); gr.addColorStop(1, "rgba(90,120,150,0.78)");
    b.fillStyle = gr; b.fillRect(px, py, ts, ts);
    b.strokeStyle = "rgba(255,255,255,0.55)"; b.lineWidth = Math.max(1, ts * 0.03); b.beginPath();
    for (let i = 0; i < 3; i++) { // cracks
      const sx = px + ts * hash(x, y, 200 + i), sy = py + ts * hash(x, y, 210 + i);
      b.moveTo(sx, sy); b.lineTo(sx + ts * (hash(x, y, 220 + i) - 0.5) * 0.7, sy + ts * (hash(x, y, 230 + i) - 0.5) * 0.7);
    }
    b.stroke();
    b.strokeStyle = "rgba(40,60,80,0.35)"; b.lineWidth = 1; b.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1);
  }
}

/**
 * An outcropping: bare rock standing a little proud of the Dune Sea, with its edge worn and the sand drifted up
 * against it; boulders as dark stone, loose scree, and the fissures things come up through glowing from below.
 * Pictures from the art folder when they are there (floor_rock.jpg, wall_rock.jpg); otherwise drawn.
 */
function drawRockBase(b: CanvasRenderingContext2D, room: NonNullable<View["room"]>, ts: number, fillPic: (pic: HTMLImageElement, across: number) => void) {
  const tiles = room.tiles, W = room.w * ts, H = room.h * ts;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= room.w || y >= room.h ? "d" : tiles[y * room.w + x]);
  // the rock's outline, with its corners knocked off wherever sand lies on both sides of one
  const rock = new Path2D();
  const cut = ts * 0.3;
  for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
    if (at(x, y) === "d") continue;
    const px = x * ts, py = y * ts;
    const n = at(x, y - 1) === "d", s = at(x, y + 1) === "d", w = at(x - 1, y) === "d", e = at(x + 1, y) === "d";
    rock.moveTo(px + (n && w ? cut : 0), py);
    rock.lineTo(px + ts - (n && e ? cut : 0), py);
    if (n && e) rock.lineTo(px + ts, py + cut);
    rock.lineTo(px + ts, py + ts - (s && e ? cut : 0));
    if (s && e) rock.lineTo(px + ts - cut, py + ts);
    rock.lineTo(px + (s && w ? cut : 0), py + ts);
    if (s && w) rock.lineTo(px, py + ts - cut);
    rock.lineTo(px, py + (n && w ? cut : 0));
    rock.closePath();
  }
  b.save();
  try { b.filter = `blur(${Math.max(2, ts * 0.3)}px)`; } catch {}
  b.translate(ts * 0.16, ts * 0.22); b.fillStyle = "rgba(40,22,6,0.65)"; b.fill(rock); // its shadow on the sand
  b.restore(); b.filter = "none";
  b.save(); b.clip(rock);
  const ground = ART.get("floor_rock");
  if (ground) fillPic(ground, 6);
  else {
    b.fillStyle = "#7a6a56"; b.fillRect(0, 0, W, H);
    for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) { // mottled slabs and a crack here and there
      b.fillStyle = ["rgba(0,0,0,0.10)", "rgba(255,240,210,0.06)", "rgba(0,0,0,0.04)", "rgba(60,40,20,0.10)"][Math.floor(hash(x, y, 21) * 4)];
      b.fillRect(x * ts, y * ts, ts, ts);
      if (hash(x, y, 22) > 0.72) { b.strokeStyle = "rgba(20,12,6,0.45)"; b.lineWidth = Math.max(1, ts * 0.03); b.beginPath(); b.moveTo(x * ts + ts * hash(x, y, 23), y * ts); b.lineTo(x * ts + ts * hash(x, y, 24), y * ts + ts); b.stroke(); }
    }
  }
  b.fillStyle = "rgba(38,26,16,0.34)"; b.fillRect(0, 0, W, H); // darker than the sand round it, so the shore reads at a glance
  b.restore();
  b.lineJoin = "round";
  b.strokeStyle = "#1c120a"; b.lineWidth = Math.max(3, ts * 0.14); b.stroke(rock);
  b.strokeStyle = "rgba(232,201,138,0.5)"; b.lineWidth = Math.max(1, ts * 0.04); b.stroke(rock); // sand drifted against the edge
  const stone = ART.get("wall_rock");
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      const c = tiles[y * room.w + x], px = x * ts, py = y * ts, h = hash(x, y, 61);
      if (c === "d") continue;
      if (c === "w" || c === "c") { // a boulder: a rounded lump of darker stone with a shadow
        const m = ts * 0.06, rr = ts * 0.26;
        const lump = new Path2D();
        lump.roundRect(px + m, py + m, ts - m * 2, ts - m * 2, [rr * (0.7 + h * 0.6), rr * (1.3 - h * 0.6), rr * (0.8 + hash(x, y, 62) * 0.5), rr * (1.2 - hash(x, y, 62) * 0.5)]);
        b.fillStyle = "rgba(0,0,0,0.5)"; b.save(); b.translate(ts * 0.07, ts * 0.1); b.fill(lump); b.restore();
        b.save(); b.clip(lump);
        if (stone) fillPic(stone, 3);
        else { const g = b.createLinearGradient(px, py, px + ts, py + ts); g.addColorStop(0, "#5a5048"); g.addColorStop(1, "#2a2420"); b.fillStyle = g; b.fillRect(px, py, ts, ts); }
        const sh = b.createLinearGradient(px, py, px + ts, py + ts); sh.addColorStop(0, "rgba(255,240,210,0.16)"); sh.addColorStop(1, "rgba(0,0,0,0.4)");
        b.fillStyle = sh; b.fillRect(px, py, ts, ts);
        b.restore();
        b.strokeStyle = "#120c08"; b.lineWidth = Math.max(1.5, ts * 0.06); b.stroke(lump);
        continue;
      }
      b.strokeStyle = "rgba(0,0,0,0.2)"; b.lineWidth = 1; b.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1); // tactical grid
      if (c === "r") { // scree: loose stones (2 to cross)
        for (let i = 0; i < 6; i++) {
          const sx = px + ts * (0.18 + 0.64 * hash(x, y, 70 + i)), sy = py + ts * (0.2 + 0.6 * hash(x, y, 80 + i)), sr = ts * (0.07 + 0.07 * hash(x, y, 90 + i));
          b.fillStyle = "rgba(0,0,0,0.4)"; b.beginPath(); b.ellipse(sx + sr * 0.3, sy + sr * 0.4, sr, sr * 0.75, 0, 0, TAU); b.fill();
          b.fillStyle = ["#6a5e50", "#544a3e", "#7a6e5e"][i % 3]; b.beginPath(); b.ellipse(sx, sy, sr, sr * 0.75, hash(x, y, 95 + i) * 3, 0, TAU); b.fill();
          b.strokeStyle = "#1c140e"; b.lineWidth = 1; b.stroke();
        }
      } else if (c === "l") { // magma (the efreet's Rising Heat): molten rock under a black crust
        const mp = ART.get("magma");
        b.save(); b.beginPath(); b.rect(px, py, ts, ts); b.clip();
        if (mp) fillPic(mp, 4);
        else {
          const g = b.createRadialGradient(px + ts / 2, py + ts / 2, ts * 0.05, px + ts / 2, py + ts / 2, ts * 0.8);
          g.addColorStop(0, "#ffd060"); g.addColorStop(0.35, "#ff6a1a"); g.addColorStop(0.8, "#8a1c08"); g.addColorStop(1, "#3a0c04");
          b.fillStyle = g; b.fillRect(px, py, ts, ts);
          b.fillStyle = "#1a0c06"; // plates of crust floating on it
          for (let i = 0; i < 4; i++) {
            const cx = px + ts * (0.15 + 0.7 * hash(x, y, 130 + i)), cy = py + ts * (0.15 + 0.7 * hash(x, y, 140 + i)), cr = ts * (0.1 + 0.1 * hash(x, y, 150 + i));
            b.beginPath(); b.ellipse(cx, cy, cr, cr * 0.7, hash(x, y, 160 + i) * 3, 0, TAU); b.fill();
          }
        }
        b.restore();
      } else if (c === "m") { // a fissure: a crack with fire a long way down
        const gl = b.createRadialGradient(px + ts / 2, py + ts / 2, 1, px + ts / 2, py + ts / 2, ts * 0.75);
        gl.addColorStop(0, "rgba(255,130,40,0.55)"); gl.addColorStop(1, "rgba(255,130,40,0)");
        b.fillStyle = gl; b.fillRect(px - ts * 0.3, py - ts * 0.3, ts * 1.6, ts * 1.6);
        const crack = new Path2D();
        crack.moveTo(px + ts * 0.08, py + ts * 0.42); crack.lineTo(px + ts * 0.34, py + ts * 0.3); crack.lineTo(px + ts * 0.55, py + ts * 0.42); crack.lineTo(px + ts * 0.92, py + ts * 0.3);
        crack.lineTo(px + ts * 0.7, py + ts * 0.62); crack.lineTo(px + ts * 0.46, py + ts * 0.58); crack.lineTo(px + ts * 0.2, py + ts * 0.72); crack.closePath();
        b.fillStyle = "#0a0503"; b.fill(crack);
        b.strokeStyle = "#ff8a3a"; b.lineWidth = Math.max(1.5, ts * 0.05); b.stroke(crack);
      }
    }
}

// ------------------------------------------------------------------ main draw
export interface Ui {
  sel?: string | null;
  hover?: Pos | null;
  reach?: Map<number, number> | null;
  path?: Pos[] | null;
  range?: Set<number> | null;
  /** Setup: the squares the party may start on (drawn gold with a border). */
  startBox?: Set<number> | null;
  targets?: Set<number> | null;
  /** A spell's area. `square`: a square of tiles round the caster (auras, shouts) rather than a round blast. `side`: the
   *  caster's side, so friends can be told from foes. `mark`: whom to ring inside it. `warnFriends`: it hurts whoever
   *  stands in it, so friends inside get a warning instead of a ring. */
  aoe?: { center: Pos; radius: number; tiles?: Pos[]; square?: boolean; color?: string; side?: string; mark?: "all" | "friends" | "foes"; warnFriends?: boolean } | null;
  /** What the Clockwork Warden has announced: each instruction's locked tiles, painted until it runs. `slot` is its place in the order. */
  programs?: { tiles: Pos[]; label: string; slot: number }[] | null;
  placeLabel?: string | null;
  /** DM only: hidden heroes that the monster he has selected cannot notice from where it stands. They pulse red. */
  unseen?: Set<string> | null;
  dmFogDim?: boolean;
  myHeroId?: string | null;
  role?: string;
  /** Touch screens: the board pinched larger. `k` is how much larger, `tx`/`ty` where it has been dragged (screen pixels).
   *  Kept on screen here: drawing may nudge tx/ty so some of the room always covers the middle of the board. */
  zoom?: { k: number; tx: number; ty: number } | null;
}

export interface Layout { ts: number; ox: number; oy: number; w: number; h: number }

export function computeLayout(cw: number, ch: number, rw: number, rh: number, box?: { x0: number; y0: number; x1: number; y1: number }): Layout {
  // Zoom to the part of the room that has been discovered, so the board fills the screen.
  const b = box ?? { x0: 0, y0: 0, x1: rw, y1: rh };
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const ts = Math.max(12, Math.min(56, Math.floor(Math.min((cw - 16) / bw, (ch - 16) / bh))));
  return { ts, ox: Math.floor((cw - ts * bw) / 2 - b.x0 * ts), oy: Math.floor((ch - ts * bh) / 2 - b.y0 * ts), w: rw, h: rh };
}

/** The board as pinched on a touch screen: the fitted layout, scaled by z.k and moved by z.tx/z.ty. */
function zoomLayout(L: Layout, z: { k: number; tx: number; ty: number }, cw: number, ch: number, b: { x0: number; y0: number; x1: number; y1: number }): Layout {
  // (whole pixels: the figures are cached by size, and that cache is bounded)
  const ts = Math.max(L.ts, Math.round(L.ts * z.k)), k = ts / L.ts;
  let ox = z.tx + k * L.ox, oy = z.ty + k * L.oy;
  // the middle of the board must stay over the known part of the room, or a stray drag could lose the room off screen
  const fx = Math.min(cw / 2 - b.x0 * ts, Math.max(cw / 2 - b.x1 * ts, ox)), fy = Math.min(ch / 2 - b.y0 * ts, Math.max(ch / 2 - b.y1 * ts, oy));
  z.tx += fx - ox; z.ty += fy - oy;
  return { ...L, ts, ox: Math.round(fx), oy: Math.round(fy) };
}

function knownBox(room: NonNullable<View["room"]>) {
  let x0 = room.w, y0 = room.h, x1 = 0, y1 = 0;
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++)
      if (room.tiles[y * room.w + x] !== "?") { if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1; if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1; }
  if (x1 <= x0) return { x0: 0, y0: 0, x1: room.w, y1: room.h };
  const m = 2;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(room.w, x1 + m); y1 = Math.min(room.h, y1 + m);
  // keep at least a sensible minimum view so a tiny discovered area isn't absurdly zoomed
  const minW = 12, minH = 8;
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = Math.max(0, Math.floor(c - minW / 2)); x1 = Math.min(room.w, x0 + minW); }
  if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = Math.max(0, Math.floor(c - minH / 2)); y1 = Math.min(room.h, y0 + minH); }
  return { x0, y0, x1, y1 };
}

/** The Warden's instructions on the floor: the first amber, the second cold blue. */
export const PROGRAM_COL = ["#ffb347", "#6fd8ff"];
const STATUS_COL: Record<string, string> = {
  withdrawal: "#c8a040", burning: "#ff7a3a", slowed: "#7fd0ff", restrained: "#d9a8ff", frightened: "#ff8ad8", corroded: "#9be04a", guided: "#fff3a8",
  asleep: "#9bb8ff", charmed: "#e79bff", gazed: "#9be04a", frenzied: "#ff5a3a", raging: "#ff5a3a", heedless: "#ff8a5a", blooded: "#e04848",
  blessed: "#ffe066", haste: "#fff07a", frostbitten: "#9bdcff", blinded: "#c9b38a", prone: "#aaa", challenged: "#ffd25a", sunk: "#c9a060", revealed: "#8ee", rooted: "#8fe060",
};

export function draw(cv: HTMLCanvasElement, view: View | null, ui: Ui, t: number, dpr: number) {
  const ctx = cv.getContext("2d")!;
  const cw = cv.width / dpr, ch = cv.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#050403";
  ctx.fillRect(0, 0, cw, ch);
  if (!view || !view.room) {
    R.roomKey = ""; // back at the lobby or the map: the next room starts clean, even one with the same name (two fights on the same deck)
    drawAmbient(ctx, cw, ch, t);
    ctx.fillStyle = "#6a5d48";
    ctx.font = "20px Cinzel, Georgia";
    ctx.textAlign = "center";
    ctx.fillText("The hive waits.", cw / 2, ch / 2);
    return null;
  }
  const room = view.room;
  const box = knownBox(room);
  const L0 = computeLayout(cw, ch, room.w, room.h, box);
  const zoomed = !!ui.zoom && ui.zoom.k > 1.01;
  const L = zoomed ? zoomLayout(L0, ui.zoom!, cw, ch, box) : L0;
  const ts = L.ts;
  // The floor is one cached picture. Pinched larger it is drawn a little sharper, but never past 2x or 8192 px a side
  // (a tablet has little memory for canvases, and the floor of a big room at full zoom would not fit).
  const sharp = zoomed ? Math.max(1, Math.min(2, Math.round((L.ts / L0.ts) * 2) / 2, 8192 / (Math.max(room.w, room.h) * L0.ts * dpr))) : 1;
  ctx.save();
  if (R.shake.until > t) {
    const k = (R.shake.until - t) / 300;
    ctx.translate((Math.random() - 0.5) * R.shake.amount * k, (Math.random() - 0.5) * R.shake.amount * k);
  }
  ctx.translate(L.ox, L.oy);
  const tiles = room.tiles;
  const vis = new Set(room.visible);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= room.w || y >= room.h ? "w" : tiles[y * room.w + x]);
  const biome = biomeOf(room.name);
  ctx.drawImage(getBase(room, L0.ts, dpr * sharp), 0, 0, room.w * ts, room.h * ts);
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      const c = tiles[y * room.w + x];
      if (biome === "deck") {
        if (c === "d" && hash(x, y, 7) > 0.7) { // a streak of sand on the wind
          const k = (t / 2600 + hash(x, y, 8)) % 1;
          ctx.strokeStyle = `rgba(255,238,200,${0.26 * Math.sin(k * Math.PI)})`; ctx.lineWidth = Math.max(1, ts * 0.05); ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(x * ts + ts * (k * 1.4 - 0.2), y * ts + ts * (0.3 + 0.4 * hash(x, y, 9))); ctx.lineTo(x * ts + ts * (k * 1.4 + 0.25), y * ts + ts * (0.3 + 0.4 * hash(x, y, 9)) - ts * 0.05); ctx.stroke();
        }
        continue;
      }
      if (c === "q" || c === "a") drawTile(ctx, c, x, y, ts, t, (dx, dy) => at(x + dx, y + dy), true, !!liquidArt(c, biome));
      else if (c === "l") { // magma: a slow glow that rises and falls
        const cx = x * ts + ts / 2, cy = y * ts + ts / 2, k = 0.5 + 0.5 * Math.sin(t / 520 + hash(x, y, 9) * 12);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, ts * 0.75);
        g.addColorStop(0, `rgba(255,190,80,${0.18 + 0.26 * k})`); g.addColorStop(1, "rgba(255,90,20,0)");
        ctx.fillStyle = g; ctx.fillRect(cx - ts * 0.75, cy - ts * 0.75, ts * 1.5, ts * 1.5);
      }
      else if (c === "m") {
        if (!prop("mouth", biome)) drawTile(ctx, c, x, y, ts, t, (dx, dy) => at(x + dx, y + dy), true);
        else {
          // the painted mouth is in the floor layer; only its breath moves
          const cx = x * ts + ts / 2, cy = y * ts + ts / 2, k = 0.5 + 0.5 * Math.sin(t / 420 + hash(x, y) * 10);
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, ts * 0.42);
          g.addColorStop(0, `rgba(170,240,80,${0.1 + 0.22 * k})`); g.addColorStop(1, "rgba(120,200,60,0)");
          ctx.fillStyle = g; ctx.fillRect(cx - ts * 0.45, cy - ts * 0.45, ts * 0.9, ts * 0.9);
        }
      }
    }

  // fx on floor
  for (const f of room.fx) {
    const px = f.pos.x * ts, py = f.pos.y * ts;
    if (f.kind === "vapor" || f.kind === "sporecloud") {
      const c = f.kind === "vapor" ? "130,200,90" : "170,220,60";
      for (let i = 0; i < 3; i++) {
        const g = ctx.createRadialGradient(px + ts / 2 + Math.sin(t / 700 + i) * ts * 0.15, py + ts / 2 + Math.cos(t / 800 + i * 2) * ts * 0.15, 1, px + ts / 2, py + ts / 2, ts * 0.7);
        g.addColorStop(0, `rgba(${c},0.30)`); g.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = g; ctx.fillRect(px - ts * 0.2, py - ts * 0.2, ts * 1.4, ts * 1.4);
      }
    } else if (f.kind === "acidpool") {
      ctx.fillStyle = `rgba(150,230,60,${0.35 + 0.1 * Math.sin(t / 300)})`;
      ctx.beginPath(); ctx.ellipse(px + ts / 2, py + ts / 2, ts * 0.42, ts * 0.3, 0, 0, TAU); ctx.fill();
    } else if (f.kind === "growth") {
      // a hero's plant spell: undergrowth that slows the Vir
      const hx = f.pos.x, hy = f.pos.y;
      ctx.save();
      ctx.globalAlpha = f.turns <= 1 ? 0.55 : 1; // thinning out: its last round
      ctx.fillStyle = "rgba(30,110,40,0.42)"; ctx.fillRect(px, py, ts, ts);
      ctx.strokeStyle = "rgba(120,220,110,0.30)"; ctx.lineWidth = 1; ctx.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1);
      for (let i = 0; i < 7; i++) {
        const a = hash(hx * 7 + i, hy * 13 + i * 3), b = hash(hx * 3 + i * 5, hy * 11 + i);
        const lx = px + ts * (0.14 + 0.72 * a), ly = py + ts * (0.14 + 0.72 * b), rot = a * TAU + Math.sin(t / 900 + i + hx) * 0.18;
        ctx.fillStyle = i % 2 ? "#3f9a3a" : "#62c44c";
        ctx.beginPath(); ctx.ellipse(lx, ly, ts * 0.2, ts * 0.085, rot, 0, TAU); ctx.fill();
        ctx.strokeStyle = "#1d5a22"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(lx - Math.cos(rot) * ts * 0.15, ly - Math.sin(rot) * ts * 0.15); ctx.lineTo(lx + Math.cos(rot) * ts * 0.15, ly + Math.sin(rot) * ts * 0.15); ctx.stroke();
      }
      ctx.restore();
    } else if (f.kind === "pack") {
      // a spirit pack's hunting ground: the tiles within its reach glow, so it is plain who it can bite
      const k = 0.5 + 0.5 * Math.sin(t / 520);
      ctx.fillStyle = `rgba(110,235,205,${0.07 + 0.05 * k})`;
      ctx.fillRect(px - ts, py - ts, ts * 3, ts * 3);
      ctx.save();
      ctx.strokeStyle = `rgba(140,245,220,${0.45 + 0.25 * k})`; ctx.lineWidth = Math.max(1.5, ts * 0.045);
      ctx.setLineDash([ts * 0.22, ts * 0.16]); ctx.lineDashOffset = -t / 60;
      ctx.strokeRect(px - ts + 1, py - ts + 1, ts * 3 - 2, ts * 3 - 2);
      ctx.restore();
    } else if (f.kind === "elemental") {
      // an earth spirit's reach: cracked, glowing ground round where it stands
      const k = 0.5 + 0.5 * Math.sin(t / 640);
      ctx.fillStyle = `rgba(225,165,85,${0.07 + 0.04 * k})`;
      ctx.fillRect(px - ts, py - ts, ts * 3, ts * 3);
      ctx.save();
      ctx.strokeStyle = `rgba(240,190,110,${0.5 + 0.25 * k})`; ctx.lineWidth = Math.max(1.5, ts * 0.045);
      ctx.setLineDash([ts * 0.3, ts * 0.12]);
      ctx.strokeRect(px - ts + 1, py - ts + 1, ts * 3 - 2, ts * 3 - 2);
      ctx.restore();
    }
  }
  // a new room starts clean
  const roomKey = room.name + "|" + (view.delve?.index ?? 0);
  if (roomKey !== R.roomKey) { R.roomKey = roomKey; R.decals.length = 0; R.parts.length = 0; R.hpLater.length = 0; R.downAt.clear(); }
  if (R.hpLater.length && R.hpLater[R.hpLater.length - 1].at <= t) R.hpLater.length = 0; // everything has been played
  // stains: ichor, blood and scorch marks soak into the floor and stay
  for (const d of R.decals) {
    if (!vis.has(Math.round(d.y) * room.w + Math.round(d.x)) && view.role !== "dm") continue;
    const cx = d.x * ts + ts / 2, cy = d.y * ts + ts / 2 + ts * 0.18;
    ctx.fillStyle = hexA(d.color, "88");
    for (let j = 0; j < 5; j++) {
      const a = d.seed + j * 1.9, rr = d.r * ts * (j === 0 ? 1 : 0.35 + 0.3 * hash(j, Math.floor(d.seed)));
      const ox = j === 0 ? 0 : Math.cos(a) * d.r * ts * 0.85, oy = j === 0 ? 0 : Math.sin(a) * d.r * ts * 0.5;
      ctx.beginPath(); ctx.ellipse(cx + ox, cy + oy, rr, rr * 0.6, a, 0, TAU); ctx.fill();
    }
  }
  // traps
  for (const tr of room.traps) {
    const px = tr.pos.x * ts, py = tr.pos.y * ts;
    const label = tr.kind === "barbs" ? "snare" : tr.kind === "spores" ? "spore pod" : "cave-in";
    const pic = prop(tr.kind, biome);
    if (pic) {
      // painted trap: the object itself, a warning ring, and its name. Unrevealed ones (the DM's view) are ghosted.
      const cx = px + ts / 2, cy = py + ts / 2, pulse = 0.5 + 0.5 * Math.sin(t / 380 + tr.pos.x * 1.7 + tr.pos.y);
      const small = ts < 20;
      ctx.globalAlpha = tr.revealed ? 1 : small ? 0.9 : 0.6;
      if (small) {
        // zoomed out (the DM's whole-room view): a warm disc behind so the spot can't be missed
        ctx.fillStyle = tr.revealed ? "rgba(224,70,50,0.38)" : "rgba(235,150,70,0.3)";
        ctx.beginPath(); ctx.arc(cx, cy - ts * 0.02, ts * 0.47, 0, TAU); ctx.fill();
      }
      if (tr.kind === "barbs") {
        // thin rusty wire: lift it off the ground with a dark edge and a brighter pass so it reads at small sizes
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.95)"; ctx.shadowBlur = Math.max(2, ts * 0.07);
        try { ctx.filter = "brightness(1.9) saturate(1.25)"; } catch {}
        drawProp(ctx, pic, cx, cy - ts * 0.04, ts * 1.12, 0, false, 0);
        ctx.shadowBlur = 0;
        drawProp(ctx, pic, cx, cy - ts * 0.04, ts * 1.12, 0, false, 0);
        ctx.restore();
      } else drawProp(ctx, pic, cx, cy - ts * 0.04, ts, 0, false, tr.revealed ? 0.5 : 0.25);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = tr.revealed ? `rgba(232,80,60,${0.6 + 0.4 * pulse})` : "rgba(245,170,95,0.95)";
      ctx.lineWidth = Math.max(small ? 2 : 1.5, ts * 0.05);
      if (!tr.revealed) ctx.setLineDash([Math.max(3, ts * 0.12), Math.max(2.5, ts * 0.1)]);
      ctx.beginPath(); ctx.arc(cx, cy - ts * 0.02, ts * 0.45, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      if (ts >= 20) {
        // the name only when there is room for it; zoomed out, the ring and picture carry it
        ctx.font = `${Math.floor(ts * 0.22)}px Cinzel, Georgia`; ctx.textAlign = "center";
        ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,0.9)";
        ctx.strokeText(label, cx, py + ts * 0.98);
        ctx.fillStyle = tr.revealed ? "#ffb49a" : "#d8b890"; ctx.fillText(label, cx, py + ts * 0.98);
      }
      continue;
    }
    ctx.globalAlpha = tr.revealed ? 1 : 0.7;
    ctx.strokeStyle = "#e05a4a"; ctx.lineWidth = Math.max(1.5, ts * 0.06);
    ctx.beginPath();
    ctx.moveTo(px + ts * 0.25, py + ts * 0.25); ctx.lineTo(px + ts * 0.75, py + ts * 0.75);
    ctx.moveTo(px + ts * 0.75, py + ts * 0.25); ctx.lineTo(px + ts * 0.25, py + ts * 0.75);
    ctx.stroke();
    ctx.fillStyle = "#e05a4a"; ctx.font = `${Math.floor(ts * 0.28)}px Cinzel, Georgia`; ctx.textAlign = "center";
    ctx.fillText(tr.kind === "barbs" ? "snare" : tr.kind === "spores" ? "spore" : "cave-in", px + ts / 2, py + ts * 0.95);
    ctx.globalAlpha = 1;
  }
  // the ship's swivel gun, at her rail: a brass swivel and an iron barrel that points outboard
  if (room.gun) {
    const out = room.gun.y < room.h / 2 ? -1 : 1;
    ctx.save();
    ctx.translate(room.gun.x * ts + ts / 2, room.gun.y * ts + ts / 2);
    ctx.fillStyle = "#16120e"; ctx.strokeStyle = "#6a5a44"; ctx.lineWidth = Math.max(1, ts * 0.03);
    ctx.beginPath(); ctx.rect(-ts * 0.1, out < 0 ? -ts * 0.5 : 0, ts * 0.2, ts * 0.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#3a2a18"; ctx.strokeStyle = "#c9923a"; ctx.lineWidth = Math.max(1, ts * 0.06);
    ctx.beginPath(); ctx.arc(0, 0, ts * 0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#c9923a"; ctx.beginPath(); ctx.arc(0, 0, ts * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // items
  const itemSheet = ART.get("items");
  const ITEM_CELLS = ["ruby", "sapphire", "topaz", "emerald", "jet", "gold", "reagent", "remains", "barbs"];
  for (const it of room.items) {
    const cx = it.pos.x * ts + ts / 2, cy = it.pos.y * ts + ts / 2 + Math.sin(t / 400 + it.pos.x) * ts * 0.03;
    const cell = itemSheet ? ITEM_CELLS.indexOf(it.kind === "gem" ? it.gem! : it.kind) : -1;
    if (itemSheet && cell >= 0) {
      // painted loot: a small glowing medallion cut from the item sheet (3 x 3 grid)
      const glow = it.kind === "gem" ? GEM_INFO[it.gem!].color : it.kind === "gold" ? "#e0b030" : "#9be04a";
      const pulse = 0.5 + 0.5 * Math.sin(t / 300 + it.pos.x * 1.3);
      const gg = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * 0.62);
      gg.addColorStop(0, hexA(glow, it.kind === "remains" ? "88" : "66")); gg.addColorStop(1, hexA(glow, "00"));
      ctx.globalAlpha = 0.6 + 0.4 * pulse; ctx.fillStyle = gg; ctx.fillRect(cx - ts * 0.62, cy - ts * 0.62, ts * 1.24, ts * 1.24); ctx.globalAlpha = 1;
      const cw3 = itemSheet.naturalWidth / 3, ch3 = itemSheet.naturalHeight / 3, inset = 0.1;
      const rr = ts * 0.27;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.clip();
      ctx.drawImage(itemSheet, ((cell % 3) + inset) * cw3, (((cell / 3) | 0) + inset) * ch3, cw3 * (1 - 2 * inset), ch3 * (1 - 2 * inset), cx - rr, cy - rr, rr * 2, rr * 2);
      ctx.restore();
      ctx.strokeStyle = "#060403"; ctx.lineWidth = Math.max(2, ts * 0.06); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke();
      ctx.strokeStyle = glow; ctx.lineWidth = Math.max(1, ts * 0.025); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke();
      if (it.kind === "remains") { ctx.fillStyle = "#cfffb0"; ctx.font = `bold ${Math.floor(ts * 0.3)}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.lineWidth = 3; ctx.strokeStyle = "#000"; ctx.strokeText(String(it.ttl ?? ""), cx, cy + ts * 0.46); ctx.fillText(String(it.ttl ?? ""), cx, cy + ts * 0.46); }
      continue;
    }
    if (it.kind === "gem") {
      const col = GEM_INFO[it.gem!].color;
      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * 0.5);
      g.addColorStop(0, hexA(col, "99")); g.addColorStop(1, hexA(col, "00"));
      ctx.fillStyle = g; ctx.fillRect(cx - ts / 2, cy - ts / 2, ts, ts);
      ctx.fillStyle = col; ctx.strokeStyle = "#fff8"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, cy - ts * 0.2); ctx.lineTo(cx + ts * 0.15, cy); ctx.lineTo(cx, cy + ts * 0.2); ctx.lineTo(cx - ts * 0.15, cy); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (it.kind === "gold") {
      circ(ctx, cx, cy, ts * 0.16, "#e0b030", "#6a4a08", 1.5);
      circ(ctx, cx + ts * 0.12, cy + ts * 0.08, ts * 0.12, "#f0c040", "#6a4a08", 1.5);
    } else if (it.kind === "reagent") {
      circ(ctx, cx, cy, ts * 0.14, "#7fe06a", "#1a3a10", 1.5);
      ctx.fillStyle = "#cfc"; ctx.fillRect(cx - ts * 0.04, cy - ts * 0.26, ts * 0.08, ts * 0.12);
    } else if (it.kind === "remains") {
      const pulse = 0.5 + 0.5 * Math.sin(t / 250);
      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * 0.6);
      g.addColorStop(0, `rgba(160,255,110,${0.35 + 0.2 * pulse})`); g.addColorStop(1, "rgba(160,255,110,0)");
      ctx.fillStyle = g; ctx.fillRect(cx - ts * 0.6, cy - ts * 0.6, ts * 1.2, ts * 1.2);
      ctx.strokeStyle = "#e8e0c8"; ctx.lineWidth = Math.max(1.5, ts * 0.06);
      ctx.beginPath(); ctx.moveTo(cx - ts * 0.18, cy + ts * 0.1); ctx.lineTo(cx + ts * 0.18, cy - ts * 0.1); ctx.stroke();
      circ(ctx, cx - ts * 0.2, cy + ts * 0.12, ts * 0.05, "#e8e0c8"); circ(ctx, cx + ts * 0.2, cy - ts * 0.12, ts * 0.05, "#e8e0c8");
      ctx.fillStyle = "#cfffb0"; ctx.font = `bold ${Math.floor(ts * 0.3)}px Cinzel, Georgia`; ctx.textAlign = "center";
      ctx.fillText(String(it.ttl ?? ""), cx, cy + ts * 0.42);
    }
  }
  // fog dim
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      const i = y * room.w + x;
      if (vis.has(i)) continue;
      if (tiles[i] === "?") continue;
      ctx.fillStyle = view.role === "dm" ? "rgba(0,0,10,0.28)" : "rgba(0,0,10,0.55)";
      ctx.fillRect(x * ts, y * ts, ts, ts);
    }
  // overlays: reach, range, targets
  const fillTiles = (set: Iterable<number>, col: string) => {
    ctx.fillStyle = col;
    for (const i of set) ctx.fillRect((i % room.w) * ts + 1, ((i / room.w) | 0) * ts + 1, ts - 2, ts - 2);
  };
  if (ui.reach) {
    // where you can walk: a light wash, with a bright outline around the whole area
    fillTiles(ui.reach.keys(), `rgba(255,205,120,${0.075 + 0.025 * Math.sin(t / 350)})`);
    ctx.fillStyle = "rgba(255,226,170,0.55)";
    for (const i of ui.reach.keys()) { const x = (i % room.w) * ts, y = ((i / room.w) | 0) * ts; ctx.beginPath(); ctx.arc(x + ts / 2, y + ts / 2, Math.max(1.5, ts * 0.045), 0, TAU); ctx.fill(); }
    ctx.strokeStyle = `rgba(255,208,122,${0.75 + 0.15 * Math.sin(t / 350)})`; ctx.lineWidth = Math.max(2, ts * 0.06); ctx.lineCap = "round";
    ctx.beginPath();
    for (const i of ui.reach.keys()) {
      const tx = i % room.w, ty = (i / room.w) | 0, x = tx * ts, y = ty * ts;
      if (!ui.reach.has(i - room.w)) { ctx.moveTo(x, y); ctx.lineTo(x + ts, y); }
      if (!ui.reach.has(i + room.w)) { ctx.moveTo(x, y + ts); ctx.lineTo(x + ts, y + ts); }
      if (tx === 0 || !ui.reach.has(i - 1)) { ctx.moveTo(x, y); ctx.lineTo(x, y + ts); }
      if (tx === room.w - 1 || !ui.reach.has(i + 1)) { ctx.moveTo(x + ts, y); ctx.lineTo(x + ts, y + ts); }
    }
    ctx.stroke();
  }
  if (ui.range) fillTiles(ui.range, "rgba(240,190,80,0.20)");
  if (ui.startBox?.size) {
    // setup: the party's start square, a gold wash with a bright, slowly pulsing border round the whole of it
    const sb = ui.startBox;
    fillTiles(sb, `rgba(240,196,90,${0.22 + 0.06 * Math.sin(t / 400)})`);
    ctx.strokeStyle = `rgba(255,214,110,${0.8 + 0.2 * Math.sin(t / 400)})`; ctx.lineWidth = Math.max(2, ts * 0.08); ctx.lineCap = "round";
    ctx.beginPath();
    for (const i of sb) {
      const tx = i % room.w, x = tx * ts, y = ((i / room.w) | 0) * ts;
      if (!sb.has(i - room.w)) { ctx.moveTo(x, y); ctx.lineTo(x + ts, y); }
      if (!sb.has(i + room.w)) { ctx.moveTo(x, y + ts); ctx.lineTo(x + ts, y + ts); }
      if (tx === 0 || !sb.has(i - 1)) { ctx.moveTo(x, y); ctx.lineTo(x, y + ts); }
      if (tx === room.w - 1 || !sb.has(i + 1)) { ctx.moveTo(x + ts, y); ctx.lineTo(x + ts, y + ts); }
    }
    ctx.stroke();
  }
  if (ui.targets) {
    ctx.strokeStyle = `rgba(255,90,70,${0.6 + 0.3 * Math.sin(t / 200)})`;
    ctx.lineWidth = 2;
    for (const i of ui.targets) ctx.strokeRect((i % room.w) * ts + 2, ((i / room.w) | 0) * ts + 2, ts - 4, ts - 4);
  }
  if (ui.path && ui.path.length > 1) {
    ctx.strokeStyle = "rgba(255,236,190,0.9)"; ctx.lineWidth = Math.max(2, ts * 0.08);
    ctx.setLineDash([4, 4]); ctx.beginPath();
    ui.path.forEach((p, i) => (i ? ctx.lineTo(p.x * ts + ts / 2, p.y * ts + ts / 2) : ctx.moveTo(p.x * ts + ts / 2, p.y * ts + ts / 2)));
    ctx.stroke(); ctx.setLineDash([]);
  }
  // The area a spell will cover. The wash goes under the tokens; its outline is drawn last, over tokens and lighting
  // (further down), so the edge of a blast is plain even when it is centred on a friend.
  const aoeSet = new Set<number>();
  const tileSet = (ps: Pos[]) => new Set(ps.filter((p) => p.x >= 0 && p.y >= 0 && p.x < room.w && p.y < room.h && tiles[p.y * room.w + p.x] !== "w").map((p) => p.y * room.w + p.x));
  // The Clockwork Warden's announced instructions: a wash now, a dashed outline and a number over everything later.
  const progSets = (ui.programs ?? []).map((p) => ({ ...p, set: tileSet(p.tiles) }));
  for (const p of progSets) fillTiles(p.set, hexA(PROGRAM_COL[p.slot % PROGRAM_COL.length], "30"));
  // Entheranax's hoard: where lightning will strike when his side's turn begins (a crackling blue wash)
  for (const patch of room.charged ?? []) {
    const set = tileSet(patch);
    fillTiles(set, `rgba(70,160,255,${(0.3 + 0.16 * Math.abs(Math.sin(t / 140))).toFixed(3)})`);
    // its edge, crackling: a dashed bright line round the patch that crawls
    ctx.save();
    ctx.strokeStyle = "rgba(200,236,255,0.9)"; ctx.lineWidth = Math.max(1.5, ts * 0.06); ctx.setLineDash([ts * 0.18, ts * 0.12]); ctx.lineDashOffset = -t / 40;
    ctx.beginPath();
    for (const i of set) {
      const x = i % room.w, y = (i / room.w) | 0, px = x * ts, py = y * ts;
      if (!set.has(i - room.w)) { ctx.moveTo(px, py); ctx.lineTo(px + ts, py); }
      if (!set.has(i + room.w)) { ctx.moveTo(px, py + ts); ctx.lineTo(px + ts, py + ts); }
      if (x === 0 || !set.has(i - 1)) { ctx.moveTo(px, py); ctx.lineTo(px, py + ts); }
      if (x === room.w - 1 || !set.has(i + 1)) { ctx.moveTo(px + ts, py); ctx.lineTo(px + ts, py + ts); }
    }
    ctx.stroke();
    ctx.restore();
  }
  if (ui.aoe?.tiles) {
    for (const i of tileSet(ui.aoe.tiles)) aoeSet.add(i);
    fillTiles(aoeSet, hexA(ui.aoe.color ?? "#ff7a32", "47"));
  } else if (ui.aoe) {
    const r = ui.aoe.radius, c = ui.aoe.center;
    for (let y = Math.max(0, c.y - r); y <= Math.min(room.h - 1, c.y + r); y++) for (let x = Math.max(0, c.x - r); x <= Math.min(room.w - 1, c.x + r); x++) {
      // the engine's own shapes: a blast is round, an aura or shout from a hero is a square of tiles
      if (!ui.aoe.square && (x - c.x) ** 2 + (y - c.y) ** 2 > (r + 0.5) ** 2) continue;
      const code = tiles[y * room.w + x];
      if (code === "w" || code === "?") continue;
      aoeSet.add(y * room.w + x);
    }
    fillTiles(aoeSet, hexA(ui.aoe.color ?? "#ff7a32", ui.aoe.square ? "1c" : "47"));
  }
  if (ui.hover) {
    ctx.strokeStyle = "rgba(255,240,180,0.7)"; ctx.lineWidth = 1.5;
    ctx.strokeRect(ui.hover.x * ts + 1, ui.hover.y * ts + 1, ts - 2, ts - 2);
  }

  // units (sorted by y)
  const list = view.units.slice().sort((a, b) => a.pos.y - b.pos.y);
  const mouthSet = new Set<string>();
  for (const u of list) {
    const hu = R.hiddenUntil.get(u.id);
    if (hu && t < hu) continue;
    const dp = displayPos(u, t);
    const nd = nudgeOf(u.id, t);
    // a room won: each hero still standing hops and shakes, a little out of step with the others
    const dk = (t - R.dance.start) / (R.dance.dur || 1);
    if (dk > 0 && dk < 1 && u.side === "hero" && !u.down && u.templ !== "echo") {
      const ph = hid(u.id) * TAU, env = Math.sin(dk * Math.PI) ** 0.5;
      nd.x += Math.sin(dk * 34 + ph) * 0.07 * env;
      nd.y -= Math.abs(Math.sin(dk * 19 + ph)) * 0.24 * env;
    }
    const cx = (dp.x + nd.x) * ts + ts / 2, cy = (dp.y + nd.y) * ts + ts / 2;
    // what is shown lags the view while a turn is still being played back: a hero stands until its fall is shown
    const down = !!u.down && !((R.downAt.get(u.id) ?? 0) > t);
    if (u.burrowed) {
      // dust ripples
      ctx.strokeStyle = "rgba(210,170,100,0.7)"; ctx.lineWidth = 2;
      for (let i = 0; i < 2; i++) {
        const rr = (((t / 700) + i * 0.5) % 1) * ts * 0.45;
        ctx.beginPath(); ctx.ellipse(cx, cy + ts * 0.1, rr, rr * 0.5, 0, 0, TAU); ctx.stroke();
      }
      ctx.fillStyle = "#6a5538"; ctx.beginPath(); ctx.ellipse(cx, cy + ts * 0.1, ts * 0.2, ts * 0.1, 0, 0, TAU); ctx.fill();
      if (view.role === "dm") { ctx.fillStyle = "#e8c070"; ctx.font = `${Math.floor(ts * 0.3)}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.fillText(u.name, cx, cy - ts * 0.25); }
      continue;
    }
    // selection ring
    if (ui.sel === u.id) {
      ctx.strokeStyle = "#ffd25a"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(cx, cy + ts * 0.28, ts * 0.42, ts * 0.18, 0, 0, TAU); ctx.stroke();
    }
    // miniature base: a dark stone disc with a team-colored rim, and a soft shadow under it
    {
      const boss = u.tags.includes("boss");
      const bw = ts * (boss ? 0.78 : 0.4), bh = bw * 0.42, by = cy + ts * (boss ? 0.34 : 0.3);
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath(); ctx.ellipse(cx + ts * 0.04, by + ts * 0.05, bw * 1.08, bh * 1.1, 0, 0, TAU); ctx.fill();
      if (!u.isObject) {
        const bg = ctx.createLinearGradient(cx, by - bh, cx, by + bh);
        bg.addColorStop(0, "#3a332c"); bg.addColorStop(1, "#14110e");
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.ellipse(cx, by, bw, bh, 0, 0, TAU); ctx.fill();
        const rim = u.side === "hero" ? HERO_COLOR[u.templ] ?? TEMPLATES[u.templ]?.color ?? "#8ee" : boss ? "#ff5a3a" : "#b8392b";
        ctx.strokeStyle = rim; ctx.lineWidth = Math.max(1.5, ts * 0.045);
        ctx.globalAlpha = down ? 0.35 : 0.9;
        ctx.beginPath(); ctx.ellipse(cx, by, bw, bh, 0, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    // the DM has a monster selected that cannot tell this hidden hero is there: they pulse red
    if (ui.unseen?.has(u.id)) {
      const pulse = 0.5 + 0.5 * Math.sin(t / 150);
      const g2 = ctx.createRadialGradient(cx, cy, ts * 0.1, cx, cy, ts * 0.75);
      g2.addColorStop(0, `rgba(255,40,40,${0.2 + 0.4 * pulse})`); g2.addColorStop(1, "rgba(255,40,40,0)");
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(cx, cy, ts * 0.75, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(255,70,70,${0.45 + 0.55 * pulse})`; ctx.lineWidth = Math.max(2, ts * 0.07);
      ctx.beginPath(); ctx.ellipse(cx, cy + ts * 0.28, ts * (0.44 + 0.05 * pulse), ts * (0.2 + 0.02 * pulse), 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(255,110,110,${0.6 + 0.4 * pulse})`; ctx.font = `bold ${Math.floor(ts * 0.22)}px Cinzel, Georgia`; ctx.textAlign = "center";
      ctx.fillText("unseen", cx, cy + ts * 0.62);
    }
    // a protective aura (Zaxon)
    if (u.tags.includes("aura") && !down) {
      const reach = 2.4 + (u.gear?.some((x) => x.id === "z_aura") ? 1 : 0); // (2 tiles; 3 with the Wide Aura boon)
      const g = ctx.createRadialGradient(cx, cy, ts * 0.3, cx, cy, ts * reach);
      g.addColorStop(0, "rgba(150,200,255,0.10)"); g.addColorStop(1, "rgba(150,200,255,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, ts * reach, 0, TAU); ctx.fill();
    }
    ctx.save();
    if (u.hidden) ctx.globalAlpha = 0.45;
    if (down) ctx.globalAlpha = 0.6;
    const fl = R.flash.get(u.id);
    const flashing = fl !== undefined && t - fl >= 0 && t - fl < 140;
    // face nearest opponent
    let face = 1;
    const foe = view.units.find((o) => o.side !== u.side && !o.down);
    if (foe) face = foe.pos.x < u.pos.x ? -1 : 1;
    if (u.mounted && !down && !figureOf(u)) { // (a standing figure of the rider on its mount has the wings already)
      // carried through the air: wings beat behind the token and it rides a little above its base
      const flap = Math.sin(t / 130) * 0.3;
      for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(cx, cy - ts * 0.06); ctx.rotate(side * (0.18 + flap));
        ctx.fillStyle = "#8a6a44"; ctx.strokeStyle = "#1a0e06"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(side * ts * 0.3, 0); ctx.quadraticCurveTo(side * ts * 0.52, -ts * 0.22, side * ts * 0.74, -ts * 0.02); ctx.quadraticCurveTo(side * ts * 0.54, ts * 0.1, side * ts * 0.3, ts * 0.12); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    const fig = drawFigure(ctx, u, cx, cy, ts, t, face, down);
    if (!fig) drawToken(ctx, u.templ, cx, u.mounted && !down ? cy - ts * 0.06 : cy, flashing ? ts * 1.1 : ts, t, { face, id: u.id, down, look: lookOf(u) });
    if (flashing && !fig) {
      ctx.globalCompositeOperation = "lighter";
      circ(ctx, cx, cy, ts * 0.4, "rgba(255,235,220,0.75)");
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
    if (u.heads && !down) {
      // the hydra's heads, counted in an arc over it: lit for each one it has, a dark stump for each it has lost
      // (ice-blue stumps when cold has stopped them growing back)
      const frozen = !!u.status.frostbitten, rr = ts * 1.04;
      const nh = headCount(u.templ);
      for (let i = 0; i < nh; i++) {
        const a = -Math.PI / 2 + (i - (nh - 1) / 2) * 0.34;
        const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr, has = i < u.heads;
        circ(ctx, px, py, ts * 0.1, has ? "#ff8a3a" : frozen ? "#9bdcff" : "#2a1a14", "#0a0604", 1.5);
        if (has) circ(ctx, px, py, ts * 0.04, "#ffe9b0");
      }
    }
    // imbue / smite glow
    if (u.imbue) {
      ctx.strokeStyle = GEM_INFO[u.imbue as keyof typeof GEM_INFO].color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, ts * 0.42, 0, TAU); ctx.stroke();
    }
    if (u.smite) { ctx.strokeStyle = "#fff3a8"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, ts * 0.46 + Math.sin(t / 150) * 2, 0, TAU); ctx.stroke(); }
    // zidrani books
    if (u.tags.includes("books") && !down) drawBooks(ctx, cx, cy, ts, t, 5, 0.55, 1);
    // Restrained (Binding Pages, a snare, the earth spirit's grip): bands round the token, so it reads at a glance.
    if (u.status.restrained && !down) {
      ctx.save();
      const col = u.status.rooted ? STATUS_COL.rooted : STATUS_COL.restrained, pulse = 0.5 + 0.5 * Math.sin(t / 260 + cx); // (roots are green)
      ctx.strokeStyle = hexA(col, "e0"); ctx.lineWidth = Math.max(2, ts * 0.06); ctx.setLineDash([ts * 0.16, ts * 0.09]);
      for (const k of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx, cy + k * ts * 0.1, ts * (0.4 + 0.02 * pulse), ts * 0.15, k * 0.5, 0, TAU); ctx.stroke(); }
      ctx.setLineDash([]);
      if (ts >= 26) {
        ctx.font = `bold ${Math.floor(ts * 0.2)}px Cinzel, Georgia`; ctx.textAlign = "center";
        ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,0.9)";
        // (in an earth spirit's grip there is no count of rounds: it is held until it breaks out)
        const label = u.status.restrained > 50 ? "HELD" : u.status.rooted ? `ROOTED ${u.status.restrained}` : `HELD ${u.status.restrained}`;
        ctx.strokeText(label, cx, cy + ts * 0.62); ctx.fillStyle = col; ctx.fillText(label, cx, cy + ts * 0.62);
      }
      ctx.restore();
    }
    // A heal over time (Rejuvenation, Regrowth): a soft green ring that breathes, and what it will mend when the round ends.
    if (u.hots?.length && !down) {
      const sum = u.hots.reduce((n2, h2) => n2 + h2.amt, 0), k2 = 0.5 + 0.5 * Math.sin(t / 420 + cx);
      ctx.save();
      ctx.strokeStyle = `rgba(140,235,110,${0.45 + 0.4 * k2})`; ctx.lineWidth = Math.max(1.5, ts * 0.04);
      ctx.beginPath(); ctx.ellipse(cx, cy + ts * 0.3, ts * (0.45 + 0.03 * k2), ts * 0.19, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < 3; i++) { // little crosses drifting up
        const p = ((t / 1400) + i / 3) % 1, px = cx + Math.sin(i * 2.1 + t / 900) * ts * 0.28, py = cy + ts * 0.25 - p * ts * 0.6, r2 = ts * 0.045;
        ctx.globalAlpha = (1 - p) * 0.9; ctx.fillStyle = "#b8ffa0";
        ctx.fillRect(px - r2, py - r2 * 0.33, r2 * 2, r2 * 0.66); ctx.fillRect(px - r2 * 0.33, py - r2, r2 * 0.66, r2 * 2);
      }
      ctx.globalAlpha = 1;
      if (ts >= 24) {
        const fs = Math.max(9, Math.floor(ts * 0.2)), label = `+${sum}`;
        ctx.font = `bold ${fs}px Cinzel, Georgia`; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,0.9)";
        ctx.strokeText(label, cx + ts * 0.42, cy - ts * 0.56); ctx.fillStyle = "#9bf07a"; ctx.fillText(label, cx + ts * 0.42, cy - ts * 0.56);
      }
      ctx.restore();
    }
    // High ground: a climber up on a tall wall. A badge by the token, so the bonus is not a secret.
    if (!down && !u.burrowed && tiles[u.pos.y * room.w + u.pos.x] === "c" && u.templ !== "echo") {
      const fs = Math.max(9, Math.floor(ts * 0.21)), label = "▲ +2";
      ctx.save();
      ctx.font = `bold ${fs}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const tw = ctx.measureText(label).width + fs * 0.7, ly = cy - ts * 0.62 - fs * 0.95;
      ctx.fillStyle = "rgba(10,18,36,0.92)"; ctx.strokeStyle = "#cfe0ff"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.rect(cx - tw / 2, ly - fs * 0.62, tw, fs * 1.24); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e4eeff"; ctx.fillText(label, cx, ly + 0.5);
      ctx.restore();
    }
    // hp bar
    if (u.templ !== "echo" && !down) {
      const bw = ts * 0.8, bx = cx - bw / 2, by = Math.min(cy - ts * 0.62, cy - (figTop(u, ts) ?? 0) - 8); // (a tall standing figure: over its head)
      ctx.fillStyle = "#000a"; ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
      let hpNow = u.hp;
      for (const p of R.hpLater) if (p.id === u.id && p.at > t) hpNow += p.delta; // wounds still to be played
      const pct = clamp01(hpNow / u.maxHp);
      ctx.fillStyle = u.side === "hero" ? (pct > 0.4 ? "#6fd05a" : "#d0a030") : "#c8392b";
      ctx.fillRect(bx, by, bw * pct, 4);
      // status pips
      let i = 0;
      for (const k of Object.keys(u.status)) {
        ctx.fillStyle = STATUS_COL[k] ?? "#ccc";
        ctx.fillRect(bx + i * (ts * 0.14), by + 6, ts * 0.11, ts * 0.07);
        i++;
      }
      if (u.hidden) { ctx.fillStyle = "#ccd"; ctx.font = `${Math.floor(ts * 0.22)}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.fillText("hidden", cx, by - 3); }
    }
    if (down) { ctx.fillStyle = "#e66"; ctx.font = `bold ${Math.floor(ts * 0.28)}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.fillText("DOWN", cx, cy - ts * 0.35); }
    // stances and marks: a hero on overwatch, a hero calling to flee, an Alpha (a hive boon)
    if (!down && (u.overwatch || u.flee || u.alpha || u.status.asleep)) {
      ctx.font = `${Math.floor(ts * 0.26)}px Georgia`; ctx.textAlign = "center";
      const marks = [u.overwatch ? "👁" : "", u.flee ? "🏃" : "", u.alpha ? "♛" : "", u.status.asleep ? "💤" : ""].filter(Boolean).join("");
      ctx.fillStyle = u.alpha ? "#ffd25a" : "#ffe9a0";
      ctx.fillText(marks, cx - ts * 0.3, cy - ts * 0.3);
    }
    if (view.role === "dm" && u.side === "enemy" && u.ambush) { ctx.fillStyle = "#c8a0ff"; ctx.font = `${Math.floor(ts * 0.22)}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.fillText("ambush", cx, cy + ts * 0.5); }
    if (ui.sel !== u.id && !u.done && u.side === "hero" && view.phase === "players" && !down && u.templ !== "echo") {
      ctx.fillStyle = "#ffd25a"; ctx.beginPath(); ctx.arc(cx + ts * 0.35, cy - ts * 0.35, ts * 0.06, 0, TAU); ctx.fill();
    }
  }
  // Spirit packs (Muddle's Conjure Animals) are drawn over the units: ghostly, so whatever stands under one still shows.
  for (const f of room.fx) {
    if (f.kind !== "pack") continue;
    const cx = f.pos.x * ts + ts / 2, cy = f.pos.y * ts + ts / 2 + Math.sin(t / 600) * ts * 0.03;
    const im = ART.get("pack");
    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, ts * 0.1, cx, cy, ts * 0.85);
    glow.addColorStop(0, "rgba(130,245,215,0.34)"); glow.addColorStop(1, "rgba(130,245,215,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, ts * 0.85, 0, TAU); ctx.fill();
    if (im) {
      const rr = ts * 0.56, sq = Math.min(im.naturalWidth, im.naturalHeight);
      ctx.globalAlpha = 0.42 + 0.08 * Math.sin(t / 380); // faint enough that whatever stands under the pack still shows
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.clip();
      ctx.drawImage(im, (im.naturalWidth - sq) / 2, (im.naturalHeight - sq) / 2, sq, sq, cx - rr, cy - rr, rr * 2, rr * 2);
    } else {
      // no picture: three pale shapes loping round the middle
      ctx.globalAlpha = 0.8;
      for (let i = 0; i < 3; i++) {
        const a = t / 700 + (i * TAU) / 3, wx = cx + Math.cos(a) * ts * 0.24, wy = cy + Math.sin(a) * ts * 0.18;
        ctx.fillStyle = "#c8fff0";
        ctx.beginPath(); ctx.ellipse(wx, wy, ts * 0.16, ts * 0.09, a + Math.PI / 2, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(wx + Math.cos(a + Math.PI / 2) * ts * 0.15, wy + Math.sin(a + Math.PI / 2) * ts * 0.15, ts * 0.065, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(150,250,225,0.8)"; ctx.lineWidth = Math.max(1.5, ts * 0.04);
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.56, 0, TAU); ctx.stroke();
    // wisps circling at the edge of its reach
    for (let i = 0; i < 5; i++) {
      const a = t / 900 + (i * TAU) / 5, wx = cx + Math.cos(a) * ts * 1.28, wy = cy + Math.sin(a) * ts * 1.28;
      const wg = ctx.createRadialGradient(wx, wy, 0, wx, wy, ts * 0.16);
      wg.addColorStop(0, "rgba(190,255,235,0.85)"); wg.addColorStop(1, "rgba(130,245,215,0)");
      ctx.fillStyle = wg; ctx.beginPath(); ctx.arc(wx, wy, ts * 0.16, 0, TAU); ctx.fill();
    }
  }
  // Earth spirits (Muddle's Conjure Elemental): a figure of rock standing in its tile, and its grip on whatever it holds.
  for (const f of room.fx) {
    if (f.kind !== "elemental") continue;
    const cx = f.pos.x * ts + ts / 2, cy = f.pos.y * ts + ts / 2;
    const held = f.held ? view.units.find((o) => o.id === f.held && o.hp > 0) : undefined;
    const breathe = Math.sin(t / 700) * ts * 0.015;
    if (held) {
      // an arm of stone and root from the spirit to its catch, and a clamp round the catch
      const hx = held.pos.x * ts + ts / 2, hy = held.pos.y * ts + ts / 2;
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(20,12,6,0.85)"; ctx.lineWidth = Math.max(5, ts * 0.2);
      ctx.beginPath(); ctx.moveTo(cx, cy - ts * 0.1); ctx.quadraticCurveTo((cx + hx) / 2, (cy + hy) / 2 - ts * 0.35, hx, hy); ctx.stroke();
      ctx.strokeStyle = "#8a6a44"; ctx.lineWidth = Math.max(3, ts * 0.13);
      ctx.beginPath(); ctx.moveTo(cx, cy - ts * 0.1); ctx.quadraticCurveTo((cx + hx) / 2, (cy + hy) / 2 - ts * 0.35, hx, hy); ctx.stroke();
      ctx.strokeStyle = `rgba(240,190,110,${0.7 + 0.3 * Math.sin(t / 230)})`; ctx.lineWidth = Math.max(2.5, ts * 0.07);
      ctx.beginPath(); ctx.arc(hx, hy, ts * 0.47, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    const im = ART.get("elemental");
    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, ts * 0.1, cx, cy, ts * 0.8);
    glow.addColorStop(0, "rgba(240,180,90,0.3)"); glow.addColorStop(1, "rgba(240,180,90,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, ts * 0.8, 0, TAU); ctx.fill();
    if (im) {
      const rr = ts * 0.56, sq = Math.min(im.naturalWidth, im.naturalHeight);
      ctx.globalAlpha = 0.62; // whatever stands in the spirit's own tile still shows through
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.clip();
      ctx.drawImage(im, (im.naturalWidth - sq) / 2, (im.naturalHeight - sq) / 2, sq, sq, cx - rr, cy - rr, rr * 2, rr * 2);
    } else {
      // no picture: a hunched figure of boulders with ember eyes
      ctx.globalAlpha = 0.82;
      const rock = (x: number, y: number, rx: number, ry: number, col: string) => { ctx.fillStyle = col; ctx.strokeStyle = "#1a1008"; ctx.lineWidth = Math.max(1, ts * 0.03); ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill(); ctx.stroke(); };
      rock(cx, cy + ts * 0.12 + breathe, ts * 0.3, ts * 0.26, "#6a5238");
      rock(cx - ts * 0.3, cy + ts * 0.02 - breathe, ts * 0.13, ts * 0.2, "#7a6044");
      rock(cx + ts * 0.3, cy + ts * 0.02 - breathe, ts * 0.13, ts * 0.2, "#7a6044");
      rock(cx, cy - ts * 0.2 + breathe, ts * 0.17, ts * 0.15, "#8a6e4c");
      ctx.fillStyle = "#ffcf7a";
      ctx.beginPath(); ctx.arc(cx - ts * 0.06, cy - ts * 0.21 + breathe, ts * 0.03, 0, TAU); ctx.arc(cx + ts * 0.06, cy - ts * 0.21 + breathe, ts * 0.03, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(240,190,110,0.85)"; ctx.lineWidth = Math.max(1.5, ts * 0.04);
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.56, 0, TAU); ctx.stroke();
  }
  // ghosts (dying units)
  for (let i = R.ghosts.length - 1; i >= 0; i--) {
    const g = R.ghosts[i];
    const k = (t - g.at) / 500;
    if (k > 1) { R.ghosts.splice(i, 1); continue; }
    if (k < 0) {
      // still alive visually until the death moment
      const cx = g.u.pos.x * ts + ts / 2, cy = g.u.pos.y * ts + ts / 2;
      drawToken(ctx, g.u.templ, cx, cy, ts, t, { id: g.u.id });
      continue;
    }
    ctx.save(); ctx.globalAlpha = 1 - k;
    const cx = g.u.pos.x * ts + ts / 2, cy = g.u.pos.y * ts + ts / 2 - k * ts * 0.3;
    drawToken(ctx, g.u.templ, cx, cy, ts * (1 - k * 0.3), t, { id: g.u.id });
    ctx.restore();
  }

  // lighting: darkness with warm pools around heroes and sickly glows around the Vir
  drawLighting(ctx, view, list, L, cw, ch, dpr, t);

  /** The outline of a set of tiles as one path (stroked once, however many tiles). */
  const edgeOf = (set: Set<number>) => {
    const edge = new Path2D();
    for (const i of set) {
      const tx = i % room.w, ty = (i / room.w) | 0, x = tx * ts, y = ty * ts;
      if (!set.has(i - room.w)) { edge.moveTo(x, y); edge.lineTo(x + ts, y); }
      if (!set.has(i + room.w)) { edge.moveTo(x, y + ts); edge.lineTo(x + ts, y + ts); }
      if (tx === 0 || !set.has(i - 1)) { edge.moveTo(x, y); edge.lineTo(x, y + ts); }
      if (tx === room.w - 1 || !set.has(i + 1)) { edge.moveTo(x + ts, y); edge.lineTo(x + ts, y + ts); }
    }
    return edge;
  };

  // A phylactery (the players only have one in their view while it is in sight): a ring, and what state it is in.
  for (const u of list) {
    if (u.templ !== "phylactery" || u.hp <= 0) continue;
    const cx = u.pos.x * ts + ts / 2, cy = u.pos.y * ts + ts / 2, k = 0.5 + 0.5 * Math.sin(t / 300);
    ctx.save();
    const open = u.reformIn !== undefined; // its lich lies collapsed: this is the moment to break it
    ctx.strokeStyle = open ? `rgba(255,220,120,${0.6 + 0.4 * k})` : `rgba(190,130,255,${0.35 + 0.3 * k})`;
    ctx.lineWidth = Math.max(1.5, ts * (open ? 0.06 : 0.035));
    ctx.beginPath(); ctx.arc(cx, cy, ts * (0.46 + 0.05 * k), 0, TAU); ctx.stroke();
    const label = open ? (u.reformIn! <= 0 ? "REFORMS NOW" : `REFORMS IN ${u.reformIn}`) : u.warded ? "WARDED: HALF DAMAGE" : "";
    if (label && ts >= 20) {
      const fs = Math.max(9, Math.floor(ts * 0.2));
      ctx.font = `bold ${fs}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      ctx.lineWidth = 3.5; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,0.9)";
      ctx.strokeText(label, cx, cy + ts * 0.66); ctx.fillStyle = open ? "#ffe08a" : "#d9b8ff"; ctx.fillText(label, cx, cy + ts * 0.66);
    }
    ctx.restore();
  }

  // The Warden's program: each instruction's tiles in a marching dashed outline, numbered in the order they will run.
  for (const p of progSets) {
    if (!p.set.size) continue;
    const col = PROGRAM_COL[p.slot % PROGRAM_COL.length], k = 0.5 + 0.5 * Math.sin(t / 240 + p.slot * 1.7);
    const edge = edgeOf(p.set);
    ctx.save();
    ctx.lineCap = "butt"; ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0,0.7)"; ctx.lineWidth = Math.max(3.5, ts * 0.11); ctx.stroke(edge);
    ctx.setLineDash([ts * 0.26, ts * 0.16]); ctx.lineDashOffset = -t / 45;
    ctx.shadowColor = col; ctx.shadowBlur = 4 + 8 * k;
    ctx.strokeStyle = hexA(col, "ff"); ctx.lineWidth = Math.max(2, ts * (0.05 + 0.02 * k)); ctx.stroke(edge);
    ctx.setLineDash([]); ctx.shadowBlur = 0;
    // a hero standing in it is warned
    for (const u of list) {
      if (u.side !== "hero" || u.templ === "echo" || u.down || u.hp <= 0 || !p.set.has(u.pos.y * room.w + u.pos.x)) continue;
      ctx.strokeStyle = `rgba(255,70,50,${0.65 + 0.35 * k})`; ctx.lineWidth = Math.max(2.5, ts * 0.07);
      ctx.beginPath(); ctx.arc(u.pos.x * ts + ts / 2, u.pos.y * ts + ts / 2, ts * 0.47, 0, TAU); ctx.stroke();
    }
    // its number and name, on the first of its tiles (the second instruction's label sits lower, so two that start on one tile both read)
    const a = p.tiles.find((q) => p.set.has(q.y * room.w + q.x));
    if (a) {
      const fs = Math.max(9, Math.floor(ts * 0.24)), label = `${p.slot + 1} ${p.label}`;
      ctx.font = `bold ${fs}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const tw = ctx.measureText(label).width + fs * 0.8, lx = a.x * ts + ts / 2, ly = a.y * ts + ts * (p.slot % 2 ? 0.74 : 0.26);
      ctx.fillStyle = "rgba(14,10,6,0.92)"; ctx.strokeStyle = col; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.rect(lx - tw / 2, ly - fs * 0.66, tw, fs * 1.32); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col; ctx.fillText(label, lx, ly + 0.5);
    }
    ctx.restore();
  }

  // the outline of a spell's area: bright, pulsing, over everything on the board
  if (ui.aoe && aoeSet.size) {
    const col = ui.aoe.color ?? "#ff7a32", k = 0.5 + 0.5 * Math.sin(t / 170);
    const edge = edgeOf(aoeSet);
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = Math.max(4, ts * 0.13); ctx.stroke(edge);
    ctx.shadowColor = col; ctx.shadowBlur = 6 + 10 * k;
    ctx.strokeStyle = hexA(col, "ff"); ctx.lineWidth = Math.max(2.2, ts * (0.06 + 0.03 * k)); ctx.stroke(edge);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.45 * k})`; ctx.lineWidth = Math.max(1, ts * 0.02); ctx.stroke(edge);
    // who is inside it: a ring on each, and a warning on friends when the spell hurts whoever it touches
    for (const u of list) {
      if (u.burrowed || u.templ === "echo" || u.hp <= 0 || !aoeSet.has(u.pos.y * room.w + u.pos.x)) continue;
      const friend = u.side === (ui.aoe.side ?? "hero"), ux = u.pos.x * ts + ts / 2, uy = u.pos.y * ts + ts / 2;
      const mark = ui.aoe.mark ?? "all";
      if (ui.aoe.warnFriends && friend) {
        ctx.strokeStyle = `rgba(255,70,50,${0.7 + 0.3 * k})`; ctx.lineWidth = Math.max(2.5, ts * 0.07);
        ctx.beginPath(); ctx.arc(ux, uy, ts * 0.46, 0, TAU); ctx.stroke();
        const fs = Math.max(10, Math.floor(ts * 0.24));
        ctx.font = `bold ${fs}px Cinzel, Georgia`; ctx.textAlign = "center"; ctx.lineWidth = 3.5; ctx.strokeStyle = "#000";
        ctx.strokeText("FRIEND!", ux, uy + ts * 0.66); ctx.fillStyle = "#ff8a70"; ctx.fillText("FRIEND!", ux, uy + ts * 0.66);
      } else if (mark === "all" || (mark === "friends") === friend) {
        ctx.strokeStyle = hexA(col, "e6"); ctx.lineWidth = Math.max(2, ts * 0.05);
        ctx.beginPath(); ctx.arc(ux, uy, ts * 0.44, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // effects
  drawEffects(ctx, ts, t);
  drawParts(ctx, ts, t);

  // floaters
  ctx.textAlign = "center";
  for (let i = R.floaters.length - 1; i >= 0; i--) {
    const f = R.floaters[i];
    const k = (t - f.start) / 1100;
    if (k > 1) { R.floaters.splice(i, 1); continue; }
    if (k < 0) continue;
    ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    // numbers punch in large, then settle and drift up
    const pop = k < 0.12 ? 1.7 - (k / 0.12) * 0.7 : 1;
    ctx.font = `bold ${Math.floor(ts * (f.big ? 0.5 : 0.36) * pop)}px Cinzel, Georgia`;
    ctx.lineWidth = 4; ctx.strokeStyle = "#000"; ctx.fillStyle = f.color;
    const x = f.x * ts + ts / 2, y = f.y * ts + ts * 0.2 - (1 - (1 - k) ** 2) * ts * 0.95;
    ctx.strokeText(f.text, x, y); ctx.fillText(f.text, x, y);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // vignette + ambient motes + banner (screen space)
  drawAmbient(ctx, cw, ch, t);
  const vg = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = vg; ctx.fillRect(0, 0, cw, ch);
  // whole-screen flash on crits, explosions and heroes going down
  if (R.screenFlash.dur > 0) {
    const k = (t - R.screenFlash.start) / R.screenFlash.dur;
    if (k >= 0 && k < 1) { ctx.fillStyle = `rgba(${R.screenFlash.color},${R.screenFlash.alpha * (1 - k)})`; ctx.fillRect(0, 0, cw, ch); }
  }
  if (R.banner.text) {
    const k = (t - R.banner.start) / 1700;
    if (k >= 0 && k <= 1) {
      const a = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
      ctx.globalAlpha = clamp01(a);
      // a band of darkness with brass rules, and the words in western display lettering
      const hive = R.banner.text.includes("HIVE");
      const band = ctx.createLinearGradient(0, ch * 0.38, 0, ch * 0.6);
      band.addColorStop(0, "rgba(0,0,0,0)"); band.addColorStop(0.25, "rgba(8,3,2,0.86)"); band.addColorStop(0.75, "rgba(8,3,2,0.86)"); band.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = band; ctx.fillRect(0, ch * 0.38, cw, ch * 0.22);
      const rule = ctx.createLinearGradient(0, 0, cw, 0);
      rule.addColorStop(0, "rgba(0,0,0,0)"); rule.addColorStop(0.5, hive ? "#8fd14f" : "#c9a24a"); rule.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rule; ctx.fillRect(0, ch * 0.432, cw, 1.5); ctx.fillRect(0, ch * 0.548, cw, 1.5);
      const size = Math.floor(Math.min(ch * 0.085, cw * 0.06));
      ctx.font = `${size}px Rye, Cinzel, Georgia`; ctx.textAlign = "center";
      const tg = ctx.createLinearGradient(0, ch * 0.5 - size * 0.7, 0, ch * 0.5 + size * 0.4);
      if (hive) { tg.addColorStop(0, "#e8ffb0"); tg.addColorStop(0.5, "#9be04a"); tg.addColorStop(1, "#3a6a1a"); }
      else { tg.addColorStop(0, "#ffe2a0"); tg.addColorStop(0.5, "#e09038"); tg.addColorStop(1, "#8a2a16"); }
      ctx.shadowColor = hive ? "#3a8a1a" : "#a8261d"; ctx.shadowBlur = 22;
      ctx.lineWidth = Math.max(3, size * 0.09); ctx.strokeStyle = "#000"; ctx.lineJoin = "round";
      const txt = R.banner.text.split("").join(" ");
      ctx.strokeText(txt, cw / 2, ch * 0.505 + size * 0.1);
      ctx.fillStyle = tg; ctx.fillText(txt, cw / 2, ch * 0.505 + size * 0.1);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
  }
  return L;
}

// ------------------------------------------------------------------ cached static floor layer
let baseCache: { key: string; cv: HTMLCanvasElement } | null = null;
function getBase(room: NonNullable<View["room"]>, ts: number, dpr: number): HTMLCanvasElement {
  const key = `${room.name}|${room.w}x${room.h}|${ts}|${dpr}|${ART.size}|${room.tiles}`;
  if (baseCache && baseCache.key === key) return baseCache.cv;
  const cv = baseCache?.cv ?? document.createElement("canvas");
  cv.width = Math.ceil(room.w * ts * dpr);
  cv.height = Math.ceil(room.h * ts * dpr);
  const b = cv.getContext("2d")!;
  b.setTransform(dpr, 0, 0, dpr, 0, 0);
  b.clearRect(0, 0, room.w * ts, room.h * ts);
  const tiles = room.tiles;
  const W = room.w * ts, H = room.h * ts;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= room.w || y >= room.h ? "w" : tiles[y * room.w + x]);
  const solid = (c: string) => c === "w" || c === "c" || c === "?";
  const biome = biomeOf(room.name);
  if (biome === "deck") { // under the open sky: a different picture altogether
    drawSurfaceBase(b, room, ts);
    baseCache = { key, cv };
    return cv;
  }
  const pattern = (kind: "floor" | "wall") => {
    // a picture from the art folder if there is one, otherwise a generated stone/sand texture
    const src: CanvasImageSource = ART.get(`${kind}_${biome}`) ?? ART.get(kind) ?? texture(kind);
    const sw = (src as HTMLImageElement).naturalWidth || (src as HTMLCanvasElement).width;
    const p = b.createPattern(src, "repeat")!;
    const sc = (ts * 5) / sw; // one copy of the texture covers 5 tiles
    p.setTransform(new DOMMatrix().scale(sc, sc));
    return p;
  };

  // 1. rock everywhere
  b.fillStyle = pattern("wall"); b.fillRect(0, 0, W, H);
  b.fillStyle = "rgba(6,3,4,0.45)"; b.fillRect(0, 0, W, H);

  // 2. the open floor, as one organic shape: tile squares merged and swollen with rounded corners
  const floorPath = new Path2D();
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) if (!solid(tiles[y * room.w + x])) floorPath.rect(x * ts, y * ts, ts, ts);
  const swell = ts * 0.34;
  // lit rim of rock around the cave floor
  b.save(); b.lineJoin = "round"; b.lineWidth = swell + Math.max(3, ts * 0.14);
  b.strokeStyle = BIOME_INFO[biome].rim; b.stroke(floorPath);
  b.lineWidth = swell + Math.max(1.5, ts * 0.06); b.strokeStyle = BIOME_INFO[biome].rimDark; b.stroke(floorPath);
  b.restore();
  const F = document.createElement("canvas");
  F.width = cv.width; F.height = cv.height;
  const f = F.getContext("2d")!;
  f.setTransform(dpr, 0, 0, dpr, 0, 0);
  f.lineJoin = "round"; f.lineWidth = swell; f.fillStyle = "#fff"; f.strokeStyle = "#fff";
  f.fill(floorPath); f.stroke(floorPath);
  f.globalCompositeOperation = "source-in";
  f.fillStyle = pattern("floor"); f.fillRect(0, 0, W, H);
  f.globalCompositeOperation = "source-atop";
  // broad patches of light and shade
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      if (solid(tiles[y * room.w + x])) continue;
      const n = Math.sin(x * 0.7 + y * 0.4) + Math.sin(y * 0.9 - x * 0.3) + Math.sin((x + y) * 0.23);
      const g = f.createRadialGradient(x * ts + ts / 2, y * ts + ts / 2, 0, x * ts + ts / 2, y * ts + ts / 2, ts * 1.3);
      g.addColorStop(0, n > 0 ? `rgba(255,215,140,${Math.min(0.07, n * 0.03)})` : `rgba(0,0,24,${Math.min(0.1, -n * 0.04)})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      f.fillStyle = g; f.fillRect(x * ts - ts, y * ts - ts, ts * 3, ts * 3);
    }
  // scattered detail: cracks, pebbles, bone chips
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      if (solid(tiles[y * room.w + x])) continue;
      const h = hash(x, y, 5), px = x * ts, py = y * ts;
      if (h > 0.8) {
        f.strokeStyle = "rgba(15,8,0,0.45)"; f.lineWidth = Math.max(1, ts * 0.03);
        f.beginPath(); f.moveTo(px + h * ts * 0.4, py + ts * 0.1); f.lineTo(px + ts * 0.5, py + ts * 0.45); f.lineTo(px + ts * (0.95 - h * 0.3), py + ts * 0.9); f.stroke();
      }
      for (let i = 0; i < 2; i++) {
        const hx = hash(x, y, 20 + i), hy = hash(x, y, 30 + i);
        if (hx > 0.55) continue;
        const rx = px + hx * ts * 1.6, ry = py + hy * ts, rr = ts * (0.03 + 0.04 * hash(x, y, 40 + i));
        f.fillStyle = "rgba(0,0,0,0.35)"; f.beginPath(); f.ellipse(rx + rr * 0.4, ry + rr * 0.5, rr * 1.2, rr * 0.8, 0, 0, TAU); f.fill();
        f.fillStyle = hash(x, y, 50 + i) > 0.5 ? "#8a7a62" : "#6a5c4a"; f.beginPath(); f.ellipse(rx, ry, rr * 1.2, rr * 0.85, hx * 3, 0, TAU); f.fill();
      }
      if (h < 0.06) { // old bone
        f.save(); f.translate(px + ts * 0.5, py + ts * 0.55); f.rotate(h * 60);
        f.strokeStyle = "#cdbf9e"; f.lineWidth = Math.max(1.5, ts * 0.06); f.lineCap = "round";
        f.beginPath(); f.moveTo(-ts * 0.18, 0); f.lineTo(ts * 0.18, 0); f.stroke();
        f.restore();
      }
      // faint tactical grid
      f.strokeStyle = "rgba(0,0,0,0.17)"; f.lineWidth = 1;
      f.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1);
    }
  // deep shadow where the floor meets the rock
  // (one shape, filled once: with a blur set, every separate fillRect is blurred on its own, and a few hundred of
  // those froze the page for a moment whenever a tile changed)
  const rock = new Path2D();
  for (let y = -1; y <= room.h; y++)
    for (let x = -1; x <= room.w; x++) if (solid(at(x, y))) rock.rect(x * ts - 1, y * ts - 1, ts + 2, ts + 2);
  try { f.filter = `blur(${Math.max(2, ts * 0.22)}px)`; } catch {}
  f.fillStyle = "rgba(0,0,0,0.8)";
  f.fill(rock);
  f.filter = "none";
  f.globalCompositeOperation = "source-over";
  b.drawImage(F, 0, 0, W, H);

  // 3. special ground drawn over the floor
  // 3a. painted liquids: every pool of acid or quicksand is one soft-edged shape filled with its picture
  for (const code of ["q", "a"]) {
    const pic = liquidArt(code, biome);
    if (!pic) continue;
    const pool = new Path2D(), shore = new Path2D();
    let any = false;
    const inset = ts * 0.1;
    for (let y = -1; y <= room.h; y++)
      for (let x = -1; x <= room.w; x++) {
        if (at(x, y) === code) { pool.rect(x * ts + inset, y * ts + inset, ts - inset * 2, ts - inset * 2); any = true; }
        else shore.rect(x * ts - 0.5, y * ts - 0.5, ts + 1, ts + 1);
      }
    if (!any) continue;
    const acid = code === "a";
    // the bank: dark wet ground around the pool, and for acid a sickly light thrown onto it
    b.save(); b.lineJoin = "round";
    try { b.filter = `blur(${Math.max(2, ts * 0.12)}px)`; } catch {}
    b.strokeStyle = acid ? "rgba(120,210,60,0.5)" : "rgba(20,12,6,0.7)"; b.lineWidth = ts * (acid ? 0.95 : 0.75); b.stroke(pool);
    b.filter = "none";
    b.strokeStyle = acid ? "rgba(14,26,8,0.9)" : "rgba(24,16,8,0.9)"; b.lineWidth = ts * 0.46; b.stroke(pool);
    b.restore();
    const P = document.createElement("canvas");
    P.width = cv.width; P.height = cv.height;
    const p = P.getContext("2d")!;
    p.setTransform(dpr, 0, 0, dpr, 0, 0);
    p.lineJoin = "round"; p.lineWidth = ts * 0.32; p.fillStyle = "#fff"; p.strokeStyle = "#fff";
    try { p.filter = `blur(${Math.max(1, ts * 0.05)}px)`; } catch {}
    p.fill(pool); p.stroke(pool);
    p.filter = "none";
    p.globalCompositeOperation = "source-in";
    const pat = p.createPattern(pic, "repeat")!;
    const sc = (ts * 4) / pic.naturalWidth; // one copy of the picture covers 4 tiles
    pat.setTransform(new DOMMatrix().scale(sc, sc));
    p.fillStyle = pat; p.fillRect(0, 0, W, H);
    // the surface sits a little below the floor: shade just inside the bank
    p.globalCompositeOperation = "source-atop";
    try { p.filter = `blur(${Math.max(2, ts * 0.13)}px)`; } catch {}
    p.fillStyle = acid ? "rgba(4,20,2,0.75)" : "rgba(10,6,2,0.8)"; p.fill(shore);
    p.filter = "none";
    b.drawImage(P, 0, 0, W, H);
  }
  // 3b. everything else
  const plain = (x: number, y: number) => at(x, y) === "s";
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) {
      const c = tiles[y * room.w + x];
      const cx = x * ts + ts / 2, cy = y * ts + ts / 2, h = hash(x, y, 61);
      if ((c === "q" || c === "a") && liquidArt(c, biome)) continue;
      if (c === "r") {
        const pic = prop("rubble" + (1 + Math.floor(hash(x, y, 62) * 3)), biome);
        if (pic) { drawProp(b, pic, cx, cy, ts * 1.32, (h - 0.5) * 0.7, hash(x, y, 63) > 0.5, 0.45); continue; }
      }
      if (c === "m") {
        const pic = prop("mouth", biome);
        if (pic) { drawProp(b, pic, cx, cy, ts * 1.34, h * TAU, false, 0.7); continue; }
      }
      if (c === "s" && plain(x - 1, y) && plain(x + 1, y) && plain(x, y - 1) && plain(x, y + 1)) {
        // rare set dressing on open ground: old bones, and now and then what a miner left behind
        const pic = h < 0.022 ? prop("bones", biome) : h > 0.993 ? prop("lantern", biome) : null;
        if (pic) drawProp(b, pic, cx, cy, ts * 0.86, hash(x, y, 64) * TAU, false, 0.2);
        continue;
      }
      if (c === "r" || c === "p" || c === "q" || c === "a" || c === "m" || c === "c") drawTile(b, c, x, y, ts, 0, (dx, dy) => at(x + dx, y + dy), true);
    }

  // 4. the unexplored dark, with a soft edge
  const dark = new Path2D();
  let anyDark = false;
  for (let y = 0; y < room.h; y++)
    for (let x = 0; x < room.w; x++) if (tiles[y * room.w + x] === "?") { dark.rect(x * ts - 1, y * ts - 1, ts + 2, ts + 2); anyDark = true; }
  if (anyDark) {
    try { b.filter = `blur(${Math.max(2, ts * 0.3)}px)`; } catch {}
    b.fillStyle = "#000";
    b.fill(dark);
    b.filter = "none";
  }
  baseCache = { key, cv };
  return cv;
}

// ------------------------------------------------------------------ generated textures
const TEX = new Map<string, HTMLCanvasElement>();
function texture(kind: "floor" | "wall"): HTMLCanvasElement {
  const hit = TEX.get(kind);
  if (hit) return hit;
  const size = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const g = cv.getContext("2d")!;
  const img = g.createImageData(size, size);
  const seed = kind === "floor" ? 11 : 37;
  // seamless value noise: `period` cells across the texture, wrapping at the edges
  const vn = (x: number, y: number, period: number, s: number) => {
    const fx = (x / size) * period, fy = (y / size) * period;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = hash(x0 % period, y0 % period, s + seed), b2 = hash((x0 + 1) % period, y0 % period, s + seed);
    const c = hash(x0 % period, (y0 + 1) % period, s + seed), d = hash((x0 + 1) % period, (y0 + 1) % period, s + seed);
    return lerp(lerp(a, b2, sx), lerp(c, d, sx), sy);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const n = vn(x, y, 4, 1) * 0.45 + vn(x, y, 8, 2) * 0.27 + vn(x, y, 16, 3) * 0.17 + vn(x, y, 32, 4) * 0.11;
      const ridge = 1 - Math.abs(vn(x, y, 6, 7) * 0.6 + vn(x, y, 12, 8) * 0.4 - 0.5) * 2; // 1 along thin winding lines
      const grain = vn(x, y, 64, 9) - 0.5;
      let r: number, gg: number, bl: number;
      if (kind === "floor") {
        // packed sand and grit, darker in the hollows, with fine cracks and faint green mold
        r = lerp(62, 142, n); gg = lerp(47, 112, n); bl = lerp(30, 74, n);
        if (ridge > 0.955) { const k = (ridge - 0.955) * 16; r *= 1 - 0.5 * k; gg *= 1 - 0.5 * k; bl *= 1 - 0.5 * k; }
        const mold = vn(x, y, 3, 12);
        if (mold > 0.62) { const k = Math.min(0.35, (mold - 0.62) * 1.4); r = lerp(r, 74, k); gg = lerp(gg, 98, k); bl = lerp(bl, 44, k); }
        r += grain * 26; gg += grain * 22; bl += grain * 16;
      } else {
        // dark fleshy rock with red veins
        r = lerp(22, 66, n); gg = lerp(13, 36, n); bl = lerp(13, 34, n);
        if (ridge > 0.9) { const k = Math.min(1, (ridge - 0.9) * 9); r = lerp(r, 128, k * 0.75); gg = lerp(gg, 38, k * 0.6); bl = lerp(bl, 48, k * 0.6); }
        r += grain * 18; gg += grain * 12; bl += grain * 12;
      }
      const i = (y * size + x) * 4;
      img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = bl; img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  TEX.set(kind, cv);
  return cv;
}

// ------------------------------------------------------------------ lighting
let lightCv: HTMLCanvasElement | null = null;
function drawLighting(ctx: CanvasRenderingContext2D, view: View, list: View["units"], L: Layout, cw: number, ch: number, dpr: number, t: number) {
  const room = view.room!;
  const ts = L.ts;
  if (!lightCv) lightCv = document.createElement("canvas");
  const W = Math.floor(cw * dpr), H = Math.floor(ch * dpr);
  if (W <= 0 || H <= 0) return; // stage not laid out yet
  if (lightCv.width !== W || lightCv.height !== H) { lightCv.width = W; lightCv.height = H; }
  const l = lightCv.getContext("2d")!;
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalCompositeOperation = "source-over";
  l.clearRect(0, 0, W, H);
  l.setTransform(dpr, 0, 0, dpr, L.ox * dpr, L.oy * dpr);
  l.fillStyle = view.role === "dm" ? "rgba(3,2,10,0.26)" : "rgba(3,2,10,0.52)";
  l.fillRect(0, 0, room.w * ts, room.h * ts);
  l.globalCompositeOperation = "destination-out";
  const pool = (cx: number, cy: number, r: number, a: number) => {
    const g = l.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.6})`); g.addColorStop(1, "rgba(0,0,0,0)");
    l.fillStyle = g; l.beginPath(); l.arc(cx, cy, r, 0, TAU); l.fill();
  };
  const lit: { x: number; y: number; hero: boolean }[] = [];
  for (const u of list) {
    if (u.down || u.burrowed) continue;
    if (u.side === "hero" && u.templ === "echo") { const d = displayPos(u, t); pool(d.x * ts + ts / 2, d.y * ts + ts / 2, ts * 2.4, 0.5); continue; }
    const d = displayPos(u, t);
    const cx = d.x * ts + ts / 2, cy = d.y * ts + ts / 2;
    if (u.side === "hero") { pool(cx, cy, ts * (6.6 + 0.15 * Math.sin(t / 170 + cx)), 1); lit.push({ x: cx, y: cy, hero: true }); }
    else { pool(cx, cy, ts * 1.9, 0.75); lit.push({ x: cx, y: cy, hero: false }); }
  }
  for (const it of room.items) if (it.kind === "gem" || it.kind === "gold") pool(it.pos.x * ts + ts / 2, it.pos.y * ts + ts / 2, ts * 1.6, 0.55);
  l.globalCompositeOperation = "source-over";
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(lightCv, 0, 0);
  ctx.restore();
  // colored glow on top
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of lit) {
    const r = ts * (p.hero ? 4.5 : 1.6);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, p.hero ? "rgba(255,160,80,0.13)" : "rgba(110,255,70,0.12)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function drawAmbient(ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number) {
  ctx.fillStyle = "rgba(170,220,110,0.35)";
  for (let i = 0; i < 28; i++) {
    const x = ((hash(i, 1) * cw + t * 0.006 * (1 + hash(i, 2))) % cw);
    const y = (ch - ((hash(i, 3) * ch + t * 0.012 * (0.5 + hash(i, 4))) % ch));
    ctx.globalAlpha = 0.15 + 0.2 * Math.sin(t / 900 + i);
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
}

function drawBooks(ctx: CanvasRenderingContext2D, cx: number, cy: number, ts: number, t: number, n: number, rad: number, k: number, openness = 0.3) {
  for (let i = 0; i < n; i++) {
    const a = t / 1100 + (i / n) * TAU;
    const x = cx + Math.cos(a) * ts * rad, y = cy + Math.sin(a) * ts * rad * 0.55 - ts * 0.08;
    drawBook(ctx, x, y, ts * 0.17, a * 2 + i, openness + 0.2 * Math.sin(t / 300 + i), k);
  }
}

function drawBook(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, open: number, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(Math.sin(rot) * 0.5);
  const w = s * (0.7 + open);
  const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 1.7);
  gl.addColorStop(0, "rgba(120,255,160,0.45)"); gl.addColorStop(1, "rgba(120,255,160,0)");
  ctx.fillStyle = gl;
  ctx.beginPath(); ctx.arc(0, 0, s * 1.7, 0, TAU); ctx.fill();
  ctx.fillStyle = "#14583a"; ctx.strokeStyle = "#d8e8e0"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(-w, -s * 0.6, w, s * 1.2, 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#1d7a50";
  ctx.beginPath(); ctx.roundRect(0, -s * 0.6, w, s * 1.2, 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#9bffc0";
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(w * 0.15, i * s * 0.28); ctx.lineTo(w * 0.85, i * s * 0.28); ctx.stroke(); }
  ctx.fillStyle = "#c8ffe0"; ctx.beginPath(); ctx.arc(w * 0.5, 0, s * 0.12, 0, TAU); ctx.fill(); // sigil spark
  ctx.restore();
}

function nudgeOf(id: string, t: number): { x: number; y: number } {
  const n = R.nudge.get(id);
  if (!n) return { x: 0, y: 0 };
  const k = (t - n.start) / n.dur;
  if (k < 0) return { x: 0, y: 0 };
  if (k >= 1) { R.nudge.delete(id); return { x: 0, y: 0 }; }
  const s = Math.sin(Math.min(1, k * 1.6) * Math.PI) * (k < 0.3 ? 1 : 1 - (k - 0.3) * 0.5); // fast out, slower back
  return { x: n.dx * s, y: n.dy * s };
}

function drawParts(ctx: CanvasRenderingContext2D, ts: number, t: number) {
  const dt = Math.min(0.05, Math.max(0, (t - R.lastT) / 1000));
  R.lastT = t;
  for (let pass = 0; pass < 2; pass++) {
    ctx.save();
    if (pass === 1) ctx.globalCompositeOperation = "lighter";
    for (let i = R.parts.length - 1; i >= 0; i--) {
      const p = R.parts[i];
      if (!!p.glow !== (pass === 1)) continue;
      const k = (t - p.born) / p.life;
      if (k >= 1) { R.parts.splice(i, 1); continue; }
      if (k < 0) continue;
      const drag = Math.exp(-(p.drag ?? 2.5) * dt);
      p.vx *= drag; p.vy = p.vy * drag + p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      ctx.fillStyle = p.color;
      const r = Math.max(1, p.size * ts * (p.glow ? 1 - k * 0.5 : 1));
      ctx.beginPath(); ctx.arc(p.x * ts + ts / 2, p.y * ts + ts / 2, r, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

function drawEffects(ctx: CanvasRenderingContext2D, ts: number, t: number) {
  for (let i = R.fx.length - 1; i >= 0; i--) {
    const f = R.fx[i];
    const k = (t - f.start) / f.dur;
    if (k < 0) continue;
    if (f.kind === "call") { R.fx.splice(i, 1); try { f.fn(); } catch (e) { console.error(e); } continue; }
    if (k > 1) { R.fx.splice(i, 1); continue; }
    switch (f.kind) {
      case "impact": {
        // a hard white star at the point of contact
        const cx = f.x * ts + ts / 2, cy = f.y * ts + ts / 2;
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 1 - k;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, ts * f.r * (0.5 + k));
        g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(0.4, hexA(f.color, "aa")); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, ts * f.r * (0.5 + k), 0, TAU); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = Math.max(1.5, ts * 0.05 * (1 - k));
        for (let j = 0; j < 4; j++) {
          const a = (j / 4) * Math.PI + f.x * 1.7 + f.y;
          const L = ts * f.r * (0.6 + k * 0.9);
          ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * L, cy - Math.sin(a) * L); ctx.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L); ctx.stroke();
        }
        ctx.restore();
        break;
      }
      case "explode": {
        const cx = f.x * ts + ts / 2, cy = f.y * ts + ts / 2;
        const R0 = ts * (f.r + 0.6) * (0.25 + 0.85 * Math.sqrt(k));
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = (1 - k) ** 1.4;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R0);
        if (f.fire) { g.addColorStop(0, "rgba(255,255,230,1)"); g.addColorStop(0.3, "rgba(255,200,90,0.95)"); g.addColorStop(0.65, "rgba(255,90,30,0.7)"); g.addColorStop(1, "rgba(120,20,0,0)"); }
        else { g.addColorStop(0, "rgba(240,255,220,1)"); g.addColorStop(0.35, "rgba(180,240,90,0.9)"); g.addColorStop(0.7, "rgba(120,80,200,0.55)"); g.addColorStop(1, "rgba(30,0,60,0)"); }
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R0, 0, TAU); ctx.fill();
        ctx.restore();
        break;
      }
      case "zap": {
        // an instruction of the Warden landing: its tiles flare, and a beam is a hard white line down the middle
        const a = Math.sin(Math.min(1, k) * Math.PI);
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = hexA(f.color, Math.round(a * 170).toString(16).padStart(2, "0"));
        const zp = new Path2D();
        for (const p of f.tiles) zp.rect(p.x * ts, p.y * ts, ts, ts);
        ctx.fill(zp);
        if (f.op === "sun" && f.tiles.length) {
          // the middle of the lanes burns white-gold from him to the far wall
          const mid = f.tiles.filter((p: Pos) => p.x === f.from.x || p.y === f.from.y);
          const z = mid.sort((p: Pos, q: Pos) => (Math.abs(q.x - f.from.x) + Math.abs(q.y - f.from.y)) - (Math.abs(p.x - f.from.x) + Math.abs(p.y - f.from.y)))[0];
          if (z) {
            ctx.lineCap = "butt";
            for (const [w, c] of [[2.6, hexA(f.color, "44")], [1.3, "rgba(255,236,170,0.4)"], [0.45, "rgba(255,255,255,0.8)"]] as const) {
              ctx.strokeStyle = c; ctx.lineWidth = ts * w * a;
              ctx.beginPath(); ctx.moveTo(f.from.x * ts + ts / 2, f.from.y * ts + ts / 2); ctx.lineTo(z.x * ts + ts / 2, z.y * ts + ts / 2); ctx.stroke();
            }
          }
        }
        if (f.op === "beam" && f.tiles.length) {
          const z = f.tiles[f.tiles.length - 1];
          ctx.lineCap = "round";
          for (const [w, c] of [[0.5, hexA(f.color, "88")], [0.2, "rgba(255,255,255,0.95)"]] as const) {
            ctx.strokeStyle = c; ctx.lineWidth = ts * w * a;
            ctx.beginPath(); ctx.moveTo(f.from.x * ts + ts / 2, f.from.y * ts + ts / 2); ctx.lineTo(z.x * ts + ts / 2, z.y * ts + ts / 2); ctx.stroke();
          }
        }
        ctx.restore();
        break;
      }
      case "pillar": {
        // Silver Beam: a column of pale light dropping onto one tile
        const cx = f.x * ts + ts / 2, cy = f.y * ts + ts / 2, a = Math.sin(Math.min(1, k) * Math.PI);
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        const g = ctx.createLinearGradient(cx, cy - ts * 7, cx, cy);
        g.addColorStop(0, "rgba(200,215,255,0)"); g.addColorStop(1, hexA(f.color, Math.round(a * 230).toString(16).padStart(2, "0")));
        ctx.fillStyle = g; ctx.fillRect(cx - ts * 0.3 * (0.6 + 0.4 * a), cy - ts * 7, ts * 0.6 * (0.6 + 0.4 * a), ts * 7);
        ctx.fillStyle = `rgba(255,255,255,${0.8 * a})`; ctx.fillRect(cx - ts * 0.07, cy - ts * 7, ts * 0.14, ts * 7);
        const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, ts * 0.7);
        pool.addColorStop(0, `rgba(230,238,255,${0.9 * a})`); pool.addColorStop(1, "rgba(160,180,255,0)");
        ctx.fillStyle = pool; ctx.beginPath(); ctx.ellipse(cx, cy + ts * 0.1, ts * 0.7, ts * 0.35, 0, 0, TAU); ctx.fill();
        ctx.restore();
        break;
      }
      case "dust": {
        ctx.globalAlpha = 0.35 * (1 - k);
        ctx.fillStyle = "#c9a468";
        ctx.beginPath(); ctx.arc(f.x * ts + ts / 2, f.y * ts + ts * 0.8, ts * (0.08 + 0.16 * k), 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
        break;
      }
      case "ping": {
        const cx = f.x * ts + ts / 2, cy = f.y * ts + ts / 2;
        const fade = k > 0.8 ? (1 - k) / 0.2 : 1;
        for (let i = 0; i < 3; i++) {
          const p = (k * 4 + i / 3) % 1;
          ctx.globalAlpha = fade * (1 - p) * 0.9;
          ctx.strokeStyle = f.color; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(cx, cy, ts * (0.35 + p * 1.15), 0, TAU); ctx.stroke();
        }
        ctx.globalAlpha = fade;
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
        ctx.strokeRect(f.x * ts + 2, f.y * ts + 2, ts - 4, ts - 4);
        if (f.label) {
          ctx.font = `700 ${Math.max(11, Math.round(ts * 0.36))}px Cinzel, Georgia, serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
          ctx.lineWidth = 4; ctx.strokeStyle = "#000000cc"; ctx.strokeText(f.label, cx, f.y * ts - 5);
          ctx.fillStyle = f.color; ctx.fillText(f.label, cx, f.y * ts - 5);
        }
        ctx.globalAlpha = 1;
        break;
      }
      case "ring": {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = f.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(f.x * ts + ts / 2, f.y * ts + ts / 2, ts * f.r * (0.3 + k), 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      }
      case "burst": {
        ctx.globalAlpha = (1 - k) * 0.8;
        const cx = f.x * ts + ts / 2, cy = f.y * ts + ts / 2;
        const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * (f.r + 0.5) * (0.4 + k));
        g.addColorStop(0, hexA(f.color, "cc")); g.addColorStop(1, hexA(f.color, "00"));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, ts * (f.r + 0.5) * (0.4 + k), 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
        break;
      }
      case "spark": {
        const cx = f.x * ts + ts / 2, cy = f.y * ts + ts / 2;
        ctx.fillStyle = f.color;
        ctx.globalAlpha = 1 - k;
        for (let j = 0; j < f.n; j++) {
          const a = (j / f.n) * TAU + hash(j, 5);
          const d = ts * 0.5 * k * (0.6 + hash(j, 9));
          ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d - k * ts * 0.1, 3, 3);
        }
        ctx.globalAlpha = 1;
        break;
      }
      case "arc": {
        ctx.strokeStyle = "#fff6a0"; ctx.lineWidth = 3; ctx.globalAlpha = 1 - k;
        ctx.beginPath();
        const x0 = f.from.x * ts + ts / 2, y0 = f.from.y * ts + ts / 2, x1 = f.to.x * ts + ts / 2, y1 = f.to.y * ts + ts / 2;
        ctx.moveTo(x0, y0);
        for (let j = 1; j <= 5; j++) ctx.lineTo(lerp(x0, x1, j / 5) + (Math.random() - 0.5) * ts * 0.3, lerp(y0, y1, j / 5) + (Math.random() - 0.5) * ts * 0.3);
        ctx.stroke(); ctx.globalAlpha = 1;
        break;
      }
      case "cast": {
        const x0 = f.from.x * ts + ts / 2, y0 = f.from.y * ts + ts / 2;
        const x1 = f.to.x * ts + ts / 2, y1 = f.to.y * ts + ts / 2;
        const col = f.heal ? "#bfffa8" : DAMAGE_COLORS[f.type] ?? "#e8dcff";
        if (f.books > 0) {
          // phantom books fly from the caster to the target
          for (let j = 0; j < f.books; j++) {
            const kk = clamp01(k * 1.3 - j * 0.05);
            const spread = Math.sin(kk * Math.PI) * ts * 0.9 * (j % 2 ? 1 : -1) * (j / f.books);
            const x = lerp(x0, x1, kk) + spread * 0.3, y = lerp(y0, y1, kk) + spread;
            drawBook(ctx, x, y - ts * 0.1, ts * 0.17, t / 100 + j, 0.7, 1 - Math.max(0, kk - 0.85) * 6);
          }
        } else if (f.gun) {
          // bullet: a hot streak the whole way, gone almost instantly
          const kk = clamp01(k * 2.2);
          const hx = lerp(x0, x1, kk), hy = lerp(y0, y1, kk);
          const tx = lerp(x0, x1, Math.max(0, kk - 0.45)), ty = lerp(y0, y1, Math.max(0, kk - 0.45));
          ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
          ctx.strokeStyle = "rgba(255,190,90,0.5)"; ctx.lineWidth = Math.max(4, ts * 0.14); ctx.globalAlpha = 1 - k;
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
          ctx.strokeStyle = "#fffbe0"; ctx.lineWidth = Math.max(1.5, ts * 0.05);
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
          ctx.restore();
        } else if (f.ranged || f.aoe) {
          // spell bolt: glowing orb with a tail of sparks
          const kk = clamp01(k * (f.aoe ? 1.15 : 1.5));
          const hx = lerp(x0, x1, kk), hy = lerp(y0, y1, kk) - Math.sin(kk * Math.PI) * ts * (f.aoe ? 0.9 : 0.25);
          if (kk < 1) {
            ctx.save(); ctx.globalCompositeOperation = "lighter";
            const rr = ts * (f.aoe ? 0.42 : 0.26);
            const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, rr);
            g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, hexA(col, "ee")); g.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hx, hy, rr, 0, TAU); ctx.fill();
            ctx.restore();
            if (Math.random() < 0.9) spray(hx / ts - 0.5, hy / ts - 0.5, f.aoe ? 3 : 1, PARTICLE_COLORS[f.type] ?? [col, "#ffffff"], { speed: 0.9, life: 380, size: 0.05, glow: true, drag: 1 });
          }
        } else if (f.melee) {
          // a wide bright crescent that sweeps through the target
          const a0 = Math.atan2(y1 - y0, x1 - x0);
          const sweep = -1.3 + k * 2.6;
          const mx = lerp(x0, x1, 0.62), my = lerp(y0, y1, 0.62);
          ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
          for (let j = 0; j < 3; j++) {
            ctx.globalAlpha = (1 - k) * (1 - j * 0.3);
            ctx.strokeStyle = j === 0 ? "#ffffff" : hexA(col === "#fff" ? "#f4ecd6" : col, "ff");
            ctx.lineWidth = Math.max(2, ts * (0.07 + j * 0.06));
            ctx.beginPath(); ctx.arc(mx, my, ts * 0.62, a0 + sweep - 0.9 - j * 0.12, a0 + sweep); ctx.stroke();
          }
          ctx.restore();
        }
        break;
      }
    }
  }
}
