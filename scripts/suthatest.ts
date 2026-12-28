// Rule checks for Sutha, the half-orc berserker mercenary added on 2026-12-26: the shark-tooth sword against thin
// armour, Rage, the Long Leap, Hurl, Sentinel and Relentless; and her second set, added on 2026-12-27: Heedless Attack,
// Whirling Teeth, Get Out Here, Blood in the Water, Absolutely Not, Unstoppable, Stuck In, and a Hurl that can be aimed
// at the floor, a wall, a pit or open sand. Run:  npx tsx scripts/suthatest.ts
import {
  applyAction, beginCombat, damage, endDmPhase, endPlayersPhase, enemies, heroes, liveHeroes, newGame, startDelve,
  spawnUnit, nextRoom, dmAction, hitBonus, RAGE,
} from "../shared/engine";
import { ABILITIES, MERCENARIES, ROSTER, TEMPLATES } from "../shared/data";
import { BOONS } from "../shared/growth";
import { makeView } from "../shared/view";
import { autoActAll, autoActUnit } from "../shared/ai";
import { pathOpeners } from "../shared/mapinfo";
import { heroTurn } from "./botlib";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const who = (u: Unit) => (u.side === "hero" ? u.id : "dm");
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, who(u), { type: "ability", unit: u.id, ability, ...extra } as any);
const cheb = (a: Pos, b: Pos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const PARTY = ["knife", "fahar", "zaxon", "sutha"];
/** A bare hall, x 2..24 by y 3..9, the party down the left wall. */
function hall(rng = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startDelve(g, 1, PARTY, 11, { hex: 0, kinds: ["skirmish"] });
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  return g;
}
function spawn(g: Game, templ: string, pos: Pos, hp = 0, def = 0) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  if (hp) u.hp = u.maxHp = hp;
  if (def) u.def = def;
  return u;
}
const nextRound = (g: Game) => { endPlayersPhase(g); endDmPhase(g); };
/** Every cut that lands out of `n` swings of the sword at `e`: how much each one took. (She cannot miss but on a natural 1.) */
function cuts(g: Game, s: Unit, e: Unit, n = 60): number[] {
  const out: number[] = [];
  const atk = s.atk;
  s.atk = 100;
  for (let i = 0; i < n; i++) {
    s.actions = 1;
    const before = e.hp;
    const r = act(g, s, "sharktooth", { targetUnit: e.id });
    if (!r.ok) throw new Error("sharktooth: " + r.error);
    if (e.hp < before) out.push(before - e.hp);
  }
  s.atk = atk;
  return out;
}
const lo = (a: number[]) => Math.min(...a);

// ================================================================ who she is
{
  const t = TEMPLATES.sutha;
  check("Sutha is a mercenary on the roster", MERCENARIES.includes("sutha") && ROSTER.includes("sutha") && t.side === "hero");
  check("every ability on her bar exists and has a written card", t.abilities.every((id) => !!ABILITIES[id] && ABILITIES[id].desc.length > 30));
  check("she is fast, tough and swings twice a turn", t.speed === 8 && t.hp >= 165 && t.actions === 2);
  check("she lifts a sealed gate, as Knife Handle does", pathOpeners("gate").join() === "knife,sutha" && pathOpeners("gate", ["fahar", "zaxon", "sutha"]).join() === "sutha" && !pathOpeners("rubble").includes("sutha"));
  check("she has three boons of her own", BOONS.filter((b) => b.hero === "sutha").length === 3);
}

// ================================================================ the shark-tooth sword
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const plate = spawn(g, "soldier", { x: 11, y: 6 }, 90000, 19);
  const mail = spawn(g, "soldier", { x: 11, y: 5 }, 90000, 16);
  const hide = spawn(g, "soldier", { x: 11, y: 7 }, 90000, 13);
  const bare = spawn(g, "soldier", { x: 10, y: 5 }, 90000, 5);
  const heavy = spawn(g, "soldier", { x: 10, y: 7 }, 90000, 23);
  beginCombat(g);
  const a = cuts(g, s, plate), b = cuts(g, s, mail), c = cuts(g, s, hide), d = cuts(g, s, bare), e = cuts(g, s, heavy);
  check("against defense 19 the sword does its plain 2d8+7", lo(a) >= 9 && lo(a) <= 13 && a.length > 40, `least ${lo(a)} of ${a.length}`);
  check("...and no less against heavier armour than that", lo(e) >= 9 && lo(e) <= 13, `least ${lo(e)}`);
  check("against defense 16 every cut does 6 more", lo(b) >= 15 && lo(b) <= 19, `least ${lo(b)}`);
  check("against defense 13 every cut does 12 more", lo(c) >= 21 && lo(c) <= 25, `least ${lo(c)}`);
  check("...and 12 is the most, however little armour there is", lo(d) >= 21 && lo(d) <= 25, `least ${lo(d)}`);
  s.mods = { rend: 1 };
  const f = cuts(g, s, hide), h = cuts(g, s, bare);
  check("the Fresh Teeth boon: 3 for each point (18 at defense 13), and at most 18", lo(f) >= 27 && lo(f) <= 31 && lo(h) >= 27 && lo(h) <= 31, `least ${lo(f)} and ${lo(h)}`);
}

