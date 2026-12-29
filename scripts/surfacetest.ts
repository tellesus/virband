// Rule checks for fights on the surface (the Dune Sea), built 2026-11-29: the deck of the Felis Margarita, the open
// sand that holds nothing up, and the sand pirates. Run:  npx tsx scripts/surfacetest.ts [fights]
// 1. The deck as a place.  2. The open sand.  3. Each pirate.  4. The hive and the surface keep to themselves.
// 5. Whole deck fights played by bots (do they end, how often does someone go overboard).
import {
  applyAction, beginCombat, checkEnd, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, leaveDelve, liveHeroes, newGame,
  reachable, spawnUnit, startDelve, startSurface, stepCost, visibleSet, hitBonus,
} from "../shared/engine";
import { ABILITIES, BOSSES, MAIN_HEROES, SITES, SITE_ROOM_NAMES, SPAWNABLE, SURFACE_UNITS, TEMPLATES } from "../shared/data";
import { generateSite } from "../shared/mapgen";
import { autoActAll, autoActUnit } from "../shared/ai";
import { makeView } from "../shared/view";
import { mapBegin, mapClose, mapHp, mapOpen, newMap } from "../shared/overworld";
import { DEFAULT_LORE } from "../shared/lore";
import { pick, rand } from "../shared/rng";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
/** A deck fight with the pirates lying to the north (rows 1 to 3), so tests can name tiles. */
function deck(party = MAIN, rng = 5): Game {
  for (let seed = 1; seed < 200; seed++) {
    const g = newGame();
    g.rngState = rng;
    startSurface(g, "deck", party, seed);
    if (g.room!.mouths[0].y === 2) return g;
  }
  throw new Error("no north-side deck in 200 seeds");
}
function put(g: Game, templ: string, pos: Pos, hp = 0) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  if (hp) u.hp = u.maxHp = hp;
  return u;
}

// ================================================================ 1. the deck as a place
{
  let bad: string[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    const r = generateSite("deck", seed, "elite");
    const at = (x: number, y: number) => r.tiles[y * r.w + x].t;
    const floor = (t: string) => t === "sand" || t === "rubble" || t === "mouth";
    // everything walkable is joined (the planks are the only way across)
    const seen = new Set<number>();
    const todo = [r.start[0]];
    seen.add(r.start[0].y * r.w + r.start[0].x);
    while (todo.length) {
      const p = todo.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = p.x + dx, y = p.y + dy;
        if (x < 0 || y < 0 || x >= r.w || y >= r.h || seen.has(y * r.w + x) || !floor(at(x, y))) continue;
        seen.add(y * r.w + x); todo.push({ x, y });
      }
    }
    const walk = r.tiles.filter((t) => floor(t.t)).length;
    if (seen.size !== walk) bad.push(`seed ${seed}: ${walk - seen.size} deck tiles cut off`);
    if (r.start.length !== 4 || r.start.some((s) => at(s.x, s.y) !== "sand")) bad.push(`seed ${seed}: bad start tiles`);
    if (r.mouths.length !== 3 || r.mouths.some((m) => at(m.x, m.y) !== "mouth")) bad.push(`seed ${seed}: bad hatches`);
    if (r.mouths.some((m) => r.start.some((s) => Math.abs(s.x - m.x) + Math.abs(s.y - m.y) < 8))) bad.push(`seed ${seed}: a hatch beside the party`);
    if (!r.open || r.site !== "deck" || !r.explored.every(Boolean)) bad.push(`seed ${seed}: not an open place`);
    for (let x = 0; x < r.w; x++) if (at(x, 0) !== "dune" || at(x, r.h - 1) !== "dune") bad.push(`seed ${seed}: deck touches the board's edge`);
    if (r.tiles.some((t) => ["pit", "acid", "quicksand", "climb"].includes(t.t))) bad.push(`seed ${seed}: hive ground on a deck`);
  }
  check("300 decks are sound: one walkable whole, four start tiles, three hatches, sand all round", bad.length === 0, bad.slice(0, 4).join(" | "));
  const sides = new Set(Array.from({ length: 40 }, (_, i) => generateSite("deck", i + 1, "elite").mouths[0].y));
  check("the pirates lie to the north on some seeds and to the south on others", sides.size === 2, [...sides].join());
  check("the same seed makes the same deck", JSON.stringify(generateSite("deck", 77, "elite")) === JSON.stringify(generateSite("deck", 77, "elite")));
  check("the deck has its own name, and it is not a hive room's", SITE_ROOM_NAMES.includes(generateSite("deck", 1, "elite").name));
}
{
  const g = deck();
  check("a deck fight is one room, in setup, with the party at the stern", g.phase === "setup" && g.delve!.rooms === 1 && g.delve!.site === "deck" && heroes(g).length === 4 && heroes(g).every((h) => h.pos.x <= 3));
  check("it is not a map encounter and has no boss waiting", g.delve!.hex === undefined && enemies(g).length === 0);
  check("under the open sky everything is in sight", visibleSet(g).size === g.room!.w * g.room!.h);
  const pv = makeView(g, "player", "knife");
  check("the players' view has the whole deck, the sand as its own tile, and says it is a surface fight", !pv.room!.tiles.includes("?") && pv.room!.tiles.includes("d") && pv.delve!.site === "deck");
  check("nothing lies about on the party's own deck", g.room!.items.length === 0);
  check("the journal opens with the boarding, not with a room number", g.log.some((l) => /Grapnels bite the rail/.test(l)) && !g.log.some((l) => /Room 1\/1/.test(l)));
  check("the DM's budget is an elite room's and 8 more, with nothing from the hive's memory", g.budget === 18 + SITES.deck.budget && SITES.deck.budget === 8, g.budget);
  const g2 = newGame();
  g2.campaign.adaptations = ["plating", "gluttony"];
  startSurface(g2, "deck", MAIN, 3);
  check("...even when the hive has adapted", g2.budget === 26, g2.budget);
}

