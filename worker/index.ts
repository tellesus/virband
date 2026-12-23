// The game on Cloudflare. The pages, pictures and sounds are plain files (site/, built by scripts/cf-build.mjs) that
// Cloudflare serves by itself. What is left comes here: the players' connections and the saves, both handed to one
// Durable Object, the game table. It runs the same table.ts as the server on the DM's PC (server/index.ts).
import { DurableObject } from "cloudflare:workers";
import { createTable, sameSecret } from "../server/table";
import type { Conn, Store, Table } from "../server/table";

/** (messages are small: the largest is a lore card of a few thousand letters) */
const MAX_MESSAGE = 256 * 1024;
/** A save sent to be loaded is a few hundred thousand letters. One row of the object's storage holds two million. */
const MAX_SAVE = 1_900_000;

export class GameTable extends DurableObject<Env> {
  private table: Table;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // The saves are rows where the PC has files: the same names, the same text. `at` counts up with every write, so a
    // save that has changed can be told from one that has not.
    const sql = ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS saves (name TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)");
    const store: Store = {
      read(name) {
        const rows = sql.exec("SELECT body FROM saves WHERE name = ?", name).toArray();
        return rows.length ? String(rows[0].body) : null;
      },
      write(name, text) {
        sql.exec("INSERT INTO saves (name, body, at) VALUES (?1, ?2, (SELECT COALESCE(MAX(at), 0) + 1 FROM saves)) ON CONFLICT(name) DO UPDATE SET body = excluded.body, at = excluded.at", name, text);
      },
      remove(name) {
        sql.exec("DELETE FROM saves WHERE name = ?", name);
      },
      aside(name) {
        const to = name.replace(/\.json$/, `.unreadable-${Date.now()}.json`);
        try { sql.exec("UPDATE saves SET name = ?1 WHERE name = ?2", to, name); return to; } catch { return null; }
      },
      stamp(name) {
        const rows = sql.exec("SELECT at FROM saves WHERE name = ?", name).toArray();
        return rows.length ? Number(rows[0].at) : null;
      },
    };
    if (!env.DM_TOKEN) console.error("No DM_TOKEN is set for this Worker, so nobody can be the DM. Run `npm run cloud:deploy`.");
    this.table = createTable({ store, dmToken: env.DM_TOKEN ?? "", netLog: (line) => console.log(line) });
  }

  /** A page connecting. Its socket stays with this object for as long as the page is open. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("This address is for the game's own connection.", { status: 426 });
    const q = new URL(request.url).searchParams;
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    server.accept();
    const conn: Conn = {
      send(text) { try { server.send(text); } catch { /* gone between the look and the send */ } },
      get open() { return server.readyState === WebSocket.READY_STATE_OPEN; },
    };
    const seat = this.table.join(conn, { cid: q.get("cid"), dm: q.get("dm"), name: q.get("name") }, "cloudflare");
    server.addEventListener("message", (e) => {
      if (typeof e.data === "string" && e.data.length <= MAX_MESSAGE) seat.message(e.data);
    });
    server.addEventListener("close", (e) => {
      seat.leave(e.code, e.reason);
      try { server.close(); } catch {}
    });
    server.addEventListener("error", () => seat.leave(1006, "socket error"));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Every save as one text. */
  saveOut(): string {
    return this.table.exportSave();
  }
  /** Such a text put in place of the game that is here. */
  saveIn(text: string, freeSeats: boolean): { ok: boolean; error?: string } {
    return this.table.importSave(text, { freeSeats });
  }
}

const json = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    // One table: the whole of Virband is one game.
    const table = env.TABLE.getByName("table");
    switch (url.pathname) {
      case "/ws":
        return table.fetch(request);
      case "/info":
        return json(200, { game: "virband" });
      case "/save": {
        // The saves as one text (GET), or such a text put in their place (POST). The DM's own business: the token rides in a header.
        if (!sameSecret(request.headers.get("x-dm-token"), env.DM_TOKEN ?? "")) return json(403, { ok: false, error: "DM only." });
        if (request.method === "GET") return json(200, await table.saveOut());
        if (request.method !== "POST") return json(405, { ok: false, error: "GET or POST." });
        const text = await request.text();
        if (text.length > MAX_SAVE) return json(413, { ok: false, error: "That file is too big to be a save." });
        const r = await table.saveIn(text, url.searchParams.get("seats") === "free");
        return json(r.ok ? 200 : 400, r);
      }
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
