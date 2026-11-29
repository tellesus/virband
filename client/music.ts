// Music. One track plays at a time, chosen by what is happening in the game (see musicFor in main.ts).
// The tracks are files in the music/ folder (music/README.txt); with no files there is simply no music.
// Tracks are streamed, not decoded up front, and every fade is done by the audio engine itself, so the music
// behaves the same when the game sits in a background tab behind a voice call.
import { audioOut } from "./sfx";

const VOL = 0.27;  // music sits well under the sound effects (measured: about a third of a hit's peak)
const FADE = 2.5;  // seconds, in and out

/** "combat" -> ["/music/combat.mp3", "/music/combat_2.mp3"]: several files of one name take turns. */
const tracks = new Map<string, string[]>();
const turn = new Map<string, number>();
type Playing = { name: string; url: string; el: HTMLAudioElement; g: GainNode; once: boolean };
let cur: Playing | null = null;
let wantNames: string[] | null = null;
let wantOnce = false;

export let musicOn = true;
try { musicOn = localStorage.getItem("virband-music") !== "0"; } catch {}
export function setMusicOn(on: boolean) {
  musicOn = on;
  try { localStorage.setItem("virband-music", on ? "1" : "0"); } catch {}
  sync();
}

export function loadMusic() {
  fetch("/music-list").then((r) => r.json()).then((files: string[]) => {
    for (const f of files.sort()) {
      const m = /^([a-z0-9-]+?)(?:_\d+)?\.(mp3|ogg|wav)$/i.exec(f);
      if (!m) continue;
      const name = m[1].toLowerCase();
      if (!tracks.has(name)) tracks.set(name, []);
      tracks.get(name)!.push("/music/" + encodeURIComponent(f));
    }
    sync();
  }).catch(() => {});
}

/**
 * Say which music fits right now. `names` are tried in order and the first that has a file is used (so "boss"
 * falls back to "combat"). `once` plays the track a single time (a victory or defeat piece) instead of round and round.
 * Calling this again with the same answer changes nothing: the music keeps playing where it is.
 */
export function setMusic(names: string[] | null, once = false) {
  wantNames = names;
  wantOnce = once;
  sync();
}

function wanted(): string | null {
  if (!musicOn || !wantNames) return null;
  return wantNames.find((n) => tracks.has(n)) ?? null;
}

function sync() {
  const name = wanted();
  if ((cur?.name ?? null) === name) return; // already on it (a finished one-time piece counts: it is not replayed)
  const out = audioOut();
  if (!out || out.ctx.state !== "running") return; // no sound before the first click; tried again then
  if (cur) fadeOut(cur);
  cur = name ? start(name, wantOnce) : null;
}

function start(name: string, once: boolean): Playing | null {
  const out = audioOut();
  const urls = tracks.get(name);
  if (!out || !urls?.length) return null;
  const i = (turn.get(name) ?? 0) % urls.length;
  turn.set(name, i + 1);
  const el = new Audio(urls[i]);
  el.preload = "auto";
  const src = out.ctx.createMediaElementSource(el);
  const g = out.ctx.createGain();
  const t = out.ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(VOL, t + (once ? 0.6 : FADE));
  src.connect(g); g.connect(out.master);
  const p: Playing = { name, url: urls[i], el, g, once };
  if (!once) {
    // Generated tracks have an intro and an ending, so near the end the next play (the other file of the same
    // name, if there is one) fades in over the tail of this one.
    el.addEventListener("timeupdate", () => {
      if (cur !== p || !el.duration || el.duration - el.currentTime > FADE + 0.4) return;
      cur = start(name, false);
      fadeOut(p);
    });
  }
  el.addEventListener("ended", () => {
    try { src.disconnect(); g.disconnect(); } catch {}
    // Safety net: if the fade into the next play never happened (the tab was asleep at that moment), start it now
    // rather than leave the rest of the fight in silence.
    if (!once && cur === p) cur = start(name, false);
  });
  el.play().catch(() => {});
  return p;
}

function fadeOut(p: Playing) {
  const out = audioOut();
  if (!out) { p.el.pause(); return; }
  const t = out.ctx.currentTime;
  p.g.gain.cancelScheduledValues(t);
  p.g.gain.setValueAtTime(Math.max(0.0001, p.g.gain.value), t);
  p.g.gain.linearRampToValueAtTime(0.0001, t + FADE);
  // Stopping the silent player can run late in a background tab; that is harmless, the fade above already happened.
  setTimeout(() => { p.el.pause(); try { p.g.disconnect(); } catch {} }, FADE * 1000 + 300);
}

// The first click is what lets a browser play sound at all, so that is when waiting music begins.
window.addEventListener("pointerdown", () => {
  const out = audioOut();
  if (!out) return;
  if (out.ctx.state === "running") sync();
  else out.ctx.resume().then(sync).catch(() => {});
});

/** For tests: what should be playing, what is, and how far along it is. */
export function musicState() {
  return {
    on: musicOn, tracks: [...tracks.keys()], want: wanted(), playing: cur?.name ?? null, file: cur?.url ?? null,
    time: cur ? Math.round(cur.el.currentTime * 100) / 100 : 0, length: cur && cur.el.duration ? Math.round(cur.el.duration) : 0,
    paused: cur ? cur.el.paused : true, ended: cur ? cur.el.ended : false, once: cur?.once ?? false,
  };
}
