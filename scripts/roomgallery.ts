// Draws every room layout of the hive as a plan, three of each, with the old plain caves on top to compare, and writes
// them to room-gallery.html in the project folder (git-ignored). For looking at what shared/rooms.ts makes.
// Run:  npx tsx scripts/roomgallery.ts        then open room-gallery.html
import fs from "node:fs";
import path from "node:path";
import { caveRoom, generateRoom, roomName } from "../shared/mapgen";
import { LAYOUT_NOTES } from "../shared/rooms";
import { BOSS_ROOM_NAMES, ROOM_NAMES } from "../shared/data";
import type { Room, RoomKind } from "../shared/types";

const CODE: Record<string, string> = { wall: "#", climb: "^", sand: ".", rubble: ":", quicksand: "~", acid: "a", pit: "O", mouth: "M" };
const plan = (r: Room) => {
  let s = "";
  for (let i = 0; i < r.tiles.length; i++) {
    const x = i % r.w, y = (i / r.w) | 0, c = CODE[r.tiles[i].t] ?? "#";
    s += r.start.some((p) => p.x === x && p.y === y) ? "S" : c === "." && r.nooks?.some((p) => p.x === x && p.y === y) ? "$" : c;
  }
  return s;
};
const PER = 3;
const groups: { title: string; tint: string; names: string[]; kind: RoomKind }[] = [
  { title: "The Sand Warrens", tint: "#6b5a44", names: ["Wormwalk", "Larval Pits", "Weeping Warrens", "The Sagging Hall"], kind: "skirmish" },
  { title: "The Living Hive", tint: "#6a3a3a", names: ["The Gaping Larder", "Brood Nursery", "Maw Gallery", "The Dripping Throat", "The Soap-Slick Gallery"], kind: "skirmish" },
  { title: "The Bone Vaults", tint: "#6c6858", names: ["Bone-Salt Vault", "The Gnawed Crypt", "Hollow Reliquary"], kind: "skirmish" },
  { title: "The Buried Cathedral", tint: "#55565f", names: ["Chitin Cathedral", "Spawning Chancel", "The Buried Undercroft"], kind: "skirmish" },
  { title: "The last room of a delve", tint: "#6a5a2e", names: BOSS_ROOM_NAMES, kind: "boss" },
];
const missing = [...ROOM_NAMES, ...BOSS_ROOM_NAMES].filter((n) => !groups.some((g) => g.names.includes(n)));
if (missing.length) throw new Error("not in the gallery: " + missing.join(", "));

const data: { title: string; tint: string; rooms: { name: string; note: string; plans: string[] }[] }[] = [];
data.push({ title: "Before: every room was one of these, whatever it was called", tint: "#5a5148", rooms: [{ name: "A plain cave", note: "A random cave, with acid, loose sand, rubble and pits dropped anywhere in it. The name was dealt afterwards.", plans: [1, 2, 3].map((s) => plan(caveRoom(s * 1013 + 77, "skirmish", 0))) }] });
for (const g of groups) {
  const rooms = g.names.map((name) => {
    const plans: string[] = [];
    for (let seed = 1; plans.length < PER; seed++) if (roomName(seed, g.kind, 0) === name) plans.push(plan(generateRoom(seed, g.kind, 0)));
    return { name, note: LAYOUT_NOTES[name] ?? "", plans };
  });
  data.push({ title: g.title, tint: g.tint, rooms });
}