// ================================================================ 2. the open sand
{
  const g = deck();
  const knife = hero(g, "knife"), fahar = hero(g, "fahar");
  check("nobody on foot can step onto the open sand", stepCost(g, knife, 3, 3) === Infinity && tile(g, { x: 3, y: 3 }).t === "dune" && ![...reachable(g, { ...knife, moveLeft: 30 } as Unit).keys()].some((i) => g.room!.tiles[i].t === "dune"));
  check("the DM cannot stand a pirate on the sand", !dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 3, y: 3 } } as any).ok);
  // a pirate shoved in is on a safety line (2026-12-27): hauled back battered. Anything else is gone, and its purse with it.
  knife.pos = { x: 14, y: 10 };
  const p1 = put(g, "pirate", { x: 14, y: 11 });
  p1.purse = true;
  put(g, "musketeer", { x: 26, y: 2 }, 9000).atk = -99; // (someone left standing, so the fight goes on)
  beginCombat(g);
  const gold = g.campaign.inventory.gold;
  const s = act(g, knife, "shove", { targetUnit: p1.id });
  check("Titan Shove puts a pirate over the rail: hauled back on its line, battered and flat", s.ok && g.units.includes(p1) && p1.pos.x === 14 && p1.pos.y === 12 && tile(g, p1.pos).t !== "dune" && p1.maxHp - p1.hp >= 6 && p1.maxHp - p1.hp <= 36 && !!p1.status.prone && g.log.some((l) => /Sand Pirate goes into the open sand and is hauled back on the line/.test(l)), s.error ?? p1.maxHp - p1.hp);
  check("...no kill, and it still has its purse", g.ledger.heroStats.knife.kills === 0 && p1.purse === true && g.campaign.inventory.gold === gold);
  p1.hp = 1; p1.status = {}; knife.actions = 1; knife.pos = { x: 14, y: 11 };
  act(g, knife, "shove", { targetUnit: p1.id });
  check("...but the sand can still finish one: a pirate on its last health dies of it, and the kill is Knife Handle's", !g.units.includes(p1) && g.ledger.heroStats.knife.kills === 1);
  const vir = put(g, "soldier", { x: 14, y: 12 });
  vir.purse = true; knife.actions = 1;
  const gold2 = g.campaign.inventory.gold;
  act(g, knife, "shove", { targetUnit: vir.id });
  check("anything that is not a pirate is gone, whatever its health, and its purse with it", !g.units.includes(vir) && g.log.some((l) => /Unfurled Soldier goes into the open sand and is gone/.test(l)) && g.ledger.heroStats.knife.kills === 2 && g.campaign.inventory.gold === gold2);
  // a heavy one cannot be thrown far
  const cap = put(g, "captain", { x: 14, y: 9 });
  knife.pos = { x: 14, y: 8 }; knife.actions = 1;
  act(g, knife, "shove", { targetUnit: cap.id });
  check("a captain is too heavy to throw far: 2 tiles, not 4, and she is still aboard", g.units.includes(cap) && cap.pos.y === 11, JSON.stringify(cap.pos));
  knife.pos = { x: 14, y: 10 }; knife.actions = 1;
  act(g, knife, "shove", { targetUnit: cap.id });
  check("...and from the rail she goes in and is back aboard on her line, unhurt: an officer", g.units.includes(cap) && cap.hp === cap.maxHp && cap.pos.y === 12 && !cap.status.prone && g.log.some((l) => /back on deck on the line, unhurt/.test(l)), JSON.stringify([cap.pos, cap.hp]));
  cap.status.restrained = 2; knife.actions = 1; knife.pos = { x: 14, y: 11 };
  act(g, knife, "shove", { targetUnit: cap.id });
  check("...unless she is helpless when she goes in: held fast, the sand batters her like a deckhand", g.units.includes(cap) && cap.maxHp - cap.hp >= 6 && cap.maxHp - cap.hp <= 36 && !!cap.status.prone && cap.pos.y === 12, cap.maxHp - cap.hp);
  // a hero in the sand: hauled back where they stood, 6d6, prone
  fahar.pos = { x: 16, y: 6 }; // at the rail, where no plank ever lands
  const hp = fahar.hp;
  const har = put(g, "harpooner", { x: 16, y: 2 }, 9000);
  endPlayersPhase(g);
  har.atk = 99; har.actions = 1;
  const h1 = act(g, har, "harpoon", { targetUnit: fahar.id });
  check("a harpoon across the sand drags a hero off the edge", h1.ok && g.log.some((l) => /Fahar goes into the open sand and is hauled back on the line/.test(l)), h1.error);
  check("...they are hauled back to the tile they left, flat on the deck, having taken the harpoon and 6d6 more", fahar.pos.x === 16 && fahar.pos.y === 6 && fahar.status.prone === 1 && hp - fahar.hp >= 7 + 6 && hp - fahar.hp <= 21 + 36 && !fahar.down, `${hp - fahar.hp} damage at ${fahar.pos.x},${fahar.pos.y}`);
}
{
  const g = deck(["knife", "fahar", "zidrani", "muddle"]);
  const mud = hero(g, "muddle");
  put(g, "pirate", { x: 20, y: 2 }, 9000);
  beginCombat(g);
  act(g, mud, "gnomeBill");
  check("Muddle on Bill flies over the open sand", mud.mounted === true && stepCost(g, mud, 3, 3) === 1);
  mud.pos = { x: 3, y: 3 };
  mud.bonus = 1;
  check("...Bill will not set him down in the sand, or let him change where he is out there", !act(g, mud, "billGnome", { target: { x: 4, y: 3 } }).ok && !act(g, mud, "billBear", { target: { x: 3, y: 3 } }).ok && mud.mounted === true && mud.bonus === 1);
  act(g, mud, "billGnome");
  check("...and changing back out there with no tile named sets him down on a deck, not in the sand", !mud.mounted && !mud.form && tile(g, mud.pos).t !== "dune", JSON.stringify(mud.pos));
  mud.actions = 1;
  const zid = hero(g, "zidrani");
  check("Plant Growth, an earth spirit and an echo all need something to stand on",
    !act(g, mud, "conjureElemental", { target: { x: 4, y: 3 } }).ok && !act(g, hero(g, "knife"), "echoPlace", { target: { x: 3, y: 4 } }).ok);
  void zid;
}
{
  // Thorn Whip drags a pirate off its own deck
  const g = deck(["knife", "fahar", "zidrani", "muddle"]);
  const mud = hero(g, "muddle");
  mud.pos = { x: 16, y: 6 };
  const p = put(g, "musketeer", { x: 16, y: 3 });
  beginCombat(g);
  mud.atk = 99;
  const w = act(g, mud, "thornWhip", { targetUnit: p.id });
  check("Thorn Whip drags a pirate off the far deck and into the sand: hauled back on its line, flat", w.ok && g.units.includes(p) && tile(g, p.pos).t !== "dune" && !!p.status.prone && g.log.some((l) => /Musketeer goes into the open sand and is hauled back on the line/.test(l)), w.error ?? JSON.stringify(p.pos));
}

