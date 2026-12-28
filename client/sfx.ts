// Sound effects. Each one is synthesized here unless the sounds/ folder holds a recording of the same name.
// Silent until the first click (browsers do not allow sound before it).
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
export let muted = false;
try { muted = localStorage.getItem("virband-muted") === "1"; } catch {}

let meter: AnalyserNode | null = null;
const meterBuf = new Float32Array(2048);
/** For tests: the loudest sample going to the speakers right now (0 = silence, 1 = full scale), and whether sound is running. */
export function outputPeak() {
  if (!ctx || !meter) return { peak: 0, state: "none" };
  meter.getFloatTimeDomainData(meterBuf);
  let p = 0;
  for (let i = 0; i < meterBuf.length; i++) { const a = Math.abs(meterBuf[i]); if (a > p) p = a; }
  return { peak: Math.round(p * 1000) / 1000, state: ctx.state as string };
}

export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem("virband-muted", m ? "1" : "0"); } catch {}
  if (master) master.gain.value = m ? 0 : 0.5;
}

function ensure() {
  if (ctx) return ctx;
  try {
    ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    // a limiter after the master volume, so a pile-up of blows and explosions never crackles
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 10; lim.attack.value = 0.003; lim.release.value = 0.18;
    meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    master.connect(lim); lim.connect(meter); meter.connect(ctx.destination);
  } catch { ctx = null; }
  return ctx;
}

/** The shared output for anything else that makes sound (the music): it then obeys mute, the limiter and the test meter. */
export function audioOut() {
  const c = ensure();
  return c && master ? { ctx: c, master } : null;
}

window.addEventListener("pointerdown", () => { const c = ensure(); if (c && c.state === "suspended") c.resume(); startDrone(); }, { once: false });

