// Can the server be stopped, or its game spoiled, by what a browser (or anything else on the link) sends it?
// Written for the audit of 2026-11-30. It starts its OWN server on a spare port with its own throwaway saves folder
// (saves-test/_servertest), so it never touches a game somebody is playing.
// Run:  node scripts/servertest.mjs            (or: node scripts/servertest.mjs server/some-older-index.ts)
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import http from "node:http";
import WebSocket from "ws";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const SERVER = process.argv[2] ?? "server/index.ts";
const PORT = 3977;
const SAVES = "saves-test/_servertest";
const DIR = path.join(ROOT, SAVES);
const TOKEN = "servertest";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, failN = 0;
function check(name, ok, note = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}

let child = null, out = "";
const alive = () => !!child && child.exitCode === null && child.signalCode === null;
async function start() {
  out = "";
  fs.mkdirSync(DIR, { recursive: true });
  child = spawn(process.execPath, [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), SERVER, `--port=${PORT}`, `--saves=${SAVES}`, `--lore=${SAVES}/lore.json`], { cwd: ROOT, env: { ...process.env, DM_TOKEN: TOKEN }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 100 && alive() && !out.includes("VIRBAND SERVER"); i++) await wait(100);
  if (!alive() || !out.includes("VIRBAND SERVER")) throw new Error("the server did not start:\n" + out);
  await wait(150);
}
async function stop() {
  if (alive()) { child.kill(); for (let i = 0; i < 50 && alive(); i++) await wait(50); }
  child = null;
}
const wipe = () => fs.rmSync(DIR, { recursive: true, force: true });
const get = (p) => new Promise((res) => {
  // (sent raw: the path must reach the server exactly as written)
  const s = net.connect(PORT, "127.0.0.1", () => s.write(`GET ${p} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
  let buf = "";
  s.on("data", (d) => (buf += d));
  s.on("close", () => res(parseInt(buf.split(" ")[1] ?? "0", 10) || 0));
  s.on("error", () => res(0));
  setTimeout(() => { s.destroy(); }, 1500);
});
function client(name, dm) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?cid=${name}&name=${name}${dm ? "&dm=" + TOKEN : ""}`);
    const c = { ws, view: null, errors: [], views: 0 };
    ws.on("message", (raw) => { const m = JSON.parse(String(raw)); if (m.type === "view") { c.view = m.view; c.views++; } if (m.type === "error") c.errors.push(m.error); if (m.type === "hello") c.hello = m; });
    ws.on("open", () => res(c));
    ws.on("error", (e) => rej(e));
    c.send = (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m));
    c.raw = (m) => ws.send(m);
    c.close = () => ws.close();
  });
}
/** A view comes back when asked: the server is up and its game can still be drawn. */
async function answers(c) { const n = c.views; c.send({ type: "sync" }); for (let i = 0; i < 30 && c.views === n; i++) await wait(50); return c.views > n; }