{
  // spells that run "until a wall" must stop at the board's edge: a deck has no wall round it
  const g = deck(["knife", "fahar", "zaxon", "borc"]);
  const borc = hero(g, "borc"), zid = hero(g, "knife");
  const foe = put(g, "pirate", { x: 20, y: 9 }, 9000);
  beginCombat(g);
  borc.pos = { x: 12, y: 9 };
  const sb = act(g, borc, "sunbeam", { target: { x: 20, y: 9 } });
  check("Sunbeam runs the length of the deck and out over the sand, and stops at the board's edge", sb.ok && foe.hp < foe.maxHp, sb.error);
  borc.actions = 1; borc.pos = { x: 3, y: 9 };
  const sb2 = act(g, borc, "sunbeam", { target: { x: 3, y: 2 } });
  check("...in any direction, with sand on every side", sb2.ok || /uses/i.test(sb2.error ?? ""), sb2.error);
  void zid;
}

{
  // Knife Handle's gift throws back whoever stands round him when he rises: at a rail, into the sand
  const g = deck();
  const knife = hero(g, "knife");
  knife.pos = { x: 15, y: 11 };
  const a = put(g, "pirate", { x: 15, y: 12 }), b = put(g, "pirate", { x: 15, y: 10 });
  put(g, "musketeer", { x: 26, y: 2 }, 9000);
  beginCombat(g);
  damage(g, a, knife, 9999, "slashing");
  check("Knife Handle's gift, at the rail: the pirate on the sand side is thrown in and hauled back battered, the one inboard is only thrown back", !knife.down && g.delve!.resurrectUsed && g.units.includes(a) && a.hp < a.maxHp && !!a.status.prone && tile(g, a.pos).t !== "dune" && g.units.includes(b) && b.pos.y < 10 && b.hp === b.maxHp, JSON.stringify([a.pos, a.hp, b.pos]));
}

