// Rule checks for the two bosses added on 2026-11-22: the Infested Lich (and his phylactery) and the Clockwork
// Warden (and its program). Run:  npx tsx scripts/bosstest.ts
import {
  applyAction, beginCombat, damage, dmAction, endDmPhase, endPlayersPhase, enemies, heroes, liveHeroes, newGame, startDelve,
  dist, spawnUnit, checkEnd, phylacteryOf, lichOf, LICH, queueInstr, autoProgram, FREED_MOVE,
} from "../shared/engine";
import { ABILITIES, BOSSES, TEMPLATES } from "../shared/data";
import { PROGRAM_SLOTS } from "../shared/program";
import { makeView } from "../shared/view";
import { autoActAll, autoActUnit } from "../shared/ai";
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
const lost = (u: Unit) => u.maxHp - u.hp;
/** A bare hall, x 2..24 by y 3..9, with the party down the left wall and nothing else in it. One room, so winning it ends the delve. */
function hall(party = ["knife", "fahar", "zaxon", "zidrani"], rng = 3): Game {
  const g = newGame();
  g.rngState = rng;
  startDelve(g, 1, party, 11, { hex: 0, kinds: ["skirmish"] });
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  return g;
}
function spawn(g: Game, templ: string, pos: Pos) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  return u;
}
/** The DM's own spawn tool (setup only in these tests: it refuses tiles in sight once a fight is on). */
function place(g: Game, templ: string, pos: Pos) {
  const r = dmAction(g, { type: "spawn", templ, pos });
  if (!r.ok) throw new Error(r.error);
  return enemies(g).filter((e) => e.templ === templ).pop()!;
}