const html = `<!doctype html><meta charset="utf-8"><title>Virband: the rooms of the hive</title>
<style>
  body { background: #14100e; color: #d8cdb8; font: 15px/1.45 Georgia, serif; margin: 24px auto; max-width: 1180px; padding: 0 16px; }
  h1 { font-size: 26px; letter-spacing: 2px; color: #e8c878; margin: 0 0 4px; }
  h2 { font-size: 19px; color: #e8c878; border-bottom: 1px solid #4a3c28; padding-bottom: 4px; margin: 34px 0 10px; }
  h3 { font-size: 17px; margin: 18px 0 2px; color: #f0e6d0; }
  p { margin: 2px 0 8px; color: #b8ad98; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; }
  canvas { border: 1px solid #3a2e20; border-radius: 4px; width: 372px; height: auto; image-rendering: pixelated; }
  .key { display: flex; flex-wrap: wrap; gap: 14px; margin: 10px 0 0; font-size: 13px; color: #b8ad98; }
  .key span { display: inline-flex; align-items: center; gap: 5px; }
  .key i { width: 14px; height: 14px; display: inline-block; border-radius: 2px; border: 1px solid #0006; }
</style>
<h1>THE ROOMS OF THE HIVE</h1>
<p>Each room is now laid out to its name. Three examples of each; no two are ever quite the same. The party starts in the chamber on the left.</p>
<div class="key">
  <span><i style="background:#8a7a62"></i>floor</span><span><i style="background:#1b1613"></i>rock</span><span><i style="background:#4a4038"></i>tall rock (Zaxon can climb it)</span>
  <span><i style="background:#9a9486"></i>rubble (slow)</span><span><i style="background:#57a83a"></i>acid</span><span><i style="background:#8a5a2c"></i>loose sand (quicksand)</span>
  <span><i style="background:#000"></i>pit</span><span><i style="background:#e0662a"></i>tunnel mouth</span><span><i style="background:#e8c848"></i>party start</span><span><i style="background:#c8a8e8"></i>pocket (treasure likes these)</span>
</div>
<div id="out"></div>
<script>
const DATA = ${JSON.stringify(data)};
const W = 30, H = 19, T = 16;
const out = document.getElementById("out");
function draw(planStr, tint) {
  const c = document.createElement("canvas"); c.width = W * T; c.height = H * T;
  const g = c.getContext("2d");
  for (let i = 0; i < planStr.length; i++) {
    const ch = planStr[i], x = (i % W) * T, y = Math.floor(i / W) * T;
    const floor = () => { g.fillStyle = tint; g.fillRect(x, y, T, T); g.strokeStyle = "#0002"; g.strokeRect(x + .5, y + .5, T - 1, T - 1); };
    if (ch === "#") { g.fillStyle = "#1b1613"; g.fillRect(x, y, T, T); }
    else if (ch === "^") { g.fillStyle = "#4a4038"; g.fillRect(x, y, T, T); g.strokeStyle = "#6a5c50"; g.strokeRect(x + 2.5, y + 2.5, T - 5, T - 5); }
    else if (ch === ".") floor();
    else if (ch === ":") { floor(); g.fillStyle = "#9a9486"; for (const [dx, dy] of [[3, 4], [9, 3], [6, 9], [11, 10], [3, 11]]) g.fillRect(x + dx, y + dy, 3, 3); }
    else if (ch === "a") { g.fillStyle = "#57a83a"; g.fillRect(x, y, T, T); }
    else if (ch === "~") { g.fillStyle = "#8a5a2c"; g.fillRect(x, y, T, T); g.fillStyle = "#6a421c"; g.fillRect(x + 3, y + 5, T - 6, 2); g.fillRect(x + 3, y + 10, T - 6, 2); }
    else if (ch === "O") { g.fillStyle = "#000"; g.fillRect(x, y, T, T); }
    else if (ch === "M") { floor(); g.fillStyle = "#e0662a"; g.beginPath(); g.arc(x + T / 2, y + T / 2, T * .38, 0, 7); g.fill(); g.fillStyle = "#30100a"; g.beginPath(); g.arc(x + T / 2, y + T / 2, T * .18, 0, 7); g.fill(); }
    else if (ch === "S") { floor(); g.fillStyle = "#e8c848"; g.fillRect(x + 3, y + 3, T - 6, T - 6); }
    else if (ch === "$") { floor(); g.fillStyle = "#c8a8e8"; g.beginPath(); g.moveTo(x + T / 2, y + 3); g.lineTo(x + T - 3, y + T / 2); g.lineTo(x + T / 2, y + T - 3); g.lineTo(x + 3, y + T / 2); g.fill(); }
  }
  return c;
}
for (const grp of DATA) {
  const h2 = document.createElement("h2"); h2.textContent = grp.title; out.appendChild(h2);
  for (const r of grp.rooms) {
    const h3 = document.createElement("h3"); h3.textContent = r.name; out.appendChild(h3);
    const p = document.createElement("p"); p.textContent = r.note; out.appendChild(p);
    const row = document.createElement("div"); row.className = "row";
    for (const pl of r.plans) row.appendChild(draw(pl, grp.tint));
    out.appendChild(row);
  }
}
</script>`;
const file = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "room-gallery.html");
fs.writeFileSync(file, html);
console.log("wrote " + path.resolve(file));