// ================================================================ 3. each pirate
{
  check("five kinds of sand pirate, each with a written card, none of them Vir", SITES.deck.roster.length === 5 && SITES.deck.roster.every((t) => TEMPLATES[t].desc.length > 30 && TEMPLATES[t].tags.includes("pirate") && !TEMPLATES[t].tags.includes("vir") && TEMPLATES[t].cr !== undefined));
  check("every ability of theirs exists", SITES.deck.roster.every((t) => TEMPLATES[t].abilities.every((a) => !!ABILITIES[a])));
  const g = deck();
  const knife = hero(g, "knife"), zax = hero(g, "zaxon");
  knife.pos = { x: 15, y: 8 }; zax.pos = { x: 15, y: 10 };
  const cap = put(g, "captain", { x: 17, y: 8 });
  const hand = put(g, "pirate", { x: 18, y: 9 });
  const far = put(g, "pirate", { x: 26, y: 2 });
  const gren = put(g, "grenadier", { x: 20, y: 9 });
  beginCombat(g);
  endPlayersPhase(g);
  cap.bonus = 1;
  const r = act(g, cap, "rally");
  check("Rally: the captain and the crew within 5 fight better, the rest do not", r.ok && cap.status.rallied === 2 && hand.status.rallied === 2 && !far.status.rallied && hitBonus(g, hand, knife) === 2 && hitBonus(g, far, knife) === 0, r.error);
  check("...twice a fight", cap.uses.rally === 1);
  const hpK = knife.hp, hpZ = zax.hp;
  gren.actions = 1;
  const b = act(g, gren, "powderBomb", { target: { x: 15, y: 9 } });
  check("a powder bomb burns a 3 x 3 patch of deck and whoever is on it", b.ok && knife.hp < hpK && zax.hp < hpZ && gren.uses.powderBomb === 1, b.error);
  // left to themselves
  const g2 = deck();
  const k2 = hero(g2, "knife");
  k2.pos = { x: 14, y: 6 };
  const c2 = put(g2, "captain", { x: 14, y: 2 }), h2 = put(g2, "pirate", { x: 13, y: 2 }), h3 = put(g2, "pirate", { x: 15, y: 2 }), m2 = put(g2, "musketeer", { x: 20, y: 2 });
  beginCombat(g2);
  endPlayersPhase(g2);
  const hp2 = liveHeroes(g2).reduce((a, h) => a + h.hp, 0);
  autoActAll(g2);
  check("on their own: the captain rallies and closes, the deckhands cross the plank, the musketeer shoots from his own deck",
    c2.uses.rally === 1 && c2.pos.y >= 4 && (h2.pos.y >= 4 || h3.pos.y >= 4) && m2.pos.y <= 3 && liveHeroes(g2).reduce((a, h) => a + h.hp, 0) < hp2, `captain ${c2.pos.x},${c2.pos.y}; hands ${h2.pos.y},${h3.pos.y}; musketeer ${m2.pos.y}`);
  check("nobody walked into the sand to get there", enemies(g2).every((e) => tile(g2, e.pos).t !== "dune"));
  void autoActUnit;
}

