// Rule checks for the DM's list of 2026-12-22: the 5 HP echo, Knife Handle's leap, overwatch, fleeing, captains and gun
// crews, the Efreet's wave, the bosses' throws, the Vir Auditor, an outcropping's free boss, the hive's own
// boons (and Surface Brood), and the Prism of Changing.
// Run:  npx tsx scripts/newrulestest.ts
import {
  ELEMENTS, FLEE, MAGMA, applyAction, beginCombat, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heal, heroes, hitBonus, liveHeroes,
  newGame, spawnAllowed, spawnUnit, startDelve, startSurface,
} from "../shared/engine";
import { ABILITIES, BOSSES, MAIN_HEROES, OUTCROP_BOSSES, SPAWNABLE, SUMMONED, TEMPLATES, kitOf } from "../shared/data";
import { autoActUnit } from "../shared/ai";
import { HIVE_BOONS, HIVE_RULES, hiveOwed, takeHiveBoon } from "../shared/hive";
import { mapBegin, mapClose, newMap } from "../shared/overworld";
import { RELICS } from "../shared/growth";
import { GOODS } from "../shared/shop";
import { DEFAULT_LORE } from "../shared/lore";
import { generateRoom } from "../shared/mapgen";
import { makeView } from "../shared/view";
import type { Game, Overworld, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const MAIN = [...MAIN_HEROES];
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.side === "hero" ? u.id : "dm", { type: "ability", unit: u.id, ability, ...extra } as any);
const stance = (g: Game, u: Unit, type: "overwatch" | "flee", on: boolean) => applyAction(g, u.id, { type, unit: u.id, on } as any);
function clear(g: Game) {
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
}
/** A bare lit hall, x 2..24 by y 3..9, the party down the left wall, and a tough soldier far off so the fight goes on. */
function hall(fight = true, rng = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startDelve(g, 1, MAIN, 11, { hex: 0, kinds: ["skirmish"] });
  clear(g);
  const far = spawnUnit(g, "soldier", { x: 24, y: 9 })!;
  far.hp = far.maxHp = 9000;
  if (fight) beginCombat(g);
  return g;
}
/** The same hall as an encounter on a begun map with boons on, so the hive's boons and worn goods count. */
function grownHall(give: (m: Overworld) => void = () => {}, fight = true): { g: Game; m: Overworld } {
  const g = newGame();
  g.rngState = 7;
  if (!newMap(g, 4242, DEFAULT_LORE, true).ok) throw new Error("no map");
  const m = g.campaign.map!;
  if (!mapBegin(g, MAIN).ok) throw new Error("could not begin");
  give(m);
  startDelve(g, 1, MAIN, 11, { hex: m.at, kinds: ["skirmish"] });
  clear(g);
  const far = spawnUnit(g, "soldier", { x: 24, y: 9 })!;
  far.hp = far.maxHp = 9000;
  if (fight) beginCombat(g);
  return { g, m };
}
function put(g: Game, templ: string, pos: Pos, hp = 0) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  if (hp) u.hp = u.maxHp = hp;
  return u;
}
const toDm = (g: Game) => { if (g.phase === "players") endPlayersPhase(g); };

// ================================================================ the echo
{
  const g = hall();
  const knife = hero(g, "knife");
  act(g, knife, "echoPlace", { target: { x: 5, y: 5 } });
  const echo = g.units.find((u) => u.templ === "echo")!;
  check("the echo has 5 HP", echo.hp === 5 && echo.maxHp === 5, echo.hp);
  damage(g, null, echo, 2, "slashing");
  check("nothing heals it", heal(g, knife, echo, 20) === 0 && echo.hp === 3, echo.hp);
  act(g, knife, "echoPlace", { target: { x: 6, y: 5 } });
  check("moving it does not make it whole again", echo.pos.x === 6 && echo.hp === 3, echo.hp);
  endPlayersPhase(g); endDmPhase(g);
  check("and it does not mend from round to round", echo.hp === 3, echo.hp);
}

// ================================================================ Knife Handle's leap
{
  const g = hall();
  const knife = hero(g, "knife");
  knife.pos = { x: 5, y: 6 };
  check("Leap is on Knife Handle's bar and nobody else's", kitOf(knife).abilities.includes("jump") && heroes(g).filter((h) => kitOf(h).abilities.includes("jump")).length === 1);
  for (const x of [6, 7]) tile(g, { x, y: 6 }).t = "pit";
  const blocker = put(g, "soldier", { x: 6, y: 5 }, 500);
  const move = knife.moveLeft, acts = knife.actions, bonus = knife.bonus;
  const r = act(g, knife, "jump", { target: { x: 8, y: 6 } });
  check("he leaps 3 tiles over a pit, past an enemy", r.ok && knife.pos.x === 8 && knife.pos.y === 6, r.error);
  check("it costs 3 movement and nothing else", knife.moveLeft === move - 3 && knife.actions === acts && knife.bonus === bonus, `${move} -> ${knife.moveLeft}`);
  check("one leap a turn", !act(g, knife, "jump", { target: { x: 10, y: 6 } }).ok);
  endPlayersPhase(g); endDmPhase(g);
  knife.pos = { x: 12, y: 6 };
  check("not 4 tiles", !act(g, knife, "jump", { target: { x: 16, y: 6 } }).ok);
  check("not onto someone, into a pit or into rock", !act(g, knife, "jump", { target: { ...hero(g, "fahar").pos } }).ok && !act(g, knife, "jump", { target: { x: 12, y: 2 } }).ok && (() => { tile(g, { x: 13, y: 6 }).t = "pit"; return !act(g, knife, "jump", { target: { x: 13, y: 6 } }).ok; })());
  knife.moveLeft = 1;
  check("not farther than the movement he has left", !act(g, knife, "jump", { target: { x: 14, y: 7 } }).ok && act(g, knife, "jump", { target: { x: 12, y: 7 } }).ok);
  endPlayersPhase(g); endDmPhase(g);
  knife.status.restrained = 2;
  check("not while restrained", !act(g, knife, "jump", { target: { x: 12, y: 5 } }).ok);
  void blocker;
}