// ================================================================ rage
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const plate = spawn(g, "soldier", { x: 11, y: 6 }, 90000, 19);
  beginCombat(g);
  const hp0 = s.hp;
  damage(g, null, s, 40, "slashing");
  check("before she rages a 40-point blow costs her 40", hp0 - s.hp === 40);
  const r = act(g, s, "rage");
  check("Rage is a bonus action, once a room, and gives her a third attack at once", r.ok && s.bonus === 0 && s.actions === 3 && s.uses.rage === 0 && s.status.raging === RAGE.turns, r.error);
  check("the party sees it on her", !!makeView(g, "player", "sutha").units.find((u) => u.id === s.id)!.status.raging);
  let was = s.hp;
  damage(g, null, s, 40, "slashing");
  const cut = was - s.hp; was = s.hp;
  damage(g, null, s, 40, "fire");
  const burn = was - s.hp; was = s.hp;
  damage(g, null, s, 40, "psychic");
  const mind = was - s.hp;
  check("raging, she takes half of a blade and half of fire, and all of what is done to her mind", cut === 20 && burn === 20 && mind === 40, [cut, burn, mind].join());
  const a = cuts(g, s, plate);
  check("raging, every cut does 3 more", lo(a) >= 12 && lo(a) <= 16, `least ${lo(a)}`);
  check("a second Rage in the same room is refused", !act(g, s, "rage").ok);
  nextRound(g);
  check("the next turn she has three attacks again", s.actions === 3 && s.status.raging === RAGE.turns - 1, s.actions);
  nextRound(g); nextRound(g); nextRound(g);
  check(`after ${RAGE.turns} rounds it has passed: two attacks, and blows land in full`, !s.status.raging && s.actions === 2);
  was = s.hp;
  damage(g, null, s, 40, "slashing");
  check("...a 40-point blow costs her 40 again", was - s.hp === 40);
  // the boon
  const g2 = hall();
  const s2 = hero(g2, "sutha");
  spawn(g2, "soldier", { x: 20, y: 6 }, 9000);
  beginCombat(g2);
  s2.mods = { rageTurns: 2 };
  act(g2, s2, "rage");
  check("the Long Fury boon: 6 rounds", s2.status.raging === RAGE.turns + 2);
}

// ================================================================ the long leap
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 5, y: 6 };
  for (let x = 6; x <= 9; x++) for (let y = 3; y <= 9; y++) tile(g, { x, y }).t = "pit";
  spawn(g, "soldier", { x: 20, y: 6 }, 9000);
  beginCombat(g);
  const far = act(g, s, "longLeap", { target: { x: 11, y: 6 } });
  check("six tiles is too far", !far.ok && s.pos.x === 5, far.error);
  const acts = s.actions, bonus = s.bonus, move = s.moveLeft;
  const r = act(g, s, "longLeap", { target: { x: 10, y: 6 } });
  check("she leaps 5 tiles, clean over a pit four tiles wide", r.ok && s.pos.x === 10 && s.pos.y === 6, r.error);
  check("...for 5 of her 8 movement, and no attack or bonus action", s.moveLeft === move - 5 && move === 8 && s.actions === acts && s.bonus === bonus);
  check("one leap a turn", !act(g, s, "longLeap", { target: { x: 12, y: 6 } }).ok);
  nextRound(g);
  check("...and another the turn after", act(g, s, "longLeap", { target: { x: 13, y: 6 } }).ok && s.pos.x === 13);
}