// ================================================================ the lich
{
  check("both new bosses are on the DM's list", BOSSES.includes("lich") && BOSSES.includes("warden"));
  let g = hall();
  let lich = place(g, "lich", { x: 20, y: 6 });
  let ph = phylacteryOf(g, lich)!;
  check("placing the lich drops his phylactery beside him", !!ph && dist(ph.pos, lich.pos) === 1 && ph.owner === lich.id && !!ph.isObject, ph && `${ph.pos.x},${ph.pos.y}`);
  check("...and the lich stands where the DM put him", lich.pos.x === 20 && lich.pos.y === 6);
  check("across the room in the dark the party sees neither him nor the phylactery (normal fog)", !makeView(g, "player", "knife").units.some((u) => u.templ === "phylactery" || u.templ === "lich"));
  {
    const kn = hero(g, "knife"), was = { ...kn.pos };
    kn.pos = { x: ph.pos.x - 4, y: ph.pos.y };
    const pv = makeView(g, "player", "knife").units.find((u) => u.templ === "phylactery");
    check("once it is in sight it is plain to see, with its ward", !!pv && pv.warded === true);
    kn.pos = was;
  }
  beginCombat(g);
  const knife = hero(g, "knife"), zid = hero(g, "zidrani");

  // warded while he stands
  let h0 = ph.hp;
  damage(g, knife, ph, 100, "slashing");
  check("while he stands the phylactery takes half damage", h0 - ph.hp === 50, h0 - ph.hp);
  check("...and the view says it is warded", makeView(g, "dm").units.find((u) => u.id === ph.id)!.warded === true);

  // collapse
  const gold0 = g.campaign.inventory.gold;
  lich.uses.rotBloom = 1;
  damage(g, knife, lich, 9999, "slashing");
  check("at 0 HP he collapses: off the board, kept inside the phylactery", !g.units.includes(lich) && ph.husk === lich && !lichOf(g, ph));
  check("...the room is not won, though nothing else is left alive", g.phase === "players" && !g.delve!.result, g.phase);
  check("...he pays no gold and counts as no kill", g.campaign.inventory.gold === gold0 && !g.ledger.killsByTempl.lich);
  check("...and he reforms two rounds on", ph.reform === g.round + LICH.reformAfter && makeView(g, "dm").units.find((u) => u.id === ph.id)!.reformIn === 2, ph.reform);
  h0 = ph.hp;
  damage(g, knife, ph, 40, "slashing");
  check("while he is down the phylactery takes full damage", h0 - ph.hp === 40, h0 - ph.hp);

  // reform, on the exact round
  const r0 = g.round; // collapsed in round 1
  endPlayersPhase(g); // hive's turn, round 1
  check("not when the hive moves that same round", !!ph.husk && g.round === r0);
  endDmPhase(g); endPlayersPhase(g); // hive's turn, round 2
  check("nor the round after", !!ph.husk && g.round === r0 + 1);
  endDmPhase(g); endPlayersPhase(g); // hive's turn, round 3
  check("he reforms when the hive moves two rounds later", !ph.husk && g.units.includes(lich) && g.round === r0 + 2, g.round);
  check("...beside his phylactery, at half health", dist(lich.pos, ph.pos) <= 1 && lich.hp === Math.ceil(lich.maxHp * LICH.reformHp), `${lich.hp} at ${dist(lich.pos, ph.pos)}`);
  check("...the same creature, with the spells he had left", lich.uses.rotBloom === 1 && lich.actions === 2, JSON.stringify(lich.uses));
  check("...and the phylactery is warded again", makeView(g, "dm").units.find((u) => u.id === ph.id)!.warded === true);

  // spells
  endDmPhase(g); endPlayersPhase(g);
  zid.pos = { x: 16, y: 6 }; zid.save = -99;
  const hpL = (lich.hp = 100);
  const z0 = zid.hp;
  const dr = act(g, lich, "lifeDrain", { targetUnit: zid.id });
  check("Life Drain: 6d8 necrotic, and he heals by what it dealt", dr.ok && z0 - zid.hp >= 6 && z0 - zid.hp <= 48 && lich.hp - hpL === z0 - zid.hp && lich.uses.lifeDrain === 2, dr.error ?? `${z0 - zid.hp} dealt, ${lich.hp - hpL} healed`);
  const gr = act(g, lich, "graspingDead", { targetUnit: zid.id });
  check("Grasping Dead restrains a hero who fails the save", gr.ok && zid.status.restrained === 2 && zid.moveLeft === 0, gr.error ?? JSON.stringify(zid.status));
  const n0 = enemies(g).length;
  lich.actions = 1;
  const rh = act(g, lich, "raiseHollow");
  const raised = enemies(g).filter((e) => e.templ === "archer");
  check("Raise the Hollow: two Hollow Archers, with no gold on them", rh.ok && enemies(g).length === n0 + 2 && raised.length === 2 && raised.every((a) => !a.purse), rh.error);
  lich.pos = { x: 10, y: 4 };
  const pc = act(g, lich, "phylacteryCall");
  check("Phylactery's Call puts him beside the phylactery, for his bonus action", pc.ok && dist(lich.pos, ph.pos) === 1 && lich.bonus === 0 && lich.uses.phylacteryCall === 1, pc.error);
  endDmPhase(g);
  check("the held hero is still restrained on their turn, and cannot move", !!zid.status.restrained && zid.moveLeft === 0);
  knife.pos = { x: 15, y: 6 };
  const a0 = knife.actions;
  const fr = applyAction(g, "knife", { type: "freeAlly", unit: "knife", target: "zidrani" });
  check("an ally beside them pulls them free for one action, and they get half their move", fr.ok && !zid.status.restrained && knife.actions === a0 - 1 && zid.moveLeft === Math.ceil(zid.speed * FREED_MOVE), fr.error ?? zid.moveLeft);
  check("...which is refused when nobody is held", !applyAction(g, "knife", { type: "freeAlly", unit: "knife", target: "zidrani" }).ok);

  // the phylactery is what has to die
  const gold1 = g.campaign.inventory.gold;
  damage(g, knife, ph, 9999, "fire");
  check("breaking the phylactery kills the standing lich at once", !g.units.includes(lich) && !enemies(g).some((e) => e.templ === "lich" || e.templ === "phylactery"));
  const purse = g.campaign.inventory.gold - gold1;
  check("...and this time he pays his purse (2d10 x 100)", purse >= 200 && purse <= 2000 && g.ledger.killsByTempl.lich === 1, purse);

  // broken while he lies collapsed: the room is won
  g = hall();
  lich = place(g, "lich", { x: 20, y: 6 });
  ph = phylacteryOf(g, lich)!;
  beginCombat(g);
  damage(g, hero(g, "knife"), lich, 9999, "slashing");
  const gold2 = g.campaign.inventory.gold;
  damage(g, hero(g, "knife"), ph, 9999, "slashing");
  checkEnd(g);
  check("breaking it while he lies collapsed ends him, pays his purse, and wins the room", g.phase === "delveEnd" && g.delve!.result === "victory" && g.campaign.inventory.gold - gold2 >= 200 && g.ledger.killsByTempl.lich === 1, `${g.phase} ${g.campaign.inventory.gold - gold2}`);

  // ringed: he still gets out
  g = hall();
  lich = place(g, "lich", { x: 20, y: 6 });
  ph = phylacteryOf(g, lich)!;
  beginCombat(g);
  damage(g, hero(g, "knife"), lich, 9999, "slashing");
  for (let y = ph.pos.y - 1; y <= ph.pos.y + 1; y++) for (let x = ph.pos.x - 1; x <= ph.pos.x + 1; x++) if (tile(g, { x, y }).t === "sand" && !(x === ph.pos.x && y === ph.pos.y)) spawn(g, "eggsac", { x, y });
  endPlayersPhase(g); endDmPhase(g); endPlayersPhase(g); endDmPhase(g); endPlayersPhase(g);
  check("with the phylactery ringed on every side he reforms on the nearest free tile", g.units.includes(lich) && dist(lich.pos, ph.pos) === 2, g.units.includes(lich) ? dist(lich.pos, ph.pos) : "not back");

  // the DM's tools
  g = hall();
  lich = place(g, "lich", { x: 20, y: 6 });
  ph = phylacteryOf(g, lich)!;
  dmAction(g, { type: "remove", id: ph.id });
  check("removing the phylactery removes the lich with it", enemies(g).length === 0);
  lich = place(g, "lich", { x: 20, y: 6 });
  dmAction(g, { type: "remove", id: lich.id });
  check("...and removing the lich removes the phylactery", enemies(g).length === 0);
  const two = [place(g, "lich", { x: 20, y: 4 }), place(g, "lich", { x: 20, y: 8 })];
  check("two liches have a phylactery each", phylacteryOf(g, two[0]) !== phylacteryOf(g, two[1]) && enemies(g).filter((e) => e.templ === "phylactery").length === 2);

  // a boss room that draws the lich
  const b = newGame();
  b.rngState = 5;
  startDelve(b, 1, ["knife", "fahar", "zaxon", "zidrani"], 11, { hex: 0, kinds: ["boss"], boss: "lich" });
  const bl = enemies(b).find((e) => e.templ === "lich")!, bp = bl && phylacteryOf(b, bl);
  check("a boss room that draws the lich has his phylactery in it, off the tunnel mouth", !!bp && !b.room!.mouths.some((m) => m.x === bp.pos.x && m.y === bp.pos.y), bp && `${bp.pos.x},${bp.pos.y}`);

  // on his own (Auto-act selected)
  g = hall();
  lich = place(g, "lich", { x: 14, y: 6 });
  beginCombat(g);
  endPlayersPhase(g);
  const hp0 = heroes(g).reduce((s, h) => s + h.hp, 0);
  autoActUnit(g, lich, true);
  check("left to himself the lich casts", heroes(g).reduce((s, h) => s + h.hp, 0) < hp0 || enemies(g).some((e) => e.templ === "archer") || heroes(g).some((h) => h.status.restrained), JSON.stringify(lich.uses));
}