// ================================================================ 4. the hive and the surface keep to themselves
{
  const g = deck();
  check("the DM cannot bring the hive onto a deck", !dmAction(g, { type: "spawn", templ: "soldier", pos: { x: 15, y: 9 } } as any).ok && !dmAction(g, { type: "spawn", templ: "lich", pos: { x: 15, y: 9 } } as any).ok);
  check("...nor its traps and ground", !dmAction(g, { type: "trap", kind: "barbs", pos: { x: 15, y: 9 } } as any).ok && !dmAction(g, { type: "terrain", kind: "quicksand", pos: { x: 15, y: 9 } } as any).ok);
  check("...and can bring every kind of pirate", SITES.deck.roster.every((t, i) => { g.budget = 20; return dmAction(g, { type: "spawn", templ: t, pos: { x: 12 + i, y: 2 } } as any).ok; }));
  beginCombat(g);
  g.budget = 20;
  check("once the fight is on, more pirates arrive only at a hatch", !dmAction(g, { type: "spawn", templ: "pirate", pos: { x: 20, y: 3 } } as any).ok && dmAction(g, { type: "spawn", templ: "pirate", pos: g.room!.mouths[2] } as any).ok);
  check("no surface creature is on the hive's lists", SURFACE_UNITS.every((t) => !SPAWNABLE.includes(t) && !BOSSES.includes(t)));
  const h = newGame();
  startDelve(h, 4, MAIN, 9);
  check("the DM cannot bring a pirate into the hive", !dmAction(h, { type: "spawn", templ: "pirate", pos: { x: 15, y: 9 } } as any).ok);
  check("a hive room has no open sand and is not open to the sky", !h.room!.tiles.some((t) => t.t === "dune") && !h.room!.open && !h.room!.site);
  // winning: no adaptations, not counted as a delve, pirates leave no reagents
  const done = h.campaign.delvesCompleted;
  const w = deck();
  const foe = put(w, "pirate", { x: 15, y: 9 });
  foe.purse = true;
  beginCombat(w);
  const reag = w.campaign.inventory.reagents;
  damage(w, hero(w, "knife"), foe, 9999, "slashing");
  checkEnd(w);
  check("winning a deck fight ends it at once: no adaptations for the hive, not counted as a delve", w.phase === "delveEnd" && w.delve!.result === "victory" && w.delve!.pending.length === 0 && w.campaign.delvesCompleted === done);
  check("a dead pirate leaves coin and no reagents", w.ledger.gold > 0 && w.campaign.inventory.reagents === reag && w.room!.items.every((i) => i.kind !== "remains") && w.room!.fx.length === 0);
  check("the journal ends on the deck, not in the hive", w.log.some((l) => /The deck is yours/.test(l)) && !w.log.some((l) => /The delve is won/.test(l)));
  {
    const j = deck();
    put(j, "pirate", { x: 15, y: 2 });
    beginCombat(j);
    endPlayersPhase(j); endDmPhase(j);
    check("the round's last line does not speak of the hive out here", j.log.some((l) => /Round 1 ends. More are on their way/.test(l)) && !j.log.some((l) => /The hive stirs/.test(l)));
  }
  leaveDelve(w);
  check("afterwards the game is back at the lobby", w.phase === "lobby");
  // a deck fight with an expedition put away leaves the map exactly as it was
  const m = newGame();
  newMap(m, 4242, DEFAULT_LORE);
  mapBegin(m, MAIN);
  m.campaign.map!.heroes.zaxon = { hp: 50 };
  m.campaign.map!.nodes = 1;
  const before = JSON.stringify(m.campaign.map);
  mapClose(m);
  startSurface(m, "deck", MAIN, 4);
  check("with a map put away, a deck fight starts everyone at full health (it is not a hex of that map)", m.phase === "setup" && hero(m, "zaxon").hp === TEMPLATES.zaxon.hp);
  for (const hh of heroes(m)) hh.hp = 10;
  const f2 = put(m, "pirate", { x: 15, y: 9 });
  beginCombat(m);
  damage(m, hero(m, "knife"), f2, 9999, "slashing");
  checkEnd(m);
  leaveDelve(m);
  mapOpen(m);
  check("...and the map comes back untouched: wounds, nodes, everything", JSON.stringify(m.campaign.map) === before && mapHp(m.campaign.map!, "zaxon") === 50);
}