// ================================================================ hurl
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const small = spawn(g, "maggotling", { x: 11, y: 6 }, 400);
  const big = spawn(g, "brute", { x: 14, y: 6 }, 900);
  const distant = spawn(g, "soldier", { x: 17, y: 6 }, 400);
  const boss = spawn(g, "lich", { x: 10, y: 5 });
  beginCombat(g);
  check("with nothing to throw it at, nothing is picked up", !act(g, s, "hurl", { targetUnit: small.id }).ok);
  check("what she picks up must be beside her", !act(g, s, "hurl", { targetUnit: big.id, target: small.pos }).ok);
  check("a boss is too big to lift", !act(g, s, "hurl", { targetUnit: boss.id, target: big.pos }).ok);
  check("the one it is thrown at must be within 5 tiles", !act(g, s, "hurl", { targetUnit: small.id, target: distant.pos }).ok);
  check("none of that cost her anything", s.uses.hurl === 3 && s.actions === 2 && small.pos.x === 11);
  const r = act(g, s, "hurl", { targetUnit: small.id, target: big.pos });
  check("she throws a maggotling at a brute four tiles away", r.ok, r.error);
  check("...both are hurt, with no roll to hit", small.hp < 400 && big.hp < 900, [400 - small.hp, 900 - big.hp].join());
  check("...each for 2d8+7", [400 - small.hp, 900 - big.hp].every((n) => n >= 9 && n <= 23));
  check("...and the thrown one lies flat beside the other, on the side nearest her", cheb(small.pos, big.pos) === 1 && small.pos.x === 13 && !!small.status.prone, JSON.stringify(small.pos));
  check("it cost one attack and one of three throws", s.actions === 1 && s.uses.hurl === 2);
  // a brute is no boss: she can throw that too, at the lich, but it is heavy and goes 2 tiles at most
  s.pos = { x: 13, y: 7 }; s.actions = 1;
  const heavyFar = act(g, s, "hurl", { targetUnit: big.id, target: boss.pos });
  check("a brute is heavy: three tiles is too far to throw it", !heavyFar.ok && /heavy/i.test(heavyFar.error ?? "") && s.uses.hurl === 2, heavyFar.error);
  s.pos = { x: 12, y: 5 }; big.pos = { x: 13, y: 5 };
  const lichHp = boss.hp;
  const r2 = act(g, s, "hurl", { targetUnit: big.id, target: boss.pos });
  check("a brute is no boss: she throws that too, at the lich", r2.ok && big.hp < 900 && cheb(big.pos, boss.pos) === 1 && boss.hp <= lichHp, r2.error);
  // raging adds to it, and a thing that dies in the air is simply dead
  const g2 = hall();
  const s2 = hero(g2, "sutha");
  s2.pos = { x: 10, y: 6 };
  const a = spawn(g2, "maggotling", { x: 11, y: 6 }, 1);
  const b = spawn(g2, "soldier", { x: 14, y: 6 }, 400);
  beginCombat(g2);
  act(g2, s2, "rage");
  const r3 = act(g2, s2, "hurl", { targetUnit: a.id, target: b.pos });
  check("raging, a throw does 3 more, and what dies of it is gone", r3.ok && 400 - b.hp >= 12 && 400 - b.hp <= 26 && !enemies(g2).includes(a), 400 - b.hp);
  check("Hurl is not an attack the bots or overwatch reach for by themselves", ABILITIES.hurl.kind === "hurl");
}

// ================================================================ hurl, at somewhere and not at someone
{
  const g = hall();
  const s = hero(g, "sutha"), knife = hero(g, "knife");
  s.pos = { x: 10, y: 6 }; knife.pos = { x: 9, y: 4 };
  for (let y = 5; y <= 7; y++) tile(g, { x: 13, y }).t = "wall"; // a stub of wall three tiles off
  tile(g, { x: 11, y: 8 }).t = "pit";
  tile(g, { x: 9, y: 8 }).t = "dune";
  tile(g, { x: 8, y: 6 }).t = "acid";
  const m = spawn(g, "maggotling", { x: 11, y: 6 }, 100000);
  const keep = spawn(g, "soldier", { x: 22, y: 3 }, 9000);
  beginCombat(g);
  const again = () => { s.actions = 1; s.uses.hurl = 3; m.pos = { x: 11, y: 6 }; m.status = {}; };
  const throwAt = (target: Pos) => { again(); const hp = m.hp; const r = act(g, s, "hurl", { targetUnit: m.id, target }); return { r, took: hp - m.hp }; };
  check("she cannot throw it onto a friend, or onto herself", !throwAt(knife.pos).r.ok && !throwAt(s.pos).r.ok);
  check("...or to a tile she cannot see", !throwAt({ x: 14, y: 6 }).r.ok);
  const far = throwAt({ x: 16, y: 6 });
  check("six tiles is out of range", !far.r.ok, far.r.error);
  check("none of that cost her anything", s.uses.hurl === 3 && s.actions === 1 && m.pos.x === 11);
  const flo = throwAt({ x: 10, y: 9 });
  check("thrown at an empty tile it lands there, flat, and takes 2d8+7", flo.r.ok && m.pos.x === 10 && m.pos.y === 9 && !!m.status.prone && flo.took >= 9 && flo.took <= 23 && s.actions === 0 && s.uses.hurl === 2, [flo.r.error, flo.took].join());
  const walls: number[] = [];
  let atFoot = true;
  for (let i = 0; i < 40; i++) { const w = throwAt({ x: 13, y: 6 }); if (!w.r.ok) throw new Error("wall throw: " + w.r.error); walls.push(w.took); if (m.pos.x !== 12 || !m.status.prone) atFoot = false; }
  check("thrown into a wall it comes down at the wall's foot", atFoot);
  check("...and the wall adds 3d8 to the 2d8+7", Math.min(...walls) >= 12 && Math.max(...walls) > 23 && Math.max(...walls) <= 47, `${Math.min(...walls)}..${Math.max(...walls)}`);
  // slammed where it stands: a wall right beside it
  tile(g, { x: 12, y: 5 }).t = "wall";
  const inPlace = throwAt({ x: 12, y: 5 });
  check("a wall right beside it: slammed where it stands", inPlace.r.ok && inPlace.took >= 12 && cheb(m.pos, { x: 12, y: 5 }) === 1, [inPlace.r.error, JSON.stringify(m.pos)].join());
  tile(g, { x: 12, y: 5 }).t = "sand";
  const pits: number[] = [];
  let out = true;
  for (let i = 0; i < 20; i++) { const p = throwAt({ x: 11, y: 8 }); if (!p.r.ok) throw new Error("pit throw: " + p.r.error); pits.push(p.took); if (tile(g, m.pos).t === "pit" || !m.status.prone) out = false; }
  check("thrown down a pit it takes the throw and the fall (6d6 more), and climbs out flat", out && Math.min(...pits) >= 15 && Math.max(...pits) > 23, `${Math.min(...pits)}..${Math.max(...pits)}`);
  const acid = throwAt({ x: 8, y: 6 });
  check("thrown into acid it is burned by it as well", acid.r.ok && acid.took >= 11 && g.log.slice(-6).some((l) => /acid/.test(typeof l === "string" ? l : (l as any).text ?? (l as any).msg ?? "")), acid.took);
  // open sand: gone
  again();
  const sand = act(g, s, "hurl", { targetUnit: m.id, target: { x: 9, y: 8 } });
  check("thrown out into the open sand it is gone", sand.ok && !enemies(g).includes(m) && enemies(g).includes(keep), sand.error);
  // a heavy thing: two tiles, onto the floor
  const brute = spawn(g, "brute", { x: 11, y: 6 }, 9000);
  s.actions = 2; s.uses.hurl = 3;
  check("a heavy thing will not go three tiles", !act(g, s, "hurl", { targetUnit: brute.id, target: { x: 10, y: 3 } }).ok && s.uses.hurl === 3);
  const two = act(g, s, "hurl", { targetUnit: brute.id, target: { x: 10, y: 4 } });
  check("...but two it will", two.ok && brute.pos.x === 10 && brute.pos.y === 4 && brute.hp < 9000 && !!brute.status.prone, two.error);
  // the player's view offers her the same thing: the card says so
  check("the ability's card says where it can go", /wall/.test(ABILITIES.hurl.desc) && /pit/.test(ABILITIES.hurl.desc) && /sand/.test(ABILITIES.hurl.desc));
}

