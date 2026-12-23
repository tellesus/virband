// Gathers everything a browser downloads into site/, the folder Cloudflare serves: the built client, and the pictures,
// sounds and music. On this PC the server reads those folders as they are and lists them when asked; Cloudflare has no
// folders to read, so the three lists are written here as files. Run by `npm run cloud:dev` and `npm run cloud:deploy`.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
process.chdir(ROOT);
await import("./build.mjs");

const SITE = path.join(ROOT, "site");
let copied = 0, kept = 0, removed = 0;
/** Make `to` hold exactly the files of `from` that match. A file already there and unchanged is left alone. */
function mirror(from, to, match) {
  fs.mkdirSync(to, { recursive: true });
  let names = [];
  try { names = fs.readdirSync(from).filter((f) => match.test(f) && fs.statSync(path.join(from, f)).isFile()); } catch {}
  const want = new Set(names);
  for (const f of fs.readdirSync(to)) {
    if (!want.has(f) && fs.statSync(path.join(to, f)).isFile()) { fs.rmSync(path.join(to, f)); removed++; }
  }
  for (const f of names) {
    const a = fs.statSync(path.join(from, f));
    let b = null;
    try { b = fs.statSync(path.join(to, f)); } catch {}
    if (b && b.size === a.size && Math.abs(b.mtimeMs - a.mtimeMs) < 2000) { kept++; continue; }
    fs.copyFileSync(path.join(from, f), path.join(to, f));
    fs.utimesSync(path.join(to, f), a.atime, a.mtime);
    copied++;
  }
  return names;
}

const lists = {
  "art-list": mirror(path.join(ROOT, "art"), path.join(SITE, "art"), /\.(png|jpe?g|webp)$/i),
  "sound-list": mirror(path.join(ROOT, "sounds"), path.join(SITE, "sounds"), /\.(mp3|ogg|wav)$/i),
  "music-list": mirror(path.join(ROOT, "music"), path.join(SITE, "music"), /\.(mp3|ogg|wav)$/i),
};
mirror(path.join(ROOT, "dist"), SITE, /\.(html|js|css|map|ico|png|svg)$/i);
for (const [name, files] of Object.entries(lists)) fs.writeFileSync(path.join(SITE, name), JSON.stringify(files));
fs.writeFileSync(path.join(SITE, "_headers"), Object.keys(lists).map((n) => `/${n}\n  Content-Type: application/json\n  Cache-Control: no-cache\n`).join(""));
console.log(`Built site/ for Cloudflare: ${copied} file(s) copied, ${kept} unchanged, ${removed} removed (${lists["art-list"].length} pictures, ${lists["sound-list"].length} sounds, ${lists["music-list"].length} tracks).`);
