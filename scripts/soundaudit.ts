// Lists what has a recording in sounds/ and what does not: every ability, every monster's death and roar,
// every sound the engine or the client asks for by name, and the built-in (synthesized) sounds.
// Run: npx tsx scripts/soundaudit.ts
import fs from "fs";
import path from "path";
import { ABILITIES, TEMPLATES } from "../shared/data";

const root = path.join(__dirname, "..");
const have = new Set(fs.readdirSync(path.join(root, "sounds")).filter((f) => /\.(mp3|ogg|wav)$/i.test(f)).map((f) => f.replace(/(_\d+)?\.\w+$/, "").toLowerCase()));
const has = (n: string) => have.has(n.toLowerCase());

const owners: Record<string, string[]> = {};
for (const [id, t] of Object.entries(TEMPLATES) as [string, any][]) {
  const all = new Set<string>(t.abilities ?? []);
  for (const f of Object.values(t.forms ?? {}) as any[]) for (const a of f.abilities ?? []) all.add(a);
  for (const a of all) (owners[a] ??= []).push(id);
}
// Most of these are meant to share a general recording (a sword swing is "slash", a spell is "cast", a heal is "heal"):
// this part is a list to pick from when one of them deserves its own sound, not a list of gaps.
console.log("== abilities that share a general sound (by design; record one here only if it should stand out) ==");
for (const [id, d] of Object.entries(ABILITIES) as [string, any][]) {
  if (has(id)) continue;
  console.log(`${id.padEnd(18)} ${String(d.kind ?? "attack").padEnd(10)} ${String(d.name).padEnd(22)} ${(owners[id] ?? ["-"]).join(",")}`);
}
console.log("\n== monsters: death and roar ==");
for (const [id, t] of Object.entries(TEMPLATES) as [string, any][]) {
  if ((t.tags ?? []).includes("hero")) continue;
  console.log(`${id.padEnd(14)} death-${id}: ${has("death-" + id) ? "yes" : "no "}  spawn-${id}: ${has("spawn-" + id) ? "yes" : "no "}  tags ${(t.tags ?? []).join(",")}`);
}
console.log("\n== names the code asks for that have no recording (the real gaps; base names such as hit, roar and prog are expected here) ==");
const names = new Set<string>();
for (const f of ["shared/engine.ts", "client/render.ts", "client/main.ts", "client/mapui.ts", "client/sfx.ts"]) {
  const s = fs.readFileSync(path.join(root, f), "utf8");
  for (const m of s.matchAll(/t: "sfx", name: "([\w-]+)"/g)) names.add(m[1]);
  for (const m of s.matchAll(/sfx(?:At)?\("([\w-]+)"(?:, [^,)]+)?(?:, "([\w-]+)")?/g)) { names.add(m[1]); if (m[2]) names.add(m[2]); }
  for (const m of s.matchAll(/"((?:hit|death|spawn|banner|map)-[\w]+)"/g)) names.add(m[1]);
}
const synth = /const SYNTH = new Set\(\[([\s\S]*?)\]\)/.exec(fs.readFileSync(path.join(root, "client/sfx.ts"), "utf8"))![1].match(/"[\w-]+"/g)!.map((x) => x.slice(1, -1));
for (const n of synth) names.add(n);
for (const n of [...names].sort()) if (!has(n)) console.log(`${n.padEnd(18)} ${synth.includes(n) ? "built-in only" : "silent or falls back"}`);
console.log("\nrecorded names:", have.size);