// ================================================================ heedless attack
{
  const g = hall(5);
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const plate = spawn(g, "soldier", { x: 11, y: 6 }, 9000000, 19);
  beginCombat(g);
  const crits = () => g.ledger.heroStats.sutha?.crits ?? 0;
  const mine = hitBonus(g, s, plate), theirs = hitBonus(g, plate, s);
  cuts(g, s, plate, 400);
  const plain = crits();
  s.actions = 2;
  const r = act(g, s, "heedless");
  check("Heedless Attack costs nothing: no attack, no bonus action", r.ok && s.actions === 2 && s.bonus === 1 && s.status.heedless === 1, r.error);
  check("...and cannot be done twice, or taken back", !act(g, s, "heedless").ok);
  check("heedless, she is 4 better to hit", hitBonus(g, s, plate) === mine + 4, hitBonus(g, s, plate) - mine);
  check("...and everything is 4 better to hit her", hitBonus(g, plate, s) === theirs + 4, hitBonus(g, plate, s) - theirs);
  cuts(g, s, plate, 400);
  const wild = crits() - plain;
  check("...and she crits on 18 and up: three times as often", plain >= 8 && plain <= 34 && wild >= 40 && wild <= 85, `${plain} then ${wild} crits in 400 cuts each`);
  check("the party sees it on her", !!makeView(g, "player", "sutha").units.find((u) => u.id === s.id)!.status.heedless);
  endPlayersPhase(g);
  check("it lasts through the hive's turn", s.status.heedless === 1 && hitBonus(g, plate, s) === theirs + 4);
  endDmPhase(g);
  check("...and is over when her next turn begins", !s.status.heedless && hitBonus(g, plate, s) === theirs && hitBonus(g, s, plate) === mine);
}

// ================================================================ whirling teeth
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  spawn(g, "soldier", { x: 20, y: 9 }, 9000);
  beginCombat(g);
  check("with nothing beside her Whirling Teeth is refused, and costs nothing", !act(g, s, "whirlingTeeth").ok && s.uses.whirlingTeeth === 2 && s.actions === 2);
  const ring = [{ x: 11, y: 6 }, { x: 11, y: 5 }, { x: 9, y: 6 }, { x: 10, y: 7 }, { x: 9, y: 7 }].map((p) => spawn(g, "soldier", p, 5000));
  const sac = spawn(g, "eggsac", { x: 10, y: 5 });
  const off = spawn(g, "soldier", { x: 12, y: 6 }, 5000);
  s.atk = 100;
  const sacHp = sac.hp;
  const r = act(g, s, "whirlingTeeth");
  const hurt = ring.filter((e) => e.hp < 5000).length;
  check("Whirling Teeth: one cut at every enemy beside her", r.ok && hurt >= 4, `${hurt} of 5 cut${r.error ? ", " + r.error : ""}`);
  check("...not at one a tile further off, and not at an egg sac", off.hp === 5000 && sac.hp === sacHp);
  check("...for every attack she had left, and one of its two uses", s.actions === 0 && s.uses.whirlingTeeth === 1);
  check("with no attack left it is refused", !act(g, s, "whirlingTeeth").ok && s.uses.whirlingTeeth === 1);
}