// ================================================================ the Clockwork Warden
{
  const beam = ABILITIES.progBeam.param, slam = ABILITIES.progSlam.param;
  let g = hall();
  let w = place(g, "warden", { x: 14, y: 6 });
  const knife = hero(g, "knife"), fahar = hero(g, "fahar"), zax = hero(g, "zaxon"), zid = hero(g, "zidrani");
  for (const h of heroes(g)) h.save = -99;
  beginCombat(g);
  check("when combat begins it has already announced its first two orders", w.program?.length === PROGRAM_SLOTS, w.program?.map((i) => i.id).join());
  let pv = makeView(g, "player", "knife");
  check("...and the players are shown them, though they cannot see the Warden", pv.programs?.[0]?.slots.length === 2 && pv.programs[0].slots.every((s) => !!s.id && !!s.tiles) && !pv.units.some((u) => u.templ === "warden"));

  // queue by hand: nothing happens at once
  w.program = []; w.uses.progAssemble = 3;
  endPlayersPhase(g);
  knife.pos = { x: 8, y: 6 }; fahar.pos = { x: 8, y: 5 };
  const soldier = spawn(g, "soldier", { x: 10, y: 6 });
  const hp0 = knife.hp;
  const q1 = act(g, w, "progBeam", { target: { x: 3, y: 6 } });
  check("Beam is queued, not fired", q1.ok && knife.hp === hp0 && w.program!.length === 1 && w.actions === 1, q1.error);
  check("...locked to the row west of it, as far as the rock", w.program![0].dir === 2 && w.program![0].tiles.length === 12 && w.program![0].tiles.every((t) => t.y === 6 && t.x < 14), w.program![0].tiles.length);
  check("...and writing roots it for the turn", w.moveLeft === 0);
  check("the players see nothing while the DM is still writing", makeView(g, "player", "knife").programs?.[0]?.slots.length === 0 && makeView(g, "dm").programs?.[0]?.slots.length === 1);
  check("the same Beam cannot be queued twice", !act(g, w, "progBeam", { target: { x: 3, y: 6 } }).ok && w.actions === 1);
  const q2 = act(g, w, "progSlam");
  check("a second instruction fills the program", q2.ok && w.program!.length === 2 && w.actions === 0);
  w.actions = 1;
  check("...and a third is refused", !act(g, w, "progClamp").ok && w.program!.length === 2);
  const cl = act(g, w, "progClear");
  check("Rewrite wipes the queue and hands the instructions back", cl.ok && w.program!.length === 0 && w.actions === 2, cl.error);
  check("...without a word in the journal", !g.log.some((l) => /Rewrite|announces: 1 BEAM west, 2 SLAM/.test(l)), g.log.slice(-2).join(" | "));
  act(g, w, "progBeam", { target: { x: 3, y: 6 } });
  act(g, w, "progSlam");
  endDmPhase(g);
  pv = makeView(g, "player", "knife");
  check("once the hive's turn is over the players see both, with their tiles", pv.programs![0].slots.map((s) => s.name).join() === "Beam,Slam" && pv.programs![0].slots[0].tiles!.length === 12);

  // locked tiles: shoving the Warden does not move the beam
  w.pos = { x: 14, y: 4 };
  zid.pos = { x: 13, y: 5 }; // inside the slam's ring as it was queued, not as the Warden now stands... both, as it happens
  const k0 = knife.hp, f0 = fahar.hp, s0 = soldier.hp, z0 = zid.hp;
  endPlayersPhase(g);
  check("the Beam lands on the tiles it was locked to, wherever the Warden now is: 10d10 force", k0 - knife.hp >= 10 && k0 - knife.hp <= 100, k0 - knife.hp);
  check("...a hero one row off is untouched, and so is a Vir standing in it", fahar.hp === f0 && soldier.hp === s0);
  check("the Slam hits its ring (8d8) and throws a hero who fails the save 2 tiles", z0 - zid.hp >= 8 && z0 - zid.hp <= 64 && dist(zid.pos, { x: 13, y: 5 }) === 2, `${z0 - zid.hp}, moved ${dist(zid.pos, { x: 13, y: 5 })}`);
  check("after running, the queue is empty and it has its two instructions and its step back", w.program!.length === 0 && w.actions === 2 && w.moveLeft === 3);

  // clamp, and a beam through the held hero next round
  w.pos = { x: 14, y: 6 };
  zax.pos = { x: 12, y: 6 }; knife.pos = { x: 20, y: 9 }; fahar.pos = { x: 20, y: 3 }; zid.pos = { x: 22, y: 6 };
  act(g, w, "progClamp");
  endDmPhase(g);
  endPlayersPhase(g);
  check("Clamp seizes the nearest hero in its square: 4d8, and restrained", lost(zax) >= 4 && zax.status.restrained === 2, JSON.stringify(zax.status));
  act(g, w, "progBeam", { target: { x: 3, y: 6 } });
  endDmPhase(g);
  check("...still held on their own turn", !!zax.status.restrained && zax.moveLeft === 0);
  const zx0 = zax.hp;
  endPlayersPhase(g);
  check("...so the Beam queued through them next round lands", zx0 - zax.hp >= 10, zx0 - zax.hp);
  endDmPhase(g);
  check("...and after that they are loose", !zax.status.restrained && zax.moveLeft > 0);

  // assemble, and blocking it
  endPlayersPhase(g);
  const far = act(g, w, "progAssemble", { target: { x: 20, y: 6 } });
  check("Assemble needs a tile within 3", !far.ok && w.actions === 2, far.error);
  const as = act(g, w, "progAssemble", { target: { x: 16, y: 6 } });
  check("Assemble is queued on a tile, and counts a use", as.ok && w.uses.progAssemble === 2 && w.program![0].tiles[0].x === 16, as.error);
  act(g, w, "progClear");
  check("...which Rewrite gives back", w.uses.progAssemble === 3 && w.actions === 2);
  act(g, w, "progAssemble", { target: { x: 16, y: 6 } });
  endDmPhase(g);
  endPlayersPhase(g);
  const drone = enemies(g).find((e) => e.templ === "drone");
  check("when it runs a Gear-Grub Drone is built there, and acts that turn", !!drone && drone.pos.x === 16 && drone.actions === 1, drone ? drone.actions : "none");
  act(g, w, "progAssemble", { target: { x: 16, y: 7 } });
  endDmPhase(g);
  knife.pos = { x: 16, y: 7 };
  const dn = enemies(g).filter((e) => e.templ === "drone").length;
  endPlayersPhase(g);
  check("a hero standing on the tile blocks the assembly", enemies(g).filter((e) => e.templ === "drone").length === dn && g.log.some((l) => /nothing is assembled/.test(l)));
  for (const d of enemies(g).filter((e) => e.templ === "drone" || e.templ === "soldier")) g.units = g.units.filter((u) => u !== d);

  // march
  w.pos = { x: 20, y: 6 };
  knife.pos = { x: 17, y: 6 }; zax.pos = { x: 4, y: 3 }; fahar.pos = { x: 4, y: 9 }; zid.pos = { x: 4, y: 8 };
  const mq = act(g, w, "progMarch", { target: { x: 10, y: 6 } });
  check("March locks six tiles in a straight line", mq.ok && w.program![0].tiles.length === 6 && w.program![0].end!.x === 14, mq.error);
  act(g, w, "progBeam", { target: { x: 14, y: 3 } });
  check("an instruction queued after a March is measured from where the March ends", w.program![1].tiles.every((t) => t.x === 14 && t.y < 6) && w.program![1].dir === 3, JSON.stringify(w.program![1].tiles[0]));
  endDmPhase(g);
  const kn0 = knife.hp;
  endPlayersPhase(g);
  check("it marches the line: a hero in the way takes 6d8, is knocked aside and prone", w.pos.x === 14 && w.pos.y === 6 && kn0 - knife.hp >= 6 && kn0 - knife.hp <= 48 && knife.pos.y !== 6 && !!knife.status.prone, `at ${w.pos.x}, knife ${kn0 - knife.hp} at ${knife.pos.x},${knife.pos.y}`);

  // repair
  w.hp = 200;
  act(g, w, "progRepair");
  endDmPhase(g); endPlayersPhase(g);
  check("Repair mends it for 60 when left alone", w.hp === 260 && w.uses.progRepair === 1, w.hp);
  act(g, w, "progRepair");
  endDmPhase(g);
  damage(g, knife, w, 40, "force");
  endPlayersPhase(g);
  check("...and is interrupted by 40 damage or more since it was queued", w.hp === 220 && g.log.some((l) => /repair is interrupted/.test(l)), w.hp);

  // the infestation: an unreadable instruction below two thirds
  w.hp = Math.floor(w.maxHp * 0.6);
  const log0 = g.log.length;
  act(g, w, "progBeam", { target: { x: 3, y: 6 } });
  act(g, w, "progSlam");
  check("below two thirds of its health the second instruction is marked unreadable", !w.program![0].hidden && w.program![1].hidden === true);
  check("nothing goes in the journal while the DM is still writing", g.log.length === log0, g.log.slice(log0).join(" | "));
  endDmPhase(g);
  check("the journal announces the program when the hive's turn ends, without naming the unreadable order", g.log.slice(log0).some((l) => /announces: 1 BEAM west, 2 an order nobody can read/.test(l)) && !g.log.slice(log0).some((l) => /SLAM/.test(l)), g.log.slice(log0).join(" | "));
  pv = makeView(g, "player", "knife");
  const hid = pv.programs![0].slots[1];
  check("the players get '???' and nothing else for it", hid.hidden === true && !hid.id && !hid.tiles && !hid.name && pv.programs![0].slots[0].name === "Beam", JSON.stringify(hid));
  check("...the DM still sees what it is", makeView(g, "dm").programs![0].slots[1].name === "Slam" && makeView(g, "dm").units.find((u) => u.id === w.id)!.program![1].hidden === true);
  check("...and nothing in the player's view of the Warden gives it away", !JSON.stringify(pv).includes("progSlam"));

  // glitches below a third
  endPlayersPhase(g);
  knife.pos = { x: 11, y: 6 };
  w.hp = Math.floor(w.maxHp * 0.5);
  check("its glitches are refused above a third of its health", !act(g, w, "glitchSpray", { target: knife.pos }).ok && !act(g, w, "glitchBurst").ok && w.bonus === 1);
  w.hp = Math.floor(w.maxHp * 0.3);
  const kg = knife.hp;
  const sp = act(g, w, "glitchSpray", { target: knife.pos });
  check("below a third it sprays at once, unannounced: 5d8 acid, for its bonus action", sp.ok && kg - knife.hp >= 5 && kg - knife.hp <= 40 && w.bonus === 0 && w.actions === 2, sp.error ?? kg - knife.hp);
  check("...one glitch a turn", !act(g, w, "glitchBurst").ok);
  w.bonus = 1;
  const m0 = enemies(g).filter((e) => e.templ === "maggotling").length;
  check("Casing Splits pours out three maggotlings", act(g, w, "glitchBurst").ok && enemies(g).filter((e) => e.templ === "maggotling").length === m0 + 3);

  // a climber up on a tall wall is in reach like anyone else
  {
    const c = hall();
    const cw = place(c, "warden", { x: 14, y: 6 });
    tile(c, { x: 13, y: 5 }).t = "climb"; tile(c, { x: 10, y: 6 }).t = "climb";
    const zx = hero(c, "zaxon"), kn = hero(c, "knife"), fh = hero(c, "fahar");
    for (const h of heroes(c)) h.save = -99;
    beginCombat(c);
    cw.program = [];
    endPlayersPhase(c);
    act(c, cw, "progSlam");
    const bq = act(c, cw, "progBeam", { target: { x: 3, y: 6 } });
    check("a Beam strikes the tall wall it meets, and goes no further", bq.ok && cw.program![1].tiles.length === 4 && cw.program![1].tiles[3].x === 10, bq.error ?? cw.program![1]?.tiles.length);
    endDmPhase(c);
    zx.pos = { x: 13, y: 5 }; kn.pos = { x: 10, y: 6 }; fh.pos = { x: 8, y: 6 };
    const z0 = zx.hp, k0 = kn.hp, f0 = fh.hp;
    endPlayersPhase(c);
    check("a hero up on a tall wall inside the Slam is hit like anyone else", z0 - zx.hp >= 8, z0 - zx.hp);
    check("...and so is one perched on the wall the Beam strikes, but not a hero behind it", k0 - kn.hp >= 10 && fh.hp === f0, `${k0 - kn.hp}, behind ${f0 - fh.hp}`);
    const am = dmAction(c, { type: "spawn", templ: "warden", pos: { x: 24, y: 9 }, ambush: true });
    check("the Warden cannot be placed as a hidden ambush: it announces itself", am.ok ? !enemies(c).some((e) => e.templ === "warden" && e.ambush) : /see that tile/.test(am.error ?? ""), am.error ?? "");
  }

  // empty slots fill themselves
  w.program = [];
  endDmPhase(g);
  check("slots the DM leaves empty are filled when the hive's turn ends", w.program!.length === PROGRAM_SLOTS, w.program!.map((i) => i.id).join());
  check("a hero cannot be handed a program", queueInstr(g, knife, ABILITIES.progBeam, { x: 3, y: 6 }) !== null);

  // on its own (Auto-act selected)
  g = hall();
  w = place(g, "warden", { x: 14, y: 6 });
  beginCombat(g);
  endPlayersPhase(g);
  const at0 = { ...w.pos };
  autoActUnit(g, w, true);
  check("left to itself it steps toward the party and writes a full program", dist(w.pos, at0) > 0 && dist(w.pos, at0) <= 3 && w.program!.length === PROGRAM_SLOTS, `${dist(w.pos, at0)} tiles, ${w.program!.map((i) => i.id).join()}`);
  void beam; void slam; void autoProgram;
}

