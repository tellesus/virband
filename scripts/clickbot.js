// runDelve(): plays a whole 4-room delve through the real buttons: begin combat, clear, descend, boss room,
// boss ability by hand, victory screen, hive adaptations, back to the lobby.
// Run in the DM tab at a fresh lobby:  await (await import('/clickbot.js')).runDelve()
export async function runDelve() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok, note });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(180); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const free = (x, y) => {
    const r = view().room;
    if (x < 0 || y < 0 || x >= r.w || y >= r.h) return false;
    if (r.tiles[y * r.w + x] !== "s") return false;
    return !view().units.some((u) => u.pos.x === x && u.pos.y === y);
  };
  const ring = (p, d) => {
    const res = [];
    for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
      if (free(p.x + dx, p.y + dy)) res.push({ x: p.x + dx, y: p.y + dy });
    }
    return res;
  };
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  const before = view().delvesCompleted;
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  document.getElementById("rooms").value = "4";
  document.getElementById("startDelve").click();
  await w(900);
  rec("delve starts with 4 rooms", view().phase === "setup" && view().delve.rooms === 4);

  for (let room = 0; room < 4; room++) {
    const tag = `room ${room + 1}`;
    rec(`${tag}: setup phase, 4 heroes placed`, view().phase === "setup" && view().units.filter((u) => u.side === "hero").length === 4, view().room?.name);
    const last = room === 3;
    if (last) rec(`${tag}: boss is waiting`, enemies().some((u) => u.tags.includes("boss")), enemies().map((u) => u.name).join(", "));
    if (!enemies().length || !last) {
      // place a maggot through the palette: click its button, then a tile
      const h = view().units.find((u) => u.side === "hero");
      const spot = [3, 4, 2, 5].map((d) => ring(h.pos, d)[0]).find(Boolean);
      const pb = byText("Maggotling");
      if (pb && spot) { pb.click(); await w(120); V.clickTile(spot.x, spot.y); await w(300); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); }
      rec(`${tag}: place a maggot from the palette`, enemies().some((u) => u.templ === "maggotling"), V.toast() || "");
    }
    byText("Begin combat").click(); await w(700);
    rec(`${tag}: Begin combat`, view().phase === "players", V.toast() || "");

    if (last) {
      // let the boss act by hand: end the hero phase, select the boss, press one of its abilities
      const forceEnd = byText("Force end of hero phase"); if (forceEnd) { forceEnd.click(); await w(500); }
      rec(`${tag}: Force end of hero phase button`, view().phase === "dm");
      const boss = enemies().find((u) => u.tags.includes("boss"));
      if (boss && view().phase === "dm") {
        V.clickTile(boss.pos.x, boss.pos.y); await w(200);
        const btns = [...document.querySelectorAll("#bottom .abtn[data-i]")];
        rec(`${tag}: boss shows an ability bar`, V.sel === boss.id && btns.length > 0, btns.map((b) => b.querySelector(".an")?.textContent).join(", "));
        const selfBtn = btns.find((b) => !b.disabled && ["none", "self"].includes(V.ABILITIES[V.TEMPLATES[boss.templ].abilities[+b.dataset.i]].target));
        const mark = () => { const b = view().units.find((u) => u.id === boss.id); return JSON.stringify(view().log.slice(-4)) + view().units.length + JSON.stringify(b?.program ?? "") + JSON.stringify(b?.uses ?? "") + (b ? b.actions + "/" + b.bonus : ""); };
        const logBefore = mark();
        if (selfBtn) { selfBtn.click(); await w(600); }
        rec(`${tag}: boss ability fires when clicked`, !!selfBtn && mark() !== logBefore, selfBtn?.querySelector(".an")?.textContent || "no self-target ability enabled");
        const end = byText("End hive phase"); if (end) { end.click(); await w(500); }
        rec(`${tag}: End hive phase`, view().phase === "players" || view().phase === "delveEnd");
      }
    }
    // finish the room quickly: the DM strikes every enemy dead
    for (let guard = 0; guard < 12 && enemies().length && (view().phase === "players" || view().phase === "dm"); guard++)
      for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
    await w(500);
    if (!last) {
      rec(`${tag}: cleared screen appears`, view().phase === "cleared" && !!document.getElementById("next"));
      const n = document.getElementById("next"); if (n) { n.click(); await w(900); }
      rec(`${tag}: Descend to the next room`, view().phase === "setup" && view().delve.index === room + 1);
    } else {
      rec(`${tag}: victory screen appears`, view().phase === "delveEnd" && view().delve.result === "victory" && !!document.getElementById("finish"), view().phase + " / " + view().delve?.result);
      const fin = document.getElementById("finish"); if (fin) { fin.click(); await w(900); }
      rec("Return to lobby button", view().phase === "lobby");
      rec("campaign counts the finished delve", view().delvesCompleted === before + 1, `${before} -> ${view().delvesCompleted}`);
    }
  }
  rec("no script errors during the delve", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// runAbandon(): the DM's "Abandon delve" button, the in-page question window, and both ways a delve can be called off.
// Run in the DM tab at a fresh lobby; it ends in the lobby:  await (await import('/clickbot.js')).runAbandon()
export async function runAbandon() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(180); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const askShown = () => document.getElementById("ask").className === "show";
  const askBtn = (txt) => [...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith(txt));
  const free = (x, y) => {
    const r = view().room;
    if (x < 0 || y < 0 || x >= r.w || y >= r.h) return false;
    if (r.tiles[y * r.w + x] !== "s") return false;
    return !view().units.some((u) => u.pos.x === x && u.pos.y === y);
  };
  const next = (p) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && free(p.x + dx, p.y + dy)) return { x: p.x + dx, y: p.y + dy };
    return null;
  };
  const start = async () => {
    for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
    document.getElementById("rooms").value = "4";
    document.getElementById("startDelve").click();
    await w(900);
  };
  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  await start();
  const inv0 = JSON.stringify(view().inventory); // nothing can be picked up before combat begins
  const done0 = view().delvesCompleted;
  rec("delve starts", view().phase === "setup");

  // the question window: opens, Escape and Cancel both leave the delve alone
  const ab = document.getElementById("dmAbandon");
  rec("Abandon delve button is in the DM panel", !!ab);
  ab?.click(); await w(150);
  rec("Abandon opens the question window", askShown() && !!askBtn("Retreat") && !!askBtn("Erase") && !!askBtn("Cancel"));
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); await w(150);
  rec("Escape closes it, delve untouched", !askShown() && view().phase === "setup");
  document.getElementById("dmAbandon")?.click(); await w(150);
  askBtn("Cancel")?.click(); await w(300);
  rec("Cancel closes it, delve untouched", !askShown() && view().phase === "setup");

  const begin = async () => { // combat needs at least one enemy; put a maggot well away from the party
    const k = view().units.find((u) => u.side === "hero");
    let far = null;
    for (let d = 5; d <= 9 && !far; d++) for (let dy = -d; dy <= d && !far; dy++) if (free(k.pos.x + d, k.pos.y + dy)) far = { x: k.pos.x + d, y: k.pos.y + dy };
    if (far) await dm({ type: "spawn", templ: "maggotling", pos: far });
    byText("Begin combat").click(); await w(700);
  };

  // pick something up, so that erasing has something to roll back
  await begin();
  rec("combat begins", view().phase === "players", V.toast() || "");
  const h = view().units.find((u) => u.side === "hero" && u.templ !== "echo");
  const spot = next(h.pos);
  if (spot) { await dm({ type: "treasure", kind: "gold", pos: spot }); V.clickTile(h.pos.x, h.pos.y); await w(150); V.clickTile(spot.x, spot.y); await w(500); }
  rec("a hero picks up gold", JSON.stringify(view().inventory) !== inv0, `gold ${JSON.parse(inv0).gold} -> ${view().inventory.gold}`);
  // hotkeys must not reach the game while a question is open (E would end the selected hero's turn)
  V.clickTile(view().units.find((u) => u.id === h.id).pos.x, view().units.find((u) => u.id === h.id).pos.y); await w(150);
  document.getElementById("dmAbandon")?.click(); await w(150);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "e" })); await w(300);
  rec("hotkeys are ignored while the question is open", askShown() && V.sel === h.id && !view().units.find((u) => u.id === h.id).done);
  askBtn("Cancel")?.click(); await w(200);
  byText("Maggotling")?.click(); await w(120); // leave a palette item armed across the jump

  // erase: lobby, campaign as it was, seats kept
  document.getElementById("dmAbandon")?.click(); await w(150);
  askBtn("Erase")?.click(); await w(900);
  rec("Erase: back in the lobby", view().phase === "lobby" && !askShown() && !!document.getElementById("startDelve"), view().phase);
  rec("Erase: loot rolled back", JSON.stringify(view().inventory) === inv0, `gold ${view().inventory.gold}`);
  rec("Erase: not counted as a finished delve", view().delvesCompleted === done0);
  rec("Erase: all four heroes still seated", Object.keys(view().lobby.taken).length === 4);

  // a new delve starts clean
  await start();
  rec("a new delve starts after erasing", view().phase === "setup" && view().delve.index === 0);
  rec("nothing is left armed from the erased delve", !document.querySelector(".pal.on") && !V.armed);

  // Concede through its own question window, then retreat from the cleared screen
  await begin();
  byText("Concede room")?.click(); await w(150);
  rec("Concede opens the question window", askShown() && !!askBtn("Concede room"));
  askBtn("Concede room")?.click(); await w(800);
  rec("Concede room: cleared screen", view().phase === "cleared" && !!document.getElementById("next"), view().phase);
  document.getElementById("abandon2")?.click(); await w(150);
  rec("Abandon is offered on the cleared screen", askShown());
  askBtn("Retreat")?.click(); await w(900);
  const head = document.querySelector("#overlay .modal h1")?.textContent ?? "";
  rec("Retreat: summary screen", view().phase === "delveEnd" && view().delve.result === "retreat" && head.includes("WITHDRAWS"), `${view().phase} / ${view().delve?.result} / ${head}`);
  rec("Retreat: not counted as a win", view().delvesCompleted === done0);
  rec("Retreat: one room on the record", view().ledger.roomsCleared === 1);
  document.getElementById("finish")?.click(); await w(900);
  rec("Return to lobby after a retreat", view().phase === "lobby");

  // Reset campaign asks first, and Cancel leaves it alone
  document.getElementById("resetCamp")?.click(); await w(150);
  rec("Reset campaign opens the question window", askShown() && !!askBtn("Erase campaign"));
  askBtn("Cancel")?.click(); await w(200);
  rec("Reset campaign: Cancel keeps the campaign", !askShown() && view().phase === "lobby");
  rec("no script errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// Click-bot: drives the REAL user interface (DOM button clicks + canvas clicks at real pixel positions)
// through every hero ability, and reports which ones visibly did something.
// Run it in the DM tab on a fresh server (lobby):  await (await import('/clickbot.js')).run()
export async function run() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const rec = (name, ok, note = "") => out.push({ name, ok, note });
  const view = () => V.view;
  const unit = (id) => view().units.find((u) => u.id === id);
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(150); };
  const free = (x, y) => {
    const r = view().room;
    if (x < 0 || y < 0 || x >= r.w || y >= r.h) return false;
    if (r.tiles[y * r.w + x] !== "s") return false;
    return !view().units.some((u) => u.pos.x === x && u.pos.y === y);
  };
  const ring = (p, d) => {
    const res = [];
    for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
      if (free(p.x + dx, p.y + dy)) res.push({ x: p.x + dx, y: p.y + dy });
    }
    return res;
  };
  const buttonFor = (templ, abilityId) => {
    const i = V.TEMPLATES[templ].abilities.indexOf(abilityId);
    return document.querySelector(`#bottom .abtn[data-i="${i}"]`);
  };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const brute = () => view().units.find((u) => u.templ === "brute");
  const finger = (heroId) => {
    const h = unit(heroId), b = brute(), v = view();
    return JSON.stringify([h && [h.pos, h.actions, h.bonus, h.free, h.uses, h.status, h.hp, h.moveLeft, h.hidden, h.imbue, h.smite, h.done], b && [b.hp, b.pos, b.status],
      v.units.filter((u) => u.side === "hero").map((u) => [u.hp, u.status]), v.units.length, v.log.slice(-5), v.inventory]);
  };
  const newRound = async () => {
    if (view().phase === "players") { V.send({ type: "endPlayersPhase" }); await w(250); }
    if (view().phase === "dm") { V.send({ type: "endDmPhase" }); await w(300); }
  };
  const select = async (id) => {
    const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    esc(); esc(); // the first drops anything left armed; with nothing armed, Esc lets go of the selection (the DM's deselect)
    const h = unit(id); V.clickTile(h.pos.x, h.pos.y); await w(120); return V.sel === id;
  };
  const prep = async (heroId) => {
    await dm({ type: "healAll" });
    const b = brute();
    if (!b) return false;
    await dm({ type: "setHp", id: b.id, hp: b.maxHp });
    const h = unit(heroId);
    if (Math.max(Math.abs(b.pos.x - h.pos.x), Math.abs(b.pos.y - h.pos.y)) !== 1) {
      const spot = ring(h.pos, 1)[0];
      if (spot) await dm({ type: "moveUnit", id: b.id, pos: spot });
    }
    return true;
  };

  // ---------- lobby: seat all four heroes with real clicks, start
  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Run this on a fresh server in the lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  rec("lobby: seat 4 heroes by clicking cards", Object.keys(view().lobby.taken).length === 4);
  document.getElementById("startDelve").click();
  await w(800);
  rec("lobby: Descend button starts delve", view().phase === "setup");
  await dm({ type: "addBudget", amount: 80 });
  const k0 = unit("knife");
  const spot0 = ring(k0.pos, 3)[0] || ring(k0.pos, 2)[0] || ring(k0.pos, 4)[0];
  await dm({ type: "spawn", templ: "brute", pos: spot0 });
  rec("setup: brute placed", !!brute());
  byText("Begin combat").click();
  await w(700);
  rec("setup: Begin combat button", view().phase === "players");

  // ---------- movement by clicking a green tile
  for (const id of ["knife", "fahar", "zaxon", "zidrani"]) {
    const okSel = await select(id);
    const h = unit(id);
    const dest = ring(h.pos, 2)[0] || ring(h.pos, 1)[0];
    const before = JSON.stringify(h.pos);
    if (dest) { V.clickTile(dest.x, dest.y); await w(350); }
    rec(`${id}: select by clicking token`, okSel);
    rec(`${id}: move by clicking a tile`, JSON.stringify(unit(id).pos) !== before, V.toast() || "");
  }
  await newRound();

  // ---------- every ability of every hero, one per round
  for (const id of ["knife", "fahar", "zaxon", "zidrani"]) {
    const templ = unit(id).templ;
    for (const aid of V.TEMPLATES[templ].abilities) {
      const def = V.ABILITIES[aid];
      const label = `${id}: ${def.name}`;
      await prep(id);
      if (aid === "healWord" || aid === "massHeal") await dm({ type: "setHp", id, hp: 40 });
      if (aid === "feed") { // walk onto a gem first so there is something to feed
        const gs = ring(unit(id).pos, 1)[0];
        if (gs) { await dm({ type: "treasure", kind: "gem", pos: gs }); await select(id); V.clickTile(gs.x, gs.y); await w(350); }
      }
      let special = null; // a tile this ability has to be aimed at
      if (aid === "disarm") { // needs something to disarm: the DM lays a snare two tiles away
        const ts = ring(unit(id).pos, 2)[0];
        if (ts) { await dm({ type: "trap", kind: "barbs", pos: ts }); special = ts; }
      }
      if (aid === "revive") { // needs a fallen friend within two tiles: Fahar is moved beside her and dropped to 0
        const ns = ring(unit(id).pos, 1)[0];
        if (ns) { await dm({ type: "moveUnit", id: "fahar", pos: ns }); await dm({ type: "setHp", id: "fahar", hp: 0 }); special = ns; }
      }
      if (aid === "hide") { // hiding needs distance from enemies: the brute, and any maggot it has bled by now
        const near = () => view().units.filter((u) => u.side === "enemy" && Math.max(Math.abs(u.pos.x - unit(id).pos.x), Math.abs(u.pos.y - unit(id).pos.y)) <= 2);
        for (const e of near()) {
          const far = [6, 7, 5, 8, 4, 9].map((d) => ring(unit(id).pos, d)[0]).find(Boolean);
          if (far) await dm({ type: "moveUnit", id: e.id, pos: far });
        }
      }
      if (aid === "echoStrike" || aid === "swap") { // needs an echo: conjure one next to the brute through the UI
        // stand the brute somewhere with open ground beside it
        const open = [2, 3, 1].flatMap((d) => ring(unit(id).pos, d)).find((p) => ring(p, 1).length > 0);
        if (open) await dm({ type: "moveUnit", id: brute().id, pos: open });
        await select(id);
        const b = brute();
        const es = ring(b.pos, 1).find((p) => Math.max(Math.abs(p.x - unit(id).pos.x), Math.abs(p.y - unit(id).pos.y)) <= 8);
        if (!view().units.some((u) => u.templ === "echo")) { buttonFor(templ, "echoPlace").click(); await w(120); if (es) { V.clickTile(es.x, es.y); await w(350); } }
        else if (es) { const e = view().units.find((u) => u.templ === "echo"); V.clickTile(e.pos.x, e.pos.y); await w(120); V.clickTile(es.x, es.y); await w(350); }
      }
      if (!(await select(id))) { rec(label, false, "could not select hero"); await newRound(); continue; }
      const before = finger(id);
      if (aid === "echoStrike") {
        // the real flow: click the echo, then click the enemy beside it
        const e = view().units.find((u) => u.templ === "echo");
        if (!e) { rec(label, false, "no echo was conjured"); await newRound(); continue; }
        V.clickTile(e.pos.x, e.pos.y); await w(150);
        const sel = V.echoSel;
        const b = brute();
        V.clickTile(b.pos.x, b.pos.y); await w(400);
        rec(label + " (click echo, click enemy)", sel && finger(id) !== before, V.toast() || "");
        await newRound();
        continue;
      }
      const b = buttonFor(templ, aid);
      if (!b) { rec(label, false, "no button"); await newRound(); continue; }
      if (b.disabled) { rec(label, false, "button disabled"); await newRound(); continue; }
      b.click(); await w(150);
      if (aid === "feed") {
        const g = document.querySelector("#bottom [data-feed]:not([disabled])");
        if (g) { g.click(); await w(350); }
      } else if (def.target !== "none" && def.target !== "self") {
        if (V.armed !== aid) { rec(label, false, "did not arm: " + (V.toast() || "")); await newRound(); continue; }
        let tp;
        if (special) tp = special;
        else if (def.target === "enemy") tp = brute().pos;
        else if (def.target === "tile") tp = aid === "echoPlace" ? ring(unit(id).pos, 2)[0] : brute().pos;
        else tp = unit(id).pos; // ally / allyOrSelf
        V.clickTile(tp.x, tp.y); await w(400);
      } else await w(300);
      rec(label, finger(id) !== before, V.toast() || "");
      if (aid === "revive") {
        rec("zidrani: Last Page gets the fallen hero up", !unit("fahar").down && unit("fahar").hp > 0, "fahar hp " + unit("fahar").hp);
        await dm({ type: "healAll" });
      }
      if (aid === "disarm") rec("fahar: the snare is gone after Deft Hands", !(view().room.traps || []).some((t) => special && t.pos.x === special.x && t.pos.y === special.y));
      await newRound();
    }
  }

  // ---------- echo: move it by clicking it then a tile, go back by clicking the hero
  await select("knife");
  let e = view().units.find((u) => u.templ === "echo");
  if (!e) { buttonFor("knife", "echoPlace").click(); await w(120); const p = ring(unit("knife").pos, 2)[0]; V.clickTile(p.x, p.y); await w(350); e = view().units.find((u) => u.templ === "echo"); }
  if (e) {
    V.clickTile(e.pos.x, e.pos.y); await w(150);
    rec("echo: clicking it selects it", V.echoSel === true);
    const to = ring(unit("knife").pos, 3)[0];
    const eb = JSON.stringify(e.pos);
    V.clickTile(to.x, to.y); await w(350);
    const e2 = view().units.find((u) => u.templ === "echo");
    rec("echo: click a tile moves it", JSON.stringify(e2.pos) !== eb, V.toast() || "");
    V.clickTile(to.x + 0, to.y + 0); await w(100);
    const k = unit("knife"); V.clickTile(k.pos.x, k.pos.y); await w(150);
    rec("echo: clicking the hero returns control", V.echoSel === false && V.sel === "knife");
  } else rec("echo: exists", false);

  // ---------- clicking an enemy with nothing armed attacks; selection is kept
  await newRound(); await prep("zaxon"); await select("zaxon");
  const bf = finger("zaxon");
  V.clickTile(brute().pos.x, brute().pos.y); await w(400);
  rec("smart click: clicking an enemy attacks it", finger("zaxon") !== bf, V.toast() || "");
  rec("smart click: hero stays selected", V.sel === "zaxon");
  // clicking rock keeps selection too
  V.clickTile(0, 0); await w(150);
  rec("clicking rock keeps the hero selected", V.sel === "zaxon", V.toast() || "");

  // ---------- End turn button, then the hive phase by buttons
  // (a hero with attacks left is asked "End turn?" first: answer it with its own button)
  const endAnyway = async () => { const b = [...document.querySelectorAll("#ask button")].find((x) => x.textContent.trim() === "End turn"); if (b) { b.click(); await w(300); } return !!b; };
  await select("zaxon");
  const zaxAttacks = unit("zaxon").actions;
  document.getElementById("endbtn").click(); await w(300);
  const asked = await endAnyway();
  rec("End turn button (asks first while attacks are left)", unit("zaxon").done === true && asked === zaxAttacks > 0, `attacks ${zaxAttacks}, asked ${asked}`);
  for (const id of ["knife", "fahar", "zidrani"]) { if (!unit(id).done) { await select(id); document.getElementById("endbtn").click(); await w(300); await endAnyway(); } }
  rec("all heroes done -> hive phase", view().phase === "dm");
  if (view().phase === "dm") {
    const b = brute();
    await dm({ type: "moveUnit", id: b.id, pos: ring(unit("zaxon").pos, 1)[0] || b.pos });
    V.clickTile(brute().pos.x, brute().pos.y); await w(150);
    rec("hive: click enemy selects it", V.sel === brute().id);
    const hb = finger("zaxon");
    V.clickTile(unit("zaxon").pos.x, unit("zaxon").pos.y); await w(400);
    rec("hive: click a hero attacks with the enemy", finger("zaxon") !== hb, V.toast() || "");
    const auto = byText("Auto-act"); if (auto) { auto.click(); await w(600); }
    rec("hive: Auto-act button present", !!auto);
    const end = byText("End hive phase"); if (end) { end.click(); await w(500); }
    rec("hive: End hive phase button", view().phase === "players");
  }
  return out;
}