// ================================================================ stuck in
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const grubs = [{ x: 11, y: 6 }, { x: 11, y: 5 }, { x: 11, y: 7 }, { x: 9, y: 6 }, { x: 9, y: 5 }].map((p) => spawn(g, "maggotling", p, 1));
  spawn(g, "soldier", { x: 20, y: 9 }, 9000);
  beginCombat(g);
  s.atk = 100;
  const drop = (e: Unit) => { for (let i = 0; i < 8 && enemies(g).includes(e); i++) { const a0 = s.actions; act(g, s, "sharktooth", { targetUnit: e.id }); if (enemies(g).includes(e)) s.actions = a0; } };
  s.moveLeft = 2;
  drop(grubs[0]);
  check("not raging, a kill gives her nothing back", !enemies(g).includes(grubs[0]) && s.moveLeft === 2 && s.actions === 1 && !s.stuckIn, [s.moveLeft, s.actions].join());
  act(g, s, "rage");
  s.actions = 2; s.moveLeft = 2;
  drop(grubs[1]);
  check("raging, a kill gives her her movement back and one more attack", !enemies(g).includes(grubs[1]) && s.moveLeft === 8 && s.actions === 2 && s.stuckIn === true, [s.moveLeft, s.actions].join());
  s.moveLeft = 1;
  drop(grubs[2]);
  check("...once a turn: the next kill does not", !enemies(g).includes(grubs[2]) && s.moveLeft === 1 && s.actions === 1, [s.moveLeft, s.actions].join());
  nextRound(g);
  check("...and again the turn after", !s.stuckIn && s.actions === 3);
  // a kill made with Whirling Teeth keeps the attack it earns
  s.moveLeft = 0;
  const w = act(g, s, "whirlingTeeth");
  check("a kill in the middle of Whirling Teeth still leaves her the attack it earned", w.ok && s.actions === 1 && s.moveLeft === 8 && s.stuckIn === true, [w.error, s.actions, s.moveLeft].join());
}

// ================================================================ unstoppable
{
  const g = hall();
  const s = hero(g, "sutha"), knife = hero(g, "knife");
  s.pos = { x: 10, y: 6 };
  const e = spawn(g, "soldier", { x: 20, y: 9 }, 9000);
  beginCombat(g);
  s.status.frightened = 2;
  act(g, knife, "dashAll");
  check("before she rages, fear stays on her", s.status.frightened === 2);
  s.status.restrained = 2; s.status.slowed = 2; s.moveLeft = 0;
  const r = act(g, s, "rage");
  check("starting Rage breaks what held her, and she has her legs back", r.ok && !s.status.restrained && !s.status.slowed && !s.status.frightened && s.moveLeft === 8, [r.error, s.moveLeft, JSON.stringify(s.status)].join());
  endPlayersPhase(g);
  s.status.restrained = 2; s.status.frightened = 2; s.status.slowed = 2; s.status.sunk = 2;
  applyAction(g, "dm", { type: "endTurn", unit: e.id } as any);
  check("raging, whatever is put on her to hold, slow or frighten her does not take", !s.status.restrained && !s.status.frightened && !s.status.slowed && !s.status.sunk && !!s.status.raging, JSON.stringify(s.status));
  check("...and the log says so", g.log.some((l) => /Unstoppable/.test(typeof l === "string" ? l : (l as any).text ?? (l as any).msg ?? "")));
  s.status.restrained = 2;
  endDmPhase(g);
  check("...nor does anything left on her when her turn begins", !s.status.restrained && s.moveLeft === 8);
  s.status.asleep = 1;
  act(g, knife, "dashAll");
  check("it is no proof against everything: sleep still takes her", s.status.asleep === 1);
  delete s.status.asleep;
  for (let i = 0; i < RAGE.turns; i++) nextRound(g);
  s.status.frightened = 2;
  act(g, knife, "dashAll");
  check("when the rage has passed she can be frightened again", !s.status.raging && s.status.frightened === 2);
}