// ================================================================ whole fights, bots against each boss on its own
for (const boss of ["pitfiend", "matriarch", "lich", "warden"]) {
  let wins = 0, done = 0, rounds = 0, left = 0, downs = 0;
  const N = 6;
  for (let n = 0; n < N; n++) {
    const g = newGame();
    g.rngState = 500 + n;
    startDelve(g, 1, ["knife", "fahar", "zaxon", "zidrani"], 40 + n, { hex: 0, kinds: ["boss"], boss });
    g.budget = 0; // the boss alone (and what it makes)
    beginCombat(g);
    let guard = 0;
    while (g.phase !== "delveEnd" && guard++ < 80) {
      if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); if (g.phase === "players") endPlayersPhase(g); }
      else if (g.phase === "dm") { autoActAll(g); for (const e of enemies(g)) if (e.manual) autoActUnit(g, e, true); if (g.phase === "dm") endDmPhase(g); }
      else break;
    }
    if (g.phase === "delveEnd") done++;
    if (g.delve?.result === "victory") wins++;
    rounds += g.round;
    left += heroes(g).reduce((s, h) => s + Math.max(0, h.hp), 0) / heroes(g).reduce((s, h) => s + h.maxHp, 0);
    downs += Object.values(g.ledger.heroStats).reduce((s, h) => s + h.downs, 0);
  }
  check(`bots against the ${TEMPLATES[boss].name} alone: every fight ends`, done === N, `${done}/${N} ended, ${wins} won, ${(rounds / N).toFixed(1)} rounds, party left with ${Math.round((left / N) * 100)}% health, ${(downs / N).toFixed(1)} downs a fight`);
}

