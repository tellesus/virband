// The game on Cloudflare, from this PC:
//   node scripts/cloud.mjs deploy          builds the site, puts the newest game online, and says the two links
//   node scripts/cloud.mjs links           says the two links again
//   node scripts/cloud.mjs pull            copies the online game's saves into saves/cloud-backups/<when>/
//   node scripts/cloud.mjs push            puts THIS PC's game (saves/ and lore.json) in place of the online one
//                                          (--keep-seats: players keep their heroes; without it every seat is emptied,
//                                          because a seat belongs to a page at one address and the address has changed)
// Signing in to Cloudflare is done once, by hand:  npx wrangler login
// What it keeps (in saves/, which never goes to GitHub): cloud-secrets.json, the DM's token for the online game, and
// cloud.json, the game's address. `--url=` and `--token=` point pull and push somewhere else (a local `cloud:dev`).
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
process.chdir(ROOT);
const SAVES = path.join(ROOT, "saves");
const SECRETS = path.join(SAVES, "cloud-secrets.json"), WHERE = path.join(SAVES, "cloud.json");
const [cmd, ...rest] = process.argv.slice(2);
const opt = (name) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name) => rest.includes(`--${name}`);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const fail = (text) => { console.error("\n" + text + "\n"); process.exit(1); };

/** The DM's token for the online game: made once, kept in saves/. It is longer than the one for this PC, as the online game has an address anyone may try. */
function token() {
  fs.mkdirSync(SAVES, { recursive: true });
  let t = readJson(SECRETS)?.DM_TOKEN;
  if (typeof t !== "string" || t.length < 8) {
    t = crypto.randomBytes(8).toString("hex");
    fs.writeFileSync(SECRETS, JSON.stringify({ DM_TOKEN: t }, null, 2));
  }
  return t;
}
const address = () => (opt("url") ?? readJson(WHERE)?.url ?? "").replace(/\/+$/, "");
function links() {
  const url = address();
  if (!url) fail("The game has not been put online from this PC yet. Run:  npm run cloud:deploy");
  console.log(`\nPlayers:  ${url}/\nDM:       ${url}/?dm=${opt("token") ?? token()}\n`);
}
const run = (args) => new Promise((res) => {
  let out = "";
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["inherit", "pipe", "pipe"] });
  child.stdout.on("data", (d) => { out += d; process.stdout.write(d); });
  child.stderr.on("data", (d) => { out += d; process.stderr.write(d); });
  child.on("close", (code) => res({ code, out }));
});

async function deploy() {
  token();
  const built = await run([path.join(ROOT, "scripts/cf-build.mjs")]);
  if (built.code !== 0) fail("The site could not be built: see the messages above.");
  const r = await run([path.join(ROOT, "node_modules/wrangler/bin/wrangler.js"), "deploy", "--secrets-file", SECRETS]);
  if (r.code !== 0) fail(/not authenticated|wrangler login|CLOUDFLARE_API_TOKEN/i.test(r.out) ? "Cloudflare does not know this PC yet. Sign in once with:  npx wrangler login   and run this again." : "The game was not put online: see the messages above.");
  const url = r.out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0];
  if (url) fs.writeFileSync(WHERE, JSON.stringify({ url }, null, 2));
  else if (!address()) console.log("\nThe game is online, but its address was not in what Cloudflare said. Look for it above, then write it into saves/cloud.json as { \"url\": \"https://...\" }.");
  if (address()) links();
}

const stampNow = () => { const d = new Date(), two = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`; };
async function pull(quiet = false) {
  const url = address();
  if (!url) fail("The game has not been put online from this PC yet. Run:  npm run cloud:deploy");
  const r = await fetch(url + "/save", { headers: { "x-dm-token": opt("token") ?? token() } });
  const text = await r.text();
  if (!r.ok) fail(`The online game would not hand over its saves (${r.status}): ${readSafe(text)}`);
  const b = JSON.parse(text);
  const dir = path.join(SAVES, "cloud-backups", stampNow());
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "save.json"), text); // (the whole of it, as the DM page's "Load a save" takes it)
  if (typeof b.campaign === "string") fs.writeFileSync(path.join(dir, "campaign.json"), b.campaign);
  if (typeof b.delve === "string") fs.writeFileSync(path.join(dir, "delve-current.json"), b.delve);
  if (typeof b.lore === "string") fs.writeFileSync(path.join(dir, "lore.json"), b.lore);
  if (!quiet) console.log(`\nThe online game's saves are in ${path.relative(ROOT, dir)}\n(save.json is the whole of it in one file; the other three are the files the game on this PC keeps in saves/ and beside start.bat).\n`);
  return dir;
}
const readSafe = (text) => { try { return JSON.parse(text).error ?? text.slice(0, 200); } catch { return text.slice(0, 200); } };

async function push() {
  const url = address();
  if (!url) fail("The game has not been put online from this PC yet. Run:  npm run cloud:deploy");
  const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
  const campaign = read(path.join(SAVES, "campaign.json"));
  if (campaign === null) fail("There is no campaign on this PC to send (saves/campaign.json).");
  const kept = await pull(true);
  console.log(`(the online game as it was is kept in ${path.relative(ROOT, kept)})`);
  const body = JSON.stringify({ virband: 1, at: new Date().toISOString(), campaign, delve: read(path.join(SAVES, "delve-current.json")), lore: read(path.join(ROOT, "lore.json")) });
  const r = await fetch(url + "/save" + (flag("keep-seats") ? "" : "?seats=free"), { method: "POST", headers: { "x-dm-token": opt("token") ?? token(), "content-type": "application/json" }, body });
  const text = await r.text();
  if (!r.ok) fail(`The online game did not take the save (${r.status}): ${readSafe(text)}`);
  console.log(`\nThis PC's game is now the online game${flag("keep-seats") ? "" : " (every seat is empty: each player picks their hero again)"}.\n`);
}

if (cmd === "deploy") await deploy();
else if (cmd === "links") links();
else if (cmd === "pull") await pull();
else if (cmd === "push") await push();
else fail("Say what to do: deploy, links, pull or push. (See the top of scripts/cloud.mjs.)");