// ================================================================ blood in the water
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const plate = spawn(g, "soldier", { x: 11, y: 6 }, 9000000, 21);
  const distant = spawn(g, "soldier", { x: 19, y: 6 }, 9000);
  beginCombat(g);
  const fresh = act(g, s, "bloodInWater", { targetUnit: plate.id });
  check("she cannot mark what has not bled", !fresh.ok && s.bonus === 1 && s.uses.bloodInWater === 2, fresh.error);
  damage(g, null, plate, 10, "slashing"); damage(g, null, distant, 10, "slashing");
  check("...or what is nine tiles off", !act(g, s, "bloodInWater", { targetUnit: distant.id }).ok && s.bonus === 1);
  const before = cuts(g, s, plate, 80);
  const r = act(g, s, "bloodInWater", { targetUnit: plate.id });
  check("Blood in the Water: a bonus action, twice a room, on a wounded enemy", r.ok && s.bonus === 0 && s.uses.bloodInWater === 1 && plate.status.blooded === 3, r.error);
  const after = cuts(g, s, plate, 80);
  check("against defense 21 the sword did its plain 2d8+7", lo(before) >= 9 && lo(before) <= 12, lo(before));
  check("marked, it is reckoned defense 17 (+4) and bleeds 2d8 more", lo(after) >= 15 && lo(after) <= 21 && Math.max(...after) > 27, `${lo(after)}..${Math.max(...after)}`);
  check("everyone can see the mark on it", !!makeView(g, "player", "sutha").units.find((u) => u.id === plate.id)!.status.blooded);
  nextRound(g); nextRound(g);
  check("it lasts three of her turns", plate.status.blooded === 1);
  nextRound(g);
  const gone = cuts(g, s, plate, 80);
  check("...and then it is gone", !plate.status.blooded && lo(gone) >= 9 && lo(gone) <= 12, lo(gone));
}

// ================================================================ absolutely not
{
  const g = hall();
  const s = hero(g, "sutha"), knife = hero(g, "knife"), zax = hero(g, "zaxon");
  s.pos = { x: 10, y: 6 }; knife.pos = { x: 11, y: 7 }; zax.pos = { x: 2, y: 9 };
  const weak = spawn(g, "soldier", { x: 12, y: 6 }, 5000), weak2 = spawn(g, "soldier", { x: 13, y: 4 }, 5000);
  const firm = spawn(g, "soldier", { x: 12, y: 5 }, 5000), farOne = spawn(g, "soldier", { x: 14, y: 6 }, 5000);
  const sac = spawn(g, "eggsac", { x: 10, y: 5 });
  weak.save = weak2.save = farOne.save = -100; firm.save = 100;
  beginCombat(g);
  knife.status.frightened = 2; zax.status.frightened = 2; s.status.frightened = 2;
  const was = hitBonus(g, weak, knife);
  const r = act(g, s, "absolutelyNot");
  check("Absolutely Not: a bonus action, twice a room", r.ok && s.bonus === 0 && s.uses.absolutelyNot === 1 && s.actions === 2, r.error);
  check("every enemy within 3 tiles that fails its save is frightened for 2 rounds", weak.status.frightened === 2 && weak2.status.frightened === 2);
  check("...one that saves is not, nor one four tiles off, nor an egg sac", !firm.status.frightened && !farOne.status.frightened && !sac.status.frightened);
  check("...and a frightened one is 4 worse to hit", hitBonus(g, weak, knife) === was - 4);
  check("her friends within 3 tiles stop being frightened, and so does she", !knife.status.frightened && !s.status.frightened);
  check("...one across the room does not", zax.status.frightened === 2);
  nextRound(g);
  check("the fear lasts through two of the hive's turns", weak.status.frightened === 1);
  nextRound(g);
  check("...and no longer", !weak.status.frightened);
}

// ================================================================ get out here
{
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  const worm = spawn(g, "burrower", { x: 11, y: 7 }, 5000), under = spawn(g, "burrower", { x: 12, y: 3 }, 5000);
  const farWorm = spawn(g, "burrower", { x: 12, y: 6 }, 5000);
  worm.burrowed = farWorm.burrowed = true;
  beginCombat(g);
  under.pos = { ...s.pos }; under.burrowed = true; // (one directly under her feet)
  check("what is under the ground shows the party only its ripples", makeView(g, "player", "sutha").units.find((u) => u.id === worm.id)?.burrowed === true);
  s.atk = 100;
  const r = act(g, s, "haulOut");
  check("Get Out Here: everything burrowed within a tile of her is hauled up", r.ok && !worm.burrowed && !under.burrowed && cheb(under.pos, s.pos) === 1, [r.error, JSON.stringify(under.pos)].join());
  check("...one two tiles off stays down", farWorm.burrowed === true && farWorm.hp === 5000);
  check("...and one of them gets the sword, for the one attack it cost", s.actions === 1 && [worm, under].filter((e) => e.hp < 5000).length === 1, [5000 - worm.hp, 5000 - under.hp].join());
  check("now it stands in the open", makeView(g, "player", "sutha").units.find((u) => u.id === worm.id)?.burrowed === false);
  const r2 = act(g, s, "haulOut");
  check("with nothing down there the attack is spent all the same", r2.ok && s.actions === 0 && farWorm.burrowed === true);
}