// For the eye, not a check: each boss with the room's budget spent on random Vir, bots on both sides. The two old
// bosses are the yardstick.
if (process.env.COMPARE) for (const boss of ["pitfiend", "matriarch", "lich", "warden"]) {
  let wins = 0, rounds = 0, left = 0;
  const N = 12;
  for (let n = 0; n < N; n++) {
    const g = newGame();
    g.rngState = 900 + n;
    startDelve(g, 1, ["knife", "fahar", "zaxon", "zidrani"], 60 + n, { hex: 0, kinds: ["boss"], boss, bonus: 6 });
    for (let i = 0; i < 60 && g.budget > 0; i++) {
      const templ = ["maggotling", "soldier", "spitter", "burrower", "archer", "priest", "mage", "brute"][(n * 7 + i * 3) % 8];
      dmAction(g, { type: "spawn", templ, pos: { x: 9 + ((n * 5 + i * 7) % (g.room!.w - 11)), y: 1 + ((n * 3 + i * 5) % (g.room!.h - 2)) } });
    }
    beginCombat(g);
    let guard = 0;
    while (g.phase !== "delveEnd" && guard++ < 120) {
      if (g.phase === "players") { for (const h of liveHeroes(g)) heroTurn(g, h); if (g.phase === "players") endPlayersPhase(g); }
      else if (g.phase === "dm") { autoActAll(g); for (const e of enemies(g)) if (e.manual) autoActUnit(g, e, true); if (g.phase === "dm") endDmPhase(g); }
      else break;
    }
    if (g.delve?.result === "victory") wins++;
    rounds += g.round;
    left += heroes(g).reduce((s, h) => s + Math.max(0, h.hp), 0) / heroes(g).reduce((s, h) => s + h.maxHp, 0);
  }
  console.log(`INFO  ${TEMPLATES[boss].name} with a full room: ${wins}/${N} won by the party, ${(rounds / N).toFixed(1)} rounds, ${Math.round((left / N) * 100)}% health left`);
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