// ================================================================ overwatch
{
  const g = hall();
  const fahar = hero(g, "fahar"), knife = hero(g, "knife");
  fahar.pos = { x: 4, y: 6 }; knife.pos = { x: 4, y: 4 };
  const foe = put(g, "soldier", { x: 14, y: 6 }, 400); // (out of the party's sight: nothing is shot at in the dark)
  check("a hero sets Overwatch in the party's turn", stance(g, fahar, "overwatch", true).ok && fahar.overwatch === true);
  check("everyone sees it on them", makeView(g, "player", "knife").units.find((u) => u.id === fahar.id)?.overwatch === true);
  const held = fahar.actions;
  for (const h of heroes(g)) applyAction(g, h.id, { type: "endTurn", unit: h.id } as any);
  toDm(g);
  check("ending the turn keeps the attacks not used", g.phase === "dm" && fahar.actions === held, fahar.actions);
  const hp = foe.hp;
  const r = applyAction(g, "dm", { type: "move", unit: foe.id, to: { x: 11, y: 6 } } as any);
  check("an enemy that moves where the hero can reach it is shot at once", r.ok && fahar.actions === held - 1 && fahar.watched?.includes(foe.id) === true && g.log.some((l) => /was waiting for that/.test(l)), `${hp} -> ${foe.hp}`);
  applyAction(g, "dm", { type: "move", unit: foe.id, to: { x: 10, y: 6 } } as any);
  check("one blow for each enemy: its next step draws nothing more", fahar.actions === held - 1);
  const second = put(g, "soldier", { x: 14, y: 8 }, 400);
  second.moveLeft = 6;
  applyAction(g, "dm", { type: "move", unit: second.id, to: { x: 12, y: 8 } } as any);
  const dark = put(g, "soldier", { x: 22, y: 4 }, 400);
  dark.moveLeft = 6;
  const heldNow = fahar.actions;
  applyAction(g, "dm", { type: "move", unit: dark.id, to: { x: 20, y: 4 } } as any);
  check("what moves out of the party's sight draws nothing", fahar.actions === heldNow);
  check("a second enemy draws the next held attack", held < 2 || fahar.actions === held - 2, fahar.actions);
  check("a hero not on overwatch does nothing", !knife.overwatch && !knife.watched);
  endDmPhase(g);
  check("the stance stands in the next round, with fresh attacks", fahar.overwatch === true && fahar.actions === kitOf(fahar).actions && !fahar.watched);
  check("and can be turned off, even after the turn is ended", (() => { applyAction(g, fahar.id, { type: "endTurn", unit: fahar.id } as any); return stance(g, fahar, "overwatch", false).ok && !fahar.overwatch; })());
}
{
  // the point of it: something that comes up out of the ground beside a hero is struck as it does
  const g = hall();
  const knife = hero(g, "knife");
  knife.pos = { x: 8, y: 6 };
  const worm = put(g, "burrower", { x: 14, y: 6 }, 300);
  stance(g, knife, "overwatch", true);
  endPlayersPhase(g);
  worm.burrowed = true;
  const hp = worm.hp, held = knife.actions;
  autoActUnit(g, worm, true);
  check("a burrower that comes up to bite a hero on overwatch is struck for it", knife.actions < held && (worm.hp < hp || g.log.some((l) => /was waiting for that/.test(l))), `${hp} -> ${worm.hp}, attacks ${held} -> ${knife.actions}`);
}

// ================================================================ fleeing
{
  const g = hall();
  g.campaign.inventory.gold = 1000; g.campaign.inventory.reagents = 10;
  g.ledger.gold = 400; g.ledger.reagents = 4; // what this delve has brought in so far
  const hs = heroes(g);
  hs[3].hp = 0; hs[3].down = true; // one is down: the three still standing decide
  const before = hs.map((h) => h.hp);
  check("one hero calling for it does not end the fight", stance(g, hs[0], "flee", true).ok && g.phase === "players" && hs[0].flee === true);
  check("a hero can take it back", stance(g, hs[0], "flee", false).ok && !hs[0].flee);
  stance(g, hs[0], "flee", true); stance(g, hs[1], "flee", true);
  check("two of three is not enough", g.phase === "players");
  const r = stance(g, hs[2], "flee", true);
  check("when everyone standing agrees the fight is over: a retreat", r.ok && g.phase === "delveEnd" && g.delve?.result === "retreat" && g.delve.fled === true, g.phase);
  check("each of them lost a quarter of their health", [0, 1, 2].every((i) => hs[i].hp === before[i] - Math.ceil(hs[i].maxHp * FLEE.hurt)), [0, 1, 2].map((i) => `${before[i]}->${hs[i].hp}`).join(" "));
  check("the party dropped a quarter of the delve's gold", g.campaign.inventory.gold === 1000 - 100, g.campaign.inventory.gold);
  check("and a quarter of its reagents plus 2", g.campaign.inventory.reagents === 10 - (1 + FLEE.pack), g.campaign.inventory.reagents);
  check("the summary says what it cost", g.ledger.lines.some((l) => /Running cost/.test(l)));
}
{
  const g = hall();
  const h = heroes(g)[0];
  h.hp = 3;
  for (const x of heroes(g)) stance(g, x, "flee", true);
  check("running never kills: a hero at 3 HP leaves at 1", g.phase === "delveEnd" && h.hp === 1, h.hp);
  const g2 = hall();
  endPlayersPhase(g2);
  check("not in the hive's turn", !stance(g2, heroes(g2)[0], "flee", true).ok);
}

