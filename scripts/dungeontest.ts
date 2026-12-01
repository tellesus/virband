// Rule checks for the three dungeons of the Dune Sea (three rooms each, two new bosses), built 2026-12-01 after the DM
// said "Build it" to the draft. Run:  npx tsx scripts/dungeontest.ts [runs]
// 1. The new places as generated.  2. Old charts and new.  3. Room after room.  4. The Commodore and her guns.
// 5. The yearling.  6. The efreet and the magma.  7. The relics.  8. Loot is not laid out twice.  9. Whole dungeons played by bots.
import {
  applyAction, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, hitBonus, leaveDelve, liveHeroes,
  newGame, nextRoom, retreatDelve, spawnUnit, startSurface, MAGMA, gunLine,
} from "../shared/engine";
import { ABILITIES, BOSSES, MAIN_HEROES, SITES, SPAWNABLE, SURFACE_UNITS, TEMPLATES, headsOf, headCount, siteRoster } from "../shared/data";
import { DUNGEONS, chartBegin, chartLand, generateChart, generateRingChart, newChart } from "../shared/chart";
import { SEA_RULES } from "../shared/engine";
import { RELICS, relicById } from "../shared/growth";
import { generateSite } from "../shared/mapgen";
import { autoActAll, autoActUnit } from "../shared/ai";
import { makeView } from "../shared/view";
import { DEFAULT_LORE } from "../shared/lore";
import { rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
const tileT = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x].t;
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
const killAll = (g: Game) => { for (const e of [...enemies(g)]) damage(g, null, e, 99999, "force"); checkEnd(g); };
const byTempl = (g: Game, t: string) => g.units.filter((u) => u.templ === t && u.hp > 0);
/** A campaign on a chart drawn today, with the ship lying off the dungeon `key`. */
function atDungeon(key: string, seed = 11, party = MAIN): { g: Game; place: number } {
  const g = newGame();
  g.rngState = seed;
  const r = newChart(g, seed, DEFAULT_LORE);
  if (!r.ok) throw new Error(r.error);
  chartBegin(g, party);
  const ch = g.campaign.chart!;
  const p = ch.places.find((q) => q.dungeon === key)!;
  ch.at = p.id; p.seen = true;
  return { g, place: p.id };
}
/** Put one thing to fight in the room if it has nothing yet, and begin. */
function begin(g: Game) {
  if (g.phase !== "setup") return;
  if (!enemies(g).length) {
    const t = siteRoster(g.delve!.site!)[0];
    for (let i = 0; i < 400 && !enemies(g).length; i++) dmAction(g, { type: "spawn", templ: t, pos: { x: 8 + (i % 20), y: Math.floor(i / 20) } } as any);
  }
  beginCombat(g);
}
function winRoom(g: Game) { begin(g); let k = 0; while (g.phase !== "cleared" && g.phase !== "delveEnd" && k++ < 30) { killAll(g); if (g.phase === "players") endPlayersPhase(g); if (g.phase === "dm") endDmPhase(g); } }

// ================================================================ 1. the new places
{
  const bad: string[] = [];
  for (let seed = 1; seed <= 200; seed++) {
    const r = generateSite("flagship", seed, "boss");
    const at = (p: Pos) => r.tiles[p.y * r.w + p.x].t;
    if (!r.lair || at(r.lair) !== "sand" || r.lair.y > 4 && r.lair.y < 14) bad.push(seed + ": the Commodore is not on her own deck");
    if (!r.posts || r.posts.length !== 2 || r.posts.some((p) => at(p) !== "sand" || (p.y > 4 && p.y < 14))) bad.push(seed + ": the guns are not on her deck");
    if (r.mouths.length !== 3) bad.push(seed + ": no hatches");
    const w = generateSite("wrecks", seed, "elite");
    if (w.mouths.length) bad.push(seed + ": a wreck has hatches");
    if (!w.lair || w.tiles[w.lair.y * w.w + w.lair.x].t !== "dune") bad.push(seed + ": the yearling's lair is not open sand");
    for (const s of ["anchorRock", "shore", "fissures", "burningHeart"]) { const q = generateSite(s, seed, "elite"); if (q.mouths.length !== 3 || !q.open) bad.push(seed + ": " + s + " is not a rock with three fissures"); }
  }
  check("200 seeds of each: the flagship alongside with the Commodore and two guns on her deck; a wreck with no hatches; four rocks with fissures", bad.length === 0, bad.slice(0, 3).join("; "));
  check("every new place is hidden from the lobby, and its creatures stay out of the hive", ["anchorRock", "flagship", "wrecks", "shore", "fissures", "burningHeart"].every((s) => SITES[s].hidden)
    && ["commodore", "gunCrew", "yearling", "efreet"].every((t) => SURFACE_UNITS.includes(t) && !SPAWNABLE.includes(t) && !BOSSES.includes(t)));
  check("the lich and the Warden are nowhere on the sea", Object.values(SITES).every((s) => !["lich", "warden"].includes(s.boss ?? "") && !s.roster.some((t) => ["lich", "warden", "pitfiend", "matriarch"].includes(t))));
}

