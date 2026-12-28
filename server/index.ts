// The game on this PC: the web server, the players' connections and the saves folder. The game itself (who sits
// where, and what every message does) is in table.ts, which Cloudflare runs too (worker/index.ts).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { createTable, SaveUnreadable } from "./table";
import type { Conn, Store } from "./table";

const ROOT = path.resolve(__dirname, "..");
// `--port=3001 --saves=saves-test` runs a second, separate copy (used for automated click tests).
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const PORT = parseInt(arg("port") ?? process.env.PORT ?? "3000", 10);
const SAVE_DIR = path.join(ROOT, arg("saves") ?? "saves");
fs.mkdirSync(SAVE_DIR, { recursive: true });

// The DM token is kept between launches so the DM link can be bookmarked.
function loadDmToken(): string {
  if (process.env.DM_TOKEN) return process.env.DM_TOKEN;
  const f = path.join(SAVE_DIR, "dm-token.txt");
  try {
    const t = fs.readFileSync(f, "utf8").trim();
    if (/^[0-9a-f]{8}$/.test(t)) return t;
  } catch {}
  const t = crypto.randomBytes(4).toString("hex");
  try { fs.writeFileSync(f, t); } catch {}
  return t;
}
const DM_TOKEN = loadDmToken();

// The saves are plain files in the saves folder. The lore library is lore.json beside start.bat, so the DM can edit it
// by hand as well as from the map screen.
const LORE_FILE = path.join(ROOT, arg("lore") ?? "lore.json");
const fileOf = (name: string) => (name === "lore.json" ? LORE_FILE : path.join(SAVE_DIR, path.basename(name)));
/** Stand still for a moment (the saves are read in one go, before anything else is running). */
const pause = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const store: Store = {
  read(name) {
    // No such file is "no save". A file another program is holding (a virus scan, a backup, a sync) is asked for
    // again over about a second; a read that still fails is thrown, and the table will not start over that save.
    for (let tries = 0; ; tries++) {
      try { return fs.readFileSync(fileOf(name), "utf8"); } catch (e: any) {
        if (e?.code === "ENOENT") return null;
        if (tries >= 6 || !["EBUSY", "EPERM", "EACCES", "EAGAIN", "EMFILE", "ENFILE"].includes(e?.code)) throw e;
        pause(150);
      }
    }
  },
  write(name, text) {
    // written beside the real file and then swapped in, so a crash mid-write can't leave half a save
    const f = fileOf(name);
    fs.writeFileSync(f + ".tmp", text);
    fs.renameSync(f + ".tmp", f);
  },
  remove(name) {
    fs.rmSync(fileOf(name), { force: true });
  },
  aside(name) {
    const f = fileOf(name), to = f.replace(/\.json$/, `.unreadable-${Date.now()}.json`);
    try { fs.renameSync(f, to); return path.basename(to); } catch { return null; }
  },
  stamp(name) {
    try { return fs.statSync(fileOf(name)).mtimeMs; } catch { return null; }
  },
};

let table: ReturnType<typeof createTable>;
try {
  table = createTable({
    store,
    dmToken: DM_TOKEN,
    netLog(line) {
      console.log(line);
      fs.appendFile(path.join(SAVE_DIR, "connections.log"), line + "\n", () => {});
    },
  });
} catch (e) {
  if (!(e instanceof SaveUnreadable)) throw e;
  // Better no game than an empty one written over the real one.
  console.error(`
=========== VIRBAND DID NOT START ===========
${e.message}

The file is ${fileOf(e.save)}
Something else on this PC may be holding it (a virus scan, a backup, a cloud sync, an editor). Close that, or wait a
minute, and start the game again. If it still will not read, copy the saves folder somewhere safe before anything else.
=============================================
`);
  process.exit(1);
}

// ---------------------------------------------------------------- HTTP + WS
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
};

/** The saves as one text (GET), or such a text put in their place (POST). The DM's own business: the token rides in a header. */
function saveRoute(req: http.IncomingMessage, res: http.ServerResponse) {
  const json = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
  const token = req.headers["x-dm-token"];
  if (!table.isDm(typeof token === "string" ? token : null)) return json(403, { ok: false, error: "DM only." });
  if (req.method === "GET") return json(200, table.exportSave());
  if (req.method !== "POST") return json(405, { ok: false, error: "GET or POST." });
  const parts: Buffer[] = [];
  let size = 0, over = false;
  req.on("data", (d: Buffer) => { size += d.length; if (size > 8 * 1024 * 1024) over = true; else parts.push(d); });
  req.on("error", () => json(400, { ok: false, error: "The save did not arrive whole." }));
  req.on("end", () => {
    if (over) return json(413, { ok: false, error: "That file is too big to be a save." });
    let r: { ok: boolean; error?: string };
    try { r = table.importSave(Buffer.concat(parts).toString("utf8"), { freeSeats: /[?&]seats=free\b/.test(req.url ?? "") }); } catch (e: any) { r = { ok: false, error: "Server error: " + (e?.message ?? e) }; }
    json(r.ok ? 200 : 400, r);
  });
}