// ---------------------------------------------------------------- recorded sounds
// Files in the sounds/ folder replace the synthesized sound of the same name (see sounds/README.txt).
// "squelch.mp3", "squelch_2.mp3", "squelch_3.mp3" are takes of one sound; one is picked at random each time.
type Sample = { buf: AudioBuffer; start: number; dur: number; gain: number };
const samples = new Map<string, Sample[]>();
const lastTake = new Map<string, number>();
/** How loud each recorded sound plays (1 = as loud as it can go). Anything not listed uses 0.7. */
const LEVEL: Record<string, number> = {
  click: 0.25, step: 0.3, skitter: 0.3, claw: 0.65, whiff: 0.45, loot: 0.5, tele: 0.5, spawn: 0.55, cast: 0.6, pages: 0.6, heal: 0.6, arrow: 0.6,
  slash: 0.65, squelch: 0.7, thud: 0.7, death: 0.75, revolver: 0.8, banner: 0.8, whoosh: 0.8, down: 0.85,
  rifle: 0.9, crit: 0.95, boom: 1, bossdeath: 1, ambience: 0.16,
  // families: "hit-fire" uses "hit", "death-brute" uses "death", and so on, unless listed by its full name
  hit: 0.4, "spawn-pitfiend": 0.95, "spawn-matriarch": 0.95, "death-pitfiend": 1, "death-matriarch": 1,
  hide: 0.5, dash: 0.5, tonic: 0.5, sink: 0.6, collapse: 0.95,
  map: 0.6, guidingbolt: 0.65, surge: 0.75, disarm: 0.5, // "map" covers every map-* sound
  ping: 0.45, eldritchblast: 0.65, "banner-surge": 0.95, "banner-silent": 0.9, "death-conduit": 0.85,
  growth: 0.6, shape: 0.55, mount: 0.6, thornwhip: 0.7, monkeylance: 0.7, falcondive: 0.8, pack: 0.65, elemental: 0.8, // Muddle
  sunbeam: 0.95, silverbeam: 0.7, rejuvenation: 0.55, regrowth: 0.6, tranquility: 0.7, recycle: 0.55, entanglingroots: 0.7, treeform: 0.6, // Borc
  "spawn-lich": 0.95, "spawn-warden": 0.95, "death-lich": 1, "death-warden": 1, progbeam: 0.85, progslam: 0.9, freed: 0.5, // the two bosses of 2026-11-22
  progclamp: 0.8, progassemble: 0.6, progmarch: 0.85, progrepair: 0.6, progannounce: 0.5, dronesaw: 0.65, glitchspray: 0.7, glitchburst: 0.7, "death-phylactery": 0.85,
  lichcollapse: 0.8, gravebolt: 0.65, rotbloom: 0.7, lifedrain: 0.65, graspingdead: 0.7, hollowscream: 0.85, raisehollow: 0.7, phylacterycall: 0.65,
  trickle: 0.3, burstopen: 0.8,
  "spawn-hydra": 0.95, "death-hydra": 1, "spawn-captain": 0.8, rally: 0.8, firebreath: 0.85, tremor: 0.9, swivelgun: 0.8, // the Dune Sea (2026-12-01)
  "spawn-commodore": 0.95, "death-commodore": 1, "spawn-efreet": 0.95, "death-efreet": 1, broadside: 0.9, pillaroffire: 0.9, risingheat: 0.6, laygun: 0.7, // the dungeons
  "spawn-entheranax": 1, "death-entheranax": 1, lightningbreath: 0.9, lightningstrike: 0.85, charge: 0.6, "death-arcsentinel": 0.9, // Entheranax
  "spawn-auditor": 0.95, "death-auditor": 1, eyeray: 0.7, rotgaze: 0.8, firewave: 0.95, fiendhurl: 0.9, tailsweep: 0.85, wingbuffet: 0.85, // the Auditor, the bosses' throws (2026-12-25)
  jump: 0.5, prismtune: 0.5, relicfling: 0.75,
  sharktooth: 0.75, hurl: 0.85, rage: 0.85, // Sutha (2026-12-26)
  heedless: 0.75, whirlingteeth: 0.8, haulout: 0.85, bloodinwater: 0.6, absolutelynot: 0.95, stuckin: 0.65, unstoppable: 0.7, longleap: 0.6, // her second set (2026-12-27)
};
/** Longest each recorded sound may play, in seconds; a longer clip fades out here. Anything not listed gets 2. */
const MAXLEN: Record<string, number> = {
  map: 3.5, "map-move": 1.6, "map-reveal": 1.4, "map-lore": 1.8, guidingbolt: 1.2, surge: 1.2, disarm: 1.1,
  click: 0.25, step: 0.5, skitter: 0.6, claw: 0.8, whiff: 0.6, squelch: 0.8, thud: 0.8, slash: 0.8, arrow: 1, tele: 1, loot: 1.1, cast: 1.2, spawn: 1.2,
  pages: 1.3, whoosh: 1.5, death: 1.7, revolver: 2.2, crit: 1.8, heal: 1.8, rifle: 2.2, down: 2.4, boom: 3, banner: 3.5, bossdeath: 5,
  bite: 0.9, acidspit: 1.2, frostbrand: 1.2, fireball: 1.5, smite: 1.5, echoplace: 1.2, wail: 2, brood: 2.2, hellfire: 2.5,
  hit: 0.9, "spawn-pitfiend": 3.2, "spawn-matriarch": 3.2, "death-pitfiend": 5, "death-matriarch": 5,
  hide: 1, dash: 0.8, haste: 1.3, challenge: 1.6, feed: 1.3, tonic: 2.2, shove: 1, burrow: 1.3, erupt: 1.6, maul: 1.5,
  acidlash: 1.2, eggbarrage: 1.8, bless: 1.6, bindingpages: 1.4, fall: 2.6, sink: 1.3, snare: 1, spores: 1.4, collapse: 2.6,
  "death-burrower": 2.4, "death-unfurled": 2.1, "death-spitter": 2.1, "banner-combat": 3.2,
  ping: 0.9, eldritchblast: 2.4, "banner-surge": 2.8, "banner-windup": 2.6, "banner-silent": 3.4, "death-conduit": 2,
  growth: 2.2, shape: 1.1, mount: 1.8, thornwhip: 1, monkeylance: 0.7, falcondive: 1.6, pack: 2.4, elemental: 2.2, // Muddle
  sunbeam: 3, silverbeam: 1.4, rejuvenation: 1.6, regrowth: 1.8, tranquility: 3.6, entanglingroots: 1.8, recycle: 1.8, treeform: 1.8, trickle: 0.8, // Borc
  "spawn-lich": 3.2, "spawn-warden": 3.2, "death-lich": 5, "death-warden": 5, progbeam: 1.6, progslam: 1.6, progmarch: 1.8, progassemble: 1.6, progrepair: 1.6,
  progclamp: 1.3, progannounce: 1.8, dronesaw: 1.1, glitchspray: 1.3, glitchburst: 1.8, "death-drone": 1.2, "death-phylactery": 2.4, freed: 1.1,
  lichcollapse: 2, gravebolt: 1.2, rotbloom: 1.2, lifedrain: 1.8, graspingdead: 1.8, hollowscream: 2, raisehollow: 2.4, phylacterycall: 1.3, burstopen: 1.8,
  // the Dune Sea (2026-12-01): pirates, the hydra and its young, earth and fire, the shop's gear, the ship
  "spawn-pirate": 1.6, "death-pirate": 1.4, "spawn-captain": 2.2, "death-captain": 1.8, "spawn-beast": 1.3, "death-beast": 1.4,
  "spawn-stone": 1.6, "death-stone": 1.8, "spawn-flame": 1.3, "death-flame": 1.3, "spawn-hydra": 3.2, "death-hydra": 4.5,
  musket: 2, captainpistol: 1.4, harpoon: 1.2, powderbomb: 2, rally: 2.2, hydrabite: 0.9, firebreath: 2.2, sanddive: 1.6,
  stoneslam: 1, tremor: 2.2, flametouch: 0.9, grapple: 2, frostflask: 1.3, swivelgun: 2,
  "map-sail": 2.4, "map-boiler": 2.6, "map-boon": 2.4, "map-relic": 2,
  // the three dungeons (2026-12-01): the Commodore and her guns, the efreet and his fire
  "spawn-commodore": 3.2, "death-commodore": 2.4, "spawn-efreet": 3.2, "death-efreet": 3.6, broadside: 2.4, laygun: 1.6, priceonhead: 1.6,
  efreetscimitar: 1.1, hurlflame: 1.3, pillaroffire: 2.2, risingheat: 2,
  // Entheranax and his lair (2026-12-01)
  "spawn-entheranax": 3.2, "death-entheranax": 3.6, lightningbreath: 2.4, dragonrend: 1.1, sandflight: 2, lightningstrike: 2.2, charge: 2,
  greed: 1.6, sentinelblade: 1.2, "death-arcsentinel": 3, relicglass: 1.8, wyrmlingbreath: 1.2,
  // the Vir Auditor, the bosses' throws, the leap, the prism, the lesser head (2026-12-25)
  "spawn-auditor": 3.2, "death-auditor": 4.5, eyeray: 1.2, rotgaze: 3.2, firewave: 2.8, fiendhurl: 1.2, tailsweep: 1.8, wingbuffet: 1.8,
  jump: 1.1, prismtune: 1.2, relicfling: 1.8, "map-bolt": 1.8, "map-loot": 1.8,
  sharktooth: 1.2, hurl: 1.6, rage: 2.2, // Sutha
  heedless: 1.6, whirlingteeth: 1.6, haulout: 2.2, bloodinwater: 1.8, absolutelynot: 2, stuckin: 1.4, unstoppable: 1.3, longleap: 1.6,
};
/** A setting for a sound: its own entry, else its family's (the part before the hyphen), else the default. */
function setting(table: Record<string, number>, name: string, dflt: number) {
  return table[name] ?? table[name.split("-")[0]] ?? dflt;
}
/** The last sounds asked for and where each came from; lets a test check that files are used without hearing them. */
export const sfxLog: { name: string; source: "file" | "synth" }[] = [];
export function soundNames() { return [...samples.keys()]; }
/** Whether a recording of this name is loaded (so a caller can play it once instead of a pattern of general sounds). */
export const hasSound = (name: string) => samples.has(name.toLowerCase());
/** Files in the sounds folder that were left out because they are silent or too faint (for tests and tidying up). */
export const ignoredFiles: string[] = [];
/** For tests: every loaded recording with the part of it that plays (seconds) and its gain. */
export function soundInfo() {
  const out: Record<string, { clip: number; start: number; plays: number; gain: number }[]> = {};
  const r = (n: number) => Math.round(n * 100) / 100;
  for (const [name, takes] of samples) out[name] = takes.map((s) => ({ clip: r(s.buf.duration), start: r(s.start), plays: r(Math.min(s.dur, setting(MAXLEN, name, 2))), gain: r(s.gain) }));
  return out;
}