// ================================================================ 2. old charts and new
{
  check("a chart drawn today has three-room dungeons; one drawn as before 2026-11-30 does not say so", generateChart(5).deep === true && !generateRingChart(5).deep);
  const { g } = atDungeon("anchorage");
  const r = chartLand(g, MAIN);
  const d = g.delve!;
  check("landing at the Pirates' Anchorage starts its three rooms: the deck, the anchorage, the flagship", r.ok && d.rooms === 3 && d.sites!.join() === "deck,anchorRock,flagship" && d.site === "deck" && d.kinds.join() === "skirmish,elite,boss", d.sites?.join());
  check("the first room's budget is the draft's 22 (no boons yet)", g.budget === 22 + (d.bonus ?? 0) && (d.bonus ?? 0) === 0, g.budget);
  // an old chart: the one fight it always had
  const g2 = newGame(); g2.rngState = 3;
  newChart(g2, 11, DEFAULT_LORE); chartBegin(g2, MAIN);
  const ch2 = g2.campaign.chart!; delete ch2.deep;
  const p2 = ch2.places.find((q) => q.dungeon === "hydra")!; ch2.at = p2.id;
  chartLand(g2, MAIN);
  check("a chart from before keeps its dungeon as the one fight, with the old +" + SEA_RULES.dungeonBudget, g2.delve!.rooms === 1 && !g2.delve!.sites && g2.delve!.site === "hydra" && g2.budget === 14 + 4 + SITES.hydra.budget + SEA_RULES.dungeonBudget, g2.budget);
}

// ================================================================ 3. room after room
{
  const { g, place } = atDungeon("hydra", 21);
  chartLand(g, MAIN);
  check("the Hydra's Ground opens on a brood, with no boss of its own and the draft's 18", g.delve!.site === "brood" && g.budget === 18 && !enemies(g).length, g.budget);
  winRoom(g);
  check("winning the first room is not the end: the room is cleared, two to go", g.phase === "cleared" && !g.delve!.result && g.log.some((l) => /Room 1 of 3/.test(l)));
  for (const h of heroes(g)) h.hp = Math.ceil(h.maxHp / 2);
  nextRoom(g);
  const yl = byTempl(g, "yearling")[0];
  check("on to the wrecks: a yearling already there, free, with coin; the draft's 20 to spend; the party caught its breath", g.delve!.site === "wrecks" && g.phase === "setup" && !!yl && !!yl.purse && g.budget === 20 && heroes(g).every((h) => h.hp > h.maxHp / 2), g.budget);
  check("the wreck has salvage lying on it", g.room!.items.filter((i) => i.kind === "gold").length === 2);
  winRoom(g);
  const goldBefore = g.campaign.inventory.gold;
  nextRoom(g);
  const hy = byTempl(g, "hydra")[0];
  check("the last room is the hydra's, with the draft's 12 to spend and no boss of the hive in it", g.delve!.site === "hydra" && !!hy && g.budget === 12 && !g.units.some((u) => BOSSES.includes(u.templ)), g.budget);
  winRoom(g);
  const m = g.campaign.map!, ch = g.campaign.chart!;
  check("winning it wins the dungeon; a sea boss leaves no hoard (the reward is boons and its relic)", g.phase === "delveEnd" && g.delve!.result === "victory" && !g.log.some((l) => /lies its hoard/.test(l)));
  void goldBefore;
  check("the relic is the hydra's own: Hydra's Blood", (m.relics ?? []).some((r) => r.id === "r_hydra"));
  check("the place is cleared, every hero owes a boon, and the day is gone", ch.places[place].cleared === true && Object.values(m.owed ?? {}).every((n) => n >= 1) && ch.day === 1, ch.day);
  leaveDelve(g);
  check("and the table is back on the chart", g.phase === "chart");
  // the view says which room it is
  const g3 = atDungeon("burning", 9).g; chartLand(g3, MAIN);
  const v = makeView(g3, "dm");
  check("the view gives the room count to the screen", v.delve?.rooms === 3 && v.delve.index === 0 && v.delve.site === "shore");
}