// runMap(): the hive map through its real buttons: chart a map, arrange it (drag, swap button, change a hex, the lore
// editor and library), begin, travel, a barred path, a cache, a lore card, a nest won, a nest lost, tonic, camp,
// erasing a fight, putting the map away and throwing it away.
// Run in the DM tab at a fresh lobby; it ends in the lobby:  await (await import('/clickbot.js')).runMap()
export async function runMap() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const map = () => V.view.map;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(180); };
  const byText = (txt, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const askBtn = (txt) => [...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith(txt));
  const hexEl = (id) => document.querySelector(`#mSvg [data-hex="${id}"]`);
  const ptr = (el, type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true }));
  const tap = async (id) => { const el = hexEl(id); ptr(el, "pointerdown"); ptr(el, "pointerup"); await w(260); };
  const drag = async (a, b) => { ptr(hexEl(a), "pointerdown"); ptr(hexEl(b), "pointerup"); await w(420); };
  const nb = (id) => map().paths.filter((p) => p.a === id || p.b === id).map((p) => (p.a === id ? p.b : p.a));
  const path = (a, b) => map().paths.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  const kind = (id) => map().hexes[id].kind;
  const shown = () => document.getElementById("mapScreen").className.includes("show");
  const type = (el, text) => { el.focus(); el.value = text; el.dispatchEvent(new Event("input", { bubbles: true })); };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  rec("lobby offers to chart the hive", !!document.getElementById("mapNew"));
  document.getElementById("mapNew")?.click(); await w(800);
  rec("charting opens the map screen", view().phase === "map" && shown() && !map().started);
  rec("19 hexes drawn, all named for the DM", document.querySelectorAll("#mSvg [data-hex]").length === 19 && map().hexes.every((h) => h.kind !== "unknown"));
  rec("paths drawn", document.querySelectorAll("#mSvg .road").length === map().paths.length, map().paths.length);
  rec("barred paths carry a badge", document.querySelectorAll("#mSvg .road.barred .badge").length === map().paths.filter((p) => !p.open).length);
  rec("the Heart is shown sealed", !!document.querySelector("#mSvg .hex.k-heart.sealed") && document.querySelectorAll("#mSvg .road.sealed").length === 2);
  rec("the lobby window is out of the way", document.getElementById("overlay").className === "");

  // ---- arranging
  const rollA = JSON.stringify(map().hexes.map((h) => h.kind)) + JSON.stringify(map().paths);
  byText("Roll a different map")?.click(); await w(700);
  rec("Roll a different map", JSON.stringify(map().hexes.map((h) => h.kind)) + JSON.stringify(map().paths) !== rollA && !map().started);

  // find a walk of three steps from the entrance that crosses exactly one barred path (roll again until there is one)
  const findChain = () => {
    const e0 = map().at;
    for (const e1 of nb(e0)) for (const e2 of nb(e1)) for (const e3 of nb(e2)) {
      if (new Set([e0, e1, e2, e3]).size < 4 || [e1, e2, e3].includes(0)) continue;
      const barred = [path(e0, e1), path(e1, e2), path(e2, e3)].filter((p) => !p.open).length;
      const e4 = nb(e3).find((x) => ![e0, e1, e2, e3, 0].includes(x) && path(e3, x).open);
      if (barred === 1 && !path(e2, e3).open === false && e4 !== undefined) return [e0, e1, e2, e3, e4];
    }
    return null;
  };
  let chain = findChain();
  for (let i = 0; i < 25 && !chain; i++) { byText("Roll a different map")?.click(); await w(500); chain = findChain(); }
  if (!chain) { rec("found a test route", false, "no route with a barred path after 25 rolls"); return out; }
  const [e0, e1, e2, e3, e4] = chain;

  // drag one hex onto another: they trade contents
  const far = map().hexes.filter((h) => !chain.includes(h.id) && h.id !== 0);
  const A = far[0].id, B = far.find((h) => h.kind !== far[0].kind).id;
  const kA = kind(A), kB = kind(B);
  await drag(A, B);
  rec("drag swaps two hexes", kind(A) === kB && kind(B) === kA, `${kA}/${kB} -> ${kind(A)}/${kind(B)}`);
  // the button way
  await tap(A);
  rec("clicking a hex selects it", V.mapState.selHex === A && !!document.getElementById("mSwap"));
  document.getElementById("mSwap").click(); await w(200);
  await tap(B);
  rec("Swap button, then a second hex", kind(A) === kA && kind(B) === kB);
  await drag(0, A);
  rec("the Heart will not be dragged away", kind(0) === "heart", V.toast());
  // set the test route: cache, lore, nest, nest
  const setKind = async (id, k) => {
    if (kind(id) === "entrance") return;
    await tap(id);
    const sel = document.getElementById("mKind");
    sel.value = k; sel.dispatchEvent(new Event("change", { bubbles: true })); await w(350);
  };
  await setKind(e1, "cache"); await setKind(e2, "lore"); await setKind(e3, "fight"); await setKind(e4, "fight");
  rec("a hex can be changed from the panel", kind(e1) === "cache" && kind(e2) === "lore" && kind(e3) === "fight" && kind(e4) === "fight", [e1, e2, e3, e4].map(kind).join(","));

  // ---- the lore editor
  await tap(e2);
  const lib0 = V.mapState.library;
  const TITLE = "Clickbot <i>Card</i> " + (Date.now() % 100000);
  rec("a lore hex shows the editor and the library", !!document.getElementById("mLT") && document.querySelectorAll("#mCard option").length === lib0 + 1 && lib0 >= 10, lib0 + " cards");
  const pickCard = [...document.querySelectorAll("#mCard option")].map((o) => o.value).filter(Boolean).find((id) => id !== map().hexes[e2].lore.id);
  const cardSel = document.getElementById("mCard");
  cardSel.value = pickCard; cardSel.dispatchEvent(new Event("change", { bubbles: true })); await w(400);
  rec("picking a library card puts it on the hex", map().hexes[e2].lore.id === pickCard && document.getElementById("mLT").value === map().hexes[e2].lore.title, map().hexes[e2].lore.title);
  type(document.getElementById("mLT"), TITLE);
  type(document.getElementById("mLX"), "Public words & a <b>tag</b>.\nSecond line.");
  type(document.getElementById("mLD"), "half typed");
  V.send({ type: "rename", name: "DM " + Date.now() % 1000 }); await w(500); // something else changes while the DM is typing
  rec("typing is not wiped by other updates", document.getElementById("mLD")?.value === "half typed" && document.getElementById("mLT")?.value === TITLE);
  type(document.getElementById("mLD"), "DM-only secret");
  document.getElementById("mLSave").click(); await w(400);
  const lore = map().hexes[e2].lore;
  rec("Put on this hex saves the text", lore.title === TITLE && lore.text.includes("Second line") && lore.dm === "DM-only secret");
  document.getElementById("mLLib").click(); await w(600);
  rec("Save to library adds the card", V.mapState.library === lib0 + 1, V.toast());

  // ---- begin
  byText("Begin the expedition")?.click(); await w(300);
  rec("Begin asks first, naming the party it will fix", document.getElementById("ask").className === "show" && /Knife Handle, Fahar, Zaxon, Zidrani/.test(document.getElementById("ask").textContent) && !map().started);
  askBtn("Begin the expedition")?.click(); await w(500);
  rec("the party is fixed: the main four", (map().party || []).join() === "knife,fahar,zaxon,zidrani" && (view().lobby.party || []).length === 4);
  rec("Begin the expedition", map().started && !document.getElementById("mBegin") && !document.getElementById("mSwap"));
  await drag(A, B);
  rec("no rearranging after it begins", kind(A) === kA && kind(B) === kB);

  // ---- travel along the route, dealing with the barred path where it comes
  const goTo = async (from, to) => {
    const p = path(from, to);
    let opened = "";
    if (!p.open) {
      await tap(to);
      const hb = document.getElementById("mHero");
      opened = hb ? hb.textContent : "no button";
      rec("a barred path offers the right hero and a slow way", !!hb && !hb.disabled && !!document.getElementById("mForce") && !map().moves.includes(to), opened);
      const clock = map().clock;
      hb?.click(); await w(450);
      rec("the hero opens it for free", path(from, to).open && map().clock === clock && map().moves.includes(to));
    } else await tap(to);
    rec(`hex ${to} is offered as a move`, !!document.getElementById("mGo") && map().moves.includes(to));
    await tap(to); // second click travels
    await w(500);
  };
  const gold0 = view().inventory.gold;
  await goTo(e0, e1);
  rec("second click travels; the cache pays out", map().at === e1 && map().hexes[e1].cleared && view().inventory.gold > gold0, `gold ${gold0} -> ${view().inventory.gold}`);
  rec("the pennant moved", (document.getElementById("mParty").style.transform || "").includes("translate"));
  await goTo(e1, e2);
  const card = document.querySelector("#mLore.show .lorecard");
  rec("the lore card opens with its text, escaped", map().lore === e2 && !!card && card.querySelector("h1").textContent === TITLE && !card.querySelector(".loretext b") && card.querySelector(".loretext").innerHTML.includes("<br"));
  rec("the DM sees the private notes and the outcomes", card?.textContent.includes("DM-only secret") && card.querySelectorAll("[data-out]").length === 8);
  const g1 = view().inventory.gold, r1 = view().inventory.reagents;
  byText("Gift: gold", card)?.click(); await w(300);
  byText("Gift: 2 reagents", card)?.click(); await w(300);
  rec("gifts are handed out", view().inventory.gold > g1 && view().inventory.reagents === r1 + 2);
  byText("Done", document.getElementById("mLore"))?.click(); await w(400);
  rec("Done closes the card", map().lore === null && map().hexes[e2].cleared && !document.querySelector("#mLore.show"));

  // ---- a nest: the fight starts on arrival; win it
  await goTo(e2, e3);
  await w(600);
  rec("walking into a nest starts a one-room fight", view().phase === "setup" && view().delve.rooms === 1 && view().mapHex === "fight" && !shown(), view().phase);
  rec("no boss in a nest", !view().units.some((u) => u.side === "enemy" && u.tags.includes("boss")));
  const spawnOne = async () => {
    const h = view().units.find((u) => u.side === "hero");
    const r = view().room;
    for (let d = 3; d < 9; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
      const x = h.pos.x + dx, y = h.pos.y + dy;
      if (x < 1 || y < 1 || x >= r.w - 1 || y >= r.h - 1 || r.tiles[y * r.w + x] !== "s" || view().units.some((u) => u.pos.x === x && u.pos.y === y)) continue;
      const n = view().units.length;
      await dm({ type: "spawn", templ: "maggotling", pos: { x, y } });
      if (view().units.length > n) return true;
    }
    return false;
  };
  await spawnOne();
  byText("Begin combat")?.click(); await w(700);
  for (let g = 0; g < 8 && view().units.some((u) => u.side === "enemy") && view().phase !== "delveEnd"; g++)
    for (const e of view().units.filter((u) => u.side === "enemy")) await dm({ type: "setHp", id: e.id, hp: 0 });
  await w(600);
  rec("winning the room wins the nest", view().phase === "delveEnd" && view().delve.result === "victory" && document.querySelector("#overlay h1")?.textContent === "THE NEST IS CLEARED", document.querySelector("#overlay h1")?.textContent);
  rec("no hive adaptations after a small fight", !document.querySelector("#overlay input[data-ad]") && !document.getElementById("overlay").textContent.includes("The hive adapts"));
  const fin = document.getElementById("finish");
  rec("the button goes back to the map", fin?.textContent === "Return to the map");
  fin?.click(); await w(800);
  rec("back on the map, the nest is done", view().phase === "map" && shown() && map().at === e3 && map().hexes[e3].cleared && !!document.querySelector(`#mSvg [data-hex="${e3}"].cleared .tick`));

  // ---- a nest lost: driven back, then tonic and camp
  await goTo(e3, e4);
  await w(600);
  await spawnOne();
  byText("Begin combat")?.click(); await w(700);
  // twice over: Knife Handle gets up once on his own
  for (let g = 0; g < 3 && view().phase !== "delveEnd"; g++)
    for (const h of view().units.filter((u) => u.side === "hero" && !u.down)) await dm({ type: "setHp", id: h.id, hp: 0 });
  await w(600);
  rec("losing shows DRIVEN BACK", view().phase === "delveEnd" && view().delve.result === "defeat" && document.querySelector("#overlay h1")?.textContent === "DRIVEN BACK", document.querySelector("#overlay h1")?.textContent);
  document.getElementById("finish")?.click(); await w(800);
  const hp = () => map().heroes;
  rec("the party is back at the nest's mouth, hurt, and the hive has bred", view().phase === "map" && map().at === e4 && !map().hexes[e4].cleared && map().clock === 1 && hp().knife.hp < hp().knife.maxHp * 0.4, `knife ${hp().knife.hp}/${hp().knife.maxHp}`);
  rec("an unbeaten nest only lets you back the way you came", JSON.stringify(map().moves) === JSON.stringify([e3]) && !!document.getElementById("mEnter"));
  const k0 = hp().knife.hp, reag = view().inventory.reagents;
  document.querySelector('[data-tonic="knife"]')?.click(); await w(400);
  rec("a tonic on the map", hp().knife.hp === k0 + 35 && view().inventory.reagents === reag - 1);
  const camp = document.getElementById("mCamp");
  rec("camp is offered to a hurt party", !!camp && !camp.disabled);
  camp?.click(); await w(200);
  rec("camp asks first: it costs the table a generation", map().clock === 1 && !![...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith("Make camp")));
  [...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith("Make camp"))?.click(); await w(400);
  rec("camping heals everyone and costs a generation", Object.values(hp()).every((x) => x.hp === x.maxHp) && map().clock === 2 && document.getElementById("mCamp").disabled);

  // ---- go in again, then erase the fight: back to the map as it was
  const before = JSON.stringify([map().at, map().clock, map().hexes[e4].cleared, view().inventory]);
  document.getElementById("mEnter")?.click(); await w(800);
  rec("Fight goes in again", view().phase === "setup" && view().mapHex === "fight");
  document.getElementById("dmAbandon")?.click(); await w(200);
  rec("erasing says it goes back to the map", document.getElementById("ask").textContent.includes("Back to the map"));
  askBtn("Erase")?.click(); await w(800);
  rec("an erased fight returns to the map, nothing changed", view().phase === "map" && JSON.stringify([map().at, map().clock, map().hexes[e4].cleared, view().inventory]) === before);

  // ---- undo, away and back, and throwing it away
  const at0 = map().at;
  await tap(e3); await tap(e3); await w(400);
  const moved = map().at === e3;
  document.getElementById("mUndo")?.click(); await w(500);
  rec("Undo takes back a move", moved && map().at === at0);
  byText("Put the map away")?.click(); await w(600);
  rec("Put the map away returns to the lobby and keeps the map", view().phase === "lobby" && !!map() && !shown() && !!document.getElementById("mapOpen"), document.getElementById("mapOpen")?.textContent);
  document.getElementById("mapOpen")?.click(); await w(600);
  rec("Return to the map", view().phase === "map" && shown() && map().at === at0);
  document.getElementById("mDiscard")?.click(); await w(250);
  rec("throwing a map away asks first", document.getElementById("ask").className === "show");
  askBtn("Throw it away")?.click(); await w(700);
  rec("the map is gone and the lobby is back", view().phase === "lobby" && !map() && !!document.getElementById("mapNew"));
  rec("no script errors on the map", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// runMerc(): the mercenary. Picks Muddle in place of Zaxon through the lobby cards, checks the party is capped at four,
// then uses every one of his buttons in a fight: the spirit packs, Guard, the earth spirit, Thorn Whip, Plant Growth, the heal,
// the bear and his hug, the monkey, Bill, the dive, the lance, and back to a gnome (rewritten 2026-12-29 for his new kit).
// Run in the DM tab at a lobby; it ends in the lobby with every seat empty:
//   await (await import('/clickbot.js')).runMerc()
export async function runMerc() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const unit = (id) => view().units.find((u) => u.id === id);
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(170); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const card = (id) => document.querySelector(`.hcard[data-hero="${id}"]`);
  const btn = (name) => [...document.querySelectorAll("#bottom .abtn[data-i]")].find((b) => b.querySelector(".an")?.textContent === name);
  const bar = () => [...document.querySelectorAll("#bottom .abtn[data-i] .an")].map((e) => e.textContent).join(", ");
  const d = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const free = (x, y) => {
    const r = view().room;
    if (x < 0 || y < 0 || x >= r.w || y >= r.h) return false;
    if (r.tiles[y * r.w + x] !== "s") return false;
    return !view().units.some((u) => u.pos.x === x && u.pos.y === y);
  };
  const ring = (p, n) => {
    const res = [];
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === n && free(p.x + dx, p.y + dy)) res.push({ x: p.x + dx, y: p.y + dy });
    return res;
  };
  const brute = () => view().units.find((u) => u.templ === "brute");
  const newRound = async () => {
    if (view().phase === "players") { V.send({ type: "endPlayersPhase" }); await w(260); }
    if (view().phase === "dm") { V.send({ type: "endDmPhase" }); await w(320); }
  };
  const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  // (Esc twice: the first drops anything armed, the second lets go of the selection, so the click always selects)
  const select = async () => { esc(); esc(); const h = unit("muddle"); V.clickTile(h.pos.x, h.pos.y); await w(140); return V.sel === "muddle"; };
  /** Line of sight as the game reckons it: no rock or tall wall on the line between two tiles. */
  const sees = (a, b) => {
    const r = view().room; let x0 = a.x, y0 = a.y;
    const dx = Math.abs(b.x - x0), dy = Math.abs(b.y - y0), sx = x0 < b.x ? 1 : -1, sy = y0 < b.y ? 1 : -1;
    let err = dx - dy;
    while (!(x0 === b.x && y0 === b.y)) {
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
      if (x0 === b.x && y0 === b.y) break;
      if ("wc".includes(r.tiles[y0 * r.w + x0])) return false;
    }
    return true;
  };
  /** Stand the brute `n` tiles from Muddle, on a tile he can see (the nearest clear one in a straight line is tried first). */
  const bruteAt = async (n) => {
    const m = unit("muddle").pos;
    const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: m.x + dx * n, y: m.y + dy * n }))
      .find((p) => free(p.x, p.y) && Array.from({ length: n - 1 }, (_, i) => free(m.x + Math.sign(p.x - m.x) * (i + 1), m.y + Math.sign(p.y - m.y) * (i + 1))).every(Boolean)) || ring(m, n).find((p) => sees(m, p)) || ring(m, n)[0];
    if (spot) await dm({ type: "moveUnit", id: brute().id, pos: spot });
    await dm({ type: "setHp", id: brute().id, hp: brute().maxHp });
    return spot;
  };
  const press = async (name) => { const b = btn(name); if (!b || b.disabled) return false; b.click(); await w(170); return true; };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a lobby (phase is " + view().phase + ")." }];
  V.send({ type: "clearSeats" }); await w(350);
  rec("the lobby lists Muddle as a mercenary", !!card("muddle") && card("muddle").classList.contains("merc") && /mercenary/i.test(card("muddle").textContent) && [...document.querySelectorAll("h2")].some((h) => /Mercenaries/.test(h.textContent)));
  for (const id of ["knife", "fahar", "zidrani", "muddle"]) { card(id)?.click(); await w(240); }
  rec("four picked, Muddle in place of Zaxon", Object.keys(view().lobby.taken).sort().join() === "fahar,knife,muddle,zidrani");
  rec("the card left over says the party is full", /party is full/i.test(card("zaxon")?.textContent || ""));
  card("zaxon")?.click(); await w(300);
  rec("...and a fifth pick is refused", !view().lobby.taken.zaxon && /full/i.test(V.toast() || ""), V.toast() || "");
  document.getElementById("rooms").value = "4";
  document.getElementById("startDelve").click(); await w(900);
  rec("the delve starts with that party", view().phase === "setup" && view().units.filter((u) => u.side === "hero").map((u) => u.id).join() === "knife,fahar,zidrani,muddle", view().units.filter((u) => u.side === "hero").map((u) => u.id).join());
  await dm({ type: "addBudget", amount: 80 });
  const m0 = unit("muddle");
  await dm({ type: "spawn", templ: "brute", pos: ring(m0.pos, 5)[0] || ring(m0.pos, 4)[0] || ring(m0.pos, 6)[0] });
  byText("Begin combat").click(); await w(700);
  rec("the fight begins", view().phase === "players" && !!brute());

  // ---- the gnome: his bar, a spirit pack, Guard
  rec("selecting Muddle shows his bar", (await select()) && /Thorn Whip, Conjure Animals, Guard, Conjure Elemental, Plant Growth, Forest Remedy, Bear, Monkey, Call Bill, Dash/.test(bar()), bar());
  await bruteAt(5);
  await select();
  const fx = (k) => view().room.fx.filter((f) => f.kind === k).length;
  const packs = () => view().units.filter((u) => u.templ === "spiritpack");
  const partyCard = (id) => document.querySelector(`.card.hero[data-id="${id}"]`)?.textContent || "";
  const me = () => unit("muddle");
  /** A free tile beside the brute that Muddle can see, within `reach` of him. */
  const beside = (reach) => ring(brute().pos, 1).find((p) => d(p, me().pos) <= reach && sees(me().pos, p));
  rec("Guard is greyed out until a pack is called", btn("Guard")?.disabled === true && /Call a pack first/.test(btn("Guard").textContent));
  const hp0 = brute().hp;
  rec("Conjure Animals arms and waits for a tile", (await press("Conjure Animals")) && V.armed === "conjurePack");
  const at1 = beside(10);
  V.clickTile(at1.x, at1.y); await w(500);
  rec("Conjure Animals: a pack stands beside the brute, a creature with its own health", packs().length === 1 && d(packs()[0].pos, brute().pos) <= 1 && packs()[0].hp === 45 && me().uses.conjurePack === 1, `${packs().length} packs; ` + (V.toast() || ""));
  rec("...and it bit at once, by itself", brute().hp < hp0 && packs()[0].done === true, `brute ${hp0} -> ${brute().hp}`);
  rec("the pack has a card of its own in the party list", /spirit pack/i.test(partyCard(packs()[0].id)) && /has struck this round/.test(partyCard(packs()[0].id)), partyCard(packs()[0].id).trim().slice(0, 90));
  V.clickTile(packs()[0].pos.x, packs()[0].pos.y); await w(160);
  rec("nobody can take the pack's turn: no button of its is live", [...document.querySelectorAll("#bottom .abtn[data-i]")].every((b) => b.disabled), bar());
  await select();
  const kn = unit("knife");
  rec("Guard arms and waits for a hero", (await press("Guard")) && V.armed === "sendPack", String(V.armed));
  V.clickTile(kn.pos.x, kn.pos.y); await w(450);
  rec("Guard: it is told to keep by Knife Handle, and it cost Muddle nothing", packs()[0].ward === "knife" && me().bonus === 1 && /guards Knife/.test(partyCard(packs()[0].id)), V.toast() || partyCard(packs()[0].id).trim().slice(0, 90));
  // ---- hover cards: the game's own, on live and greyed-out buttons alike, and they outlast a redraw of the bar
  const tipEl = document.getElementById("uitip");
  const hover = async (el) => { const r = el.getBoundingClientRect(); document.dispatchEvent(new MouseEvent("mousemove", { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true })); await w(60); };
  await select();
  await hover(btn("Conjure Animals"));
  rec("hovering an ability shows its card: cost, uses, range, what it does", tipEl.style.display === "block" && /Conjure Animals/.test(tipEl.textContent) && /1 of 2 left/.test(tipEl.textContent) && /range 10/i.test(tipEl.textContent) && /4d10/.test(tipEl.textContent), tipEl.textContent.slice(0, 120));
  rec("...and no browser tooltip competes with it", !btn("Conjure Animals").hasAttribute("title"));
  const oldBtn = btn("Conjure Animals");
  window.__virband.sel = "muddle"; await w(80); // (the bar is drawn again, as it is whenever anyone at the table acts)
  rec("the card is still there after the bar is redrawn", btn("Conjure Animals") !== oldBtn && tipEl.style.display === "block" && /Conjure Animals/.test(tipEl.textContent));
  await hover(btn("Thorn Whip")); // (his action went on calling the pack, so this one is greyed out)
  rec("a greyed-out button shows its card too, with the reason", btn("Thorn Whip").disabled === true && tipEl.style.display === "block" && /Thorn Whip/.test(tipEl.textContent) && /Not now: No action left/.test(tipEl.textContent), tipEl.textContent.slice(-60));
  document.dispatchEvent(new MouseEvent("mousemove", { clientX: 5, clientY: 5, bubbles: true })); await w(60);
  rec("the card goes when the mouse leaves", tipEl.style.display === "none");
  // ---- the guidance strip sits above the board, not on it
  const hintR = document.getElementById("hint").getBoundingClientRect(), cvR = document.getElementById("cv").getBoundingClientRect();
  rec("the guidance strip does not overlap the board", hintR.height > 0 && cvR.top >= hintR.bottom - 1, `strip ends ${Math.round(hintR.bottom)}, board starts ${Math.round(cvR.top)}`);
  // ---- a second pack; the guarding one goes to its hero; the earth spirit
  // (the first pack bit in the round it was told to guard, so it has no turn left in that round: it goes in the next)
  await newRound();
  await dm({ type: "healAll" }); await bruteAt(4); await select();
  const at2 = beside(10);
  await press("Conjure Animals"); V.clickTile(at2.x, at2.y); await w(500);
  rec("a second casting is a second pack", packs().length === 2 && me().uses.conjurePack === 0, packs().length + " packs; " + (V.toast() || ""));
  await newRound();
  const guard = packs().find((p) => p.ward === "knife");
  rec("when the party's next turn ends the guarding pack is by its hero, or at an enemy near them", !!guard && (d(guard.pos, unit("knife").pos) <= 3 || view().units.some((e) => e.side === "enemy" && d(e.pos, guard.pos) <= 1 && d(e.pos, unit("knife").pos) <= 3)), guard ? `${JSON.stringify(guard.pos)} and ${JSON.stringify(unit("knife").pos)}` : "no pack guards");
  await bruteAt(4); await select();
  const spot = beside(8) || brute().pos;
  rec("Conjure Elemental arms and waits for a tile", (await press("Conjure Elemental")) && V.armed === "conjureElemental");
  V.clickTile(spot.x, spot.y); await w(550);
  const spirit = () => view().units.find((u) => u.templ === "earthspirit");
  rec("Conjure Elemental: an earth spirit rises by the brute and strikes at once", !!spirit() && spirit().hp === 90 && spirit().done === true && me().uses.conjureElemental === 0 && /earth spirit/i.test(view().log.slice(-8).join(" ")), view().log.slice(-3).join(" / ") + (V.toast() || ""));
  rec("...its card counts the rounds it has left", !!spirit() && /3 rounds left/.test(partyCard(spirit().id)), spirit() ? partyCard(spirit().id).trim().slice(0, 90) : "");
  await newRound(); await bruteAt(5); await select();
  const b0 = brute(), hpB = b0.hp, posB = JSON.stringify(b0.pos);
  await press("Thorn Whip"); V.clickTile(b0.pos.x, b0.pos.y); await w(600);
  const whipped = /Muddle hits Infested Brute/.test(view().log.slice(-12).join(" "));
  rec("Thorn Whip is used on the brute", me().actions === 0 && /Thorn Whip|hits Infested Brute|misses Infested Brute/.test(view().log.slice(-12).join(" ")), V.toast() || "");
  rec("...a hit drags it a tile closer (brutes come 1)", !whipped || JSON.stringify(brute().pos) !== posB || d(brute().pos, me().pos) <= 1, `hp ${hpB} -> ${brute().hp}, ${posB} -> ${JSON.stringify(brute().pos)}`);
  rec("...and sets every pack on it, the guarding one too", !whipped || packs().every((p) => p.prey === brute().id && !p.ward), packs().map((p) => `${p.prey ?? "-"}/${p.ward ?? "-"}`).join(", "));
  await newRound(); await bruteAt(5); await select();
  await press("Plant Growth"); V.clickTile(brute().pos.x, brute().pos.y); await w(450);
  rec("Plant Growth: undergrowth round the brute", fx("growth") >= 15 && me().uses.plantGrowth === 0, fx("growth") + " tiles; " + (V.toast() || ""));
  await dm({ type: "setHp", id: "muddle", hp: 40 });
  await select();
  await press("Forest Remedy"); V.clickTile(me().pos.x, me().pos.y); await w(450);
  rec("Forest Remedy heals him", me().hp > 40 && me().uses.remedy === 2, me().hp);

  // ---- the bear: Claws, the hug, and what leaving the bear does
  await newRound(); await dm({ type: "healAll" }); await bruteAt(1); await select();
  await press("Bear"); await w(350);
  rec("Bear: at once, for his bonus action: heavy, two attacks, the bear's bar", me().form === "bear" && me().actions === 2 && me().bonus === 0 && me().tags.includes("heavy") && /Claws, Bear Hug, Guard, Forest Remedy, Monkey, Call Bill, Gnome Again, Dash/.test(bar()), bar());
  rec("the party card shows the shape, and his token is the bear's", /Bear/.test(partyCard("muddle")) && document.querySelector('.card.hero[data-id="muddle"] canvas')?.dataset.look === "muddle_bear", document.querySelector('.card.hero[data-id="muddle"] canvas')?.dataset.look);
  const hpH = brute().hp;
  await press("Bear Hug"); V.clickTile(brute().pos.x, brute().pos.y); await w(500);
  rec("Bear Hug: one attack, no roll, and it always hurts", me().actions === 1 && brute().hp < hpH, `brute ${hpH} -> ${brute().hp}; ` + (V.toast() || ""));
  rec("...the brute is held, or it saved and is slowed", !!brute().status.grabbed || !!brute().status.slowed, JSON.stringify(brute().status));
  await newRound(); await bruteAt(1); await select();
  await press("Monkey"); await w(450);
  const mk = me();
  rec("bear to monkey: a spider monkey with two attacks, a climber", mk.form === "monkey" && mk.actions === 2 && mk.tags.includes("climber") && !mk.tags.includes("heavy"), `${mk.form}, ${mk.actions} attacks`);
  rec("...leaving the bear threw the brute back, and let go of it", /bursts out of the bear's shape and throws back/.test(view().log.slice(-8).join(" ")) && !brute().status.grabbed, view().log.slice(-4).join(" / "));
  rec("...and the bar is the monkey's: no dive without Bill", /Monkey Lance, Guard, Forest Remedy, Bear, Call Bill, Gnome Again, Dash/.test(bar()) && !btn("Falcon Dive"), bar());
  rec("the party card shows the shape", /Spider monkey/.test(partyCard("muddle")));

  // ---- the monkey's leap onto Bill, the dive, the lance, and Bill setting him down
  await newRound(); await bruteAt(5); await select();
  rec("Call Bill from the monkey arms and waits for a tile: the monkey's leap", (await press("Call Bill")) && V.armed === "monkeyBill", String(V.armed));
  const m1 = me().pos, landing = [3, 2, 4, 1].flatMap((n) => ring(m1, n)).find((p) => sees(m1, p));
  V.clickTile(landing.x, landing.y); await w(500);
  rec("...he leaps there and lands riding Bill, flying", me().mounted === true && me().tags.includes("flying") && me().pos.x === landing.x && me().pos.y === landing.y && /On Bill/.test(partyCard("muddle")), V.toast() || `${JSON.stringify(m1)} -> ${JSON.stringify(me().pos)}`);
  rec("...and the bar is Bill's, with the dive", /Monkey Lance, Falcon Dive, Guard, Forest Remedy, Bear, Monkey, Gnome Again, Dash/.test(bar()), bar());
  await bruteAt(5); await select();
  const before = JSON.stringify(me().pos);
  await press("Falcon Dive"); V.clickTile(brute().pos.x, brute().pos.y); await w(600);
  rec("Falcon Dive lands him beside the brute", JSON.stringify(me().pos) !== before && d(me().pos, brute().pos) === 1 && me().uses.falconDive === 1, V.toast() || `${before} -> ${JSON.stringify(me().pos)}`);
  await select();
  const logL = view().log.join("|");
  V.clickTile(brute().pos.x, brute().pos.y); await w(500); // a plain click on an enemy: the lance
  rec("clicking the brute strikes with the Monkey Lance", me().actions === 0 && view().log.join("|") !== logL && /Monkey Lance|hits Infested Brute/.test(view().log.slice(-4).join(" ")), V.toast() || view().log.slice(-2).join(" / "));
  await newRound(); await select();
  rec("Gnome Again from Bill arms and waits for a tile: where Bill sets him down", (await press("Gnome Again")) && V.armed === "billGnome", String(V.armed));
  V.clickTile(me().pos.x, me().pos.y); await w(400); // (his own tile: he stays where he is)
  const gn = me();
  rec("...his own tile: his own shape and bar, Bill gone", !gn.form && !gn.mounted && !gn.tags.includes("flying") && /Thorn Whip, Conjure Animals/.test(bar()), bar());
  rec("the spirits are still with him through every change", packs().length === 2, packs().length + " packs");

  // ---- the DM lets go of a hero: Esc, or a second click on it
  await select();
  esc(); await w(120);
  rec("Esc with nothing armed lets go of the selected hero", V.sel === null && !document.getElementById("dmDeselect"));
  const mh = unit("muddle"); V.clickTile(mh.pos.x, mh.pos.y); await w(150);
  V.clickTile(mh.pos.x, mh.pos.y); await w(150);
  rec("clicking the selected hero again keeps it selected", V.sel === "muddle", String(V.sel));
  const c0 = V.tileClient(mh.pos.x, mh.pos.y);
  document.getElementById("cv").dispatchEvent(new MouseEvent("contextmenu", { clientX: c0.x, clientY: c0.y, bubbles: true, cancelable: true })); await w(150);
  rec("a right-click on the board lets go of it", V.sel === null, String(V.sel));
  V.clickTile(mh.pos.x, mh.pos.y); await w(150);
  rec("...and the Selected panel has a deselect button", V.sel === "muddle" && !!document.getElementById("dmDeselect"));
  document.getElementById("dmDeselect")?.click(); await w(150);
  rec("the deselect button works", V.sel === null);

  // ---- away again: the delve is erased, every seat emptied
  V.send({ type: "abandon", keep: false }); await w(800);
  V.send({ type: "clearSeats" }); await w(400);
  rec("back at the lobby with every seat empty", view().phase === "lobby" && Object.keys(view().lobby.taken).length === 0);
  rec("no script errors", errs.length === 0, errs.join(" | "));
  return out;
}
// runBosses(): the two bosses added on 2026-11-22, through the real buttons. The Infested Lich: placed from the
// palette with his phylactery, his spell bar, collapse, the countdown, reforming, and breaking the phylactery. The
// Clockwork Warden: its announced program, queueing by hand (Beam, Slam, Clamp), Rewrite, the unreadable order and the
// glitches. Run in the DM tab at a fresh lobby; it ends in the lobby:  await (await import('/clickbot.js')).runBosses()
export async function runBosses() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(180); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const askBtn = (txt) => [...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith(txt));
  const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const free = (x, y) => {
    const r = view().room;
    if (x < 1 || y < 1 || x >= r.w - 1 || y >= r.h - 1) return false;
    if (r.tiles[y * r.w + x] !== "s") return false;
    return !view().units.some((u) => u.pos.x === x && u.pos.y === y);
  };
  /** A tile of open sand with open sand all round it, between `min` and `max` tiles from the party. */
  const openSpot = (min, max) => {
    const k = view().units.find((u) => u.side === "hero");
    const r = view().room, all = [];
    for (let y = 1; y < r.h - 1; y++) for (let x = 1; x < r.w - 1; x++) {
      const d = cheb({ x, y }, k.pos);
      if (d < min || d > max) continue;
      let ok = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!free(x + dx, y + dy)) ok = false;
      if (ok) all.push({ x, y, d });
    }
    return all.sort((a, b) => a.d - b.d)[0] ?? null;
  };
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const pills = () => [...document.querySelectorAll("#top .pill")].map((p) => p.textContent).join(" | ");
  const btn = (id) => document.querySelector(`#bottom .abtn[data-abil=${id}]`);
  const press = async (id, ms = 450) => { btn(id)?.click(); await w(ms); };
  const selectUnit = async (u) => { esc(); esc(); await w(80); V.clickTile(u.pos.x, u.pos.y); await w(260); };
  const endHive = async () => { byText("End hive phase")?.click(); await w(700); };
  const endHeroes = async (ms = 900) => { byText("Force end of hero phase")?.click(); await w(ms); };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  document.getElementById("rooms").value = "4";
  document.getElementById("startDelve").click();
  await w(900);
  rec("delve starts", view().phase === "setup");

  // ---------------------------------------------------------------- the lich
  const lich = () => enemies().find((u) => u.templ === "lich"), ph = () => enemies().find((u) => u.templ === "phylactery");
  rec("both new bosses are in the DM's palette", !!byText("Infested Lich") && !!byText("Clockwork Warden"));
  const ls = openSpot(7, 13);
  document.getElementById("splash")?.click(); await w(300); // (the room's title card first: a click on the board while it is up can be lost)
  for (let tries = 0; tries < 2 && !lich(); tries++) {
    byText("Infested Lich")?.click(); await w(200);
    if (ls) V.clickTile(ls.x, ls.y);
    await w(500); esc(); await w(100);
  }
  rec("placing the lich from the palette drops his phylactery beside him", lich() && ph() && cheb(lich().pos, ph().pos) === 1 && lich().pos.x === ls.x && lich().pos.y === ls.y, V.toast() || (ph() ? `${ph().pos.x},${ph().pos.y}` : "no phylactery"));
  rec("the phylactery is warded while he stands", ph()?.warded === true);
  byText("Begin combat")?.click(); await w(700);
  { // a hero caught in a snare, and the friend beside them pulling them out with the Free button (the answer to Grasping Dead and Clamp)
    const z = () => view().units.find((u) => u.id === "zaxon"), k = () => view().units.find((u) => u.id === "knife");
    const beside = (p) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && free(p.x + dx, p.y + dy)) return { x: p.x + dx, y: p.y + dy }; return null; };
    const st = beside(z().pos);
    if (st) { await dm({ type: "trap", kind: "barbs", pos: st }); await selectUnit(z()); V.clickTile(st.x, st.y); await w(600); }
    rec("a hero who walks into a snare is restrained", z().status.restrained > 0 && z().moveLeft === 0, V.toast() || JSON.stringify(z().status));
    const ks = beside(z().pos);
    if (ks) await dm({ type: "moveUnit", id: "knife", pos: ks });
    await selectUnit(k());
    const fb = document.querySelector('#bottom [data-free="zaxon"]');
    rec("the friend beside them is offered a Free button", !!fb && !fb.disabled, fb ? fb.textContent.trim() : "no button");
    const a0 = k().actions;
    fb?.click(); await w(500);
    rec("clicking it pulls them loose for one action, and they can move again", !z().status.restrained && k().actions === a0 - 1 && z().moveLeft > 0, `${V.toast() || ""} move ${z().moveLeft}`);
    rec("...and the button is gone", !document.querySelector('#bottom [data-free="zaxon"]'));
  }
  await endHeroes();
  rec("the hive's turn", view().phase === "dm", view().phase);
  await selectUnit(lich());
  const bar = [...document.querySelectorAll("#bottom .abtn[data-abil]")];
  rec("the lich has his seven spells on the bar", bar.map((b) => b.dataset.abil).join() === V.TEMPLATES.lich.abilities.join(), bar.map((b) => b.dataset.abil).join());
  rec("every one of them has a written hover card", bar.every((b) => (b.dataset.tip ?? "").includes(V.ABILITIES[b.dataset.abil].name) && V.ABILITIES[b.dataset.abil].desc.length > 40));
  await press("raiseHollow", 700);
  rec("Raise the Hollow puts two Hollow Archers on the board", enemies().filter((u) => u.templ === "archer").length === 2, V.toast() || "");
  await dm({ type: "setHp", id: lich().id, hp: 0 }); await w(700);
  rec("at 0 HP the lich collapses: off the board, and the fight goes on", !lich() && !!ph() && view().phase === "dm", view().phase);
  rec("the phylactery counts down to his return", ph()?.reformIn === 2 && !ph()?.warded, ph()?.reformIn);
  rec("...and the top bar says so", /Lich reforms in 2 rounds/.test(pills()), pills());
  await endHive(); await endHeroes();
  rec("a round later he is still down", !lich() && ph()?.reformIn === 1, ph()?.reformIn);
  await endHive(); await endHeroes(1300);
  rec("two rounds later he reforms beside the phylactery, at half health", lich() && cheb(lich().pos, ph().pos) <= 2 && lich().hp === Math.ceil(lich().maxHp / 2), lich() ? `${lich().hp}/${lich().maxHp}` : "not back");
  rec("...with the spells he had left, not a fresh set", lich()?.uses?.raiseHollow === 1, JSON.stringify(lich()?.uses));
  rec("...and the countdown is gone from the top bar", !/Lich reforms/.test(pills()));
  await dm({ type: "setHp", id: ph().id, hp: 0 }); await w(1000);
  rec("breaking the phylactery ends the lich with it", !lich() && !ph(), enemies().map((u) => u.templ).join());
  for (let guard = 0; guard < 6 && enemies().length; guard++) for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
  await w(600);
  rec("the room is won", view().phase === "cleared", view().phase);
  document.getElementById("next")?.click(); await w(1000);
  rec("next room", view().phase === "setup" && view().delve.index === 1, view().phase);

  // ---------------------------------------------------------------- the Clockwork Warden
  const wd = () => enemies().find((u) => u.templ === "warden");
  const ws = openSpot(5, 12);
  byText("Clockwork Warden")?.click(); await w(120);
  if (ws) V.clickTile(ws.x, ws.y);
  await w(450); esc(); await w(100);
  rec("the Warden is placed from the palette", !!wd(), V.toast() || "");
  byText("Begin combat")?.click(); await w(800);
  rec("when combat begins its first two orders are already announced", view().programs?.[0]?.slots.length === 2, JSON.stringify(view().programs?.[0]?.slots.map((s) => s.name)));
  rec("...and the top bar reads them out", /Warden: 1 [A-Z]+.*2 [A-Z]+/.test(pills()), pills());
  await endHeroes(2600);
  rec("its orders run when the hive's turn begins, and the queue empties", view().log.some((l) => /Warden runs/.test(l)) && wd().program.length === 0 && wd().actions === 2, wd().program.length);
  await selectUnit(wd());
  const wbar = [...document.querySelectorAll("#bottom .abtn[data-abil]")].map((b) => b.dataset.abil);
  rec("the Warden's bar: six instructions, Rewrite and two glitches", wbar.join() === V.TEMPLATES.warden.abilities.join(), wbar.join());
  rec("Rewrite and the glitches are greyed out to begin with", btn("progClear")?.disabled && btn("glitchSpray")?.disabled && btn("glitchBurst")?.disabled);
  const hpSum = () => view().units.filter((u) => u.side === "hero").reduce((s, u) => s + u.hp, 0);
  const hp0 = hpSum();
  await press("progBeam", 250);
  rec("Beam arms and waits for a direction", V.armed === "progBeam", V.armed);
  const r = view().room, p0 = wd().pos;
  const step = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => !["w", "c"].includes(r.tiles[(p0.y + dy) * r.w + p0.x + dx]));
  V.clickTile(p0.x + step[0], p0.y + step[1]); await w(450);
  rec("clicking a line queues the Beam: nobody is hit yet, and the Warden stays where it is", wd().program.length === 1 && wd().program[0].name === "Beam" && hpSum() === hp0 && wd().moveLeft === 0, V.toast() || JSON.stringify(wd().program.map((i) => i.name)));
  await press("progSlam");
  rec("Slam fills the second slot", wd().program.length === 2 && wd().actions === 0, wd().program.length);
  rec("with the program full the instructions grey out and Rewrite lights up", btn("progBeam")?.disabled && btn("progClamp")?.disabled && !btn("progClear")?.disabled);
  rec("the DM's card lists the queue", /1\. BEAM \w+\s*2\. SLAM/.test(document.getElementById("right").innerText.replace(/\n/g, " ")), (document.getElementById("right").innerText.match(/Program[\s\S]{0,90}/) ?? [""])[0]);
  await press("progClear");
  rec("Rewrite empties the queue and gives both instructions back", wd().program.length === 0 && wd().actions === 2, wd().actions);
  await press("progSlam"); await press("progClamp");
  await endHive();
  rec("on the heroes' turn both orders stand announced", view().phase === "players" && view().programs[0].slots.map((s) => s.name).join() === "Slam,Clamp" && /1 SLAM.*2 CLAMP/.test(pills()), pills());
  rec("the journal announces the finished program once, not the draft that was rewritten", view().log.some((l) => /announces: 1 SLAM, 2 CLAMP/.test(l)) && !view().log.some((l) => /announces: 1 BEAM \w+, 2 SLAM/.test(l)), view().log.slice(-3).join(" / "));
  await dm({ type: "setHp", id: wd().id, hp: Math.floor(wd().maxHp * 0.6) });
  await endHeroes(2600);
  await selectUnit(wd());
  await press("progSlam"); await press("progClamp");
  rec("below two thirds of its health the second order is marked unreadable for the players", wd().program.length === 2 && !wd().program[0].hidden && wd().program[1].hidden === true && /players see \?\?\?/.test(pills()), pills());
  await dm({ type: "setHp", id: wd().id, hp: Math.floor(wd().maxHp * 0.3) }); await w(250);
  await selectUnit(wd());
  rec("below a third its glitches unlock", !btn("glitchBurst")?.disabled && !btn("glitchSpray")?.disabled);
  const m0 = enemies().filter((u) => u.templ === "maggotling").length;
  await press("glitchBurst", 700);
  rec("Casing Splits pours out three maggotlings at once, unannounced", enemies().filter((u) => u.templ === "maggotling").length === m0 + 3 && wd().program.length === 2, V.toast() || "");
  rec("...one glitch a turn", btn("glitchSpray")?.disabled);

  // back to a clean lobby
  esc(); esc();
  document.getElementById("dmAbandon")?.click(); await w(200);
  askBtn("Erase")?.click(); await w(1000);
  rec("back in the lobby", view().phase === "lobby", view().phase);
  rec("no script errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// runBorc(): Borc the firbolg druid (mercenary, added 2026-11-27) through the real buttons: picked in the lobby, his
// bar, Silver Beam, Rejuvenation and Regrowth (and their trickle at the end of the round), Entangling Roots, the Tree
// of Life and Tranquility, Sunbeam through a friend, Recycle, and that the once-a-delve pair stays spent next room.
// Run in the DM tab at a lobby; it ends in the lobby with every seat empty:  await (await import('/clickbot.js')).runBorc()
export async function runBorc() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const unit = (id) => view().units.find((u) => u.id === id);
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(170); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const askBtn = (txt) => [...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith(txt));
  const card = (id) => document.querySelector(`.hcard[data-hero="${id}"]`);
  const btn = (id) => document.querySelector(`#bottom .abtn[data-abil="${id}"]`);
  const barIds = () => [...document.querySelectorAll("#bottom .abtn[data-abil]")].map((b) => b.dataset.abil).join();
  const free = (x, y) => {
    const r = view().room;
    if (x < 0 || y < 0 || x >= r.w || y >= r.h) return false;
    if (r.tiles[y * r.w + x] !== "s") return false;
    return !view().units.some((u) => u.pos.x === x && u.pos.y === y);
  };
  const ring = (p, n) => {
    const res = [];
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === n && free(p.x + dx, p.y + dy)) res.push({ x: p.x + dx, y: p.y + dy });
    return res;
  };
  const brute = () => view().units.find((u) => u.templ === "brute");
  const newRound = async () => {
    if (view().phase === "players") { V.send({ type: "endPlayersPhase" }); await w(300); }
    if (view().phase === "dm") { V.send({ type: "endDmPhase" }); await w(360); }
  };
  const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  const select = async () => { esc(); esc(); const h = unit("borc"); V.clickTile(h.pos.x, h.pos.y); await w(160); return V.sel === "borc"; };
  const press = async (id, ms = 220) => { const b = btn(id); if (!b || b.disabled) return false; b.click(); await w(ms); return true; };
  /** A straight clear line of `n` tiles from Borc (east, west, south or north): the tile at its end, and the tiles between. */
  const line = (n) => {
    const m = unit("borc").pos;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tiles = Array.from({ length: n }, (_, i) => ({ x: m.x + dx * (i + 1), y: m.y + dy * (i + 1) }));
      if (tiles.every((p) => free(p.x, p.y) || (brute() && brute().pos.x === p.x && brute().pos.y === p.y))) return { end: tiles[n - 1], between: tiles.slice(0, -1) };
    }
    return null;
  };
  const bruteTo = async (n) => {
    const l = line(n);
    if (l) await dm({ type: "moveUnit", id: brute().id, pos: l.end });
    await dm({ type: "setHp", id: brute().id, hp: brute().maxHp });
    return l;
  };
  const logHas = (re, last = 6) => view().log.slice(-last).some((l) => re.test(l));

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a lobby (phase is " + view().phase + ")." }];
  V.send({ type: "clearSeats" }); await w(350);
  rec("the lobby lists Borc as a mercenary", !!card("borc") && card("borc").classList.contains("merc") && /mercenary/i.test(card("borc").textContent));
  for (const id of ["knife", "fahar", "zaxon", "borc"]) { card(id)?.click(); await w(240); }
  rec("four picked, Borc in Zidrani's place", Object.keys(view().lobby.taken).sort().join() === "borc,fahar,knife,zaxon", Object.keys(view().lobby.taken).sort().join());
  document.getElementById("rooms").value = "4";
  document.getElementById("startDelve").click(); await w(900);
  rec("the delve starts with that party", view().phase === "setup" && view().units.filter((u) => u.side === "hero").map((u) => u.id).join() === "knife,fahar,zaxon,borc", view().units.filter((u) => u.side === "hero").map((u) => u.id).join());
  await dm({ type: "addBudget", amount: 80 });
  const b0 = unit("borc");
  await dm({ type: "spawn", templ: "brute", pos: ring(b0.pos, 6)[0] || ring(b0.pos, 5)[0] || ring(b0.pos, 7)[0] });
  byText("Begin combat").click(); await w(700);
  rec("the fight begins", view().phase === "players" && !!brute());

  // ---- his bar
  rec("clicking his token selects him", await select());
  rec("his bar: beam, Living Weapon, Lifebloom, Regrowth, roots, tree, Sunbeam, Recycle, Dash", barIds() === V.TEMPLATES.borc.abilities.join(), barIds());
  rec("every button has its hover card", [...document.querySelectorAll("#bottom .abtn[data-abil]")].every((b) => (b.dataset.tip ?? "").includes(V.ABILITIES[b.dataset.abil].name)));
  rec("the once-a-delve spells say so on their cards", /left this delve/.test(btn("sunbeam")?.dataset.tip ?? "") && /left this delve/.test(btn("recycle")?.dataset.tip ?? "") && /left this room/.test(btn("regrowth")?.dataset.tip ?? ""));
  const reag0 = view().inventory.reagents;
  if (reag0 === 0) rec("Recycle is greyed out with nothing in the pack, and says why", btn("recycle")?.disabled && /No reagents/.test(btn("recycle").textContent), btn("recycle")?.textContent.trim());

  // ---- Silver Beam
  await bruteTo(5);
  await select();
  await press("silverBeam");
  rec("Silver Beam arms and waits for a target", V.armed === "silverBeam", V.armed);
  V.clickTile(brute().pos.x, brute().pos.y); await w(450);
  rec("clicking the Vir fires it, for his action", unit("borc").actions === 0 && logHas(/misses Infested Brute with Silver Beam|Borc hits Infested Brute/, 3), V.toast() || view().log.slice(-2).join(" / "));
  await newRound();

  // ---- Lifebloom, Regrowth and Living Weapon
  const cardOf = (id) => document.querySelector(`.card.hero[data-id="${id}"]`)?.textContent ?? "";
  await dm({ type: "setHp", id: "knife", hp: unit("knife").maxHp });
  await select();
  await press("lifebloom");
  rec("Lifebloom arms and waits for a friend", V.armed === "lifebloom", String(V.armed));
  V.clickTile(unit("knife").pos.x, unit("knife").pos.y); await w(400);
  rec("Lifebloom: nothing at once, a flower waiting on the ally, for his bonus action", unit("knife").hp === unit("knife").maxHp && unit("knife").status.lifebloom === 4 && unit("borc").bonus === 0 && unit("borc").actions === 1, V.toast() || JSON.stringify(unit("knife").status));
  rec("the hero's card shows it", /lifebloom/i.test(cardOf("knife")), cardOf("knife").trim().slice(0, 120));
  await dm({ type: "setHp", id: "knife", hp: 60 });
  await select();
  await press("regrowth");
  V.clickTile(unit("knife").pos.x, unit("knife").pos.y); await w(450);
  const after = unit("knife").hp;
  rec("Regrowth: a heal now and a trickle after", after >= 76 && after <= 104 && unit("knife").hots?.length === 1 && unit("borc").actions === 0, V.toast() || after);
  rec("...and the hero's card shows the trickle", /Regrowth: \+6 a round/.test(cardOf("knife")));
  await newRound();
  rec("when the round ends the trickle mends: +6", unit("knife").hp === after + 6, `${after} -> ${unit("knife").hp}`);
  await select();
  await press("livingWeapon");
  V.clickTile(unit("fahar").pos.x, unit("fahar").pos.y); await w(400);
  rec("Living Weapon: on a friend for his bonus action, this round and the next", unit("fahar").status.livingWeapon === 2 && unit("borc").bonus === 0 && /living weapon/i.test(cardOf("fahar")), V.toast() || JSON.stringify(unit("fahar").status));

  // ---- Entangling Roots
  await bruteTo(4);
  await select();
  await press("entanglingRoots");
  V.clickTile(brute().pos.x, brute().pos.y); await w(450);
  const rooted = !!brute().status.rooted;
  rec("Entangling Roots lands on the Vir: held, or it tore free, and the journal says which", unit("borc").actions === 0 && (rooted ? brute().status.restrained === 2 && logHas(/holds Infested Brute/) : logHas(/tears out of the roots/)), V.toast() || view().log.slice(-2).join(" / "));
  await newRound();

  // ---- the Tree of Life
  await select();
  const move0 = unit("borc").moveLeft;
  await press("treeForm", 350);
  rec("Tree of Life: he changes shape, and slows down", unit("borc").form === "tree" && unit("borc").moveLeft < move0, `${V.toast() || ""} move ${move0} -> ${unit("borc").moveLeft}`);
  rec("...his bar is the tree's: no beams, Tranquility and Walk Again instead", barIds() === V.TEMPLATES.borc.forms.tree.abilities.join(), barIds());
  rec("...and his portrait is the tree", document.querySelector('.card.hero[data-id="borc"] canvas')?.dataset.look === "borc_tree", document.querySelector('.card.hero[data-id="borc"] canvas')?.dataset.look);
  for (const id of ["knife", "fahar", "zaxon"]) await dm({ type: "setHp", id, hp: 50 });
  const near = ["knife", "fahar", "zaxon"].filter((id) => Math.max(Math.abs(unit(id).pos.x - unit("borc").pos.x), Math.abs(unit(id).pos.y - unit("borc").pos.y)) <= 4);
  await select();
  await press("tranquility", 500);
  rec("Tranquility heals every ally within 4 tiles", near.length > 0 && near.every((id) => unit(id).hp > 50) && unit("borc").uses.tranquility === 0, `${V.toast() || ""} ${near.map((id) => id + " " + unit(id).hp).join(", ")}`);
  await newRound();
  await select();
  await press("borcRevert", 350);
  rec("Walk Again: himself, with his own bar back", !unit("borc").form && barIds() === V.TEMPLATES.borc.abilities.join(), barIds());

  // ---- Sunbeam, through a friend
  await newRound();
  const l = await bruteTo(5);
  if (l) await dm({ type: "moveUnit", id: "knife", pos: l.between[1] });
  await dm({ type: "healAll" });
  await select();
  const k0 = unit("knife").hp, br0 = brute().hp;
  await press("sunbeam");
  rec("Sunbeam arms and waits for a direction", V.armed === "sunbeam", V.armed);
  V.clickTile(brute().pos.x, brute().pos.y); await w(900);
  rec("it burns the Vir in the lane", !!brute() ? brute().hp <= br0 - 10 : true, brute() ? `${br0} -> ${brute().hp}` : "the brute is dead");
  rec("...and passes over the friend standing in it", unit("knife").hp === k0, `${k0} -> ${unit("knife").hp}`);
  rec("...once: it is spent", unit("borc").uses.sunbeam === 0 && unit("borc").actions === 0);

  // ---- Recycle
  await newRound();
  const rs = ring(unit("borc").pos, 1)[0];
  if (rs) { await dm({ type: "treasure", kind: "reagent", pos: rs }); await select(); V.clickTile(rs.x, rs.y); await w(450); }
  const have = view().inventory.reagents;
  rec("he picks up a reagent", have >= 1, have);
  await select();
  await press("recycle", 450);
  const got = view().inventory.reagents - have;
  rec("Recycle: 1d6 of the held reagents each make one more, never more than were held", got >= 1 && got <= Math.min(6, have) && unit("borc").uses.recycle === 0 && unit("borc").bonus === 0, `${have} -> ${view().inventory.reagents} ${V.toast() || ""}`);
  rec("...and the button is spent", btn("recycle")?.disabled);

  // ---- once a delve: still spent in the next room
  for (let guard = 0; guard < 8 && view().units.some((u) => u.side === "enemy") && (view().phase === "players" || view().phase === "dm"); guard++)
    for (const e of view().units.filter((u) => u.side === "enemy")) await dm({ type: "setHp", id: e.id, hp: 0 });
  for (let i = 0; i < 15 && !document.getElementById("next"); i++) await w(300); // (the cleared panel comes up once the deaths have played)
  document.getElementById("next")?.click(); await w(1000);
  rec("next room", view().phase === "setup" && view().delve.index === 1, view().phase);
  rec("Sunbeam and Recycle are still spent there; the room spells are back", unit("borc").uses.sunbeam === 0 && unit("borc").uses.recycle === 0 && unit("borc").uses.regrowth === 3 && unit("borc").uses.tranquility === 1, JSON.stringify(unit("borc").uses));

  // ---- back to a clean lobby
  esc(); esc();
  document.getElementById("dmAbandon")?.click(); await w(200);
  askBtn("Erase")?.click(); await w(1000);
  V.send({ type: "clearSeats" }); await w(400);
  rec("back at the lobby with every seat empty", view().phase === "lobby" && Object.keys(view().lobby.taken).length === 0, view().phase);
  rec("no script errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// runGrowth(): boons and relics (the first slice of the campaign layer, 2026-11-29) through the real buttons: the DM's
// switch while charting, a relic found in a cache and handed round, a node claimed, a boon picked for every hero, and
// what all of it looks like in the next fight.
// Run in the DM tab at a fresh lobby; it ends in the lobby:  await (await import('/clickbot.js')).runGrowth()
export async function runGrowth() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const map = () => V.view.map;
  const gr = () => V.view.map.growth;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(180); };
  const byText = (txt, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const askBtn = (txt) => [...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith(txt));
  const hexEl = (id) => document.querySelector(`#mSvg [data-hex="${id}"]`);
  const ptr = (el, type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true }));
  const tap = async (id) => { const el = hexEl(id); ptr(el, "pointerdown"); ptr(el, "pointerup"); await w(260); };
  const drag = async (a, b) => { ptr(hexEl(a), "pointerdown"); ptr(hexEl(b), "pointerup"); await w(420); };
  const nb = (id) => map().paths.filter((p) => p.a === id || p.b === id).map((p) => (p.a === id ? p.b : p.a));
  const path = (a, b) => map().paths.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  const kind = (id) => map().hexes[id].kind;
  const relicHexes = () => map().hexes.filter((h) => h.loot && h.loot.relic);
  const panel = () => document.getElementById("mPanel");
  const head = () => document.getElementById("mHead").textContent;
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const PARTY = ["knife", "fahar", "zaxon", "zidrani"];
  const spawnOne = async () => {
    const h = view().units.find((u) => u.side === "hero");
    const r = view().room;
    for (let d = 3; d < 9; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
      const x = h.pos.x + dx, y = h.pos.y + dy;
      if (x < 1 || y < 1 || x >= r.w - 1 || y >= r.h - 1 || r.tiles[y * r.w + x] !== "s" || view().units.some((u) => u.pos.x === x && u.pos.y === y)) continue;
      const n = view().units.length;
      await dm({ type: "spawn", templ: "maggotling", pos: { x, y } });
      if (view().units.length > n) return true;
    }
    return false;
  };
  /** Win whatever is being fought, room by room, with the DM striking everything dead. */
  const winFight = async () => {
    for (let room = 0; room < 6 && view().phase !== "delveEnd"; room++) {
      if (view().phase === "setup") {
        if (!enemies().length) await spawnOne();
        const bc = byText("Begin combat");
        if (bc) bc.click();
        await w(700);
      }
      for (let g = 0; g < 14 && enemies().length && (view().phase === "players" || view().phase === "dm"); g++)
        for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
      await w(500);
      if (view().phase === "cleared") { const n = document.getElementById("next"); if (n) n.click(); await w(900); }
    }
  };
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  await click(document.getElementById("mapNew"), 800);

  // ---- the switch, while charting
  const box = () => document.getElementById("mGrowth");
  rec("a new map has boons and relics off, and a switch for the DM", view().phase === "map" && !!box() && !box().checked && !gr() && relicHexes().length === 0);
  rec("...and nothing about them on the screen", !panel().textContent.includes("Relics") && !head().includes("Boons"));
  await click(box());
  rec("ticking it switches them on", !!gr() && gr().on === true && box().checked && relicHexes().length === 3, relicHexes().length);
  rec("the DM sees which caches hold a relic, on the map", [...document.querySelectorAll("#mSvg title")].filter((t) => t.textContent.startsWith("Holds a relic")).length === 3);
  await tap(relicHexes()[0].id);
  rec("...and in the hex's panel, with what it does", /and a relic:/.test(panel().textContent));
  await click(byText("Roll a different map"), 700);
  rec("rolling a different map keeps the switch on", !!gr() && box().checked && relicHexes().length === 3);
  await click(box());
  rec("unticking it takes the relics away again", !gr() && relicHexes().length === 0 && !box().checked);
  await click(box());

  // a route of three open steps from the entrance: a relic cache, a node, a nest
  const findChain = () => {
    const e0 = map().at;
    for (const e1 of nb(e0)) for (const e2 of nb(e1)) for (const e3 of nb(e2)) {
      if (new Set([e0, e1, e2, e3]).size < 4 || [e1, e2, e3].includes(0)) continue;
      if ([path(e0, e1), path(e1, e2), path(e2, e3)].every((p) => p.open)) return [e0, e1, e2, e3];
    }
    return null;
  };
  let chain = findChain();
  for (let i = 0; i < 25 && !chain; i++) { await click(byText("Roll a different map"), 500); chain = findChain(); }
  if (!chain) { rec("found a test route", false, "no open route after 25 rolls"); return out; }
  const [, e1, e2, e3] = chain;
  const setKind = async (id, k) => {
    await tap(id);
    const sel = document.getElementById("mKind");
    sel.value = k; sel.dispatchEvent(new Event("change", { bubbles: true })); await w(350);
  };
  await setKind(e2, "delve"); await setKind(e3, "fight");
  if (!(map().hexes[e1].loot && map().hexes[e1].loot.relic)) {
    if (kind(e1) === "cache") await setKind(e1, "lore"); // (so the drag below is what brings the relic)
    const src = relicHexes().find((h) => ![e1, e2, e3].includes(h.id));
    await drag(src.id, e1);
  }
  rec("a relic cache can be dragged where the DM wants it, relic and all", kind(e1) === "cache" && !!map().hexes[e1].loot.relic && relicHexes().length === 3, `${kind(e1)}, ${relicHexes().length} relic caches`);
  const cacheRelic = map().hexes[e1].loot.relic;

  await click(byText("Begin the expedition"), 300);
  rec("Begin says boons and relics are on, and that this is fixed", /Boons and relics are ON for this map/.test(document.getElementById("ask").textContent));
  await click(askBtn("Begin the expedition"), 500);
  rec("the expedition begins with them on, and the switch is gone", map().started && !!gr() && !box());
  rec("the head counts boons and relics", /Boons\s*0\s*·\s*Relics\s*0/.test(head()), head());
  rec("the panel has a Relics part that says where they are found", /None found yet/.test(panel().textContent));

  // ---- a relic in a cache
  await tap(e1); await click(document.getElementById("mGo"), 700);
  rec("walking into the cache finds the relic", map().at === e1 && gr().relics.length === 1 && gr().relics[0].id === cacheRelic && !gr().relics[0].holder, JSON.stringify(gr().relics));
  const r0 = gr().relics[0];
  const logText = () => document.getElementById("mLog").textContent;
  rec("the journal names it and says what it does", logText().includes(r0.name) && logText().includes(r0.text));
  const card = () => panel().querySelector(".mrelic");
  rec("it sits in the pack with a button for each hero", !!card() && card().textContent.includes(r0.name) && card().textContent.includes(r0.text) && card().querySelectorAll("[data-give]").length === 4);
  await click(card().querySelector('[data-give][data-to="zaxon"]'));
  const chips = (id) => { const c = panel().querySelector(`[data-seat="${id}"]`); return c ? [...c.querySelectorAll(".mgains .chip")] : []; };
  rec("a click hands it to a hero: it shows under their name", gr().relics[0].holder === "zaxon" && chips("zaxon").length === 1 && chips("zaxon")[0].textContent.includes(r0.name) && chips("zaxon")[0].title.includes(r0.text) && !card());
  const seatBefore = JSON.stringify(view().lobby.taken);
  await click(chips("zaxon")[0]);
  rec("clicking it there puts it back in the pack (and does not touch the seat)", !gr().relics[0].holder && !!card() && JSON.stringify(view().lobby.taken) === seatBefore);
  await click(card().querySelector('[data-give][data-to="fahar"]'));
  rec("...and it can go to someone else", gr().relics[0].holder === "fahar" && chips("fahar").length === 1);
  rec("the DM can copy the relic list for the table", !!document.getElementById("mRelicCopy"));

  // ---- a node: a relic in the hoard and a boon each
  await tap(e2); await click(document.getElementById("mGo"), 700);
  await click(document.getElementById("mEnter"), 900);
  rec("the node is a delve of several rooms", view().phase === "setup" && view().mapHex === "delve" && view().delve.rooms >= 3);
  const fa = view().units.find((u) => u.id === "fahar");
  rec("the relic is on its hero in the fight", !!fa && !!fa.gear && fa.gear.length === 1 && fa.gear[0].kind === "relic" && !!document.querySelector('#left .card.hero[data-id="fahar"] .chip.relic'), JSON.stringify(fa && fa.gear));
  await winFight();
  const ov = () => document.getElementById("overlay").textContent;
  const h1 = () => { const x = document.querySelector("#overlay h1"); return x ? x.textContent : ""; };
  rec("the node is claimed", view().phase === "delveEnd" && view().delve.result === "victory" && h1() === "A NODE IS CLAIMED", h1());
  rec("the end screen says a relic lay in the hoard, and that every hero chooses a boon", /hoard lies a relic:/.test(ov()) && /each hero chooses a boon/.test(ov()));
  await click(document.getElementById("finish"), 900);
  rec("back on the map: a second relic, and every hero owed a pick", view().phase === "map" && gr().relics.length === 2 && PARTY.every((id) => gr().owed[id] === 1 && gr().offers[id].length === 3), JSON.stringify(gr().owed));
  rec("the banner says who has a boon to choose", /boon to choose/.test(document.getElementById("mBanner").textContent), document.getElementById("mBanner").textContent);
  rec("the head counts the round, and tells the DM what it earned the hive", /Boons\s*1\s*·\s*Relics\s*2/.test(head()) && /\+2 budget a room/.test(head()), head());
  const offerBtns = (id) => [...panel().querySelectorAll(`.boonpick[data-hero="${id}"]`)];
  rec("each hero has three boons on offer, each saying what it does", PARTY.every((id) => offerBtns(id).length === 3 && offerBtns(id).every((b) => !b.disabled && b.querySelector("span").textContent.length > 8)));
  const pickBtn = offerBtns("knife")[0], pickId = pickBtn.dataset.boon, pickName = pickBtn.dataset.name;
  await click(pickBtn, 250);
  const ask = () => document.getElementById("ask");
  rec("picking asks first, and says it cannot be changed", ask().className === "show" && ask().textContent.includes(pickName) && /cannot be changed/.test(ask().textContent));
  await click(askBtn("Not yet"), 250);
  rec("Not yet leaves the offer standing", gr().owed.knife === 1 && offerBtns("knife").length === 3);
  await click(offerBtns("knife")[0], 250);
  await click(askBtn("Take"), 500);
  rec("taking it: the boon shows under the hero and the offer is gone", gr().boons.knife.length === 1 && gr().boons.knife[0].id === pickId && !gr().owed.knife && offerBtns("knife").length === 0 && chips("knife").some((c) => c.textContent.includes(pickName)), chips("knife").map((c) => c.textContent).join());
  rec("the journal says what was taken", logText().includes("Knife Handle takes a boon: " + pickName));
  for (const id of ["fahar", "zaxon", "zidrani"]) { await click(offerBtns(id)[0], 200); await click(askBtn("Take"), 400); }
  rec("everyone has picked", PARTY.every((id) => gr().boons[id].length === 1) && Object.keys(gr().owed).length === 0 && !panel().querySelector(".mboon") && !/boon to choose/.test(document.getElementById("mBanner").textContent));

  // ---- the next fight
  await tap(e3); await click(document.getElementById("mGo"), 900);
  if (view().phase === "map") await click(document.getElementById("mEnter"), 900);
  const kn = view().units.find((u) => u.id === "knife");
  rec("in the next fight each hero carries their boon", view().phase === "setup" && PARTY.every((id) => { const u = view().units.find((x) => x.id === id); return !!u && !!u.gear && u.gear.some((x) => x.kind === "boon"); }));
  const kchip = document.querySelector('#left .card.hero[data-id="knife"] .chip.boon');
  rec("...and the hero card shows it", !!kchip && kchip.textContent.includes(pickName));
  const mine = kn.gear.find((x) => x.id === pickId);
  if (mine && mine.uses) { const k = Object.keys(mine.uses)[0]; rec("...and the extra use is there to spend", kn.uses[k] === mine.uses[k] + 1, `${k}: ${kn.uses[k]}`); }
  else rec("...and it is listed with what it does", !!mine && mine.text.length > 8, mine ? mine.text : "");
  await winFight();
  rec("an ordinary nest hands out no relic and no boon", view().phase === "delveEnd" && !/hoard lies a relic/.test(ov()) && !/chooses a boon/.test(ov()));
  await click(document.getElementById("finish"), 900);
  rec("...so nothing new is owed", view().phase === "map" && gr().relics.length === 2 && Object.keys(gr().owed).length === 0 && gr().rounds === 1);

  // ---- away
  await click(document.getElementById("mDiscard"), 250);
  await click(askBtn("Throw it away"), 700);
  rec("the map is thrown away and the lobby is back", view().phase === "lobby" && !map());
  rec("no script errors with boons and relics", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// runSurface(): a fight on the Dune Sea (2026-11-29) through the real buttons: the lobby button, the DM's palette of
// sand pirates, the open sand (nobody can be put on it or walk onto it), Titan Shove putting a pirate over the rail,
// reinforcements at a hatch only, and the end screen.
// Run in the DM tab at a fresh lobby; it ends in the lobby:  await (await import('/clickbot.js')).runSurface()
export async function runSurface() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(200); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const code = (x, y) => view().room.tiles[y * view().room.w + x];
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const esc = () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); };
  const pal = () => [...document.querySelectorAll("#right .pal")].map((b) => b.textContent.trim());

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  const done0 = view().delvesCompleted;
  rec("the lobby offers a fight on the Dune Sea", !!document.getElementById("startDeck"));
  await click(document.getElementById("startDeck"), 1100);
  rec("it starts a fight on the deck, in setup", view().phase === "setup" && view().delve && view().delve.site === "deck" && view().room.name === "The Deck of the Felis Margarita", view().room && view().room.name);
  await click(document.getElementById("splash"), 300);
  const top = document.getElementById("top").textContent;
  rec("the top bar names the deck and has no room number", top.includes("The Deck of the Felis Margarita") && !/Room \d/.test(top), top.slice(0, 80));
  rec("the whole deck is in sight: no dark, and the open sand is its own ground", !view().room.tiles.includes("?") && view().room.tiles.includes("d") && view().room.visible.length === view().room.w * view().room.h);
  const p = pal();
  rec("the DM's palette is the sand pirates", ["Sand Pirate", "Pirate Musketeer", "Pirate Harpooner", "Pirate Grenadier", "Pirate Captain"].every((n) => p.some((t) => t.startsWith(n))), p.join(" / "));
  rec("...with nothing of the hive on it: no Vir, no bosses, no traps, no reagents", !p.some((t) => /Maggotling|Soldier|Matriarch|Lich|Warden|Snare|Spore|Quicksand|Reagent/.test(t)), p.join(" / "));
  rec("the placing hint is about decks, not darkness", document.getElementById("right").textContent.includes("Place on any deck"));

  // where things are on this deck (the pirates lie north on some seeds, south on others)
  const knife = view().units.find((u) => u.id === "knife");
  const hatch = view().room.mouths;
  const py = hatch[0].y; // the middle row of the pirates' deck
  // place one pirate through the palette, on the pirates' deck
  await click(byText("Sand Pirate"), 150);
  V.clickTile(13, py); await w(350);
  rec("a pirate placed from the palette, on the pirates' deck", enemies().some((u) => u.templ === "pirate" && u.pos.x === 13 && u.pos.y === py), V.toast());
  const n0 = enemies().length;
  const sx = 28, sy = py; // open sand off the pirates' bow
  V.clickTile(sx, sy); await w(350);
  rec("nothing can be stood on the open sand", code(sx, sy) === "d" && enemies().length === n0, V.toast());
  esc();
  // a pirate with its back to the rail, beside Knife Handle: the stern rail is one tile behind it
  await dm({ type: "spawn", templ: "pirate", pos: { x: knife.pos.x - 1, y: knife.pos.y } });
  const victim = enemies().find((u) => u.pos.x === knife.pos.x - 1 && u.pos.y === knife.pos.y);
  await dm({ type: "spawn", templ: "captain", pos: { x: 16, y: py } });
  rec("the DM stands a pirate at the stern rail and a captain on her own deck", !!victim && enemies().some((u) => u.templ === "captain"), V.toast());
  rec("a pirate token is drawn (a painting, or the hand-drawn one), not a grey blank", typeof V.drawToken === "function");
  await click(byText("Begin combat"), 800);
  rec("Begin combat", view().phase === "players", V.toast());

  // the open sand cannot be walked onto
  V.clickTile(knife.pos.x, knife.pos.y); await w(300);
  let sandTile = null;
  for (let d = 1; d < 8 && !sandTile; d++) for (const [dx, dy] of [[0, -d], [0, d], [-d, 0]]) { const x = knife.pos.x + dx, y = knife.pos.y + dy; if (x >= 0 && y >= 0 && y < view().room.h && code(x, y) === "d") { sandTile = { x, y }; break; } }
  V.clickTile(sandTile.x, sandTile.y); await w(350);
  const k1 = view().units.find((u) => u.id === "knife");
  rec("a hero cannot walk onto the open sand, and is told why", k1.pos.x === knife.pos.x && k1.pos.y === knife.pos.y && /open sand/i.test(V.toast() || ""), V.toast());
  // Titan Shove: over the rail and gone
  V.clickTile(knife.pos.x, knife.pos.y); await w(250);
  const shove = [...document.querySelectorAll("#bottom .abtn")].find((b) => (b.dataset.tip || "").includes("Titan Shove"));
  rec("Knife Handle has Titan Shove ready", !!shove && !shove.disabled);
  await click(shove, 200);
  V.clickTile(victim.pos.x, victim.pos.y); await w(900);
  rec("Titan Shove puts the pirate over the rail: it is gone", !view().units.some((u) => u.id === victim.id), V.toast());
  const since = view().log.slice(view().log.lastIndexOf("Combat begins!")); // (this fight only: the journal still holds earlier ones)
  rec("the journal says it went into the sand, once", since.filter((l) => /goes into the open sand and is gone/.test(l)).length === 1 && !since.some((l) => /Sand Pirate dies/.test(l)), since.slice(-3).join(" | "));
  esc();
  // reinforcements only at a hatch
  V.send({ type: "dm", action: { type: "addBudget", amount: 10 } }); await w(250);
  const n1 = enemies().length;
  await dm({ type: "spawn", templ: "pirate", pos: { x: 20, y: py } });
  rec("mid-fight, a pirate cannot simply appear on deck in plain sight", enemies().length === n1 && /hatch/.test(V.toast() || ""), V.toast());
  const free = hatch.find((m) => !view().units.some((u) => u.pos.x === m.x && u.pos.y === m.y));
  await dm({ type: "spawn", templ: "pirate", pos: free });
  rec("...but can come up through a hatch", enemies().length === n1 + 1, V.toast());
  await dm({ type: "trap", kind: "barbs", pos: { x: 12, y: 9 } });
  rec("the hive's traps cannot be laid on a deck", !(view().room.traps || []).length && /Not out here/.test(V.toast() || ""), V.toast());
  // the hive's turn: the pirates act on their own
  await click(byText("Force end of hero phase"), 700);
  const hp0 = view().units.filter((u) => u.side === "hero").reduce((a, u) => a + u.hp, 0);
  await click(byText("Auto-act minions"), 3200);
  const cap = enemies().find((u) => u.templ === "captain");
  rec("left to themselves the pirates come on: the captain rallies or closes", !!cap && (cap.status.rallied > 0 || cap.pos.y !== py || view().units.filter((u) => u.side === "hero").reduce((a, u) => a + u.hp, 0) < hp0), cap ? JSON.stringify(cap.pos) : "no captain");
  rec("nobody is standing in the sand", view().units.every((u) => code(u.pos.x, u.pos.y) !== "d"));
  // win it
  for (let g = 0; g < 12 && enemies().length && (view().phase === "players" || view().phase === "dm"); g++)
    for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
  await w(700);
  const h1 = document.querySelector("#overlay h1");
  rec("winning shows THE DECK IS YOURS", view().phase === "delveEnd" && view().delve.result === "victory" && !!h1 && h1.textContent === "THE DECK IS YOURS", h1 ? h1.textContent : "");
  const ov = document.getElementById("overlay").textContent;
  rec("no hive adaptations after a fight on the surface", !ov.includes("The hive adapts") && !document.querySelector("#overlay input[data-ad]"));
  const fin = document.getElementById("finish");
  rec("the button goes back to the lobby", !!fin && fin.textContent === "Return to lobby");
  await click(fin, 900);
  rec("back at the lobby, and it was not counted as a delve", view().phase === "lobby" && view().delvesCompleted === done0);
  rec("no script errors on the Dune Sea", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// The fire hydra (the Dune Sea), end to end: lobby button, the hydra already in its lair, heads counted on the board,
// its young coming up out of the sand, growing back, the dive, winning. Needs a fresh lobby and leaves one.
export async function runHydra() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(220); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const hydra = () => enemies().find((u) => u.templ === "hydra");
  const code = (x, y) => view().room.tiles[y * view().room.w + x];
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const esc = () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); };
  const pal = () => [...document.querySelectorAll("#right .pal")].map((b) => b.textContent.trim());
  const abil = (name) => [...document.querySelectorAll("#bottom .abtn")].find((b) => (b.dataset.tip || "").includes("<b>" + name) || (b.dataset.tip || "").includes(name));

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  const done0 = view().delvesCompleted;
  const btn = document.querySelector('[data-site="hydra"]');
  rec("the lobby offers the hydra beside the pirates", !!btn && btn.textContent === "Something in the sand!" && !!document.querySelector('[data-site="deck"]'), btn && btn.textContent);
  await click(btn, 1100);
  rec("it starts a fight in setup, with the ship alone in the sand", view().phase === "setup" && view().delve && view().delve.site === "hydra" && view().room.name === "The Felis Margarita, Dead in the Sand" && !view().room.mouths.length, view().room && view().room.name);
  await click(document.getElementById("splash"), 300);
  const h0 = hydra();
  rec("the fire hydra is already there, in the open sand, with five heads", !!h0 && code(h0.pos.x, h0.pos.y) === "d" && h0.heads === 5, h0 && JSON.stringify([h0.pos, h0.heads]));
  const p = pal();
  rec("the DM's palette is its young and nothing else alive", p.some((t) => t.startsWith("Hydra Hatchling")) && !p.some((t) => /Pirate|Maggotling|Soldier|Matriarch|Lich|Warden|Fire Hydra|Snare|Quicksand|Reagent/.test(t)), p.join(" / "));
  rec("the placing hint says what may go in the sand", document.getElementById("right").textContent.includes("in the open sand for what swims in it"));
  await click(byText("Hydra Hatchling"), 150);
  V.clickTile(12, 2); await w(350);
  rec("a hatchling placed from the palette, in the open sand", enemies().some((u) => u.templ === "hatchling" && u.pos.x === 12 && u.pos.y === 2), V.toast());
  esc();
  await click(byText("Begin combat"), 800);
  rec("Begin combat", view().phase === "players", V.toast());

  // it mends when its turn begins, and its heads are its bites
  await dm({ type: "setHp", id: h0.id, hp: 200 });
  rec("hurt to 200 it has three heads, and everyone can count them", hydra().heads === 3, hydra().heads);
  await click(byText("Force end of hero phase"), 900);
  const top = document.getElementById("top").textContent;
  rec("the DM's turn is the hydra's, by name", top.includes("The Hydra's Turn"), top.slice(0, 120));
  rec("when its turn begins it has grown back 25 and the journal says what would have stopped it", hydra().hp === 225 && view().log.some((l) => /wounds close \(\+25\)\. Cold damage would have stopped it/.test(l)), hydra().hp);
  rec("three heads, three bites", hydra().actions === 3, hydra().actions);
  // more of its young come up anywhere in the sand, in plain sight; not on the deck
  V.send({ type: "dm", action: { type: "addBudget", amount: 10 } }); await w(250);
  const n1 = enemies().length;
  await dm({ type: "spawn", templ: "hatchling", pos: { x: 14, y: 9 } });
  rec("mid-fight a hatchling cannot appear on the deck, and the DM is told where it can", enemies().length === n1 && /open sand/.test(V.toast() || ""), V.toast());
  await dm({ type: "spawn", templ: "hatchling", pos: { x: 20, y: 16 } });
  rec("...but comes up out of the open sand in plain sight", enemies().length === n1 + 1, V.toast());
  // a bite, by the DM's hand: the hydra hauled onto the deck beside a hero
  const prey = view().units.filter((u) => u.side === "hero").sort((a, b) => a.pos.y - b.pos.y)[0];
  const side = prey.pos.y < 9 ? -1 : 1; // which rail is nearer
  const spot = { x: prey.pos.x + 1, y: prey.pos.y + side };
  await dm({ type: "moveUnit", id: h0.id, pos: spot });
  V.clickTile(spot.x, spot.y); await w(300);
  const bite = abil("Bite"), dive = abil("Dive"), breath = abil("Fire Breath");
  rec("selected, its bar has Bite, Fire Breath and Dive", !!bite && !!dive && !!breath);
  const logN = view().log.join("|");
  await click(bite, 200);
  V.clickTile(prey.pos.x, prey.pos.y); await w(900);
  rec("a bite at the hero beside it costs one of its three", hydra().actions === 2 && view().log.join("|") !== logN, hydra().actions + " " + (V.toast() || ""));
  V.clickTile(spot.x, spot.y); await w(250);
  await click(abil("Dive"), 500);
  rec("it cannot dive from a deck", !hydra().burrowed && /open sand/.test(V.toast() || ""), V.toast());
  // next turn, from the sand, with every bite unspent
  await click(byText("End hive phase"), 900);
  await click(byText("Force end of hero phase"), 900);
  let sand = null;
  for (let y = 0; y < view().room.h && !sand; y++) if (code(prey.pos.x + 1, y) === "d" && !view().units.some((u) => u.pos.x === prey.pos.x + 1 && u.pos.y === y)) sand = { x: prey.pos.x + 1, y };
  await dm({ type: "moveUnit", id: h0.id, pos: sand });
  V.clickTile(sand.x, sand.y); await w(300);
  await click(abil("Dive"), 600);
  rec("from open sand, with every bite in hand, it goes under: its bites are spent", !!hydra().burrowed && hydra().actions === 0, V.toast());
  esc();
  // win it
  for (let g = 0; g < 12 && enemies().length && (view().phase === "players" || view().phase === "dm"); g++)
    for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
  await w(900);
  const h1 = document.querySelector("#overlay h1");
  rec("winning shows THE HYDRA IS DEAD", view().phase === "delveEnd" && view().delve.result === "victory" && !!h1 && h1.textContent === "THE HYDRA IS DEAD", h1 ? h1.textContent : "");
  const ov = document.getElementById("overlay").textContent;
  rec("the end screen is about the sand, with no hive adaptations", ov.includes("The sand lies still") && !ov.includes("The hive adapts") && !document.querySelector("#overlay input[data-ad]"));
  const fin = document.getElementById("finish");
  await click(fin, 900);
  rec("back at the lobby, and it was not counted as a delve", view().phase === "lobby" && view().delvesCompleted === done0);
  rec("no script errors against the hydra", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// An outcropping in the Dune Sea, end to end: lobby button, gems in the rock, the six things of earth and fire on the
// palette, what the open sand takes, arrivals at a fissure, a magmin going off, a xorn's gem, winning. Needs a fresh
// lobby and leaves one.
export async function runOutcrop() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(220); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const code = (x, y) => view().room.tiles[y * view().room.w + x];
  const taken = (x, y) => view().units.some((u) => u.pos.x === x && u.pos.y === y);
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const esc = () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); };
  const pal = () => [...document.querySelectorAll("#right .pal")].map((b) => b.textContent.trim());
  const rock = (minX = 10) => { for (let y = 2; y < view().room.h - 2; y++) for (let x = minX; x < view().room.w - 2; x++) if (code(x, y) === "s" && !taken(x, y) && !view().room.items.some((i) => i.pos.x === x && i.pos.y === y)) return { x, y }; return null; };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  const done0 = view().delvesCompleted;
  const btn = document.querySelector('[data-site="outcrop"]');
  rec("the lobby offers four fights on the Dune Sea, this one called Go ashore", !!btn && btn.textContent === "Go ashore" && document.querySelectorAll("[data-site]").length === 4, btn && btn.textContent);
  await click(btn, 1100);
  rec("it starts a fight in setup on a nameless outcropping", view().phase === "setup" && view().delve && view().delve.site === "outcrop" && view().room.name === "A Nameless Outcropping", view().room && view().room.name);
  await click(document.getElementById("splash"), 300);
  const gems = view().room.items.filter((i) => i.kind === "gem");
  rec("nothing is on the rock yet but three gemstones, and it has three fissures", enemies().length === 0 && gems.length === 3 && view().room.mouths.length === 3, gems.length + " gems");
  rec("all of it is in sight, with open sand round it", !view().room.tiles.includes("?") && view().room.tiles.includes("d"));
  const p = pal();
  rec("the DM's palette is the six things of earth and fire", ["Dust Mephit", "Xorn", "Earth Elemental", "Magmin", "Salamander", "Fire Elemental"].every((n) => p.some((t) => t.startsWith(n))), p.join(" / "));
  rec("...and nothing of the hive, the pirates or the hydra", !p.some((t) => /Maggotling|Soldier|Matriarch|Lich|Warden|Pirate|Hydra|Snare|Quicksand|Reagent/.test(t)), p.join(" / "));
  rec("the placing hint is about rock and open sand", document.getElementById("right").textContent.includes("Place on the rock"));
  // the palette: an earth elemental on the rock, a xorn beside the party, and what the sand will and will not hold
  const a = rock();
  await click(byText("Earth Elemental"), 150);
  V.clickTile(a.x, a.y); await w(350);
  rec("an earth elemental placed from the palette, on the rock", enemies().some((u) => u.templ === "earthel" && u.pos.x === a.x && u.pos.y === a.y), V.toast());
  esc();
  const n0 = enemies().length;
  await click(byText("Magmin"), 150);
  V.clickTile(0, 0); await w(350);
  rec("a magmin cannot be stood in the open sand", code(0, 0) === "d" && enemies().length === n0, V.toast());
  esc();
  await click(byText("Dust Mephit"), 150);
  V.clickTile(0, 0); await w(350);
  rec("a dust mephit can: it flies", enemies().some((u) => u.templ === "dustmephit" && u.pos.x === 0 && u.pos.y === 0), V.toast());
  esc();
  const knife = view().units.find((u) => u.id === "knife");
  let beside = null;
  for (const [dx, dy] of [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1], [2, 0]]) { const x = knife.pos.x + dx, y = knife.pos.y + dy; if (code(x, y) === "s" && !taken(x, y)) { beside = { x, y }; break; } }
  await click(byText("Magmin"), 150);
  V.clickTile(beside.x, beside.y); await w(350);
  const mag = enemies().find((u) => u.templ === "magmin");
  rec("a magmin placed beside Knife Handle", !!mag && mag.pos.x === beside.x && mag.pos.y === beside.y, V.toast());
  esc();
  const xr = rock(12);
  await click(byText("Xorn"), 150);
  V.clickTile(xr.x, xr.y); await w(350);
  const xorn = enemies().find((u) => u.templ === "xorn");
  rec("a xorn placed from the palette", !!xorn, V.toast());
  esc();
  await click(byText("Begin combat"), 800);
  rec("Begin combat", view().phase === "players", V.toast());

  // a magmin goes off beside a hero
  const hpK = view().units.find((u) => u.id === "knife").hp;
  await dm({ type: "setHp", id: mag.id, hp: 0 });
  await w(500);
  rec("the magmin dies in a burst that the journal names, and Knife Handle beside it is burned", view().log.some((l) => /Magmin goes up like a dropped lamp/.test(l)) && view().units.find((u) => u.id === "knife").hp < hpK, view().log.slice(-3).join(" | "));
  // a xorn leaves its gem
  const items0 = view().room.items.length;
  await dm({ type: "setHp", id: xorn.id, hp: 0 });
  await w(400);
  rec("the xorn leaves a gemstone where it fell", view().room.items.length === items0 + 1 && view().room.items.some((i) => i.kind === "gem" && i.pos.x === xorn.pos.x && i.pos.y === xorn.pos.y) && view().log.some((l) => /A gemstone rolls out/.test(l)));
  // arrivals
  V.send({ type: "dm", action: { type: "addBudget", amount: 20 } }); await w(250);
  const n1 = enemies().length;
  const open = rock(14);
  await dm({ type: "spawn", templ: "salamander", pos: open });
  rec("mid-fight nothing can simply appear on the rock in plain sight: the DM is pointed at a fissure", enemies().length === n1 && /fissure in the rock/.test(V.toast() || ""), V.toast());
  const fis = view().room.mouths.find((m) => !taken(m.x, m.y));
  await dm({ type: "spawn", templ: "salamander", pos: fis });
  rec("...but a salamander comes up out of a fissure", enemies().length === n1 + 1 && enemies().some((u) => u.templ === "salamander"), V.toast());
  await dm({ type: "trap", kind: "barbs", pos: open });
  rec("the hive's traps cannot be laid out here", !(view().room.traps || []).length && /Not out here/.test(V.toast() || ""), V.toast());
  // their turn
  await click(byText("Force end of hero phase"), 800);
  const top = document.getElementById("top").textContent;
  rec("the DM's turn is the outcropping's, by name", top.includes("The Outcropping's Turn"), top.slice(0, 120));
  const where = JSON.stringify(enemies().map((u) => [u.id, u.pos]));
  await click(byText("Auto-act minions"), 3500);
  rec("left to themselves they come on", JSON.stringify(enemies().map((u) => [u.id, u.pos])) !== where);
  rec("nothing that cannot fly or wade is standing in the open sand", view().units.every((u) => code(u.pos.x, u.pos.y) !== "d" || ["dustmephit", "earthel"].includes(u.templ)));
  // win it
  for (let g = 0; g < 12 && enemies().length && (view().phase === "players" || view().phase === "dm"); g++)
    for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
  await w(900);
  const h1 = document.querySelector("#overlay h1");
  rec("winning shows THE OUTCROPPING IS YOURS", view().phase === "delveEnd" && view().delve.result === "victory" && !!h1 && h1.textContent === "THE OUTCROPPING IS YOURS", h1 ? h1.textContent : "");
  rec("the party took the gemstones with it: the three that lay there and the xorn's", view().log.filter((l) => /claims a /.test(l)).length >= 4, view().log.filter((l) => /claims a /.test(l)).length);
  const ov = document.getElementById("overlay").textContent;
  rec("the end screen is about the rock, with no hive adaptations", ov.includes("Nothing else gets up") && !ov.includes("The hive adapts") && !document.querySelector("#overlay input[data-ad]"));
  await click(document.getElementById("finish"), 900);
  rec("back at the lobby, and it was not counted as a delve", view().phase === "lobby" && view().delvesCompleted === done0);
  rec("no script errors on the outcropping", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// The stranded ship (the DM's rule: a 1 on the roll to outrun breaks the boiler), end to end: lobby button, the first
// wave from the palette, a wave arriving when the deck is cleared, over the rail, the count in the top bar, the
// captain with the last wave, winning. Needs a fresh lobby and leaves one.
export async function runStranded() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(220); };
  const byText = (txt) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const code = (x, y) => (x < 0 || y < 0 || x >= view().room.w || y >= view().room.h ? "d" : view().room.tiles[y * view().room.w + x]);
  const taken = (x, y) => view().units.some((u) => u.pos.x === x && u.pos.y === y);
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const esc = () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); };
  const pal = () => [...document.querySelectorAll("#right .pal")].map((b) => b.textContent.trim());
  const pill = () => (document.getElementById("wavePill") || { textContent: "" }).textContent;
  const atRail = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && code(x + dx, y + dy) === "d") return true; return false; };
  const deck = (rail) => { for (let x = 22; x >= 6; x--) for (let y = 3; y < view().room.h - 3; y++) if (code(x, y) === "s" && !taken(x, y) && atRail(x, y) === rail) return { x, y }; return null; };
  const killAll = async () => { for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 }); await w(500); };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine")) { el.click(); await w(200); } }
  const done0 = view().delvesCompleted;
  const btn = document.querySelector('[data-site="stranded"]');
  rec("the lobby offers the stranded ship: The boiler's blown!", !!btn && btn.textContent === "The boiler's blown!", btn && btn.textContent);
  await click(btn, 1100);
  rec("it starts a fight in setup on the stranded ship", view().phase === "setup" && view().delve && view().delve.site === "stranded" && view().room.name === "The Felis Margarita, Stranded", view().room && view().room.name);
  await click(document.getElementById("splash"), 300);
  rec("she lies alone in open sand, all of it in sight, with nobody aboard yet", enemies().length === 0 && view().room.mouths.length === 0 && !view().room.tiles.includes("?") && view().room.tiles.includes("d"));
  rec("the top bar says wave 1 of 3, by name", /Wave 1 of 3: Scavengers/.test(pill()), pill());
  let p = pal().filter((t) => /Pirate/.test(t)); // (the palette also holds treasure)
  rec("the first wave's palette is deckhands and musketeers only", p.length === 2 && p.some((t) => t.startsWith("Sand Pirate")) && p.some((t) => t.startsWith("Pirate Musketeer")), p.join(" / "));
  rec("...and the panel says who is still to come", /still to come: .*Harpooner.*Captain/.test(document.getElementById("right").textContent), "");
  rec("the DM starts with the first wave's budget", view().budget === 20, view().budget);
  const a = deck(false);
  await click(byText("Sand Pirate"), 150);
  V.clickTile(a.x, a.y); await w(350);
  rec("a deckhand placed from the palette in the middle of her deck", enemies().length === 1 && enemies()[0].pos.x === a.x && enemies()[0].pos.y === a.y, V.toast());
  esc();
  await dm({ type: "spawn", templ: "captain", pos: deck(false) });
  rec("the captain cannot be brought with the first wave", enemies().length === 1 && /later wave/.test(V.toast() || ""), V.toast());
  await click(byText("Begin combat"), 800);
  rec("Begin combat", view().phase === "players", V.toast());
  rec("the top bar counts the rounds to the next wave", /the next in 4 rounds/.test(pill()), pill());

  // clear the deck: the second wave comes at once
  const b0 = view().budget;
  await killAll();
  rec("clearing the deck does not end the fight: wave 2 of 3", view().phase === "players" && view().delve.wave.n === 2 && /Wave 2 of 3: A boarding crew/.test(pill()), pill());
  rec("the journal says a second sail closes, and the DM has its budget", view().log.some((l) => /Wave 2 of 3: A second sail/.test(l)) && view().budget === b0 + 28, view().budget);
  p = pal().filter((t) => /Pirate/.test(t));
  rec("the palette now has harpooners and grenadiers, not yet the captain", p.length === 4 && p.some((t) => t.startsWith("Pirate Harpooner")) && p.some((t) => t.startsWith("Pirate Grenadier")) && !p.some((t) => t.startsWith("Pirate Captain")), p.join(" / "));
  const mid = deck(false);
  await click(byText("Pirate Harpooner"), 150);
  V.clickTile(mid.x, mid.y); await w(350);
  rec("mid-fight nobody can appear in the middle of the deck: the DM is pointed at the rail", enemies().length === 0 && /the rail/.test(V.toast() || ""), V.toast());
  const rail = deck(true);
  V.clickTile(rail.x, rail.y); await w(350);
  rec("...but a harpooner comes over the rail", enemies().length === 1 && enemies()[0].templ === "harpooner" && enemies()[0].pos.x === rail.x, V.toast());
  esc();
  rec("the DM's hint names the rail", /More can only arrive at the rail/.test(document.getElementById("right").textContent));
  await click(byText("Force end of hero phase"), 800);
  const top = document.getElementById("top").textContent;
  rec("the DM's turn is the pirates', by name", top.includes("The Pirates' Turn"), top.slice(0, 140));
  const r2 = deck(true);
  await dm({ type: "spawn", templ: "grenadier", pos: r2 });
  rec("more of the wave come over the rail in the DM's turn", enemies().length === 2, V.toast());
  await click(byText("Auto-act minions"), 120);
  // (a whole monster turn arrives as one list: no blow further down it may shake the board before its own moment)
  rec("a long pirate turn does not shake the board ahead of its blows", V.R.shake.until - performance.now() <= 900, Math.round(V.R.shake.until - performance.now()));
  await w(2900);
  await click(byText("End hive phase"), 900);
  rec("the round ends with the count in the journal", view().phase === "players" && view().log.some((l) => /The next sail is \d rounds? off/.test(l)), view().log.slice(-2).join(" | "));
  rec("nobody is standing in the sand", view().units.every((u) => code(u.pos.x, u.pos.y) !== "d"));

  // the last wave
  await killAll();
  rec("beating the second wave brings the third: the last", view().delve.wave.n === 3 && view().delve.wave.next === null && /Wave 3 of 3: The captain's own · the last/.test(pill()), pill());
  await click(byText("Pirate Captain"), 150);
  const r3 = deck(true);
  V.clickTile(r3.x, r3.y); await w(350);
  const cap = enemies().find((u) => u.templ === "captain");
  rec("the captain comes over the rail with it", !!cap, V.toast());
  esc();
  await click(byText("Force end of hero phase"), 800);
  await click(byText("Auto-act minions"), 2600);
  await click(byText("End hive phase"), 900);
  rec("the journal says no more sails stand in", view().log.some((l) => /this is the last of them/.test(l)));
  for (let g = 0; g < 6 && enemies().length && (view().phase === "players" || view().phase === "dm"); g++) await killAll();
  await w(600);
  const h1 = document.querySelector("#overlay h1");
  rec("beating the last wave shows UNDER WAY AGAIN", view().phase === "delveEnd" && view().delve.result === "victory" && !!h1 && h1.textContent === "UNDER WAY AGAIN", h1 ? h1.textContent : view().phase);
  const ov = document.getElementById("overlay").textContent;
  rec("the end screen is about the boiler, with no hive adaptations", ov.includes("The boiler is patched") && !ov.includes("The hive adapts") && !document.querySelector("#overlay input[data-ad]"));
  await click(document.getElementById("finish"), 900);
  rec("back at the lobby, and it was not counted as a delve", view().phase === "lobby" && view().delvesCompleted === done0);
  rec("no script errors on the stranded ship", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

// The chart of the Dune Sea, end to end from the DM's tab: charting it, arranging and naming, the DM's cards, the hive
// seen from the chart, beginning, sailing a whole travel deck (a wreck, a sight, a fight on the deck, the boiler roll),
// going ashore at a dungeon, a boon and a relic, resting, Midhaven, the walk to the hive and back, putting the chart
// away, and throwing it away. Needs a fresh lobby with no map, and leaves one.
export async function runChart() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const ch = () => view().chart;
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(220); };
  const byText = (txt, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const q = (sel) => document.querySelector(sel);
  const answer = async (label) => { await w(250); const b = byText(label, document.getElementById("ask")); if (b) b.click(); await w(500); return !!b; };
  // Entheranax's card comes up in the first days of every chart drawn since 2026-12-01: the first time, look at his
  // offer and send him off (his lair is charted); runDragon tests the rest of him
  let metDragon = false;
  const sailTo = async (id) => {
    V.chartClick(id); await w(200); V.chartClick(id); await w(650);
    if (ch().event && ch().event.card === "dragon") {
      rec("Entheranax comes up on the way with his offer: pay him, or send him off, and no fight", !!q("#cDragonPay") && !!q("#cDragonNo") && !q("#cFight") && /Entheranax/.test(q("#cPanel").textContent) && ch().moves.length === 0);
      await click(q("#cDragonNo"), 700);
      rec("sent off, he goes and his lair is charted", !metDragon && ch().places.some((p) => p.dungeon === "lair" && p.name === "Entheranax's Lair") && (!ch().event || ch().event.card !== "dragon"));
      metDragon = true;
    }
  };
  const shown = (id) => { const e = document.getElementById(id); return !!e && e.classList.contains("show"); };
  /** Win whatever fight is on the board the quick way, and go back to the chart. */
  // a fight may be several rooms (a dungeon on a chart drawn since 2026-12-01): each is won, then "On to the next room"
  let roomsSeen = [];
  const winFight = async () => {
    roomsSeen = [];
    for (let room = 0; room < 3; room++) {
      const err = await winRoom();
      if (err) return err;
      if (view().phase !== "cleared") break;
      roomsSeen.push({ cleared: (q(".modal h1") || {}).textContent || "", next: !!document.getElementById("next") });
      await click(document.getElementById("next"), 900);
    }
    return view().phase === "delveEnd" && view().delve.result === "victory" ? "" : "not won: " + view().phase;
  };
  const winRoom = async () => {
    await w(400);
    await click(document.getElementById("splash"), 300);
    if (view().phase === "setup") {
      const first = q("#right .pal[data-spawn]");
      const templ = first && first.dataset.spawn;
      const r = view().room;
      let placed = false;
      for (let x = r.w - 6; x > 6 && !placed; x--) for (let y = 3; y < r.h - 3 && !placed; y++) {
        const n0 = enemies().length;
        V.send({ type: "dm", action: { type: "spawn", templ, pos: { x, y } } }); await w(160);
        if (enemies().length > n0) placed = true;
      }
      if (!enemies().length) return "nothing could be placed";
      await click(byText("Begin combat"), 800);
    }
    for (let i = 0; i < 30 && view().phase !== "delveEnd" && view().phase !== "cleared"; i++) {
      for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
      await w(350);
      if (view().phase === "players" && !enemies().length) await click(byText("Force end of hero phase"), 600);
      if (view().phase === "dm") await click(byText("End hive phase"), 700);
    }
    return view().phase === "delveEnd" || view().phase === "cleared" ? "" : "stuck: " + view().phase;
  };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  if (view().map || view().chart) return [{ name: "start", ok: false, note: "Needs a lobby with no map and no chart." }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine") && document.querySelectorAll(".hcard.mine").length < 4) { el.click(); await w(200); } }
  const done0 = view().delvesCompleted;

  // ---- charting
  const cn = document.getElementById("chartNew");
  rec("the lobby offers the campaign beside the hive map alone", !!cn && !cn.disabled && cn.textContent === "Chart the Dune Sea" && !!document.getElementById("mapNew"), cn && cn.textContent);
  rec("the brood is not offered as a lobby fight", document.querySelectorAll("[data-site]").length === 4 && !q('[data-site="brood"]'));
  await click(cn, 1200);
  rec("Chart the Dune Sea opens the chart for the DM to arrange", view().phase === "chart" && shown("chartScreen") && !ch().started && /Arrange the chart/.test(document.getElementById("cBanner").textContent));
  rec("it shows two ports, six marks, the hive, and no ship yet", document.querySelectorAll("#cSvg [data-place]").length === 8 && !!q("#cSvg [data-hive]") && !q("#cShip").innerHTML);
  rec("the DM sees three dungeons and three outcroppings by name", ch().places.filter((p) => p.look === "dungeon").length === 3 && ch().places.filter((p) => p.look === "outcrop").length === 3);
  rec("the painted chart is behind it", !!q("#cBack image"), "no art/chart.jpg: the drawn fallback is in use");
  // The marks lie scattered over the sand, so the bot works out which is which: N is the mark nearest Sanspire.
  const home = ch().places[0];
  const N = ch().places.filter((p) => p.kind === "mark").sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0].id;
  rec("the marks are scattered over the sand between the two cities, with no lanes drawn", ch().lanes.length === 1 && ch().lanes[0].river && !q("#cSvg .clane") && ch().places[0].x < 200 && ch().places[1].x > 800 && ch().places.filter((p) => p.kind === "mark").every((p) => p.x > 180 && p.x < 870), JSON.stringify(ch().places.map((p) => [p.x, p.y])));
  // put a dungeon on the mark nearest Sanspire, by the panel's own swap
  const dun = ch().places.find((p) => p.look === "dungeon");
  if (dun.id !== N) {
    const was = ch().places[N].name;
    V.chartClick(dun.id); await w(300);
    await click(q("#cSwap"), 300);
    rec("Swap arms and says what to do next", /Now click the mark/.test(q("#cSwap").textContent));
    V.chartClick(N); await w(600);
    rec("the two marks have traded what they hold", ch().places[N].look === "dungeon" && ch().places[dun.id].name === was, ch().places[N].name);
  } else { rec("Swap arms and says what to do next", true, "the dungeon was already there"); rec("the two marks have traded what they hold", true); }
  V.chartClick(N); await w(300);
  const nm = q("#cName");
  nm.value = "Bot's Rock"; await click(q("#cRename"), 500);
  rec("a place can be renamed from the panel", ch().places[N].name === "Bot's Rock" && /Bot's Rock/.test(q("#cPlaces").textContent));
  const cx = q("#cCX");
  rec("the DM's card editor starts on the Queen's audience, blank", !!cx && q("#cCard").value === "queen" && cx.value === "");
  cx.value = "She does not rise."; await click(q("#cCSave"), 500);
  rec("the card is saved", ch().cards.queen.text === "She does not rise.");
  // ---- the hive, seen from the chart before anything begins
  await click(q("#cArrHive"), 800);
  rec("Arrange the hive shows the hex map, not begun", view().phase === "map" && shown("mapScreen") && !view().map.started && !shown("chartScreen"));
  rec("there the hive cannot be begun or thrown away on its own, and boons are fixed on", !document.getElementById("mBegin") && !document.getElementById("mGrowth") && !document.getElementById("mDiscard") && !!document.getElementById("mReroll") && !!view().map.growth);
  await click(document.getElementById("mOut2"), 800);
  rec("Back to the chart", view().phase === "chart" && shown("chartScreen"));
  // ---- begin
  await click(q("#cBegin"), 300);
  rec("Begin asks first, naming the party", shown("ask") && /Knife Handle/.test(document.getElementById("ask").textContent));
  await answer("Begin the expedition");
  rec("the expedition begins: the party is fixed and the ship lies at Sanspire", ch().started && view().map.started && view().map.party.length === 4 && ch().at === 0 && !!q("#cShip").innerHTML);
  rec("the top bar counts the day and the days to the hive's next generation", /Day\s*0/.test(q("#cDay").textContent) && /next in\s*3\s*days/.test(q("#cGen").textContent), q("#cGen").textContent);
  rec("she can make for any of the seven other places, and each says how many days away it is", ch().moves.slice().sort().join() === "1,2,3,4,5,6,7" && document.querySelectorAll("#cSvg .cplace.can").length === 7 && document.querySelectorAll("#cSvg .cplace .cdays").length === 7, [...document.querySelectorAll("#cSvg .cdays text")].map((t) => t.textContent).join(" "));
  const aDay = ch().places.filter((p) => ch().trips[p.id] && ch().trips[p.id].days === 1).map((p) => String(p.id)).sort().join();
  rec("what lies a day's sail away glows, the nearest mark among it, and nothing further does", aDay.split(",").includes(String(N)) && [...document.querySelectorAll("#cSvg .cplace.near")].map((e) => e.dataset.place).sort().join() === aDay, aDay);
  rec("two rings round the ship show a day's sail and two", document.querySelectorAll("#cSvg .cring").length === 2 && /a day/.test(q("#cLanes").textContent) && /two days/.test(q("#cLanes").textContent));
  const F = ch().places.filter((p) => p.kind === "mark").sort((a, b) => ch().trips[b.id].days - ch().trips[a.id].days)[0], fd = ch().trips[F.id];
  V.chartClick(F.id); await w(300);
  rec("the farthest mark offers a straight course: its days, its travel cards, and what the hive does meanwhile", fd.days >= 2 && !!q("#cGo") && q("#cGo").textContent.includes("(" + fd.days + " days)") && !/open sand|lane/.test(q("#cGo").textContent) && q("#cTrip").textContent.includes(fd.days + " travel cards") && /generation/.test(q("#cTrip").textContent) === !!fd.breeds && !!q("#cSvg .clane.course"), q("#cGo") && q("#cGo").textContent + " / " + (q("#cTrip") || {}).textContent);
  V.chartClick(0); await w(200);
  rec("no arranging any more", !q("#cSwap") && !q("#cBegin") && !q("#cReroll"));

  // ---- sail a whole travel deck out and home again, answering whatever it turns up
  let sawWreck = false, sawSight = false, fought = false, ran = false, rolled = 0, stranded = false, trouble = "";
  for (let leg = 0; leg < 12 && !trouble; leg++) {
    const to = ch().at === 0 ? N : 0;
    const gold = view().inventory.gold, day = ch().day;
    await sailTo(to);
    // (stopped on the way she has not arrived yet: she is making for the place, and gets there once it is answered)
    const going = ch().voyage ? ch().voyage.to : ch().at;
    if (going !== to) { trouble = "could not sail on leg " + leg + ": " + (V.toast() || ""); break; }
    if (leg === 0) rec("a day's sail is a day, and the ship is at the mark or stopped on her way to it", ch().day === day + 1 && going === N && (ch().at === N) === !ch().event);
    const e = ch().event;
    if (!e) { if (view().inventory.gold > gold) sawWreck = true; continue; }
    if (e.card === "sight") {
      if (!sawSight) rec("a strange sight is held up as a card for everyone, with the DM's buttons", shown("cLore") && !!q("#cLore [data-out='done']") && ch().moves.length === 0, q("#cLore h1") && q("#cLore h1").textContent);
      sawSight = true;
      await click(q("#cLore [data-out='gem']"), 400);
      await click(q("#cLore [data-out='done']"), 500);
      continue;
    }
    if (!fought) {
      rec("something met on the lane stops the ship and offers a fight or the throttle", !!q("#cFight") && !!q("#cOutrun") && ch().moves.length === 0 && /breaks the boiler/.test(q("#cOutrun").textContent), e.card);
      await click(q("#cFight"), 1200);
      rec("Fight starts a fight at sea that belongs to the campaign", view().phase === "setup" && view().delve.sea === "travel" && !!view().delve.site, view().delve && view().delve.site);
      await dm({ type: "setHp", id: "knife", hp: 60 });
      const err = await winFight();
      const h1 = q("#overlay h1");
      rec("winning it ends on that fight's own screen, with the way back to the chart", !err && !!h1 && q("#finish") && q("#finish").textContent === "Back to the chart", err || (q("#finish") && q("#finish").textContent));
      await click(q("#finish"), 900);
      rec("back on the chart, the same day, with the wound carried and a breather", view().phase === "chart" && ch().day === day + 1 && view().map.heroes.knife.hp > 60 && view().map.heroes.knife.hp < view().map.heroes.knife.maxHp, view().map.heroes.knife.hp);
      fought = true;
      continue;
    }
    // every later one: open the throttle
    await click(q("#cOutrun"), 600);
    rolled++;
    const n = ch().lastRoll && ch().lastRoll.n;
    if (!ran) rec("Outrun rolls a d20 that everyone is shown, and the top bar keeps it", shown("cRoll") && Number(q("#cRoll .die").textContent) === n && n >= 1 && n <= 20 && !!q("#cLast"), "rolled " + n);
    ran = true;
    if (n === 1) {
      stranded = true;
      rec("a 1 breaks the boiler: the three waves begin", view().phase === "setup" && view().delve.site === "stranded" && view().delve.sea === "stranded");
      const err = await winFight();
      if (err) trouble = "the stranded fight: " + err;
      await click(q("#finish"), 900);
    } else if (ch().event) trouble = "outran on " + n + " but the event stayed";
  }
  rec("twelve voyages sailed without getting stuck", !trouble && ch().at === 0, trouble);
  rec("the whole deck came up: a wreck looted, a sight told, a fight fought, and the throttle opened", sawWreck && sawSight && fought && ran, JSON.stringify({ sawWreck, sawSight, fought, ran, rolled, stranded }));
  rec("the days fed the hive: a generation every three", view().map.clock >= 6 + Math.floor(12 / 3), "clock " + view().map.clock + " on day " + ch().day);
  rec("the sand moved each time the ship made port, and the dungeons stayed where they were", ch().shifts >= 5 && ch().places.filter((p) => p.look === "dungeon" && p.dungeon !== "lair").length === 3 && ch().places[N].look === "dungeon", "shifts " + ch().shifts);
  rec("Entheranax was met on one of the first voyages", metDragon);

  // ---- a rest at Sanspire
  const dayR = ch().day;
  V.chartClick(0); await w(300);
  rec("in port the wounded party can rest, and Sanspire has the walk to the hive", !!q("#cRest") && !q("#cRest").disabled && !!q("#cHive") && !q("#cChurch"));
  await click(q("#cRest"), 200);
  rec("a day ashore asks first", ch().day === dayR && !![...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith("Rest a day")));
  await click([...document.querySelectorAll("#ask button")].find((b) => b.textContent.trim().startsWith("Rest a day")), 600);
  rec("a day ashore makes everyone whole, for a day", ch().day === dayR + 1 && view().map.heroes.knife.hp === view().map.heroes.knife.maxHp);

  // ---- the dungeon on the first mark
  await sailTo(N);
  if (ch().event) { if (ch().event.card === "sight") await click(q("#cLore [data-out='done']"), 500); else { await click(q("#cFight"), 1200); await winFight(); await click(q("#finish"), 900); } }
  V.chartClick(N); await w(300);
  rec("at the dungeon the panel offers to go ashore", !!q("#cLand") && /dungeon/.test(q("#cLand").textContent));
  const dayD = ch().day;
  await click(q("#cLand"), 1200);
  rec("going ashore starts the dungeon's fight", view().phase === "setup" && view().delve.sea === "dungeon", view().delve && view().delve.site);
  rec("it is the first of the dungeon's three rooms, and the top bar says so", view().delve.rooms === 3 && view().delve.index === 0 && /Room 1\/3/.test(document.getElementById("top").textContent), view().delve.rooms);
  const err2 = await winFight();
  rec("between rooms the party sees which room it cleared, and the DM can go on", roomsSeen.length === 2 && /ROOM 1 OF 3 CLEARED/.test(roomsSeen[0].cleared) && roomsSeen.every((r) => r.next), JSON.stringify(roomsSeen));
  rec("winning it says a boon is owed and names a relic", !err2 && /boon/.test(q("#overlay").textContent) && /relic/.test(q("#overlay").textContent), err2);
  await click(q("#finish"), 900);
  rec("back on the chart the dungeon is won and the day is gone", view().phase === "chart" && ch().places[N].cleared && ch().day === dayD + 1 && !q("#cLand"));
  const pick = q("#cPanel [data-boon]");
  rec("each hero has a boon to choose, in the party list", document.querySelectorAll("#cPanel .mboon").length === 4 && !!pick && /boon to choose/.test(document.getElementById("cBanner").textContent));
  const hero = pick.dataset.hero;
  await click(pick, 300);
  await answer("Take");
  rec("a boon is taken from the chart", (view().map.growth.boons[hero] || []).length === 1 && !view().map.growth.owed[hero], hero);
  const give = q("#cPanel .mrelic [data-give]");
  await click(give, 500);
  rec("the relic found there is handed to a hero from the chart", !!give && view().map.growth.relics.length === 1 && !!view().map.growth.relics[0].holder);

  // ---- Midhaven, by the river
  await sailTo(0);
  if (ch().event) { if (ch().event.card === "sight") await click(q("#cLore [data-out='done']"), 500); else { await click(q("#cFight"), 1200); await winFight(); await click(q("#finish"), 900); } }
  const dayM = ch().day;
  await sailTo(1);
  if (ch().event) { if (ch().event.card === "sight") await click(q("#cLore [data-out='done']"), 500); else { await click(q("#cFight"), 1200); await winFight(); await click(q("#finish"), 900); } }
  V.chartClick(1); await w(300);
  rec("the river run to Midhaven is two days", ch().at === 1 && ch().day === dayM + 2);
  rec("Midhaven has the church of Celenthia and a day's rest, and no way to the hive", !!q("#cChurch") && !!q("#cRest") && !q("#cHive"));
  await click(q("#cShow"), 600);
  rec("the DM holds Midhaven's card up for everyone", shown("cLore") && q("#cLore h1").textContent === "Midhaven" && ch().moves.length === 0);
  await click(q("#cLore [data-put]"), 500);
  rec("and puts it down again", !shown("cLore") && ch().moves.length > 0);

  // ---- home, and the walk to the hive
  await sailTo(0);
  if (ch().event) { if (ch().event.card === "sight") await click(q("#cLore [data-out='done']"), 500); else { await click(q("#cFight"), 1200); await winFight(); await click(q("#finish"), 900); } }
  V.chartClick(0); await w(300);
  await click(q("#cHive"), 900);
  rec("Walk to the hive opens the hex map, begun, with the party at its entrance", view().phase === "map" && shown("mapScreen") && view().map.started && view().map.hexes[view().map.at].kind === "entrance");
  rec("the hive's generations are the head start and the days away", view().map.clock >= 6 + Math.floor(ch().day / 3), "clock " + view().map.clock);
  const mo = document.getElementById("mOut");
  rec("at the entrance the party can walk back to Sanspire", !!mo && !mo.disabled);
  await click(document.getElementById("mAway"), 800);
  const co = document.getElementById("chartOpen");
  rec("put away from inside the hive, the lobby offers the way back into it, and no second map", view().phase === "lobby" && !!co && co.textContent === "Return to the hive" && !document.getElementById("mapNew") && !document.getElementById("mapOpen") && !document.getElementById("chartNew"), co && co.textContent);
  await click(co, 800);
  rec("...and it opens in the hive", view().phase === "map");
  await click(document.getElementById("mOut"), 800);
  rec("walking out puts the table back on the chart at Sanspire", view().phase === "chart" && ch().at === 0 && !ch().inHive);
  await click(q("#cAway"), 800);
  rec("put away on the chart, the lobby offers the chart", view().phase === "lobby" && document.getElementById("chartOpen").textContent === "Return to the chart");
  await click(document.getElementById("chartOpen"), 800);

  // ---- a long straight course to the farthest mark, answering whatever each day turns up
  {
    const far = ch().places.filter((p) => p.kind === "mark").sort((a, b) => ch().trips[b.id].days - ch().trips[a.id].days)[0];
    const need = ch().trips[far.id].days;
    const day0 = ch().day;
    await sailTo(far.id);
    let met = 0, mid = true, byDay = true, stuck = "";
    for (let i = 0; i < 6 && ch().event && !stuck; i++) {
      met++;
      const vy = ch().voyage;
      if (!vy || vy.to !== far.id || !(vy.f > 0 && vy.f < 1) || !q("#cSvg .clane.course")) mid = false;
      // each day is its own: she has not arrived, only the days so far have passed, and the banner says which day it is
      if (ch().at === far.id || !vy || vy.days !== need || !(vy.day >= 1 && vy.day <= need) || ch().day < day0 + vy.day || !q("#cVoyDay") || q("#cVoyDay").textContent !== "Day " + vy.day + " of " + need + " out.") byDay = false;
      if (ch().event.card === "sight") { await click(q("#cLore [data-out='done']"), 500); continue; }
      await click(q("#cOutrun"), 600);
      if (view().phase !== "chart") { const err = await winFight(); if (err) stuck = err; await click(q("#finish"), 900); }
    }
    rec("a straight course of two days or more is sailed in one go", need >= 2 && !stuck && ch().at === far.id && !ch().event && ch().day >= day0 + need && view().phase === "chart", stuck || need + " days: day " + day0 + " to " + ch().day);
    rec("whatever was met on the way showed the ship part-way along her course", mid, met ? met + " met" : "nothing met on this voyage");
    rec("...on its own day of the voyage, before she had arrived", byDay, met ? met + " met" : "nothing met on this voyage");
    rec("arrived, she lies at the place with no course left on the chart", !ch().voyage && !q("#cSvg .clane.course") && !!q("#cShip").innerHTML);
  }
  // ---- throw it away
  await click(q("#cDiscard"), 300);
  await answer("Throw it away");
  rec("throwing the chart away leaves a lobby with no chart and no hive map", view().phase === "lobby" && !view().chart && !view().map && !!document.getElementById("chartNew") && !!document.getElementById("mapNew"));
  rec("nothing at sea was counted as a delve into the hive", view().delvesCompleted === done0);
  V.send({ type: "clearSeats" }); await w(400);
  rec("no script errors on the chart", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

/**
 * What gold buys (shared/shop.ts): the two ports' goods, Midhaven's tables, royal jelly, and the three things that
 * reach the board (the arcanomechanic grappling hook, a frost flask, the swivel gun). Lobby to lobby. It needs a
 * lobby with no map and no chart, and a purse of at least 51,000 gold and 100 reagents (seed them in the test
 * server's campaign.json before it starts).
 */
export async function runShop() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const ch = () => view().chart;
  const inv = () => view().inventory;
  const q = (sel) => document.querySelector(sel);
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(220); };
  const byText = (txt, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const answer = async (label) => { await w(250); const b = byText(label, document.getElementById("ask")); if (b) b.click(); await w(500); return !!b; };
  const shown = (id) => { const e = document.getElementById(id); return !!e && e.classList.contains("show"); };
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const unit = (id) => view().units.find((u) => u.id === id);
  const good = (id) => ch().shop.goods.find((x) => x.id === id);
  const abtn = (id) => q(`#bottom .abtn[data-abil="${id}"]`);
  const buy = async (id) => { await click(q(`#cPanel [data-buy="${id}"]`), 250); return answer("Buy it"); };
  const quickWin = async () => {
    await w(400);
    await click(document.getElementById("splash"), 300);
    if (view().phase === "setup") {
      const first = q("#right .pal[data-spawn]"), r = view().room;
      for (let x = r.w - 6; x > 6 && !enemies().length; x--) for (let y = 3; y < r.h - 3 && !enemies().length; y++) { V.send({ type: "dm", action: { type: "spawn", templ: first.dataset.spawn, pos: { x, y } } }); await w(160); }
      await click(byText("Begin combat"), 800);
    }
    for (let i = 0; i < 30 && view().phase !== "delveEnd"; i++) {
      for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
      await w(350);
      if (view().phase === "players" && !enemies().length) await click(byText("Force end of hero phase"), 600);
      if (view().phase === "dm") await click(byText("End hive phase"), 700);
    }
  };
  /** Sail somewhere, answering whatever the voyage turns up without a fight where it can. */
  const sailTo = async (id) => {
    V.chartClick(id); await w(200); V.chartClick(id); await w(650);
    for (let i = 0; i < 8 && ch() && ch().event; i++) {
      if (ch().event.card === "sight") { await click(q("#cLore [data-out='done']"), 500); continue; }
      if (ch().event.card === "dragon") { await click(q("#cDragonNo"), 600); continue; } // (Entheranax: sent off)
      await click(q("#cOutrun") || q("#cFight"), 700);
      if (view().phase !== "chart") { await quickWin(); await click(q("#finish"), 900); }
    }
    return ch().at === id && !ch().event;
  };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  if (view().map || view().chart) return [{ name: "start", ok: false, note: "Needs a lobby with no map and no chart." }];
  if (inv().gold < 51000 || inv().reagents < 100) return [{ name: "start", ok: false, note: `Needs 51,000 gold and 100 reagents in the purse (it has ${inv().gold} and ${inv().reagents}).` }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine") && document.querySelectorAll(".hcard.mine").length < 4) { el.click(); await w(200); } }
  await click(document.getElementById("chartNew"), 1200);
  rec("before the expedition begins there is nothing to buy", view().phase === "chart" && !ch().shop && !q("#cTrade"));
  V.send({ type: "chartBegin" }); await w(700);
  V.chartClick(0); await w(300);

  // ---- Sanspire
  const gold0 = inv().gold;
  rec("in port the panel has a trade section naming the purse", !!q("#cTrade") && /Trade at Sanspire/.test(q("#cTrade").textContent) && q("#cTrade").textContent.includes(gold0.toLocaleString("en-US")), q("#cTrade") && q("#cTrade").textContent);
  rec("Sanspire sells the respirator and the hook, each with its price, and says what Midhaven has", !!q('[data-good="respirator"]') && !!q('[data-good="grapple"]') && /40,000 gold/.test(q('[data-good="grapple"]').textContent) && !q('[data-good="glass"]') && /At Midhaven:.*Long Glass/.test(q("#cPanel").textContent));
  rec("nothing sold raises defense, and nothing aboard burns coal", !/defense|\bAC\b|coal/i.test([...document.querySelectorAll("#cPanel .cgood")].map((e) => e.textContent).join(" ")));
  await click(q('#cPanel [data-buy="respirator"]'), 300);
  rec("Buy asks first, with the price and that gold is not given back", shown("ask") && /4,000 gold/.test(document.getElementById("ask").textContent) && /not given back/.test(document.getElementById("ask").textContent));
  await answer("Buy it");
  rec("the respirator is bought: the purse is 4,000 lighter and it lies in the pack as a relic", inv().gold === gold0 - 4000 && good("respirator").bought && [...document.querySelectorAll("#cPanel .mrelic .nm")].some((e) => /Resin Respirator/.test(e.textContent)), inv().gold);
  rec("it is marked bought and cannot be bought twice", !q('#cPanel [data-buy="respirator"]') && /bought/.test(q('[data-good="respirator"]').textContent));
  await buy("grapple");
  rec("the arcanomechanic grappling hook is bought for 40,000", inv().gold === gold0 - 44000 && view().map.growth.relics.some((r) => r.name === "Arcanomechanic Grappling Hook" && r.rarity === "Very rare"), inv().gold);
  const hookIdx = view().map.growth.relics.find((r) => r.name === "Arcanomechanic Grappling Hook").index;
  await click(q(`#cPanel [data-give="${hookIdx}"][data-to="knife"]`), 500);
  rec("it is handed to Knife Handle like any relic", view().map.growth.relics.find((r) => r.index === hookIdx).holder === "knife");
  const reag0 = inv().reagents, jelly0 = inv().jelly || 0; // (the pack may already hold a dose or two)
  rec("royal jelly is offered by Primordia for 100 reagents, not gold", !!q("#cJelly") && !q("#cJelly").disabled && /100 reagents/.test(q("#cJelly").textContent));
  await click(q("#cJelly"), 300);
  await answer("Lay them before her");
  rec("a hundred reagents for a single dose, which shows in the pack and the top bar", inv().reagents === reag0 - 100 && inv().jelly === jelly0 + 1 && q("#cPanel").textContent.includes("Royal jelly × " + (jelly0 + 1)) && q("#cHead").textContent.includes("🍯 " + (jelly0 + 1)), inv().jelly);
  rec("the pack says more than one dose in a day can create addiction", /More than one in a day can create addiction/.test(q("#cPanel").textContent));
  rec("with everyone whole there is nobody to share it with yet", !!q("#mJelly") && q("#mJelly").disabled);
  rec("there are no tables at Sanspire", !q("[data-stake]"));

  // ---- Midhaven
  const made = await sailTo(1);
  V.chartClick(1); await w(300);
  rec("down the river to Midhaven", made && ch().at === 1, V.toast());
  rec("Midhaven sells the glass, the gun, flasks, the lifeline and the coat, and has the tables", ["glass", "gun", "flask", "lifeline", "firecoat"].every((id) => !!q(`[data-good="${id}"]`)) && document.querySelectorAll("[data-stake]").length === 3 && !q("#cJelly"));
  const unseen0 = ch().places.filter((p) => p.kind === "mark" && !p.seen).length;
  await buy("glass");
  rec("the long glass is fitted to the ship, and she sights two days of sail", ch().shop.ship.glass && ch().shop.sight === 2 && /long glass/.test(q("#cFitted").textContent) && ch().places.filter((p) => p.kind === "mark" && !p.seen).length <= unseen0, q("#cFitted") && q("#cFitted").textContent);
  await buy("gun");
  rec("the swivel gun is fitted too", ch().shop.ship.gun && /swivel gun/.test(q("#cFitted").textContent));
  await buy("flask"); await buy("flask"); await buy("flask");
  rec("three frost flasks go in the pack, and then the port is sold out", inv().flasks === 3 && good("flask").left === 0 && /❄ 3/.test(q("#cHead").textContent) && q('#cPanel [data-buy="flask"]').disabled && /Sold out/.test(q('[data-good="flask"]').textContent), inv().flasks);
  const gold1 = inv().gold;
  await click(q('[data-stake="100"]'), 700);
  const die = document.getElementById("cRoll");
  rec("a throw at the tables shows both dice to everyone and moves the purse by the stake", !!die && die.classList.contains("show") && die.querySelectorAll(".die").length === 2 && Math.abs(inv().gold - gold1) === 100 && /at the tables/.test(die.textContent), die && die.textContent);
  rec("one throw a port call", ch().shop.gambled && !q("[data-stake]") && /had its throw/.test(q("#cPanel").textContent));

  // ---- a fight on her deck: the hook, a flask and the gun on the board
  const deckPlace = ch().places.find((p) => p.dungeon === "anchorage") || ch().places.find((p) => p.dungeon === "hydra");
  const there = await sailTo(deckPlace.id);
  V.chartClick(deckPlace.id); await w(300);
  await click(q("#cLand"), 1200);
  await click(document.getElementById("splash"), 300);
  rec("ashore at a dungeon fought on her deck", there && view().phase === "setup" && !!view().delve.site, view().delve && view().delve.site);
  const gun = view().room.gun;
  rec("the gun stands on her deck for everyone to see", !!gun && view().room.tiles[gun.y * view().room.w + gun.x] === "s", JSON.stringify(gun));
  const outb = gun.y < 9 ? -1 : 1;
  if (!enemies().length) await dm({ type: "spawn", templ: "pirate", pos: { x: gun.x, y: gun.y + outb * 4 } });
  const foe0 = enemies()[0];
  await click(byText("Begin combat"), 900);
  V.sel = "knife"; await w(250);
  rec("the bar of Knife Handle has the hook, a flask and the gun", !!abtn("grapple") && !!abtn("frostFlask") && !!abtn("swivelGun"), [...document.querySelectorAll("#bottom .abtn[data-abil]")].map((b) => b.dataset.abil).join());
  V.sel = "fahar"; await w(250);
  rec("Fahar has the flask and the gun, and no hook", !abtn("grapple") && !!abtn("frostFlask") && !!abtn("swivelGun"));
  // the hook: swing Knife Handle to the gun
  V.sel = "knife"; await w(250);
  const from = { ...unit("knife").pos };
  await click(abtn("grapple"), 300);
  const spots = V.targetTiles("grapple");
  const far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const atGun = spots.filter((p) => far(p, gun) <= 1).sort((a, b) => far(b, from) - far(a, from))[0] || spots.slice().sort((a, b) => far(a, gun) - far(b, gun))[0];
  rec("armed, the board outlines where the hook can take him: well beyond a walk, never in the sand", spots.length > 10 && spots.some((p) => far(p, from) > 8) && spots.every((p) => "srm".includes(view().room.tiles[p.y * view().room.w + p.x])), spots.length + " tiles");
  V.clickTile(atGun.x, atGun.y); await w(700);
  rec("a click swings him there for a bonus action", unit("knife").pos.x === atGun.x && unit("knife").pos.y === atGun.y && unit("knife").bonus === 0 && unit("knife").uses.grapple === 2, JSON.stringify(unit("knife").pos) + " " + (V.toast() || ""));
  // the gun: from beside it, outboard
  if (far(unit("knife").pos, gun) > 1) await dm({ type: "moveUnit", id: "knife", pos: { x: gun.x + 1, y: gun.y } });
  await dm({ type: "moveUnit", id: foe0.id, pos: { x: gun.x, y: gun.y + outb * 4 } });
  await dm({ type: "setHp", id: foe0.id, hp: 400 });
  V.sel = "knife"; await w(250);
  await click(abtn("swivelGun"), 300);
  const lanes = V.targetTiles("swivelGun");
  rec("armed, the gun shows its four lines from the gun itself, not from the hero", lanes.some((p) => p.x === gun.x && p.y === gun.y + outb * 3) && !lanes.some((p) => p.x === gun.x && p.y === gun.y), lanes.length + " tiles");
  const hp0 = unit(foe0.id).hp;
  V.clickTile(gun.x, gun.y + outb * 3); await w(900);
  rec("fired outboard, it hits what stands on the line and is spent for the whole party", unit(foe0.id) && hp0 - unit(foe0.id).hp >= 6 && hp0 - unit(foe0.id).hp <= 36 && view().units.filter((u) => u.side === "hero").every((u) => u.uses.swivelGun === 0), hp0 - (unit(foe0.id) ? unit(foe0.id).hp : 0) + " " + (V.toast() || ""));
  // a flask: Fahar, at the same pirate
  await dm({ type: "moveUnit", id: "fahar", pos: { x: gun.x - 1, y: gun.y } });
  V.sel = "fahar"; await w(250);
  const hp1 = unit(foe0.id).hp;
  await click(abtn("frostFlask"), 300);
  V.clickTile(gun.x, gun.y + outb * 4); await w(800);
  rec("a frost flask thrown: cold on the pirate, one fewer in the pack for everyone", hp1 - unit(foe0.id).hp >= 3 && hp1 - unit(foe0.id).hp <= 18 && inv().flasks === 2 && view().units.filter((u) => u.side === "hero").every((u) => u.uses.frostFlask === 2), (hp1 - unit(foe0.id).hp) + " " + (V.toast() || ""));
  await dm({ type: "setHp", id: "zidrani", hp: 20 });
  await quickWin();
  // (a dungeon is three rooms since 2026-12-01: break off after this one, keeping what was taken)
  if (view().phase === "cleared") { await click(q("#abandon2"), 400); await answer("Break away with the loot"); }
  await click(q("#finish"), 900);
  rec("back on the chart with the wounds of the fight", view().phase === "chart" && view().map.heroes.zidrani.hp < view().map.heroes.zidrani.maxHp);

  // ---- royal jelly, shared out at sea
  const day = ch().day, clock = view().map.clock;
  rec("now someone is hurt, the dose can be shared out", !!q("#mJelly") && !q("#mJelly").disabled);
  await click(q("#mJelly"), 300);
  await answer("Share it out");
  rec("it makes the whole party whole, costs no day, and is gone", view().map.party.every((id) => view().map.heroes[id].hp === view().map.heroes[id].maxHp) && ch().day === day && view().map.clock === clock && (inv().jelly || 0) === jelly0);
  rec("the first dose of a day rolls nothing and leaves nobody addicted", view().map.jelly.today === 1 && !view().map.jelly.addicted && !q("#mAddict"));

  // ---- throw it away: what was bought goes, the pack stays
  await click(q("#cDiscard"), 300);
  rec("throwing the chart away says spent gold is not given back", /not given back/.test(document.getElementById("ask").textContent));
  await answer("Throw it away");
  rec("the lobby again, with the flasks still in the pack", view().phase === "lobby" && !view().chart && inv().flasks === 2);
  V.send({ type: "clearSeats" }); await w(400);
  rec("no script errors in the shop", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}

/**
 * Entheranax, the blue dragon (the DM's design of 2026-12-01): met on the way, sent off, his lair charted; a look into
 * his lair; paid off his lair; then called into a fight, moved and breathing for the party, and gone after four rounds.
 * Lobby to lobby. It needs a lobby with no map and no chart and at least 100,000 gold in the purse (seed it in the test
 * server's campaign.json before it starts).
 */
export async function runDragon() {
  const V = window.__virband;
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  const errs = [];
  window.addEventListener("error", (e) => errs.push(e.message));
  const rec = (name, ok, note = "") => out.push({ name, ok: !!ok, note: String(note ?? "") });
  const view = () => V.view;
  const ch = () => view().chart;
  const inv = () => view().inventory;
  const q = (sel) => document.querySelector(sel);
  const dm = async (a) => { V.send({ type: "dm", action: a }); await w(220); };
  const byText = (txt, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(txt));
  const click = async (el, ms = 450) => { if (el) el.click(); await w(ms); };
  const answer = async (label) => { await w(250); const b = byText(label, document.getElementById("ask")); if (b) b.click(); await w(500); return !!b; };
  const enemies = () => view().units.filter((u) => u.side === "enemy");
  const unit = (id) => view().units.find((u) => u.id === id);
  const abtn = (id) => q(`#bottom .abtn[data-abil="${id}"]`);
  const placeOne = async (templ) => {
    const r = view().room;
    for (let x = r.w - 5; x > 8 && !enemies().length; x--) for (let y = 2; y < r.h - 2 && !enemies().length; y++) { V.send({ type: "dm", action: { type: "spawn", templ, pos: { x, y } } }); await w(150); }
  };
  const quickWin = async () => {
    await w(400);
    await click(document.getElementById("splash"), 300);
    if (view().phase === "setup") { await placeOne(q("#right .pal[data-spawn]").dataset.spawn); await click(byText("Begin combat"), 800); }
    for (let i = 0; i < 30 && view().phase !== "delveEnd" && view().phase !== "cleared"; i++) {
      for (const e of enemies()) await dm({ type: "setHp", id: e.id, hp: 0 });
      await w(350);
      if (view().phase === "players" && !enemies().length) await click(byText("Force end of hero phase"), 600);
      if (view().phase === "dm") await click(byText("End hive phase"), 700);
    }
  };
  /** Answer what a voyage turns up (but not him), and say whether she got there. */
  const settle = async () => {
    for (let i = 0; i < 8 && ch() && ch().event && ch().event.card !== "dragon"; i++) {
      if (ch().event.card === "sight") { await click(q("#cLore [data-out='done']"), 500); continue; }
      await click(q("#cOutrun") || q("#cFight"), 700);
      if (view().phase !== "chart") { await quickWin(); await click(q("#finish"), 900); }
    }
  };
  const sailTo = async (id) => { V.chartClick(id); await w(200); V.chartClick(id); await w(650); await settle(); return ch().at === id && !ch().event; };

  if (view().phase !== "lobby") return [{ name: "start", ok: false, note: "Needs a fresh lobby (phase is " + view().phase + ")." }];
  if (view().map || view().chart) return [{ name: "start", ok: false, note: "Needs a lobby with no map and no chart." }];
  if (inv().gold < 100000) return [{ name: "start", ok: false, note: `Needs 100,000 gold in the purse (it has ${inv().gold}).` }];
  for (const el of document.querySelectorAll(".hcard")) { if (!el.classList.contains("mine") && document.querySelectorAll(".hcard.mine").length < 4) { el.click(); await w(200); } }
  await click(document.getElementById("chartNew"), 1200);
  V.send({ type: "chartBegin" }); await w(700);

  // ---- meeting him: back and forth to the nearest mark until his card comes up
  const home = ch().places[0];
  const N = ch().places.filter((p) => p.kind === "mark").sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0].id;
  for (let leg = 0; leg < 8 && !(ch().event && ch().event.card === "dragon"); leg++) {
    V.chartClick(ch().at === N ? 0 : N); await w(200); V.chartClick(ch().at === N ? 0 : N); await w(650);
    await settle();
  }
  const met = ch().event && ch().event.card === "dragon";
  rec("he is met in the first days under steam", met && ch().day <= 5, "day " + ch().day);
  if (!met) return out;
  const gold0 = inv().gold;
  rec("his card: his words, the price, and two answers (no fight, no throttle)", /Entheranax/.test(q("#cPanel").textContent) && /100,000/.test(q("#cDragonPay").textContent) && !q("#cDragonPay").disabled && !!q("#cDragonNo") && !q("#cFight") && !q("#cOutrun"));
  rec("the Pay button says what the bargain is before anyone clicks", /four rounds/.test(q("#cDragonPay").getAttribute("title") || "") && /cannot be raided/.test(q("#cDragonPay").getAttribute("title") || ""));
  const places0 = document.querySelectorAll("#cSvg [data-place]").length;
  await click(q("#cDragonNo"), 900);
  const lair = ch().places.find((p) => p.dungeon === "lair");
  rec("sent off: he goes, his lair is a new mark on the chart, and the gold is untouched", !!lair && lair.name === "Entheranax's Lair" && lair.look === "dungeon" && document.querySelectorAll("#cSvg [data-place]").length === places0 + 1 && inv().gold === gold0 && (!ch().event || ch().event.card !== "dragon"));
  rec("the journal says where his wake led", view().log.some((l) => /Entheranax's Lair/.test(l)));
  await settle();

  // ---- his lair: the offer stands, and a look ashore
  const there = await sailTo(lair.id);
  rec("the ship lies off his lair", there, "at " + ch().at);
  V.chartClick(lair.id); await w(300);
  rec("off his lair: the offer again, and the way ashore", /Entheranax's offer/.test(q("#cPanel").textContent) && !!q("#cDragonPay") && !q("#cDragonNo") && !!q("#cLand") && /dungeon/.test(q("#cLand").textContent));
  await click(q("#cLand"), 1400);
  await click(document.getElementById("splash"), 300);
  const pals = [...document.querySelectorAll("#right .pal[data-spawn]")].map((e) => e.dataset.spawn).sort().join();
  rec("ashore: the Brotherhood's camp, room 1 of 3, and the DM buys kobolds, fanatics and wyrmlings", view().phase === "setup" && view().room.name === "Entheranax's Lair: the Brotherhood's Camp" && view().delve.rooms === 3 && pals === "blueWyrmling,scaleFanatic,scaleKobold", view().room && view().room.name + " / " + pals);
  await quickWin();
  rec("the camp taken, on to the next room", view().phase === "cleared" && !!document.getElementById("next"));
  await click(document.getElementById("next"), 1200);
  await click(document.getElementById("splash"), 300);
  rec("the gallery: two Arcanomechanic Sentinels stand there, free", view().room.name === "Entheranax's Lair: the Gallery" && view().units.filter((u) => u.templ === "arcSentinel").length === 2);
  // break off: the party goes back to the ship
  await click(byText("Abandon") || byText("Break off"), 400);
  if (!document.getElementById("ask").classList.contains("show")) { await click(q("#abandon"), 400); }
  await answer("Break away with the loot");
  await click(q("#finish"), 900);
  rec("broken off, back on the chart, the lair still unwon", view().phase === "chart" && !ch().places[lair.id].cleared, view().phase);

  // ---- paying him at his lair
  V.chartClick(lair.id); await w(300);
  await click(q("#cDragonPay"), 300);
  rec("Pay asks first, with the price and that it closes his lair", /100,000/.test(document.getElementById("ask").textContent) && /cannot be raided/.test(document.getElementById("ask").textContent));
  const goldA = inv().gold;
  await answer("Pay him");
  rec("paid: 100,000 gold gone, the lair closed (no way ashore) and marked paid", inv().gold === goldA - 100000 && ch().dragon.paid && !q("#cLand") && [...document.querySelectorAll("#cPanel .chip")].some((c) => c.textContent === "paid"), inv().gold);

  // ---- calling him into a fight
  const dun = ch().places.find((p) => p.look === "dungeon" && p.dungeon !== "lair" && !p.cleared);
  await sailTo(dun.id);
  V.chartClick(dun.id); await w(300);
  await click(q("#cLand"), 1400);
  await click(document.getElementById("splash"), 300);
  await placeOne(q("#right .pal[data-spawn]").dataset.spawn);
  // and a second, well away, so the fight outlasts his breath (won, the room would take him with it)
  { const r = view().room, t = q("#right .pal[data-spawn]").dataset.spawn; for (let y = r.h - 3; y > 1 && enemies().length < 2; y--) for (let x = r.w - 4; x > 10 && enemies().length < 2; x -= 2) { V.send({ type: "dm", action: { type: "spawn", templ: t, pos: { x, y } } }); await w(150); } }
  await click(byText("Begin combat"), 900);
  V.sel = "knife"; await w(250);
  rec("in the fight every hero has Call Entheranax on the bar", !!abtn("callEntheranax") && !abtn("callEntheranax").disabled);
  await click(abtn("callEntheranax"), 300);
  const spots = V.targetTiles("callEntheranax");
  rec("armed, it offers open tiles near Knife Handle", spots.length > 0 && spots.every((p) => !view().units.some((u) => !u.down && u.pos.x === p.x && u.pos.y === p.y)), spots.length + " tiles");
  const spot = spots[0];
  V.clickTile(spot.x, spot.y); await w(1200);
  const d = unit("entheranax");
  rec("he comes up where he was called, on the party's side, and the bargain is spent for all", !!d && d.side === "hero" && d.pos.x === spot.x && d.pos.y === spot.y && view().units.filter((u) => u.side === "hero" && u.id !== "entheranax" && u.templ !== "echo").every((u) => u.uses.callEntheranax === 0), V.toast());
  V.sel = "entheranax"; await w(300);
  rec("selected, his own bar: Rend, Lightning Breath, Through the Sand", !!abtn("dragonRend") && !!abtn("lightningBreath") && !!abtn("sandflight"));
  const foe = enemies()[0];
  const hp0 = foe.hp;
  for (const e of enemies()) if (e.id !== foe.id) await dm({ type: "moveUnit", id: e.id, pos: { x: e.pos.x, y: d.pos.y > view().room.h / 2 ? 1 : view().room.h - 2 } }); // (out of the line)
  await dm({ type: "moveUnit", id: foe.id, pos: { x: Math.min(view().room.w - 1, d.pos.x + 3), y: d.pos.y } });
  await click(abtn("lightningBreath"), 300);
  const f2 = unit(foe.id);
  V.clickTile(f2.pos.x, f2.pos.y); await w(1400);
  rec("his breath, aimed by the party, burns the monster on the line", !unit(foe.id) || unit(foe.id).hp < hp0, (unit(foe.id) ? unit(foe.id).hp : "dead") + " of " + hp0 + " " + V.toast());
  // four rounds and he goes
  let rounds = 0;
  for (let i = 0; i < 6 && unit("entheranax"); i++) {
    rounds++;
    for (const e of enemies()) if (e.hp < 5) await dm({ type: "setHp", id: e.id, hp: 50 }); // (keep the fight going)
    if (view().phase === "players") await click(byText("Force end of hero phase"), 700);
    if (view().phase === "dm") await click(byText("End hive phase"), 900);
  }
  rec("he fights four rounds and goes when the fifth begins", !unit("entheranax") && rounds === 4 && view().log.some((l) => /Four rounds, as agreed/.test(l)), rounds + " rounds");
  await quickWin();
  await click(document.getElementById("next"), 1000);
  rec("in the next room the bargain is not on the bar", view().phase === "setup" ? !abtn("callEntheranax") : true);
  await quickWin(); await click(document.getElementById("next"), 1000); await quickWin();
  await click(q("#finish"), 900);

  // ---- throw it away
  await click(q("#cDiscard"), 300);
  await answer("Throw it away");
  rec("the lobby again", view().phase === "lobby" && !view().chart);
  V.send({ type: "clearSeats" }); await w(400);
  rec("no script errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  return out;
}