/** Cut the silence off both ends and work out how much to turn the clip up or down. */
function measure(buf: AudioBuffer, name: string): Sample {
  let peak = 0;
  const chans: Float32Array[] = [];
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    chans.push(d);
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
  }
  if (peak < 0.03) return { buf, start: 0, dur: buf.duration, gain: 0 }; // a near-silent file (a failed take) is ignored
  const loud = (i: number, th: number) => chans.some((d) => Math.abs(d[i]) > th);
  let first = 0, lastI = buf.length - 1;
  while (first < lastI && !loud(first, peak * 0.03)) first++;
  while (lastI > first && !loud(lastI, peak * 0.004)) lastI--;
  const start = Math.max(0, first / buf.sampleRate - 0.003);
  const dur = Math.min(buf.duration, lastI / buf.sampleRate + 0.03) - start;
  // Loudness: match the loudest 40 ms stretch of every clip (how loud it sounds), but never push a peak past full scale.
  const win = Math.max(1, Math.floor(buf.sampleRate * 0.04));
  let loudest = 0;
  for (let i = first; i + win <= lastI + 1; i += win >> 1) {
    let sum = 0;
    for (const d of chans) for (let j = i; j < i + win; j++) sum += d[j] * d[j];
    const rms = Math.sqrt(sum / (win * chans.length));
    if (rms > loudest) loudest = rms;
  }
  const norm = Math.min(0.98 / peak, loudest > 0 ? 0.3 / loudest : 1);
  if (norm > 16) return { buf, start, dur, gain: 0 }; // so faint that turning it up would mostly bring out hiss: ignored
  return { buf, start, dur, gain: norm * setting(LEVEL, name, 0.7) };
}