// ================================================================ sentinel
{
  const g = hall();
  const s = hero(g, "sutha"), knife = hero(g, "knife"), zax = hero(g, "zaxon");
  s.pos = { x: 10, y: 6 }; knife.pos = { x: 12, y: 6 }; zax.pos = { x: 12, y: 8 };
  const near = spawn(g, "soldier", { x: 11, y: 6 }, 5000);
  const near2 = spawn(g, "soldier", { x: 11, y: 7 }, 5000);
  const farOne = spawn(g, "soldier", { x: 13, y: 6 }, 5000);
  beginCombat(g);
  const swing = TEMPLATES.soldier.abilities.map((id) => ABILITIES[id]).find((d) => d.kind === "attack" && d.range === 1)!;
  s.atk = 100; // (so the cut lands unless the die shows 1)
  endPlayersPhase(g);
  // one that is not beside her
  const f = act(g, farOne, swing.id, { targetUnit: knife.id });
  check("an enemy out of her reach attacks Knife Handle unanswered", f.ok && farOne.hp === 5000 && !s.sentried, f.error);
  // one beside her that goes for her
  const own = act(g, near2, swing.id, { targetUnit: s.id });
  check("an enemy that attacks Sutha herself gets no free cut", own.ok && near2.hp === 5000 && !s.sentried, own.error);
  // one beside her that goes for somebody else
  near.moveLeft = 4;
  const r = act(g, near, swing.id, { targetUnit: knife.id });
  check("an enemy beside her that attacks Knife Handle gets her sword for it, free", r.ok && s.sentried === true && near.hp < 5000, 5000 - near.hp);
  check("...and, cut, it goes nowhere for the rest of its turn", near.moveLeft === 0);
  check("the log says why", g.log.some((l) => /pay for turning on Knife Handle/.test(typeof l === "string" ? l : (l as any).text ?? (l as any).msg ?? "")));
  // once a round
  near2.actions = 1;
  const r2 = act(g, near2, swing.id, { targetUnit: zax.id });
  check("once a round: a second one that does the same is not answered", r2.ok && near2.hp === 5000);
  endDmPhase(g);
  check("it comes back with her next turn, and cost her none of it", !s.sentried && s.actions === 2 && s.bonus === 1);
  endPlayersPhase(g);
  near2.actions = 1;
  act(g, near2, swing.id, { targetUnit: zax.id });
  check("...so the next round's offender is answered", near2.hp < 5000 && s.sentried === true, 5000 - near2.hp);
  // she is down: nothing
  const g2 = hall();
  const s2 = hero(g2, "sutha"), k2 = hero(g2, "knife");
  s2.pos = { x: 10, y: 6 }; k2.pos = { x: 12, y: 6 };
  const e2 = spawn(g2, "soldier", { x: 11, y: 6 }, 5000);
  beginCombat(g2);
  g2.delve!.spent = ["relentless"];
  damage(g2, null, s2, 99999, "psychic");
  endPlayersPhase(g2);
  act(g2, e2, swing.id, { targetUnit: k2.id });
  check("a Sutha who is down answers nothing", s2.down && e2.hp === 5000);
}

// ================================================================ relentless
{
  const g = hall();
  const s = hero(g, "sutha");
  spawn(g, "soldier", { x: 20, y: 6 }, 9000);
  beginCombat(g);
  damage(g, null, s, 99999, "psychic");
  check("the blow that should drop her leaves her standing at 1", !s.down && s.hp === 1 && (g.delve!.spent ?? []).includes("relentless"));
  damage(g, null, s, 99999, "psychic");
  check("...once a delve: the next one drops her", s.down && s.hp === 0);
}

// ================================================================ whole fights with Sutha in the party
{
  let done = 0, wins = 0, dmg = 0, raged = 0, thrown = 0, whirled = 0, marked = 0, bellowed = 0;
  const N = 8;
  for (let n = 0; n < N; n++) {
    const g = newGame();
    g.rngState = 900 + n;
    startDelve(g, 2, ["knife", "zidrani", "zaxon", "sutha"], 60 + n, { hex: 0, kinds: ["skirmish", "elite"] });
    let guard = 0;
    while (g.phase !== "delveEnd" && guard++ < 200) {
      if (g.phase === "setup") {
        for (let i = 0; i < 40 && g.budget > 0; i++) dmAction(g, { type: "spawn", templ: ["maggotling", "soldier", "spitter", "archer", "brute", "mage"][(n + i * 5) % 6], pos: { x: 9 + ((n * 5 + i * 7) % (g.room!.w - 11)), y: 1 + ((n * 3 + i * 5) % (g.room!.h - 2)) } });
        beginCombat(g);
      } else if (g.phase === "players") {
        for (const h of liveHeroes(g)) heroTurn(g, h);
        const s = hero(g, "sutha");
        if (s.status.raging === RAGE.turns) raged++;
        if (g.phase === "players") endPlayersPhase(g);
      }
      else if (g.phase === "dm") { autoActAll(g); for (const e of enemies(g)) if (e.manual) autoActUnit(g, e, true); if (g.phase === "dm") endDmPhase(g); }
      else if (g.phase === "cleared") {
        const u = hero(g, "sutha").uses;
        thrown += 3 - (u.hurl ?? 0); whirled += 2 - (u.whirlingTeeth ?? 0); marked += 2 - (u.bloodInWater ?? 0); bellowed += 2 - (u.absolutelyNot ?? 0);
        nextRoom(g);
      }
      else break;
    }
    if (g.phase === "delveEnd") done++;
    if (g.delve?.result === "victory") wins++;
    dmg += g.ledger.heroStats.sutha?.damage ?? 0;
  }
  check("bots with Sutha in Fahar's seat: every delve ends", done === N, `${done}/${N} ended, ${wins} won, Sutha dealt ${Math.round(dmg / N)} a delve, raged ${raged} times, threw ${thrown} Vir, whirled ${whirled}, marked ${marked}, bellowed ${bellowed}`);
  check("...and the bot does rage and does throw", raged > 0 && thrown > 0, [raged, thrown].join());
}

