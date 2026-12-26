// Rule checks for Sutha, the half-orc berserker mercenary added on 2026-12-26: the shark-tooth sword against thin
// armour, Rage, the Long Leap, Hurl, Sentinel and Relentless. Run:  npx tsx scripts/suthatest.ts
import {
  applyAction, beginCombat, damage, endDmPhase, endPlayersPhase, enemies, heroes, liveHeroes, newGame, startDelve,
  spawnUnit, nextRoom, dmAction, RAGE,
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
  // a brute is no boss: she can throw that too, at the lich
  s.pos = { x: 13, y: 7 }; s.actions = 1;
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
  let done = 0, wins = 0, dmg = 0, raged = 0, thrown = 0;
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
      else if (g.phase === "cleared") { thrown += 3 - (hero(g, "sutha").uses.hurl ?? 0); nextRoom(g); }
      else break;
    }
    if (g.phase === "delveEnd") done++;
    if (g.delve?.result === "victory") wins++;
    dmg += g.ledger.heroStats.sutha?.damage ?? 0;
  }
  check("bots with Sutha in Fahar's seat: every delve ends", done === N, `${done}/${N} ended, ${wins} won, Sutha dealt ${Math.round(dmg / N)} a delve, raged ${raged} times, threw ${thrown} Vir`);
  check("...and the bot does rage and does throw", raged > 0 && thrown > 0, [raged, thrown].join());
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