try {
  wipe();
  // ================================================================ 1. the web server
  await start();
  check("(the server starts and serves the page)", (await get("/")) === 200);
  for (const p of ["/%ff", "/%c0%af", "/%", "/%00", "/art/%00.png", "/..%2f..%2fsaves%2fdm-token.txt", "/../saves/dm-token.txt"]) {
    const code = await get(p);
    await wait(120);
    check(`a request for ${p} is turned away and the server is still up`, alive() && code >= 400 && code < 500, "answered " + code + (alive() ? "" : ", and the server STOPPED"));
    if (!alive()) await start();
  }

  // ================================================================ 2. a frame that breaks the WebSocket protocol
  for (const [what, bytes] of [["an unmasked frame", [0x81, 0x02, 0x68, 0x69]], ["a frame with a reserved bit set", [0xc1, 0x80, 1, 2, 3, 4]], ["text that is not UTF-8", [0x81, 0x82, 0, 0, 0, 0, 0xff, 0xfe]], ["a close frame with a code nobody may send", [0x88, 0x82, 0, 0, 0, 0, 0x03, 0xee]]]) {
    await new Promise((res) => {
      const s = net.connect(PORT, "127.0.0.1", () => s.write("GET /ws?cid=raw HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"));
      let sent = false;
      s.on("data", () => { if (!sent) { sent = true; s.write(Buffer.from(bytes)); setTimeout(() => { s.destroy(); res(); }, 400); } });
      s.on("error", () => res());
      setTimeout(() => { s.destroy(); res(); }, 2000);
    });
    await wait(200);
    check(`${what} does not stop the server`, alive(), alive() ? "" : out.split("\n").filter((l) => /Error|error/.test(l)).slice(0, 2).join(" | "));
    if (!alive()) await start();
  }

  // ================================================================ 3. rubbish from a player's page
  const dm = await client("dmpage", true);
  const p1 = await client("mallory", false);
  await wait(200);
  check("(a DM and a player are connected)", dm.hello?.role === "dm" && p1.hello?.role === "player" && !!p1.view);
  for (const m of ["5", "null", '"x"', "[1,2]", "{}", "true", '{"type":5}', '{"type":"action"}', '{"type":"action","action":5}', '{"type":"dm","action":{"type":"healAll"}}', '{"type":"pickHero","hero":"__proto__"}',
    '{"type":"pickHero","hero":{"a":1}}', '{"type":"rename","name":{"a":1}}', '{"type":"ping","pos":"x"}', '{"type":"ping","x":1e99,"y":-5}', '{"type":"chartSail"}', '{"type":"mapMove","to":{}}', '{"type":"mapBoon"}',
    '{"type":"mapRelic","index":"x"}', '{"type":"chartBuy","id":{}}', '{"type":"chartGamble","stake":"all"}', '{"type":"endHeroTurn","unit":{}}', '{"type":"netnote","code":{},"reason":"a\\nforged line","downMs":"x"}',
    '{"type":"undo"}', '{"type":"resetCampaign"}', '{"type":"kick","hero":"knife"}', '{"type":"__proto__"}', '{"type":"constructor"}']) {
    p1.send(m);
  }
  await wait(400);
  check("a player's page sending thirty kinds of rubbish does not stop the server", alive());
  check("...and the game still answers", alive() && (await answers(p1)) && (await answers(dm)));
  check("...and a player is still told the DM's buttons are not theirs", p1.errors.includes("DM only."), p1.errors.slice(-3).join(" | "));

  // ================================================================ 4. a fight: actions that are not actions
  dm.send({ type: "pickHero", hero: "knife" });
  await wait(150);
  dm.send({ type: "startDelve", rooms: 4 });
  await wait(400);
  p1.send({ type: "pickHero", hero: "fahar" });
  await wait(150);
  check("(a delve is running, the DM holding Knife Handle)", dm.view?.phase === "setup" && dm.view.units.some((u) => u.id === "knife"), dm.view?.phase + " " + dm.errors.slice(-2).join(" | "));
  const posOf = (v, id) => JSON.stringify(v.units.find((u) => u.id === id)?.pos);
  const was = posOf(dm.view, "knife");
  const before = dm.errors.length;
  dm.send({ type: "dm", action: { type: "moveUnit", id: "knife", pos: { x: 3, y: "9" } } });
  dm.send({ type: "dm", action: { type: "moveUnit", id: "knife", pos: "nowhere" } });
  dm.send({ type: "dm", action: { type: "spawn", templ: "maggotling", pos: { x: 0.5, y: 2 } } });
  dm.send({ type: "dm", action: 7 });
  dm.send({ type: "dm" });
  await wait(300);
  check("the DM's tools refuse a tile that is not two whole numbers", alive() && dm.errors.length >= before + 5, dm.errors.slice(before).join(" | "));
  check("...the hero has not moved, and the board can still be drawn for everyone", alive() && (await answers(dm)) && (await answers(p1)) && posOf(dm.view, "knife") === was && /^\{"x":\d+,"y":\d+\}$/.test(posOf(dm.view, "knife") ?? ""), posOf(dm.view, "knife"));
  const p2 = await client("latecomer", false).catch(() => null);
  await wait(200);
  check("...and somebody new can still join", alive() && !!p2?.view);
  // spawn something and begin, so heroes may act
  const r = dm.view.room;
  let spot = null;
  for (let y = 1; y < r.h - 1 && !spot; y++) for (let x = r.w - 3; x > r.w / 2 && !spot; x--) { dm.errors.length = 0; dm.send({ type: "dm", action: { type: "spawn", templ: "maggotling", pos: { x, y } } }); await wait(60); if (dm.view.units.some((u) => u.templ === "maggotling")) spot = { x, y }; }
  dm.send({ type: "beginCombat" });
  await wait(300);
  check("(the fight is on)", dm.view.phase === "players", dm.view.phase + " " + dm.errors.slice(-1));
  const t0 = Date.now();
  for (const target of ["__proto__", { x: "1", y: 2 }, { x: 0.5, y: 0.5 }, { x: 1e12, y: 3 }, [], 5]) {
    dm.send({ type: "action", action: { type: "ability", unit: "knife", ability: "echoPlace", target } });
    p1.send({ type: "action", action: { type: "ability", unit: "fahar", ability: "revolvers", target } });
    p1.send({ type: "action", action: { type: "move", unit: "fahar", to: target } });
  }
  p1.send({ type: "action", action: { type: "ability", unit: "knife", ability: "mimic", target: { x: 1, y: 1 } } });
  await wait(300);
  check("an action aimed at something that is not a tile is refused at once, and the server goes on answering", alive() && (await answers(p1)) && Date.now() - t0 < 4000, Date.now() - t0 + " ms");
  check("...and a player still cannot act for somebody else's hero", p1.errors.some((e) => /Not your unit|Pick a hero/.test(e)), p1.errors.slice(-2).join(" | "));
  dm.send({ type: "abandon", keep: false });
  await wait(300);

  // ================================================================ 5. undo back into the lobby is written down
  dm.send({ type: "chartNew" });
  await wait(250);
  dm.send({ type: "chartDiscard" });
  await wait(250);
  const disk = () => JSON.parse(fs.readFileSync(path.join(DIR, "campaign.json"), "utf8"));
  const gone = !disk().chart;
  dm.send({ type: "undo" });
  await wait(300);
  check("a chart thrown away and brought back by Undo is back in the save file too", gone && !!dm.view.chart && !!disk().chart, `gone ${gone}, on screen ${!!dm.view.chart}, on disk ${!!disk().chart}`);
  dm.send({ type: "chartDiscard" });
  await wait(250);
  dm.close(); p1.close(); p2?.close();
  await wait(200);
  check("(the server outlived all of that)", alive(), alive() ? "" : out.slice(-400));

  // ================================================================ 5b. stopped and started in the middle of a voyage
  {
    const d1 = await client("dmpage", true);
    await wait(200);
    d1.send({ type: "clearSeats" });
    d1.send({ type: "chartNew" });
    await wait(300);
    for (const h of ["knife", "fahar", "zaxon", "zidrani"]) { d1.send({ type: "pickHero", hero: h, also: true }); await wait(80); }
    d1.send({ type: "chartBegin" });
    await wait(300);
    let sails = 0;
    while (d1.view?.chart && sails++ < 12) {
      // (Entheranax comes up in the first days of a chart: send him off and sail on to something that can be fought)
      if (d1.view.chart.event?.card === "dragon") { d1.send({ type: "chartDragon", what: "refuse" }); await wait(300); continue; }
      if (d1.view.chart.event) break;
      const ch = d1.view.chart;
      const far = ch.places.filter((p) => p.id !== ch.at && ch.trips?.[p.id]).sort((a, b) => ch.trips[b.id].days - ch.trips[a.id].days)[0];
      d1.send({ type: "chartSail", to: far.id });
      await wait(300);
    }
    const shot = (v) => JSON.stringify({ phase: v.phase, chart: v.chart, map: v.map, inventory: v.inventory, seats: v.lobby?.taken });
    const was = shot(d1.view);
    const met = d1.view?.chart?.event?.card ?? null, queued = !!d1.view?.chart?.voyage;
    check("(an expedition is at sea, begun, with all four seated" + (met ? ", stopped by " + met + (queued ? " part-way through a voyage)" : ")") : ")"), d1.view?.phase === "chart" && d1.view.chart.started && d1.view.chart.day > 0, `day ${d1.view?.chart?.day}, sails ${sails}, ${d1.errors.slice(-2).join(" | ")}`);
    d1.close();
    await wait(200);
    await stop();
    await start();
    const d2 = await client("dmpage", true);
    await wait(300);
    check("stopped and started again there, the server brings back the same chart, day, card on the table, purse and seats", shot(d2.view) === was, shot(d2.view) === was ? "" : "differs: " + [...Array(Math.min(was.length, 4000)).keys()].find((i) => was[i] !== shot(d2.view)[i]) + " / " + shot(d2.view).slice(0, 160));
    if (met && met !== "sight") {
      d2.send({ type: "chartFight" });
      await wait(400);
      check("...and the fight it was stopped by can still be fought", ["setup", "players", "dm"].includes(d2.view?.phase) && d2.view.units.filter((u) => u.side === "hero").length === 4, d2.view?.phase + " " + d2.errors.slice(-1));
      d2.send({ type: "abandon", keep: false });
      await wait(300);
      check("...or erased, back to the chart as it stood", shot(d2.view) === was, d2.view?.phase);
      // stopped and started again in the middle of that fight: the voyage it interrupted still goes on afterwards
      const c0 = d2.view.chart, to = c0.voyage?.to ?? c0.at, day0 = c0.day, vday = c0.voyage?.day ?? 0;
      d2.send({ type: "chartFight" });
      await wait(400);
      d2.close();
      await wait(200);
      await stop();
      await start();
      const d3 = await client("dmpage", true);
      await wait(300);
      check("stopped and started in the middle of a fight at sea, the fight is still on", ["setup", "players", "dm"].includes(d3.view?.phase) && d3.view.units.filter((u) => u.side === "hero").length === 4, d3.view?.phase);
      d3.send({ type: "abandon", keep: true });
      await wait(300);
      d3.send({ type: "endDelve" });
      await wait(400);
      const c1 = d3.view?.chart;
      const later = !!c1?.event && c1.voyage?.to === to && (c1.voyage.day ?? 99) > vday, arrived = !!c1 && !c1.event && c1.at === to && !c1.voyage;
      check("...and broken off, the voyage goes on from where it was: the next day's encounter, or her arrival", d3.view?.phase === "chart" && (later || arrived) && c1.day >= day0, `phase ${d3.view?.phase}, at ${c1?.at} for ${to}, day ${day0} to ${c1?.day}, event ${c1?.event?.card ?? "none"}`);
      d3.close();
      await wait(150);
    } else d2.close();
    await wait(150);
  }
  await stop();

  // ================================================================ 6. a save that will not read
  for (const [what, text] of [["is not JSON", "{ this is not json"], ["is JSON of the wrong shape", "{}"], ["is a list", "[1,2,3]"], ["is half a file", '{"version":1,"inventory":{"gems":{"ruby":1']]) {
    wipe();
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, "campaign.json"), text);
    await start();
    const c = await client("after", false).catch(() => null);
    await wait(250);
    const aside = fs.readdirSync(DIR).filter((f) => /^campaign\.unreadable-/.test(f));
    check(`a campaign.json that ${what}: the server starts, says so, serves the game, and keeps the file aside`, alive() && !!c?.view && /Could not read campaign\.json/.test(out) && aside.length === 1 && fs.readFileSync(path.join(DIR, aside[0]), "utf8") === text,
      `alive ${alive()}, view ${!!c?.view}, said ${/Could not read campaign\.json/.test(out)}, aside ${aside.length}`);
    c?.close();
    await stop();
  }
  // A save that is there and cannot be read at all (here a folder of that name; at a table, a file some other program
  // is holding). Found in the review of 2026-12-28: the game opened at an empty lobby and the next save wrote over it.
  for (const name of ["campaign.json", "delve-current.json"]) {
    wipe();
    fs.mkdirSync(path.join(DIR, name), { recursive: true });
    fs.writeFileSync(path.join(DIR, name, "kept.txt"), "the real save");
    let started = true;
    try { await start(); } catch { started = false; }
    for (let i = 0; i < 60 && alive(); i++) await wait(50);
    const written = fs.readdirSync(DIR).filter((f) => f !== name && /\.json/.test(f));
    check(`a ${name} that cannot be read at all: the server does not start over it, says which file, and writes nothing`,
      !started && !alive() && /VIRBAND DID NOT START/.test(out) && out.includes(name) && fs.readFileSync(path.join(DIR, name, "kept.txt"), "utf8") === "the real save" && written.length === 0,
      `started ${started}, alive ${alive()}, said ${/VIRBAND DID NOT START/.test(out)}, written ${written.join()}`);
    await stop();
  }
  // ================================================================ 7. the lore library after a bad hand-edit
  for (const [what, text] of [["has a mistake in it", '[{"title":"The Drowned Bell","text":"mine, written by hand" "dm":""}]'], ["is not a list of cards", '{"title":"just one"}']]) {
    wipe();
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, "lore.json"), text);
    await start();
    const d = await client("dmlore", true);
    await wait(300);
    const aside = () => fs.readdirSync(DIR).filter((f) => /^lore.unreadable-/.test(f));
    check(`a lore.json that ${what}: the DM is told, and the file is kept aside as it was`, alive() && d.errors.some((e) => /lore.json could not be read/.test(e)) && aside().length === 1 && fs.readFileSync(path.join(DIR, aside()[0]), "utf8") === text, d.errors.slice(-1).join("") + " aside " + aside().length);
    d.send({ type: "loreSave", card: { title: "A new card", text: "saved from the map screen", dm: "" } });
    await wait(300);
    let lib = null;
    try { lib = JSON.parse(fs.readFileSync(path.join(DIR, "lore.json"), "utf8")); } catch {}
    check("...and saving a card afterwards writes a good library without touching the kept file", Array.isArray(lib) && lib.some((c) => c.title === "A new card") && aside().length === 1 && fs.readFileSync(path.join(DIR, aside()[0]), "utf8") === text, Array.isArray(lib) ? lib.length + " cards" : "unreadable");
    d.close();
    await stop();
  }
  // a hand-edit that does read is used as it is
  wipe();
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, "lore.json"), JSON.stringify([{ id: "bell", title: "The Drowned Bell", text: "mine", dm: "secret" }]));
  await start();
  {
    const d = await client("dmlore2", true);
    let cards = null;
    d.ws.on("message", (raw) => { const m = JSON.parse(String(raw)); if (m.type === "lore") cards = m.cards; });
    d.send({ type: "loreList" });
    await wait(300);
    check("a lore.json edited by hand that does read is used as it is, and nothing is set aside", Array.isArray(cards) && cards.length === 1 && cards[0].title === "The Drowned Bell" && !fs.readdirSync(DIR).some((f) => /unreadable/.test(f)) && !d.errors.some((e) => /lore.json/.test(e)), JSON.stringify(cards)?.slice(0, 120));
    d.close();
  }
  await stop();
  // a good save with a byte-order mark (Notepad writes one) still loads
  wipe();
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, "campaign.json"), "﻿" + JSON.stringify({ version: 1, delvesCompleted: 7, delvesAttempted: 9, adaptations: [], inventory: { gems: { ruby: 0, sapphire: 0, topaz: 0, emerald: 0, jet: 0 }, reagents: 5, gold: 1234 }, lifetime: {}, history: [] }));
  await start();
  const c2 = await client("dm2", true);
  await wait(250);
  check("a save that Notepad has put its mark on still loads", /Loaded campaign save/.test(out) && c2.view?.inventory?.gold === 1234, JSON.stringify(c2.view?.inventory ?? null).slice(0, 80));
  c2.close();
} catch (e) {
  check("the test itself ran to the end", false, String(e?.stack ?? e).slice(0, 600));
} finally {
  await stop();
  wipe();
}
console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