// ================================================================ what the review of 2026-12-28 found
{
  // a refused throw leaves the dice where they were
  const g = hall();
  const s = hero(g, "sutha");
  s.pos = { x: 10, y: 6 };
  for (let y = 3; y <= 9; y++) tile(g, { x: 12, y }).t = "wall"; // a wall across the hall, two tiles off
  const m = spawn(g, "brute", { x: 10, y: 5 }, 9000); // heavy: she throws it two tiles and no further
  for (const y of [5, 6, 7]) spawn(g, "soldier", { x: 11, y }, 9000); // everything at the wall's foot is taken
  beginCombat(g);
  const dice = g.rngState, uses = s.uses.hurl, actions = s.actions;
  const r = act(g, s, "hurl", { targetUnit: m.id, target: { x: 12, y: 6 } });
  check("a throw at a wall with no clear foot is refused", !r.ok && /No clear throw/.test(r.error ?? ""), r.error ?? "it was allowed");
  check("...and the dice are where they were, her action and her throw unspent", g.rngState === dice && s.uses.hurl === uses && s.actions === actions, [g.rngState === dice, s.uses.hurl, s.actions].join());
}
{
  // Unstoppable: a snare or a mire in her path does not take her legs for the turn
  const walk = (rage: boolean, trap: "barbs" | "quicksand") => {
    const g = hall();
    const s = hero(g, "sutha");
    s.pos = { x: 10, y: 6 };
    spawn(g, "soldier", { x: 22, y: 9 }, 9000);
    beginCombat(g);
    if (rage) act(g, s, "rage");
    if (trap === "barbs") g.room!.traps.push({ id: "t1", kind: "barbs", pos: { x: 11, y: 6 } } as any);
    else tile(g, { x: 11, y: 6 }).t = "quicksand";
    const r = applyAction(g, s.id, { type: "move", unit: s.id, to: { x: 11, y: 6 } } as any);
    return { r, s, held: !!(s.status.restrained || s.status.sunk) };
  };
  const snare = walk(true, "barbs"), mire = walk(true, "quicksand");
  check("raging, a barbed snare bites her and does not stop her: she has movement left", snare.r.ok && !snare.held && snare.s.moveLeft > 0 && snare.s.hp < snare.s.maxHp, [snare.r.error, snare.s.moveLeft, JSON.stringify(snare.s.status)].join());
  check("...and she wades on out of quicksand", mire.r.ok && !mire.held && mire.s.moveLeft > 0, [mire.r.error, mire.s.moveLeft, JSON.stringify(mire.s.status)].join());
  const calm = walk(false, "barbs"), calm2 = walk(false, "quicksand");
  check("not raging, both hold her where she stands as they hold anyone", calm.held && calm.s.moveLeft === 0 && calm2.held && calm2.s.moveLeft === 0, [calm.s.moveLeft, calm2.s.moveLeft].join());
}
{
  // Sentinel and the Whisper
  const cut = (charmed: boolean) => {
    const g = hall();
    const s = hero(g, "sutha"), knife = hero(g, "knife");
    s.pos = { x: 10, y: 6 }; knife.pos = { x: 12, y: 6 };
    const aud = spawn(g, "auditor", { x: 11, y: 6 }, 5000);
    beginCombat(g);
    s.atk = 100;
    if (charmed) s.status.charmed = 2;
    endPlayersPhase(g);
    const r = act(g, aud, "auditorBite", { targetUnit: knife.id });
    return { r, lost: 5000 - aud.hp, sentried: !!s.sentried };
  };
  const free = cut(false), held = cut(true);
  check("(Sentinel answers the Auditor when it bites somebody beside her)", free.r.ok && free.sentried && free.lost > 0, [free.r.error, free.lost].join());
  check("with the Whisper in her head she cannot: no free cut at the Auditor, and Sentinel is not spent", held.r.ok && !held.sentried && held.lost === 0, [held.r.error, held.sentried, held.lost].join());
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