// ================================================================ pirate captains and gun crews
{
  const cap = TEMPLATES.captain;
  check("a captain has two attacks a turn, each one cut or one shot", cap.actions === 2 && ABILITIES.sabre.param.hits === 1 && ABILITIES.captainPistol.param.hits === 1);
  const g = hall();
  const knife = hero(g, "knife");
  knife.pos = { x: 10, y: 6 }; knife.hp = knife.maxHp = 5000;
  const c = put(g, "captain", { x: 11, y: 6 });
  endPlayersPhase(g);
  const n0 = g.log.length;
  check("she makes both in one turn", c.actions === 2 && act(g, c, "sabre", { targetUnit: knife.id }).ok && act(g, c, "sabre", { targetUnit: knife.id }).ok && !act(g, c, "sabre", { targetUnit: knife.id }).ok, g.log.length - n0);
}

// ================================================================ the Efreet
{
  const e = TEMPLATES.efreet;
  check("the Efreet has the Wave of Fire, and hits harder across the board", e.abilities.includes("fireWave") && ABILITIES.efreetScimitar.param.dmg === "2d8+8" && ABILITIES.hurlFlame.param.dmg === "8d6" && ABILITIES.pillarOfFire.param.dmg === "10d6" && MAGMA.dmg === "3d10");
  check("fire elementals, magmin and salamanders hit harder too", ABILITIES.flameTouch.param.dmg === "2d10+6" && ABILITIES.magminTouch.param.dmg === "2d8+2" && ABILITIES.hotSpear.param.bonusDmg === "2d6");
  const g = hall();
  for (const h of heroes(g)) { h.hp = h.maxHp = 5000; h.save = -50; } // (nobody saves)
  const ef = put(g, "efreet", { x: 6, y: 6 });
  const [a, b, c2, d] = heroes(g);
  a.pos = { x: 8, y: 6 }; b.pos = { x: 10, y: 5 }; c2.pos = { x: 9, y: 7 };
  d.pos = { x: 8, y: 9 }; // out of the band
  endPlayersPhase(g);
  const r = act(g, ef, "fireWave", { target: { x: 7, y: 6 } });
  check("the wave rolls east: the three in its path burn", r.ok && [a, b, c2].every((h) => h.hp < 5000 && h.status.burning), r.error);
  check("and are carried 3 tiles along with it", a.pos.x === 11 && b.pos.x === 13 && c2.pos.x === 12 && a.pos.y === 6, [a, b, c2].map((h) => `${h.pos.x},${h.pos.y}`).join(" "));
  check("the one beside it is untouched", d.hp === 5000 && d.pos.x === 8);
  check("it is 8 tiles long and no longer", (() => { a.pos = { x: 15, y: 6 }; const hp = a.hp; ef.actions = 1; const ok = act(g, ef, "fireWave", { target: { x: 7, y: 6 } }).ok; return ok && a.hp === hp; })());
  check("twice a fight", !((ef.actions = 1) && act(g, ef, "fireWave", { target: { x: 7, y: 6 } }).ok));
}
{
  // left to itself, he sends it down the side with two or more of the party in it
  const g = hall();
  for (const h of heroes(g)) h.hp = h.maxHp = 5000;
  const ef = put(g, "efreet", { x: 12, y: 6 });
  const [a, b, c2, d] = heroes(g);
  a.pos = { x: 15, y: 6 }; b.pos = { x: 16, y: 7 }; c2.pos = { x: 4, y: 3 }; d.pos = { x: 3, y: 9 };
  endPlayersPhase(g);
  autoActUnit(g, ef, true);
  check("on his own the Efreet uses the wave on two heroes in a row", ef.uses.fireWave === 1 && g.log.some((l) => /Wave of Fire rolls east/.test(l)), g.log.slice(-6).join(" / "));
}

// ================================================================ the bosses throw people
{
  check("the Maw, the Matriarch and Entheranax each have a throw", TEMPLATES.pitfiend.abilities.includes("fiendHurl") && TEMPLATES.matriarch.abilities.includes("tailSweep") && TEMPLATES.entheranax.abilities.includes("wingBuffet"));
  const g = hall();
  for (const h of heroes(g)) { h.hp = h.maxHp = 5000; h.save = -50; h.def = -50; }
  const maw = put(g, "pitfiend", { x: 8, y: 6 });
  const knife = hero(g, "knife"), fahar = hero(g, "fahar");
  knife.pos = { x: 10, y: 6 };
  endPlayersPhase(g);
  const r = act(g, maw, "fiendHurl", { targetUnit: knife.id });
  check("the Maw's Backhand throws a hero 4 tiles", r.ok && knife.pos.x === 14 && knife.pos.y === 6 && knife.hp < 5000, r.error ?? JSON.stringify(knife.pos));
  check("three times a fight", maw.uses.fiendHurl === 2);
  // on its own: once a turn, then its claws
  knife.pos = { x: 10, y: 6 };
  maw.actions = 2;
  autoActUnit(g, maw, true);
  check("on its own it throws once a turn", maw.uses.fiendHurl === 1, maw.uses.fiendHurl);
  // the Matriarch's sweep
  const mat = put(g, "matriarch", { x: 18, y: 6 });
  mat.actions = 2;
  knife.pos = { x: 20, y: 6 }; fahar.pos = { x: 16, y: 6 };
  const r2 = act(g, mat, "tailSweep");
  check("the Matriarch's Tail Sweep throws everyone near her 3 tiles away", r2.ok && knife.pos.x === 23 && fahar.pos.x === 13, r2.error ?? `${knife.pos.x} ${fahar.pos.x}`);
}

