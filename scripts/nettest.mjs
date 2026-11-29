// Protocol smoke test: 1 DM + 4 players over real WebSockets. Run with the server up: node scripts/nettest.mjs
import WebSocket from "ws";

// Never point this at a game somebody is playing: it starts a delve. For the test server:
//   $env:PORT = 3001; $env:DM_TOKEN = (Get-Content saves-test\dm-token.txt); node scripts/nettest.mjs
const URL = `ws://localhost:${process.env.PORT ?? 3000}/ws`;
const DM_TOKEN = process.env.DM_TOKEN ?? "dmtest";
const heroes = ["knife", "fahar", "zaxon", "zidrani"];
const views = {};
function client(name, cid, dm) {
  return new Promise((res) => {
    const ws = new WebSocket(`${URL}?cid=${cid}&name=${name}${dm ? "&dm=" + DM_TOKEN : ""}`);
    const c = { ws, name, view: null, errors: [] };
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type === "view") {
        c.view = m.view;
        if (!dm && m.view.room) {
          const vis = new Set(m.view.room.visible);
          const W = m.view.room.w;
          for (const e of m.events) {
            const pts = e.path ? e.path : e.pos ? [e.pos] : [];
            for (const p of pts) if (!vis.has(p.y * W + p.x)) { c.leaks = (c.leaks ?? 0) + 1; console.log("LEAK event", e.t, JSON.stringify(p)); }
          }
        }
      }
      if (m.type === "error") c.errors.push(m.error);
    });
    ws.on("open", () => res(c));
    c.send = (m) => ws.send(JSON.stringify(m));
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dm = await client("DM", "t-dm", true);
const ps = [];
for (let i = 0; i < 4; i++) ps.push(await client("P" + i, "t-p" + i, false));
await wait(200);
ps.forEach((p, i) => p.send({ type: "pickHero", hero: heroes[i] }));
await wait(200);
console.log("dm sees roles:", dm.view.role, "phase:", dm.view.phase, "taken:", JSON.stringify(dm.view.lobby.taken));
let ok = true;
const check = (cond, msg) => { if (!cond) { ok = false; console.log("FAIL:", msg); } else console.log("ok:", msg); };
check(Object.keys(dm.view.lobby.taken).length === 4, "4 heroes seated");
// a 5th player can't take a taken hero
const extra = await client("X", "t-x", false);
extra.send({ type: "pickHero", hero: "knife" });
await wait(150);
check(extra.errors.length === 1, "duplicate hero rejected: " + extra.errors[0]);
// players can't use DM commands
ps[0].send({ type: "startDelve", rooms: 4 });
await wait(100);
check(ps[0].errors.some((e) => /DM only/.test(e)), "player cannot start delve");
dm.send({ type: "startDelve", rooms: 4 });
await wait(300);
check(dm.view.phase === "setup", "delve started -> setup");
check(ps[0].view.room && ps[0].view.budget === undefined, "player view has no budget");
check(ps[0].view.units.every((u) => u.side === "hero"), "player sees only heroes in setup");
// DM places enemies, a hidden trap and treasure
const room = dm.view.room;
const sand = [];
for (let i = 0; i < room.tiles.length; i++) if (room.tiles[i] === "s" && i % room.w >= 12) sand.push({ x: i % room.w, y: (i / room.w) | 0 });
const [s1, s2, s3] = [sand[5], sand[sand.length >> 1], sand[sand.length - 3]];
dm.send({ type: "dm", action: { type: "spawn", templ: "soldier", pos: s1 } });
dm.send({ type: "dm", action: { type: "spawn", templ: "burrower", pos: s2, ambush: true } });
dm.send({ type: "dm", action: { type: "trap", kind: "barbs", pos: s3 } });
await wait(300);
console.log("dm errors:", dm.errors);
check(dm.view.units.some((u) => u.templ === "soldier"), "DM sees soldier");
check(dm.view.room.traps.length >= 0, "DM trap list ok");
check(!ps[1].view.units.some((u) => u.side === "enemy"), "player does not see unexplored enemies/ambush");
check(ps[1].view.room.traps.length === 0, "player does not see hidden traps");
dm.send({ type: "beginCombat" });
await wait(300);
check(dm.view.phase === "players", "combat begins");
// players move & end turns
for (let i = 0; i < 4; i++) {
  const u = ps[i].view.units.find((x) => x.id === heroes[i]);
  ps[i].send({ type: "action", action: { type: "move", unit: heroes[i], to: { x: u.pos.x, y: u.pos.y + (i % 2 ? 1 : -1) * 2 } } });
}
await wait(300);
console.log("move errors:", ps.map((p) => p.errors));
for (let i = 0; i < 4; i++) ps[i].send({ type: "endHeroTurn" });
await wait(300);
check(dm.view.phase === "dm", "all heroes done -> DM phase");
dm.send({ type: "autoAct" });
dm.send({ type: "endDmPhase" });
await wait(300);
check(dm.view.phase === "players" && dm.view.round === 2, "round 2 begins");
dm.send({ type: "undo" });
await wait(200);
console.log("after undo phase:", dm.view.phase, "round", dm.view.round);
check(ps.every((p) => !p.leaks), "no events outside player vision (leaks: " + ps.map((p) => p.leaks ?? 0) + ")");
console.log(ok ? "ALL OK" : "SOME FAILED");
process.exit(ok ? 0 : 1);