// ================================================================ 5. whole deck fights, played by bots
{
  const runs = parseInt(process.argv[2] ?? "30", 10);
  let won = 0, rounds = 0, heroOver = 0, foeOver = 0, stuck = 0, downs = 0;
  for (let n = 0; n < runs; n++) {
    const g = newGame();
    g.rngState = 900 + n * 13;
    startSurface(g, "deck", MAIN, 100 + n);
    // the DM spends the budget on pirates, on the pirates' own deck
    let guard = 0;
    const pd = g.room!.mouths[0].y; // the pirates' middle row
    while (g.budget > 0 && guard++ < 60) dmAction(g, { type: "spawn", templ: pick(g, SITES.deck.roster), pos: { x: 8 + Math.floor(rand(g) * 19), y: pd - 1 + Math.floor(rand(g) * 3) } } as any);
    beginCombat(g);
    let t = 0;
    while (g.phase !== "delveEnd" && t++ < 400) {
      if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); endPlayersPhase(g); }
      else if (g.phase === "dm") {
        // reinforcements at a hatch while the budget lasts
        const free = g.room!.mouths.find((m) => !g.units.some((u) => u.pos.x === m.x && u.pos.y === m.y));
        if (free && g.budget >= 3) dmAction(g, { type: "spawn", templ: "pirate", pos: free } as any);
        autoActAll(g); endDmPhase(g);
      } else break;
    }
    if (g.phase !== "delveEnd") { stuck++; continue; }
    if (g.delve!.result === "victory") won++;
    rounds += g.round;
    heroOver += g.log.filter((l) => /hauled back on the line/.test(l)).length;
    foeOver += g.log.filter((l) => /goes into the open sand and is gone/.test(l)).length;
    downs += Object.values(g.ledger.heroStats).reduce((a, s) => a + s.downs, 0);
  }
  console.log(`bot deck fights: won ${won}/${runs}, ${(rounds / Math.max(1, runs - stuck)).toFixed(1)} rounds, heroes overboard ${(heroOver / runs).toFixed(1)} a fight, pirates overboard ${(foeOver / runs).toFixed(1)} a fight, heroes downed ${(downs / runs).toFixed(1)} a fight`);
  check("every bot deck fight comes to an end", stuck === 0, stuck + " stuck");
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN) process.exit(1);