// ================================================================ the Vir Auditor
{
  const t = TEMPLATES.auditor;
  const rays = t.abilities.filter((id) => ABILITIES[id].kind === "eyeRay");
  check("the Vir Auditor has ten rays and its stare", rays.length === 10 && t.abilities.includes("rotGaze") && t.actions === 3 && t.tags.includes("flying"));
  check("every ray says what it does, in the Auditor's own words", rays.every((id) => ABILITIES[id].desc.length > 40 && /Each head once a turn\.$/.test(ABILITIES[id].desc) && !/^\[/.test(ABILITIES[id].desc)));
  check("it leaves a relic of its own", RELICS.some((r) => r.tier === "boss" && r.boss === "auditor" && (r.grant ?? []).includes("relicFling")));

  const fresh = () => {
    const g = hall();
    for (const h of heroes(g)) { h.hp = h.maxHp = 5000; h.save = -50; }
    const b = put(g, "auditor", { x: 14, y: 6 });
    endPlayersPhase(g);
    return { g, b, knife: hero(g, "knife"), fahar: hero(g, "fahar"), zid: hero(g, "zidrani"), zax: hero(g, "zaxon") };
  };
  {
    const { g, b, knife, fahar } = fresh();
    knife.pos = { x: 8, y: 6 }; fahar.pos = { x: 8, y: 5 };
    check("each head fires once a turn", act(g, b, "rayDread", { targetUnit: knife.id }).ok && !act(g, b, "rayDread", { targetUnit: fahar.id }).ok);
    check("Dread of the Swarm: psychic damage and fear", knife.hp < 5000 && knife.status.frightened > 0);
    check("three rays a turn, three different heads", act(g, b, "rayMire", { targetUnit: knife.id }).ok && act(g, b, "rayChitin", { targetUnit: knife.id }).ok && !act(g, b, "rayWither", { targetUnit: knife.id }).ok);
    check("Mire Ray slows, Chitin Ray crusts over", knife.status.sunk > 0 && knife.status.slowed > 0 && knife.status.corroded > 0);
    endDmPhase(g); endPlayersPhase(g);
    check("next turn its heads are ready again", act(g, b, "rayDread", { targetUnit: fahar.id }).ok);
  }
  {
    const { g, b, knife, fahar } = fresh();
    knife.pos = { x: 8, y: 6 }; fahar.pos = { x: 8, y: 5 }; fahar.def = -50;
    const hp = fahar.hp;
    act(g, b, "rayWhisper", { targetUnit: knife.id });
    check("Hive's Whisper: the hero strikes the friend beside them", knife.status.charmed > 0 && fahar.hp < hp, `${hp} -> ${fahar.hp}`);
    endDmPhase(g);
    knife.pos = { x: 13, y: 6 };
    check("and cannot attack the Auditor on their next turn", !act(g, knife, "sword", { targetUnit: b.id }).ok);
    const other = put(g, "soldier", { x: 12, y: 6 }, 300);
    check("though they can attack anything else", act(g, knife, "sword", { targetUnit: other.id }).ok);
  }
  {
    const { g, b, knife, fahar } = fresh();
    knife.pos = { x: 8, y: 6 }; fahar.pos = { x: 8, y: 5 };
    act(g, b, "rayTorpor", { targetUnit: knife.id });
    act(g, b, "rayCocoon", { targetUnit: fahar.id });
    check("Cocooning Ray restrains", fahar.status.restrained > 0);
    endDmPhase(g);
    check("Torpor Ray: asleep, their turn is lost", knife.status.asleep > 0 && knife.done && knife.actions === 0);
    const zid = hero(g, "zidrani");
    zid.pos = { x: 9, y: 6 };
    const r = applyAction(g, zid.id, { type: "freeAlly", unit: zid.id, target: knife.id } as any);
    check("an ally beside them shakes them awake, and they have their turn", r.ok && !knife.status.asleep && !knife.done && knife.actions > 0, r.error);
  }
  {
    const { g, b, knife } = fresh();
    knife.pos = { x: 8, y: 6 };
    act(g, b, "rayTorpor", { targetUnit: knife.id });
    damage(g, null, knife, 5, "fire");
    check("or anything that hurts them wakes them", !knife.status.asleep);
  }
  {
    const { g, b, knife, fahar, zid } = fresh();
    knife.pos = { x: 11, y: 6 }; fahar.pos = { x: 8, y: 4 }; zid.pos = { x: 8, y: 8 };
    b.hp = 200;
    act(g, b, "rayFling", { targetUnit: knife.id });
    check("Flinging Ray throws them 5 tiles away", knife.pos.x === 6 && knife.pos.y === 6, JSON.stringify(knife.pos));
    act(g, b, "rayWither", { targetUnit: fahar.id });
    check("Withering Ray: it mends by half of what it takes", fahar.hp < 5000 && b.hp === 200 + Math.floor((5000 - fahar.hp) / 2), `${b.hp}`);
    act(g, b, "rayDissolve", { targetUnit: zid.id });
    check("Dissolving Ray leaves acid where they stand", zid.hp < 5000 && g.room!.fx.some((f) => f.kind === "acidpool" && f.pos.x === zid.pos.x && f.pos.y === zid.pos.y));
  }
  {
    const { g, b, fahar: knife } = fresh(); // (not Knife Handle: his demigod's gift would stand him straight back up)
    knife.pos = { x: 8, y: 6 }; knife.hp = 5;
    const n = enemies(g).filter((e) => e.templ === "maggotling").length;
    act(g, b, "rayHatch", { targetUnit: knife.id });
    check("Hatching Ray: whoever it drops, two maggotlings crawl out of", knife.down === true && enemies(g).filter((e) => e.templ === "maggotling").length === n + 2);
  }
  {
    const { g, b, knife, zid, fahar } = fresh();
    knife.pos = { x: 9, y: 6 }; zid.pos = { x: 10, y: 7 }; fahar.pos = { x: 10, y: 3 };
    const r = act(g, b, "rotGaze", { target: { x: 13, y: 6 } });
    check("Rotting Gaze: the band west of it falls on two heroes, and costs a bonus action", r.ok && knife.status.gazed > 0 && zid.status.gazed > 0 && !fahar.status.gazed && b.bonus === 0 && b.actions === 3, r.error);
    endDmPhase(g);
    check("under it nothing with limited uses answers", !act(g, zid, "fireball", { target: { x: 14, y: 6 } }).ok && !act(g, knife, "surge").ok);
    check("plain attacks still do", (() => { knife.pos = { x: 13, y: 6 }; return act(g, knife, "sword", { targetUnit: b.id }).ok; })());
    check("the hero it missed casts as ever", (() => { fahar.pos = { x: 9, y: 3 }; return kitOf(fahar).abilities.filter((id) => ABILITIES[id].uses).length === 0 || !fahar.status.gazed; })());
    endPlayersPhase(g); endDmPhase(g);
    check("and it passes after their turn", !knife.status.gazed && !zid.status.gazed);
  }
  {
    // on its own: its stare, three different rays, and nobody left standing beside it if it can help it
    const { g, b, knife, fahar, zid, zax } = fresh();
    knife.pos = { x: 9, y: 6 }; fahar.pos = { x: 8, y: 4 }; zid.pos = { x: 8, y: 8 }; zax.pos = { x: 7, y: 6 };
    autoActUnit(g, b, true);
    check("on its own it fires three different rays and turns its stare", (b.raysUsed ?? []).length === 3 && new Set(b.raysUsed).size === 3 && b.actions === 0 && b.bonus === 0, (b.raysUsed ?? []).join(","));
  }
}

// ================================================================ the Auditor is summoned, never dealt
{
  check("it is not a boss the hive deals into a boss room, nor one an outcropping gets", !BOSSES.includes("auditor") && !OUTCROP_BOSSES.includes("auditor") && SUMMONED.includes("auditor"));
  const g = hall(false);
  const bud = g.budget;
  const r = dmAction(g, { type: "spawn", templ: "auditor", pos: { x: 14, y: 6 } } as any);
  check("the DM stands it in a hive fight for free", r.ok && g.budget === bud && enemies(g).some((e) => e.templ === "auditor"), r.error);
  dmAction(g, { type: "remove", id: enemies(g).find((e) => e.templ === "auditor")!.id } as any);
  check("and taking it away again gives no budget back", g.budget === bud);
  const g2 = hall();
  check("in the middle of a fight nothing else arrives in plain sight", !dmAction(g2, { type: "spawn", templ: "maggotling", pos: { x: 4, y: 6 } } as any).ok);
  const r2 = dmAction(g2, { type: "spawn", templ: "auditor", pos: { x: 4, y: 6 } } as any);
  check("but the Auditor does: it arrives where it likes", r2.ok && enemies(g2).some((e) => e.templ === "auditor"), r2.error);
  const g3 = newGame(); g3.rngState = 5; startSurface(g3, "deck", MAIN, 3);
  const free = (() => { const rm = g3.room!; for (let y = 2; y < rm.h - 2; y++) for (let x = rm.w - 3; x > 2; x--) { const t = tile(g3, { x, y })?.t; if (t !== "wall" && t !== "climb" && !rm.startBox?.some((q) => q.x === x && q.y === y) && !g3.units.some((u) => u.pos.x === x && u.pos.y === y)) return { x, y }; } throw new Error("no free tile"); })();
  const r3 = dmAction(g3, { type: "spawn", templ: "auditor", pos: free } as any);
  check("it comes to the surface too, where nothing else of the hive does", r3.ok && !dmAction(g3, { type: "spawn", templ: "soldier", pos: { x: free.x, y: free.y + 1 } } as any).ok, r3.error);
  check("the DM's page offers it there", spawnAllowed(g3, "auditor") && !spawnAllowed(g3, "pitfiend"));
  const { g: g4, m } = grownHall();
  const b = spawnUnit(g4, "auditor", { x: 14, y: 6 })!;
  damage(g4, hero(g4, "knife"), b, 99999, "force");
  check("killed on a map, it leaves its own relic where it falls", (m.relics ?? []).filter((x) => x.id === "r_auditor").length === 1);
  const b2 = spawnUnit(g4, "auditor", { x: 14, y: 6 })!;
  damage(g4, hero(g4, "knife"), b2, 99999, "force");
  check("but only the once", (m.relics ?? []).filter((x) => x.id === "r_auditor").length === 1);
}

// ================================================================ an outcropping's free boss
{
  const mk = () => { const g = newGame(); g.rngState = 5; startSurface(g, "outcrop", MAIN, 3); return g; };
  const g = mk();
  const spot = (() => { const r = g.room!; for (let y = 3; y < r.h - 3; y++) for (let x = 12; x < r.w - 4; x++) if ([0, 1, 2].every((d) => tile(g, { x: x + d, y })?.t === "sand" && !g.units.some((u) => u.pos.x === x + d && u.pos.y === y))) return { x, y }; throw new Error("no spot"); })();
  const bud = g.budget;
  check("the DM's page offers the bosses for an outcropping", JSON.stringify(makeView(g, "dm").outcrop) === JSON.stringify({ bosses: OUTCROP_BOSSES, used: false }) && makeView(g, "player", "knife").outcrop === undefined);
  const r = dmAction(g, { type: "spawn", templ: "lich", pos: spot } as any);
  check("one boss stands on it for free", r.ok && g.budget === bud && enemies(g).some((e) => e.templ === "lich"), r.error);
  check("only one", !dmAction(g, { type: "spawn", templ: "pitfiend", pos: { x: spot.x + 2, y: spot.y } } as any).ok && makeView(g, "dm").outcrop?.used === true);
  const b = enemies(g).find((e) => e.templ === "lich")!;
  dmAction(g, { type: "remove", id: b.id } as any);
  const r2 = dmAction(g, { type: "spawn", templ: "efreet", pos: spot } as any);
  check("removed, another can be chosen: the Efreet or the hydra too", r2.ok && OUTCROP_BOSSES.includes("hydra"), r2.error);
  const g2 = mk();
  put(g2, "magmin", { x: spot.x + 1, y: spot.y });
  beginCombat(g2);
  check("not once the fight has begun", !dmAction(g2, { type: "spawn", templ: "pitfiend", pos: spot } as any).ok);
  check("and the hive's rank and file still do not come out here", !dmAction(mk(), { type: "spawn", templ: "soldier", pos: spot } as any).ok);
  const g3 = newGame(); g3.rngState = 5; startSurface(g3, "deck", MAIN, 3);
  check("nor is there a free boss anywhere but an outcropping", makeView(g3, "dm").outcrop === undefined && !dmAction(g3, { type: "spawn", templ: "pitfiend", pos: { x: 14, y: 9 } } as any).ok);
}

// ================================================================ the hive's own boons
{
  const { g, m } = grownHall(() => {}, false);
  check("nothing is owed before the party has had boons", hiveOwed(m) === 0 && !takeHiveBoon(m, "hb_carapace").ok);
  m.boonRounds = 4;
  check("one pick for every time the party was handed boons", hiveOwed(m) === 4);
  check("the DM sees them and the players do not", makeView(g, "dm").map?.growth?.hive?.owed === 4 && makeView(g, "dm").map?.growth?.hive?.boons.length === HIVE_BOONS.length && makeView(g, "player", "knife").map?.growth?.hive === undefined);
  check("Surface Brood is an advanced boon: not among the first three", !takeHiveBoon(m, "hb_surface").ok);
  check("a lasting boon is taken once", takeHiveBoon(m, "hb_carapace").ok && !takeHiveBoon(m, "hb_carapace").ok && hiveOwed(m) === 3);
  check("a one-fight boon can be taken again and again", takeHiveBoon(m, "hf_swarm").ok && takeHiveBoon(m, "hf_swarm").ok && m.hiveCharges?.hf_swarm === 2 && hiveOwed(m) === 1);
  check("after three picks Surface Brood is on offer", takeHiveBoon(m, "hb_surface").ok && hiveOwed(m) === 0 && !takeHiveBoon(m, "hb_venom").ok);
}
{
  const plain = grownHall().g;
  const base = put(plain, "soldier", { x: 20, y: 5 });
  const { g, m } = grownHall((mm) => { mm.hiveBoons = ["hb_carapace", "hb_brood", "hb_venom", "hb_legs", "hb_larder"]; mm.hiveCharges = { hf_swarm: 1, hf_alpha: 1, hf_frenzy: 1 }; }, false);
  const s = put(g, "soldier", { x: 20, y: 5 });
  check("Thickened Carapace, Swollen Brood, Quickened Legs: a tougher, quicker soldier", s.def === base.def + HIVE_RULES.def && s.maxHp === Math.round(base.maxHp * (1 + HIVE_RULES.hp)) && s.speed === base.speed + HIVE_RULES.speed, `${s.def} ${s.maxHp} ${s.speed}`);
  const boss = put(g, "pitfiend", { x: 16, y: 5 });
  check("a boss is not swollen", boss.maxHp === TEMPLATES.pitfiend.hp);
  check("Deep Larders: 1 more budget a round", g.income === plain.income + HIVE_RULES.income, g.income);
  const knife = hero(g, "knife");
  knife.hp = knife.maxHp = 5000; knife.def = -50; knife.pos = { x: 19, y: 5 };
  // Venom Glands: the same dice, 2 more a hit
  const dmgOf = (gg: Game, u: Unit, tgt: Unit) => { gg.rngState = 99; const hp = tgt.hp; applyAction(gg, "dm", { type: "ability", unit: u.id, ability: "blade2", targetUnit: tgt.id } as any); return hp - tgt.hp; };
  beginCombat(g); endPlayersPhase(g);
  beginCombat(plain);
  const k2 = hero(plain, "knife"); k2.hp = k2.maxHp = 5000; k2.def = -50; k2.pos = { x: 19, y: 5 };
  endPlayersPhase(plain);
  const hits = ABILITIES.blade2.param.hits ?? 1;
  const d1 = dmgOf(g, s, knife), d0 = dmgOf(plain, base, k2);
  check("Venom Glands: 2 more damage on each hit", d1 === d0 + HIVE_RULES.dmg * hits, `${d0} -> ${d1} (${hits} hits)`);
  // the charges
  const bud = g.budget;
  check("Reinforcements: 12 budget, once", dmAction(g, { type: "hiveSpend", boon: "hf_swarm" } as any).ok && g.budget === bud + HIVE_RULES.swarm && !dmAction(g, { type: "hiveSpend", boon: "hf_swarm" } as any).ok && m.hiveCharges?.hf_swarm === 0);
  const hp = s.maxHp, atk = hitBonus(g, s, knife);
  check("Alpha needs a creature that is not a boss", !dmAction(g, { type: "hiveSpend", boon: "hf_alpha" } as any).ok && !dmAction(g, { type: "hiveSpend", boon: "hf_alpha", id: boss.id } as any).ok && m.hiveCharges?.hf_alpha === 1);
  const ra = dmAction(g, { type: "hiveSpend", boon: "hf_alpha", id: s.id } as any);
  check("Alpha: half again its health, 2 better to hit", ra.ok && s.alpha === true && s.maxHp === hp + Math.round(hp * HIVE_RULES.alphaHp) && hitBonus(g, s, knife) === atk + HIVE_RULES.alphaAtk && /^Alpha /.test(s.name), ra.error);
  s.actions = 1;
  const d2 = dmgOf(g, s, knife);
  check("and 4 more damage a hit", d2 === d1 + HIVE_RULES.alphaDmg * hits, `${d1} -> ${d2}`);
  const atk2 = hitBonus(g, boss, knife);
  check("Frenzy: everything of the DM's is 2 better to hit for 2 rounds", dmAction(g, { type: "hiveSpend", boon: "hf_frenzy" } as any).ok && hitBonus(g, boss, knife) === atk2 + HIVE_RULES.frenzyAtk && boss.status.frenzied === HIVE_RULES.frenzyRounds);
}
{
  // Riddled Rock: one more mouth in the same room
  const a = generateRoom(1234, "skirmish", 0), b = generateRoom(1234, "skirmish", 0, 1);
  check("Riddled Rock: a room of the hive has one more tunnel mouth", b.mouths.length === a.mouths.length + 1, `${a.mouths.length} -> ${b.mouths.length}`);
}
{
  // Surface Brood: the hive's creatures in a fight on the Dune Sea
  // (a fight met on the chart, which is part of the expedition; one started from the lobby stands alone)
  const mk = (surface: boolean, atSea = true) => {
    const g = newGame(); g.rngState = 7;
    newMap(g, 4242, DEFAULT_LORE, true); mapBegin(g, MAIN);
    if (surface) g.campaign.map!.hiveBoons = ["hb_surface"];
    startSurface(g, "deck", MAIN, 3, atSea ? { kind: "travel" } : undefined);
    return g;
  };
  const spotOn = (g: Game) => { const r = g.room!; for (let y = 2; y < r.h - 2; y++) for (let x = r.w - 3; x > 10; x--) if (tile(g, { x, y })?.t === "sand" && !g.units.some((u) => u.pos.x === x && u.pos.y === y)) return { x, y }; throw new Error("no deck"); };
  const off = mk(false), on = mk(true);
  check("without it nothing of the hive is spawned on a deck", !dmAction(off, { type: "spawn", templ: "soldier", pos: spotOn(off) } as any).ok && makeView(off, "dm").abroad === undefined);
  const bud = on.budget, r = dmAction(on, { type: "spawn", templ: "soldier", pos: spotOn(on) } as any);
  check("with Surface Brood the DM spawns the hive's creatures there, at their cost", r.ok && on.budget === bud - TEMPLATES.soldier.cost && JSON.stringify(makeView(on, "dm").abroad) === JSON.stringify(SPAWNABLE), r.error);
  check("but not its bosses", !dmAction(on, { type: "spawn", templ: "pitfiend", pos: spotOn(on) } as any).ok);
  const alone = mk(true, false);
  check("nor anything of the hive in a deck fight started from the lobby, which is no part of the expedition", !dmAction(alone, { type: "spawn", templ: "soldier", pos: spotOn(alone) } as any).ok && makeView(alone, "dm").abroad === undefined);
}

// ================================================================ the Prism of Changing
{
  const gd = GOODS.find((x) => x.id === "prism");
  check("the Prism of Changing is for sale at Sanspire", !!gd && gd.port === "home" && gd.kind === "worn" && gd.relic === "s_prism" && RELICS.some((r) => r.id === "s_prism" && (r.grant ?? []).includes("prismTune")));
  const { g, m } = grownHall((mm) => { mm.relics = [...(mm.relics ?? []), { id: "s_prism", holder: "zidrani", from: "Sanspire" }]; });
  const zid = hero(g, "zidrani"), knife = hero(g, "knife");
  check("its wearer has it on their bar, and nobody else", kitOf(zid).abilities.includes("prismTune") && !kitOf(knife).abilities.includes("prismTune"));
  const foe = put(g, "soldier", { x: 12, y: 6 }, 5000);
  foe.resist = { cold: 0 }; // nothing cold hurts it: so a fireball turned to cold does nothing, and one left alone burns
  zid.pos = { x: 6, y: 6 };
  check("an element has to be one of the seven", !act(g, zid, "prismTune", { opt: "slashing" }).ok && ELEMENTS.length === 7);
  const r = act(g, zid, "prismTune", { opt: "cold" });
  check("turned to cold, for free", r.ok && zid.element === "cold" && m.elements?.zidrani === "cold" && zid.actions === kitOf(zid).actions && zid.bonus === 1, r.error);
  check("everyone sees what it is set to", makeView(g, "player", "knife").units.find((u) => u.id === zid.id)?.element === "cold");
  act(g, zid, "fireball", { target: { x: 12, y: 6 } });
  check("her fireball is cold now: the thing that cold cannot hurt takes nothing", foe.hp === 5000, foe.hp);
  check("damage that is not an element is left alone", damage(g, zid, foe, 10, "slashing") === 10 && foe.hp === 4990);
  zid.free = 1;
  act(g, zid, "prismTune", { opt: "off" });
  check("put away, her fire is fire again", !zid.element && m.elements?.zidrani === undefined && damage(g, zid, foe, 10, "fire") === 10);
  zid.free = 1;
  act(g, zid, "prismTune", { opt: "acid" });
  const g2 = newGame(); g2.rngState = 7; g2.campaign = g.campaign;
  startDelve(g2, 1, MAIN, 12, { hex: m.at, kinds: ["skirmish"] });
  check("it stays set from fight to fight", hero(g2, "zidrani").element === "acid");
}

// ================================================================ what the review of 2026-12-28 found
{
  // a held shot and the Whisper
  const g = hall();
  const fahar = hero(g, "fahar"), knife = hero(g, "knife");
  fahar.pos = { x: 6, y: 6 }; knife.pos = { x: 7, y: 6 };
  fahar.hp = fahar.maxHp = 5000; knife.hp = knife.maxHp = 5000;
  fahar.save = -99; // (so the Whisper takes)
  const aud = put(g, "auditor", { x: 14, y: 6 });
  stance(g, fahar, "overwatch", true);
  for (const h of liveHeroes(g)) applyAction(g, h.id, { type: "endTurn", unit: h.id } as any);
  toDm(g);
  const held = fahar.actions, hp = aud.hp;
  const r = act(g, aud, "rayWhisper", { targetUnit: fahar.id });
  check("(the Whisper takes a hero on overwatch)", r.ok && !!fahar.status.charmed && held > 0, [r.error, fahar.status.charmed, held].join());
  check("charmed, his held shot does not go into the Auditor", fahar.actions === held && aud.hp === hp, `held ${held} -> ${fahar.actions}, the Auditor ${hp} -> ${aud.hp}`);
  // (and a hero it has not charmed still answers it)
  const g2 = hall();
  const f2 = hero(g2, "fahar");
  f2.pos = { x: 6, y: 6 }; f2.hp = f2.maxHp = 5000; f2.atk = 100;
  const a2 = put(g2, "auditor", { x: 14, y: 6 });
  stance(g2, f2, "overwatch", true);
  for (const h of liveHeroes(g2)) applyAction(g2, h.id, { type: "endTurn", unit: h.id } as any);
  toDm(g2);
  const held2 = f2.actions;
  act(g2, a2, "rayHatch", { targetUnit: f2.id });
  check("...and uncharmed, it does", f2.actions === held2 - 1, `held ${held2} -> ${f2.actions}`);
}
{
  // the one who would not run falls
  const g = hall();
  const hs = liveHeroes(g);
  const last = hs[hs.length - 1];
  for (const h of hs) if (h !== last) stance(g, h, "flee", true);
  check("(three of four call for it, and the party stays)", g.phase === "players");
  damage(g, null, last, 99999, "slashing");
  const first = liveHeroes(g)[0];
  applyAction(g, first.id, { type: "move", unit: first.id, to: { x: first.pos.x + 1, y: first.pos.y } } as any);
  check("when the holdout falls, everyone standing has called it: the party runs without anyone calling again", g.phase === "delveEnd" && g.delve?.fled === true, g.phase);
  // (and it is not counted while one who stands has not called it)
  const g2 = hall();
  const h2 = liveHeroes(g2);
  stance(g2, h2[0], "flee", true);
  damage(g2, null, h2[3], 99999, "slashing");
  applyAction(g2, h2[1].id, { type: "move", unit: h2[1].id, to: { x: h2[1].pos.x + 1, y: h2[1].pos.y } } as any);
  check("...and not while somebody still standing has not", g2.phase === "players");
}
{
  // the hive's boons belong to the expedition, as the heroes' do
  const g = newGame();
  g.rngState = 7;
  if (!newMap(g, 4242, DEFAULT_LORE, true).ok) throw new Error("no map");
  const m = g.campaign.map!;
  if (!mapBegin(g, MAIN).ok) throw new Error("could not begin");
  m.boonRounds = 4;
  for (const b of ["hb_carapace", "hb_brood", "hb_legs", "hf_swarm"]) takeHiveBoon(m, b);
  mapClose(g);
  startDelve(g, 4, MAIN, 99); // from the lobby: a delve that stands alone
  const r = g.room!;
  let spot: Pos | null = null;
  for (let y = 1; y < r.h - 1 && !spot; y++) for (let x = r.w - 6; x > 10 && !spot; x--) if (tile(g, { x, y }).t === "sand" && !g.units.some((u) => u.pos.x === x && u.pos.y === y)) spot = { x, y };
  const sol = spawnUnit(g, "soldier", spot!)!;
  const T = TEMPLATES.soldier;
  check("in a delve started from the lobby the hive's lasting boons do not count", sol.def === T.def && sol.maxHp === T.hp && sol.speed === T.speed, [sol.def, sol.maxHp, sol.speed].join());
  const bud = g.budget;
  const sp = dmAction(g, { type: "hiveSpend", boon: "hf_swarm" } as any);
  check("...and no charge can be spent there: it stays with the map", !sp.ok && g.budget === bud && (m.hiveCharges?.hf_swarm ?? 0) === 1, [sp.error, g.budget - bud, m.hiveCharges?.hf_swarm].join());
  check("...and the DM is told why", /not part of the expedition/.test(sp.error ?? ""), sp.error);
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
