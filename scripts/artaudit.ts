// Lists what has no picture in art/: units without a token, ability buttons that fall back to their emoji,
// Dune Sea places without a splash of their own, and room looks missing a surface. The partner of soundaudit.ts.
// Run: npx tsx scripts/artaudit.ts
import fs from "fs";
import path from "path";
import { ABILITIES, TEMPLATES, SITES } from "../shared/data";

const root = path.join(__dirname, "..");
const have = new Set(fs.readdirSync(path.join(root, "art")).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).map((f) => f.replace(/\.\w+$/, "").toLowerCase()));
const has = (n: string) => have.has(n.toLowerCase());

// the sheets and the shared pictures, read from the client so this list never drifts from it
const main = fs.readFileSync(path.join(root, "client/main.ts"), "utf8");
const sheetSrc = /const ICON_SHEETS[^=]*= \{([\s\S]*?)\n\};/.exec(main)![1];
const sheets = [...sheetSrc.matchAll(/(icons\d+): \[([^\]]*)\]/g)].map((m) => ({ file: m[1], ids: m[2].match(/"(\w+)"/g)!.map((x) => x.slice(1, -1)) }));
const same: Record<string, string> = Object.fromEntries([.../const ICON_SAME[^=]*= \{([^}]*)\}/.exec(main)![1].matchAll(/(\w+): "(\w+)"/g)].map((m) => [m[1], m[2]]));
const sheetOf = (id: string) => sheets.find((s) => s.ids.includes(id));

const owners: Record<string, string[]> = {};
for (const [id, t] of Object.entries(TEMPLATES) as [string, any][]) {
  const all = new Set<string>(t.abilities ?? []);
  for (const f of Object.values(t.forms ?? {}) as any[]) for (const a of f.abilities ?? []) all.add(a);
  for (const a of all) (owners[a] ??= []).push(id);
}
// (as in client/render.ts: Muddle's spirits use the pictures they had as marks on the floor)
const SPIRIT_ART: Record<string, string> = { spiritpack: "pack", earthspirit: "elemental" };
const artKey = (t: string) => (t === "echo" ? "knife" : /^conduit/.test(t) ? "conduit" : SPIRIT_ART[t] ?? t.toLowerCase());
let gaps = 0;
const gap = (s: string) => { gaps++; console.log("  " + s); };

console.log("== units with no token picture ==");
for (const id of Object.keys(TEMPLATES)) if (!has(artKey(id))) gap(id);

console.log("\n== units with no standing figure (they show their round token; the Heart's conduits keep theirs) ==");
for (const [id, t] of Object.entries(TEMPLATES) as [string, any][]) {
  if (/^conduit/.test(id)) continue;
  if (!has("fig_" + artKey(id))) gap(`fig_${artKey(id)}`);
  // (a form that is only the kit for a mount, Muddle's "bill", has no look of its own: riding is fig_<hero>_mounted)
  const kitsOnly = Object.values(t.forms ?? {}).map((f: any) => f.ridden).filter(Boolean);
  for (const f of Object.keys(t.forms ?? {})) if (!kitsOnly.includes(f) && !has(`fig_${id}_${f}`.toLowerCase())) gap(`fig_${id}_${f}`.toLowerCase());
}
if (!has("fig_muddle_mounted")) gap("fig_muddle_mounted");

console.log("\n== ability buttons with no picture (the button shows its emoji) ==");
for (const [id, d] of Object.entries(ABILITIES) as [string, any][]) {
  const pic = same[id] ?? id;
  if (has("icon_" + id) || has("icon_" + pic)) continue;
  const s = sheetOf(pic);
  if (s && has(s.file)) continue;
  gap(`${id.padEnd(18)} ${String(d.name).padEnd(28)} ${s ? `waits for ${s.file}.jpg` : "on no sheet: needs icon_" + id + ".jpg"}  (${(owners[id] ?? ["party gear"]).join(",")})`);
}

console.log("\n== Dune Sea places with no splash of their own (they borrow their look's) ==");
for (const [id, s] of Object.entries(SITES) as [string, any][]) if (!has("splash_" + id)) gap(`splash_${id}  ${s.room}`);

console.log("\n== room looks ==");
for (const b of ["flesh", "bone", "chapel", "heart"]) for (const p of ["floor_", "wall_", "splash_"]) if (!has(p + b)) gap(p + b);
for (const n of ["floor", "wall", "splash_sand", "acid", "quicksand", "terrain", "items", "lobby", "victory", "defeat", "retreat", "panel", "bar", "frame", "chart", "dunesea", "floor_deck", "wall_deck", "splash_deck", "floor_rock", "wall_rock"]) if (!has(n)) gap(n);

console.log(`\n${have.size} pictures; ${gaps ? gaps + " gaps" : "nothing missing"}`);