export function loadSounds(done?: () => void) {
  let dec: BaseAudioContext;
  try { dec = new OfflineAudioContext(2, 2, 44100); } catch { done?.(); return; }
  // A file is asked for again, a little later each time, when the answer is not the file. A free Cloudflare tunnel
  // refuses requests (429) when a page asks for too many things at once, which is why only a few are open at a time.
  const grab = async (url: string): Promise<ArrayBuffer | null> => {
    for (let t = 0; t < 5; t++) {
      try {
        const r = await fetch(url + (t ? "?r=" + t : ""));
        if (r.ok) return await r.arrayBuffer();
        if (r.status === 404) return null;
      } catch {}
      await new Promise((res) => setTimeout(res, 500 * (t + 1)));
    }
    return null;
  };
  fetch("/sound-list").then((r) => r.json()).then(async (files: string[]) => {
    let next = 0;
    const worker = async () => {
      while (next < files.length) {
        const f = files[next++];
        const m = /^([a-z0-9-]+?)(?:_\d+)?\.(mp3|ogg|wav)$/i.exec(f);
        if (!m) continue;
        const name = m[1].toLowerCase();
        try {
          const data = await grab("/sounds/" + encodeURIComponent(f));
          if (!data) continue;
          const buf = await dec.decodeAudioData(data);
          const s = measure(buf, name);
          if (!s.gain) { ignoredFiles.push(f); continue; }
          if (!samples.has(name)) samples.set(name, []);
          samples.get(name)!.push(s);
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (droneOn) startBed();
    done?.();
  }).catch(() => done?.());
}

/** Play a recorded sound if the folder has one. False means there is none, so the caller falls back. */
function playSample(name: string): boolean {
  const takes = samples.get(name);
  if (!takes || !takes.length) return false;
  const c = ensure();
  if (!c || !master || c.state !== "running") return true;
  let i = Math.floor(Math.random() * takes.length);
  if (takes.length > 1 && i === lastTake.get(name)) i = (i + 1) % takes.length;
  lastTake.set(name, i);
  const s = takes[i];
  const src = c.createBufferSource();
  src.buffer = s.buf;
  if (name !== "banner" && name !== "bossdeath") src.playbackRate.value = 0.95 + Math.random() * 0.1; // never twice quite the same
  const g = c.createGain();
  const t = c.currentTime, max = setting(MAXLEN, name, 2);
  g.gain.setValueAtTime(s.gain, t);
  if (s.dur > max) {
    // a clip that runs long fades out instead of trailing on over the next blows
    const fade = Math.min(0.25, max * 0.4);
    g.gain.setValueAtTime(s.gain, t + max - fade);
    g.gain.linearRampToValueAtTime(0, t + max);
  }
  src.connect(g); g.connect(master);
  src.start(t, s.start, Math.min(s.dur, max + 0.05));
  return true;
}

// A very quiet, slowly breathing cave drone under everything, for mood.
// A recorded "ambience" sound, if there is one, loops instead.
let droneOn = false;
let droneOut: GainNode | null = null;
let bedOn = false;
function startBed() {
  const c = ensure(), s = samples.get("ambience")?.[0];
  if (bedOn || !c || !master || !s) return;
  bedOn = true;
  const src = c.createBufferSource();
  src.buffer = s.buf; src.loop = true;
  const g = c.createGain();
  g.gain.value = 0;
  g.gain.linearRampToValueAtTime(s.gain, c.currentTime + 3);
  src.connect(g); g.connect(master); src.start();
  if (droneOut) droneOut.gain.linearRampToValueAtTime(0, c.currentTime + 3);
}
function startDrone() {
  const c = ensure();
  if (droneOn || !c || !master) return;
  droneOn = true;
  if (samples.has("ambience")) { startBed(); return; }
  const out = c.createGain();
  out.gain.value = 0.05;
  out.connect(master);
  droneOut = out;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass"; lp.frequency.value = 220;
  lp.connect(out);
  for (const [f, v] of [[48, 0.9], [72.3, 0.5], [96.8, 0.25]] as const) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = "sawtooth"; o.frequency.value = f; g.gain.value = v;
    o.connect(g); g.connect(lp); o.start();
  }
  const lfo = c.createOscillator(), lg = c.createGain();
  lfo.frequency.value = 0.07; lg.gain.value = 0.03;
  lfo.connect(lg); lg.connect(out.gain); lfo.start();
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
  const c = ensure();
  if (!c || !master || c.state !== "running") return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, lp = 2000, delay = 0) {
  const c = ensure();
  if (!c || !master || c.state !== "running") return;
  const t = c.currentTime + delay;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "lowpass"; f.frequency.value = lp;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
}

let last: Record<string, number> = {};
/** The sounds this file can synthesize. Any other name is heard only when the sounds folder has a recording of it. */
const SYNTH = new Set(["hit", "squelch", "thud", "whiff", "slash", "rifle", "revolver", "arrow", "whoosh", "pages", "boom", "bossdeath",
  "down", "crit", "swing", "cast", "heal", "death", "spawn", "tele", "loot", "banner", "click", "ping", "growth", "shape", "mount", "pack", "elemental",
  "progbeam", "progslam", "progclamp", "progassemble", "progmarch", "progrepair", "freed", "sunbeam"]);
/**
 * Play a sound. `special` is one or more exact names tried first (an ability such as "fireball", or "death-brute"
 * then "death-undead"): the first that has a recording in the sounds folder plays; otherwise the general sound
 * `name` does, recorded or synthesized.
 */
export function sfx(name: string, special?: string | string[]) {
  name = name.toLowerCase(); // recordings are stored under lower-case names ("eggBarrage" -> "eggbarrage")
  const now = performance.now();
  if (now - (last[name] ?? 0) < 45) return;
  last[name] = now;
  const note = (n: string, source: "file" | "synth") => { sfxLog.push({ name: n, source }); if (sfxLog.length > 60) sfxLog.shift(); };
  for (const s of special ? (Array.isArray(special) ? special : [special]) : []) {
    const sp = s.toLowerCase();
    if (sp && playSample(sp)) return note(sp, "file");
  }
  if (playSample(name)) return note(name, "file");
  if (name === "claw") name = "slash"; // no recording of claws: the built-in blade sound stands in
  if (!SYNTH.has(name)) return; // footsteps, element hits, ability flourishes: recordings only
  note(name, "synth");
  switch (name) {
    case "hit": noise(0.12, 0.5, 1400); tone(130, 0.12, "triangle", 0.25, 60); break;
    // wet crunch when a Vir is struck
    case "squelch": noise(0.16, 0.55, 900); noise(0.08, 0.35, 3200, 0.02); tone(160, 0.14, "triangle", 0.28, 55); tone(320, 0.07, "sine", 0.12, 120, 0.03); break;
    // dull armored thud when a hero is struck
    case "thud": noise(0.14, 0.5, 600); tone(95, 0.2, "sine", 0.4, 45); tone(700, 0.05, "square", 0.06, 300); break;
    case "whiff": noise(0.14, 0.18, 5200); tone(900, 0.12, "sine", 0.04, 300); break;
    // blade: a sharp airy sweep then a ring of steel
    case "slash": noise(0.13, 0.4, 6500); tone(1700, 0.16, "triangle", 0.07, 700, 0.03); tone(2600, 0.2, "sine", 0.035, 2200, 0.05); break;
    // rifle: crack, body thump, long tail
    case "rifle": noise(0.05, 0.9, 9000); noise(0.35, 0.5, 1100, 0.02); tone(150, 0.3, "sine", 0.5, 38); tone(2200, 0.04, "square", 0.1, 600); noise(0.7, 0.14, 500, 0.1); break;
    case "revolver": noise(0.04, 0.7, 8000); noise(0.18, 0.4, 1500, 0.015); tone(190, 0.16, "sine", 0.4, 55); break;
    case "arrow": noise(0.16, 0.25, 7000); tone(520, 0.14, "triangle", 0.1, 180); break;
    // spell launch: a rising rush of air
    case "whoosh": noise(0.5, 0.35, 1200); tone(120, 0.5, "sawtooth", 0.12, 420); tone(260, 0.45, "sine", 0.1, 760, 0.04); break;
    case "pages": for (let i = 0; i < 5; i++) noise(0.05, 0.22, 5000 + i * 500, i * 0.045); tone(880, 0.3, "sine", 0.07, 1320, 0.05); break;
    // explosion: sub drop, crack and a rolling tail
    case "boom": tone(110, 0.9, "sine", 0.7, 26); tone(60, 1.1, "triangle", 0.5, 22, 0.02); noise(0.12, 0.9, 7000); noise(0.9, 0.6, 700, 0.03); noise(1.6, 0.22, 260, 0.2); break;
    case "bossdeath": tone(140, 2.2, "sawtooth", 0.4, 24); tone(210, 1.8, "square", 0.12, 30, 0.1); noise(1.8, 0.6, 500); tone(55, 2.4, "sine", 0.6, 20, 0.2); break;
    case "down": tone(220, 0.7, "sawtooth", 0.3, 50); tone(110, 0.9, "sine", 0.4, 36, 0.05); noise(0.3, 0.4, 500); break;
    case "crit": noise(0.06, 0.9, 8000); noise(0.3, 0.7, 2400, 0.02); tone(240, 0.35, "sawtooth", 0.32, 45); tone(90, 0.4, "sine", 0.5, 30); tone(1320, 0.3, "triangle", 0.1, 440, 0.04); break;
    case "swing": noise(0.1, 0.3, 4000); break;
    case "cast": tone(520, 0.35, "sine", 0.18, 1040); tone(780, 0.3, "triangle", 0.1, 390, 0.05); break;
    case "heal": tone(660, 0.2, "sine", 0.2); tone(880, 0.25, "sine", 0.2, undefined, 0.1); tone(1320, 0.3, "sine", 0.15, undefined, 0.2); break;
    case "death": tone(200, 0.45, "sawtooth", 0.22, 38); noise(0.35, 0.5, 800); noise(0.12, 0.4, 3500, 0.05); tone(420, 0.12, "sine", 0.1, 90, 0.08); break;
    case "spawn": tone(90, 0.35, "sine", 0.3, 220); noise(0.2, 0.2, 500); break;
    case "tele": tone(1200, 0.2, "sine", 0.15, 300); break;
    case "loot": tone(990, 0.12, "triangle", 0.2); tone(1320, 0.2, "triangle", 0.2, undefined, 0.08); break;
    case "banner": tone(70, 1.2, "sawtooth", 0.18, 45); tone(105, 1.2, "sine", 0.15, 60); break;
    case "click": tone(420, 0.05, "square", 0.05); break;
    // "look here": two clear rising notes
    case "ping": tone(990, 0.1, "sine", 0.16, 990); tone(1480, 0.22, "sine", 0.14, 1480, 0.1); break;
    // Muddle: plants forcing their way up (a run of dry creaks over a low swell)
    case "growth": for (let i = 0; i < 6; i++) noise(0.07, 0.24, 1700 + i * 320, i * 0.06); tone(90, 0.5, "triangle", 0.18, 210); break;
    // the spirit pack answering: a thin rising howl with a second voice under it
    case "pack": tone(330, 0.9, "sine", 0.16, 520); tone(247, 1, "triangle", 0.09, 392, 0.08); noise(0.5, 0.06, 2400, 0.1); break;
    // the earth spirit: stone grinding up through the floor, a deep knock under it
    case "elemental": noise(0.5, 0.5, 260); noise(0.35, 0.3, 700, 0.06); tone(58, 0.55, "triangle", 0.3, 38); tone(92, 0.25, "sine", 0.18, 60, 0.12); break;
    // the Clockwork Warden's instructions landing
    case "progbeam": tone(1800, 0.5, "sawtooth", 0.16, 240); tone(900, 0.55, "square", 0.08, 120, 0.02); noise(0.5, 0.3, 5000, 0.03); tone(70, 0.6, "sine", 0.35, 40, 0.05); break;
    case "progslam": tone(80, 0.6, "sine", 0.6, 30); noise(0.25, 0.7, 500); noise(0.6, 0.25, 220, 0.08); tone(420, 0.08, "square", 0.08, 160); break;
    case "progclamp": tone(700, 0.05, "square", 0.12, 400); noise(0.06, 0.5, 3000, 0.05); tone(180, 0.18, "triangle", 0.3, 90, 0.06); break;
    case "progassemble": for (let i = 0; i < 5; i++) { tone(500 + i * 110, 0.05, "square", 0.07, undefined, i * 0.08); noise(0.03, 0.2, 4000, i * 0.08 + 0.03); } break;
    case "progmarch": for (let i = 0; i < 5; i++) { tone(70, 0.14, "sine", 0.4, 45, i * 0.11); noise(0.07, 0.3, 600, i * 0.11); } break;
    case "progrepair": tone(300, 0.5, "triangle", 0.12, 900); for (let i = 0; i < 4; i++) tone(1200 + i * 150, 0.04, "square", 0.05, undefined, i * 0.1); break;
    // Borc's Sunbeam: a rising roar of light with a hard bright edge and a long warm tail
    case "sunbeam": tone(220, 1.1, "sawtooth", 0.2, 880); tone(330, 1.1, "triangle", 0.14, 1320, 0.03); noise(1.1, 0.45, 3200); noise(1.4, 0.2, 600, 0.2); tone(70, 1.2, "sine", 0.4, 45, 0.05); tone(1760, 0.5, "sine", 0.06, 2640, 0.1); break;
    // an ally pulled loose
    case "freed": noise(0.1, 0.3, 2600); tone(520, 0.14, "triangle", 0.14, 880, 0.04); break;
    // a change of shape: a quick rising shimmer and a soft pop
    case "shape": tone(300, 0.35, "sine", 0.2, 1200); tone(450, 0.3, "triangle", 0.1, 1800, 0.05); noise(0.15, 0.2, 4200, 0.26); break;
    // Bill the Bird answering the whistle: two falling cries
    case "mount": tone(2600, 0.2, "sawtooth", 0.09, 1700); tone(2900, 0.3, "sawtooth", 0.08, 1500, 0.22); noise(0.3, 0.1, 6000, 0.04); break;
  }
}