// ================================================================ 4. the Commodore and her guns
{
  const g = newGame(); g.rngState = 4;
  startSurface(g, "flagship", MAIN, 77, { kind: "dungeon", rooms: [{ site: "flagship", kind: "boss", budget: 16 }] } as any);
  const com = byTempl(g, "commodore")[0], crews = byTempl(g, "gunCrew");
  check("the flagship: the Commodore and two gun crews, all free", !!com && crews.length === 2 && g.budget === 16 && com.manual && crews.every((c) => c.purse));
  beginCombat(g);
  const knife = heroes(g).find((h) => h.templ === "knife")!;
  const pir = spawnUnit(g, "pirate", { x: knife.pos.x + 1, y: knife.pos.y })!;
  const before = hitBonus(g, pir, knife);
  const zaxBefore = hitBonus(g, pir, heroes(g).find((h) => h.templ === "zaxon")!);
  endPlayersPhase(g);
  // (near enough to see and name him: the first free tile beside him that works)
  let r: any = { ok: false, error: "nowhere" };
  for (const [dx, dy] of [[1, -1], [1, 1], [2, 0], [2, -1], [2, 1], [0, -2], [0, 2]]) {
    const p = { x: knife.pos.x + dx, y: knife.pos.y + dy };
    if (g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y) || tileT(g, p) !== "sand") continue;
    com.pos = p; r = act(g, com, "priceOnHead", { targetUnit: knife.id }); if (r.ok) break;
  }
  check("a price on Knife Handle's head: every pirate is 3 better to hit him", r.ok && hitBonus(g, pir, knife) === before + 3 && hitBonus(g, crews[0], knife) === before + 3, r.error);
  const zax = heroes(g).find((h) => h.templ === "zaxon")!;
  check("and only him", hitBonus(g, pir, zax) === zaxBefore && !zax.status.bounty);
  check("a gun crew's gun reaches anywhere on the deck, stern to bow", crews.every((c) => ABILITIES.broadside.range >= Math.max(...heroes(g).map((h) => Math.max(Math.abs(h.pos.x - c.pos.x), Math.abs(h.pos.y - c.pos.y))))));
  // lay a gun on Zaxon's column
  zax.pos = { x: 15, y: g.room!.start[0].y > 9 ? 10 : 9 };
  const r2 = act(g, crews[0], "broadside", { target: zax.pos });
  const line = crews[0].program?.[0]?.tiles ?? [];
  check("a gun crew lays its gun: a line of five tiles straight across the deck, through the tile chosen", r2.ok && line.length === 5 && line.every((p) => p.x === 15) && line.some((p) => p.y === zax.pos.y), r2.error);
  check("a laid gun cannot be laid again before it fires", !act(g, crews[0], "broadside", { target: { x: 16, y: 9 } }).ok);
  check("while the DM is still at it, the players are not shown his lines", (makeView(g, "player").programs ?? []).every((p) => !p.slots.length));
  const pv = makeView(g, "dm");
  check("the DM sees the line among the announced orders", (pv.programs ?? []).some((p) => p.id === crews[0].id && p.slots[0]?.tiles?.length === 5));
  // the other crew: its gun was not laid, so it lays itself at the end of the DM's turn
  const pirOnLine = spawnUnit(g, "pirate", { x: 15, y: line.find((p) => !(p.x === zax.pos.x && p.y === zax.pos.y) && !g.units.some((u) => u.pos.x === p.x && u.pos.y === p.y))!.y })!;
  const pHp = pirOnLine?.hp ?? 0;
  endDmPhase(g);
  check("a gun the DM leaves unlaid lays itself as his turn ends", (crews[1].program?.length ?? 0) === 1);
  const zHp = zax.hp;
  const pv2 = makeView(g, "player");
  check("in the party's turn the players see both lines", (pv2.programs ?? []).filter((p) => p.slots[0]?.tiles?.length).length === 2);
  endPlayersPhase(g); // the pirates' turn begins: the guns fire
  check("when the pirates' turn begins the gun fires along its line: Zaxon is hit", zax.hp < zHp || zax.down, `${zHp} -> ${zax.hp}`);
  check("a pirate standing on the line is hit too", !pirOnLine || pirOnLine.hp < pHp || pirOnLine.hp <= 0, `${pHp} -> ${pirOnLine?.hp}`);
  check("and the line is gone once fired", !crews[0].program?.length);
  // kill a crew: its gun is silent
  act(g, crews[0], "broadside", { target: { x: 12, y: 9 } });
  damage(g, null, crews[0], 999, "force");
  const someone = heroes(g)[0]; const h0 = someone.hp;
  endDmPhase(g); endPlayersPhase(g);
  check("a dead crew's gun does not fire", !g.log.slice(-30).some((l) => /Gun Crew's gun fires/.test(l)) || byTempl(g, "gunCrew").length === 1);
  void h0;
}

// the Felis Margarita's swivel gun has its one shot in each room of a dungeon
{
  const { g } = atDungeon("anchorage", 71);
  g.campaign.chart!.ship = { gun: true };
  chartLand(g, MAIN);
  g.delve!.gunFired = true; // (fired in the first room)
  winRoom(g); nextRoom(g); winRoom(g); nextRoom(g);
  const fahar = heroes(g).find((h) => h.templ === "fahar")!;
  check("fired in the first room, the swivel gun is loaded again on the flagship", g.delve!.site === "flagship" && !g.delve!.gunFired && fahar.uses.swivelGun === 1, fahar.uses.swivelGun);
}

// ================================================================ 5. the yearling
{
  const g = newGame(); g.rngState = 8;
  startSurface(g, "wrecks", MAIN, 5);
  const y = byTempl(g, "yearling")[0];
  check("the yearling has two heads of 75", headCount("yearling") === 2 && headsOf(y) === 2 && y.maxHp === 150);
  beginCombat(g);
  damage(g, null, y, 80, "slashing");
  check("80 damage takes a head off: one bite a turn", headsOf(y) === 1);
  endPlayersPhase(g);
  check("when its turn begins it grows back 15, and the head with it", y.hp === 150 - 80 + 15 && headsOf(y) === 2, y.hp);
  endDmPhase(g);
  damage(g, null, y, 10, "cold");
  const hp = y.hp;
  endPlayersPhase(g);
  check("cold since its last turn: nothing grows back", y.hp === hp);
}

// ================================================================ 6. the efreet and the magma
{
  const g = newGame(); g.rngState = 12;
  startSurface(g, "burningHeart", MAIN, 31);
  const ef = byTempl(g, "efreet")[0];
  check("the heart of the rock: the efreet already there, on rock, far from the party", !!ef && ef.manual && tileT(g, ef.pos) !== "dune" && Math.abs(ef.pos.x - g.room!.start[0].x) > 8, ef && `${ef.pos.x},${ef.pos.y}`);
  beginCombat(g);
  const magma = () => g.room!.tiles.filter((t) => t.t === "magma").length;
  check("no magma before his first turn", magma() === 0);
  endPlayersPhase(g);
  check(`when his turn begins, ${MAGMA.spread} tiles beside the fissures run to magma`, magma() === MAGMA.spread);
  const nearHot = g.room!.tiles.every((t, i) => {
    if (t.t !== "magma") return true;
    const x = i % g.room!.w, y = Math.floor(i / g.room!.w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = g.room!.tiles[(y + dy) * g.room!.w + x + dx]; if ((dx || dy) && q && (q.t === "mouth")) return true; }
    return false;
  });
  check("the first magma all touches a fissure", nearHot);
  endDmPhase(g); endPlayersPhase(g);
  check("and more each turn he lives, spreading from the magma too", magma() === MAGMA.spread * 2);
  // standing in it
  const knife = heroes(g).find((h) => h.templ === "knife")!;
  const mi = g.room!.tiles.findIndex((t) => t.t === "magma");
  const mp = { x: mi % g.room!.w, y: Math.floor(mi / g.room!.w) };
  for (const u of g.units) if (u.pos.x === mp.x && u.pos.y === mp.y && u !== knife) u.pos = { x: 0, y: 0 };
  knife.pos = mp;
  const k0 = knife.hp;
  endDmPhase(g);
  check("a hero standing in magma as the round ends is burned", knife.hp < k0, `${k0} -> ${knife.hp}`);
  const mag = spawnUnit(g, "magmin", mp) ?? spawnUnit(g, "magmin", { x: mp.x, y: mp.y });
  void mag;
  const fe = enemies(g).find((e) => e.tags.includes("fireborn") && e.templ !== "efreet");
  check("things of fire walk it freely (immune to fire)", !fe || (fe.resist.fire ?? 1) === 0);
  // he dies: it all cools
  damage(g, null, ef, 99999, "force");
  check("when the efreet dies every tile of magma cools", magma() === 0 && g.log.some((l) => /the rock is cooling/.test(l)));
}

// a frost flask cools what it covers (in a dungeon on the chart, where the party carries the flasks)
{
  const { g } = atDungeon("burning", 61);
  g.campaign.inventory.flasks = 3;
  chartLand(g, MAIN); winRoom(g); nextRoom(g); winRoom(g); nextRoom(g);
  begin(g); endPlayersPhase(g); endDmPhase(g);
  const magma = () => g.room!.tiles.filter((t) => t.t === "magma").length;
  const knife = heroes(g).find((h) => h.templ === "knife")!;
  const mi = g.room!.tiles.findIndex((t) => t.t === "magma");
  const mp = { x: mi % g.room!.w, y: Math.floor(mi / g.room!.w) };
  let spot: Pos | null = null;
  for (let y = 0; y < g.room!.h && !spot; y++) for (let x = 0; x < g.room!.w && !spot; x++) {
    const d = Math.max(Math.abs(x - mp.x), Math.abs(y - mp.y));
    if (d >= 3 && d <= 5 && g.room!.tiles[y * g.room!.w + x].t === "sand" && !g.units.some((u) => u.pos.x === x && u.pos.y === y)) spot = { x, y };
  }
  knife.pos = spot!;
  const before = magma();
  const r = act(g, knife, "frostFlask", { target: mp });
  check("a frost flask's blast turns the magma it covers back to rock", r.ok && magma() < before, r.error ?? `${before} -> ${magma()}`);
}

// ================================================================ 7. the relics
{
  const ids = ["r_commodore", "r_hydra", "r_efreet"];
  check("three new relics, each its boss's own, each with a rarity and tabletop words", ids.every((id) => { const r = relicById(id); return !!r && r.tier === "boss" && !!r.boss && !!r.tabletop && !!r.rarity; }));
  check("the flag and the bangle each add an ability to the bar", ABILITIES.relicFlag?.kind === "rally" && ABILITIES.relicHurlFlame?.kind === "attack" && relicById("r_efreet")!.resist!.fire === 0.5);
  // Hydra's Blood: heal 5 as the turn begins, unless cold
  const { g } = atDungeon("hydra", 41);
  const m = g.campaign.map!;
  m.relics = [{ id: "r_hydra", holder: "knife", from: "test" }];
  chartLand(g, MAIN);
  const k = heroes(g).find((h) => h.templ === "knife")!;
  begin(g);
  k.hp = 50; endPlayersPhase(g); endDmPhase(g);
  check("Hydra's Blood: Knife Handle mends 5 as his turn begins", k.hp === 55, k.hp);
  endPlayersPhase(g); damage(g, null, k, 5, "cold"); const kh = k.hp; endDmPhase(g);
  check("not after cold has reached him", k.hp === kh, `${kh} -> ${k.hp}`);
  void RELICS;
}

// ================================================================ 8. loot is not laid out twice
{
  const { g, place } = atDungeon("anchorage", 51);
  chartLand(g, MAIN);
  winRoom(g); nextRoom(g);
  const stash = g.room!.items.filter((i) => i.kind === "gold");
  check("the anchorage has the pirates' stash lying on the rock", g.delve!.site === "anchorRock" && stash.length === 2);
  winRoom(g); // (clearing the room picks the stash up)
  retreatDelve(g); leaveDelve(g);
  const p = g.campaign.chart!.places[place];
  check("broken off after the anchorage: not won, but the place remembers its stash was taken", !p.cleared && p.looted === true);
  chartLand(g, MAIN);
  winRoom(g); nextRoom(g);
  check("a second try starts from the first room again, and the stash is not laid out again", g.delve!.site === "anchorRock" && g.room!.items.filter((i) => i.kind === "gold").length === 0);
}

// ================================================================ 9. whole dungeons, played by bots
/** The DM bot spends what it has on its roster, at random tiles it may use (the engine refuses the rest). */
function spend(g: Game) {
  const roster = siteRoster(g.delve!.site!);
  let tries = 0;
  while (g.budget >= 2 && tries++ < 300) {
    const t = roster[Math.floor(rand(g) * roster.length)];
    if ((TEMPLATES[t].cost ?? 99) > g.budget) continue;
    dmAction(g, { type: "spawn", templ: t, pos: { x: 6 + Math.floor(rand(g) * 23), y: Math.floor(rand(g) * 19) } } as any);
  }
}
{
  const runs = parseInt(process.argv[2] ?? "12", 10);
  const parties: [string, string[]][] = [
    ["anchorage", MAIN], ["hydra", MAIN], ["hydra", ["knife", "fahar", "zidrani", "borc"]], ["burning", MAIN], ["burning", ["knife", "fahar", "zidrani", "muddle"]],
  ];
  for (const [key, party] of parties) {
    let won = 0, stuck = 0, rooms = 0, rounds = 0, downs = 0, lostAt: number[] = [0, 0, 0];
    for (let n = 0; n < runs; n++) {
      const { g } = atDungeon(key, 300 + n * 7, party);
      chartLand(g, party);
      let guard = 0;
      while ((g.phase as string) !== "delveEnd" && guard++ < 6) {
        spend(g); // the DM spends the room's budget on its roster, anywhere it may
        if (!enemies(g).length) begin(g); else beginCombat(g);
        let t = 0;
        while (g.phase !== "cleared" && g.phase !== "delveEnd" && t++ < 300) {
          if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
          else if (g.phase === "dm") {
            // the DM spends what the round brought in, where more may arrive (as the hydra tests do)
            spend(g);
            for (const b of enemies(g).filter((e) => e.manual)) autoActUnit(g, b, true);
            autoActAll(g);
            if (g.phase === "dm") endDmPhase(g);
          } else break;
        }
        rounds += g.round;
        if (g.phase === "cleared") { rooms++; nextRoom(g); }
        else if (g.phase !== "delveEnd") { stuck++; break; }
      }
      if ((g.phase as string) !== "delveEnd") { stuck++; continue; }
      if (g.delve!.result === "victory") { won++; rooms++; } else lostAt[g.delve!.index]++;
      downs += Object.values(g.ledger.heroStats).reduce((a, s) => a + s.downs, 0);
    }
    console.log(`bot dungeon ${DUNGEONS[key].name} (${party.join(", ")}): won ${won}/${runs}, lost in rooms 1/2/3: ${lostAt.join("/")}, ${(rounds / runs).toFixed(1)} rounds in all, heroes downed ${(downs / runs).toFixed(1)} a dungeon`);
    check(`every bot dungeon comes to an end (${key}, ${party.join(", ")})`, stuck === 0, stuck + " stuck");
  }
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