const server = http.createServer((req, res) => {
  let url: string;
  try { url = decodeURIComponent((req.url ?? "/").split("?")[0]); } catch { res.writeHead(400); res.end("Bad request"); return; }
  if (url.includes("\0")) { res.writeHead(400); res.end("Bad request"); return; }
  if (url === "/") url = "/index.html";
  if (url === "/info") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ game: "virband" }));
    return;
  }
  if (url === "/save") return saveRoute(req, res);
  // Custom art: drop pictures named after a hero or monster into the art/ folder (see art/README.txt).
  const ART_DIR = path.join(ROOT, "art");
  if (url === "/art-list") {
    let files: string[] = [];
    try { files = fs.readdirSync(ART_DIR).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)); } catch {}
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
    res.end(JSON.stringify(files));
    return;
  }
  // Recorded sound effects: files named after a sound in the sounds/ folder (see sounds/README.txt).
  const SOUND_DIR = path.join(ROOT, "sounds");
  if (url === "/sound-list") {
    let files: string[] = [];
    try { files = fs.readdirSync(SOUND_DIR).filter((f) => /\.(mp3|ogg|wav)$/i.test(f)); } catch {}
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
    res.end(JSON.stringify(files));
    return;
  }
  // Music: tracks named after a moment of the game in the music/ folder (see music/README.txt).
  const MUSIC_DIR = path.join(ROOT, "music");
  if (url === "/music-list") {
    let files: string[] = [];
    try { files = fs.readdirSync(MUSIC_DIR).filter((f) => /\.(mp3|ogg|wav)$/i.test(f)); } catch {}
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
    res.end(JSON.stringify(files));
    return;
  }
  const inArt = url.startsWith("/art/"), inSounds = url.startsWith("/sounds/"), inMusic = url.startsWith("/music/");
  const base = inArt ? ART_DIR : inSounds ? SOUND_DIR : inMusic ? MUSIC_DIR : path.join(ROOT, "dist");
  const file = path.normalize(path.join(base, inArt ? url.slice(5) : inSounds ? url.slice(8) : inMusic ? url.slice(7) : url));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); res.end("no"); return; }
  fs.stat(file, (serr, st) => {
    if (serr || !st.isFile()) { res.writeHead(404); res.end("Not found"); return; }
    // The browser always asks whether its copy is still current ("no-cache"), and gets a short "yes" unless the file
    // changed. So pictures, sounds and music are downloaded once, yet a replaced file shows up on the next refresh.
    const etag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
    const head = { "content-type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-cache", etag };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, head); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, head);
      res.end(data);
    });
  });
});

// (messages are small: the largest is a lore card of a few thousand letters)
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 256 * 1024 });
wss.on("error", (e: any) => { if (e?.code !== "EADDRINUSE") console.error("websocket server error", e); }); // (a taken port is reported by the web server below)
wss.on("connection", (ws, req) => {
  const u = new URL(req.url ?? "", "http://x");
  const conn: Conn = {
    send: (text) => ws.send(text),
    get open() { return ws.readyState === WebSocket.OPEN; },
  };
  // local (the DM's own machine) or through the tunnel: a tunnel drop closes every tunnelled page at once and no local one
  const via = req.headers["cf-connecting-ip"] || req.headers["cf-ray"] ? "tunnel" : "direct";
  // a frame that breaks the protocol raises "error" on the socket; with nobody listening that stopped the whole server
  ws.on("error", (e) => console.error("socket error", (e as Error)?.message ?? e));
  const seat = table.join(conn, { cid: u.searchParams.get("cid"), dm: u.searchParams.get("dm"), name: u.searchParams.get("name") }, via);
  ws.on("message", (raw) => seat.message(String(raw)));
  ws.on("close", (code, reason) => seat.leave(code, String(reason)));
});

function lanAddresses() {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push(i.address);
  return out;
}

// Last resort: whatever slips past everything above is written down and the table's game goes on. The game is saved
// after every change, so there is nothing a stop would protect, and start.bat does not start it again by itself.
process.on("uncaughtException", (e) => console.error("uncaught error (the server carries on)", e));
process.on("unhandledRejection", (e) => console.error("unhandled rejection (the server carries on)", e));

server.on("error", (e: any) => {
  if (e?.code === "EADDRINUSE") console.error(`
Port ${PORT} is already in use: a Virband server is probably running already (close it, or the Claude app's preview, first).
`);
  else console.error("the web server could not start", e);
  process.exit(1);
});
server.listen(PORT, () => {
  console.log("\n=========== VIRBAND SERVER ===========");
  console.log(`Players:  http://localhost:${PORT}/`);
  console.log(`DM:       http://localhost:${PORT}/?dm=${DM_TOKEN}`);
  for (const ip of lanAddresses()) console.log(`LAN:      http://${ip}:${PORT}/   (DM add ?dm=${DM_TOKEN})`);
  console.log("======================================");
  console.log("For friends outside your network, run the tunnel (see start.bat) and share the tunnel URL.");
  console.log("Players use the plain URL. The DM adds ?dm=TOKEN to the same URL.\n");
});
