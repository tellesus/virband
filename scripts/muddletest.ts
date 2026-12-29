// Checks for Muddle as reworked on 2026-12-29 (the DM's ask, to match Virband3D): spirits that are creatures (they walk,
// bite by themselves and can be killed), Guard, the bear, and four shapes that each go into every other.
// Run:  npx tsx scripts/muddletest.ts
import {
  applyAction, beginCombat, concedeRoom, damage, dist, endDmPhase, endPlayersPhase, enemies, heroes, isHero, isSpirit, newGame, packsOf, elementalOf,
  partyUnits, reachable, retireOldSpirits, spawnUnit, startDelve, liveHeroes, effDef, onHighGround,
} from "../shared/engine";
import { ABILITIES, TEMPLATES, kitOf, shapeKey } from "../shared/data";
import { makeView } from "../shared/view";
import { autoActUnit } from "../shared/ai";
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
function spawn(g: Game, templ: string, pos: Pos) {
  const u = spawnUnit(g, templ, pos);
  if (!u) throw new Error("spawn " + templ + " failed at " + JSON.stringify(pos));
  return u;
}
function nextRound(g: Game) { endPlayersPhase(g); endDmPhase(g); }
const lost = (e: Unit) => e.maxHp - e.hp;
const spent = (u: Unit) => u.done === true;
/** A bare hall under an open sky: sand from x 2..24, y 3..9, rock all round. The party stands at the west end. */
function hall(party = ["knife", "fahar", "zidrani", "muddle"], open = true): Game {
  const g = newGame();
  g.rngState = 3;
  startDelve(g, 4, party, 11);
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = [];
  r.open = open; // (nothing is out of sight, unless a check is about sight)
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  return g;
}
/** A soldier nothing kills, whose saves always fail (or, with `saves`, always succeed). */
function dummy(g: Game, pos: Pos, templ = "soldier", saves = false) {
  const e = spawn(g, templ, pos);
  e.hp = e.maxHp = 2000; e.save = saves ? 99 : -99;
  return e;
}

// ---------------------------------------------------------------- his bars
{
  const bar = (form?: string, mounted = false) => kitOf({ templ: "muddle", form, mounted }).abilities.join();
  check("the gnome's bar", bar() === "thornWhip,conjurePack,sendPack,conjureElemental,plantGrowth,remedy,gnomeBear,gnomeMonkey,gnomeBill,dashAll", bar());
  check("the bear's bar", bar("bear") === "bearClaw,bearHug,sendPack,remedy,bearMonkey,bearBill,bearGnome,dashAll", bar("bear"));
  check("the monkey's bar", bar("monkey") === "monkeyLance,sendPack,remedy,monkeyBear,monkeyBill,monkeyGnome,dashAll", bar("monkey"));
  check("the bar on Bill", bar("monkey", true) === "monkeyLance,falconDive,sendPack,remedy,billBear,billMonkey,billGnome,dashAll", bar("monkey", true));
  const ids = ["gnomeBear", "gnomeMonkey", "gnomeBill", "bearGnome", "bearMonkey", "bearBill", "monkeyGnome", "monkeyBear", "monkeyBill", "billGnome", "billBear", "billMonkey"];
  check("twelve changes of shape, each a bonus action with no limit", ids.every((id) => ABILITIES[id]?.kind === "shape" && ABILITIES[id].cost === "bonus" && !ABILITIES[id].uses), ids.filter((id) => !ABILITIES[id]).join());
  check("the old buttons still load, and are on no bar", ["wildShape", "callBill", "revert"].every((id) => !!ABILITIES[id] && ![undefined, "bear", "monkey", "bill"].some((f) => TEMPLATES.muddle.forms?.[f as string]?.abilities.includes(id)) && !TEMPLATES.muddle.abilities.includes(id)));
  check("Guard keeps the id sendPack, costs nothing and has no limit", ABILITIES.sendPack.name === "Guard" && ABILITIES.sendPack.cost === "none" && !ABILITIES.sendPack.uses);
}

// ---------------------------------------------------------------- Conjure Animals: a pack that is a creature
{
  let g = hall();
  let mud = hero(g, "muddle"), knife = hero(g, "knife"), zid = hero(g, "zidrani");
  mud.pos = { x: 6, y: 6 };
  const sol = dummy(g, { x: 12, y: 6 }), near = dummy(g, { x: 12, y: 7 }), far = dummy(g, { x: 22, y: 6 });
  const sac = spawn(g, "eggsac", { x: 10, y: 5 });
  beginCombat(g);
  check("Guard does nothing before a pack is called", !act(g, mud, "sendPack", { targetUnit: knife.id }).ok);
  const cj = act(g, mud, "conjurePack", { target: { x: 11, y: 6 } });
  const pack = packsOf(g, mud)[0];
  check("Conjure Animals calls a pack where he points, for his action", cj.ok && !!pack && pack.pos.x === 11 && pack.pos.y === 6 && pack.owner === "muddle" && mud.actions === 0 && mud.uses.conjurePack === 1, cj.error);
  check("the pack is a creature: 45 health, defense 14, speed 8, on the party's side", pack.hp === 45 && pack.maxHp === 45 && pack.def === 14 && pack.speed === 8 && pack.side === "hero" && pack.templ === "spiritpack", `${pack.hp}/${pack.def}/${pack.speed}`);
  check("...with an id of its own from the game's counter, and it is no hero", pack.id !== "spiritpack" && /^spiritpack-\d+$/.test(pack.id) && isSpirit(pack) && !isHero(pack) && !heroes(g).includes(pack) && partyUnits(g).includes(pack), pack.id);
  check("it bites at once what it stands beside: its target and the others beside it, 4d10 each", [sol, near].every((e) => lost(e) >= 4 && lost(e) <= 40) && lost(far) === 0 && pack.done === true, `${lost(sol)}, ${lost(near)}, ${lost(far)}`);
  check("...but leaves an egg sac alone, and the party", g.units.includes(sac) && sac.hp === sac.maxHp && heroes(g).every((h) => h.hp === h.maxHp));
  check("...and the damage is counted as Muddle's", g.ledger.heroStats.muddle.damage === lost(sol) + lost(near), g.ledger.heroStats.muddle.damage);
  check("a failed save is the full bite and no slow", !sol.status.slowed && !near.status.slowed);
  const a1 = lost(sol), n1 = lost(near);
  check("nobody steers a spirit", !applyAction(g, "dm", { type: "move", unit: pack.id, to: { x: 10, y: 6 } } as any).ok && !applyAction(g, "muddle", { type: "endTurn", unit: pack.id } as any).ok);
  const pv = makeView(g, "player", "knife").units.find((u) => u.id === pack.id);
  check("the party is shown its pack, with its numbers", !!pv && pv.hp === 45 && pv.owner === "muddle" && pv.tags.includes("spirit"));
  endPlayersPhase(g);
  check("it does not bite again when the party's turn ends: once a round", lost(sol) === a1 && lost(near) === n1);
  endDmPhase(g);
  check("a new round: its turn is its own again", pack.done === false && pack.actions === 1 && pack.moveLeft === 8);
  endPlayersPhase(g);
  check("left alone, it bites by itself when the party's turn ends, before the hive moves", lost(sol) > a1 && lost(near) > n1 && pack.done === true, `${lost(sol)} vs ${a1}`);
  endDmPhase(g);

  // blocks like a hero: enemies cannot walk through it, friends can
  for (const y of [3, 4, 5, 7, 8, 9]) for (let x = 8; x <= 10; x++) tile(g, { x, y }).t = "wall"; // a passage one tile high from x 8 to 10
  sol.pos = { x: 20, y: 3 }; near.pos = { x: 20, y: 9 }; pack.pos = { x: 9, y: 6 };
  const runner = dummy(g, { x: 11, y: 6 });
  knife.pos = { x: 7, y: 6 };
  const rw = g.room!.w;
  check("a spirit blocks the hive's way like a hero does", !reachable(g, runner, 99).has(6 * rw + 8) && !reachable(g, runner, 99).has(6 * rw + 7));
  check("...and friends walk through it", reachable(g, knife, 99).has(6 * rw + 10));
  for (const y of [3, 4, 5, 7, 8, 9]) for (let x = 8; x <= 10; x++) tile(g, { x, y }).t = "sand";
  g.units = g.units.filter((u) => u !== runner);

  // the hive can hurt it and kill it; a heal aimed at it works; the party's own blast passes through it
  pack.pos = { x: 11, y: 6 }; sol.pos = { x: 12, y: 6 }; near.pos = { x: 12, y: 7 };
  damage(g, sol, pack, 20, "piercing");
  check("the hive can hurt it", pack.hp === 25);
  mud.pos = { x: 9, y: 6 };
  const rem = act(g, mud, "remedy", { targetUnit: pack.id });
  check("Forest Remedy aimed at it mends it", rem.ok && pack.hp > 25, rem.error ?? pack.hp);
  zid.pos = { x: 6, y: 4 };
  const hp0 = pack.hp, s0 = lost(sol);
  const fb = act(g, zid, "fireball", { target: { x: 12, y: 6 } });
  check("the party's own Fireball burns the Vir round it and not the pack", fb.ok && pack.hp === hp0 && lost(sol) > s0, fb.error ?? `${pack.hp} of ${hp0}`);
  const log0 = g.log.length;
  damage(g, sol, pack, 999, "piercing");
  check("at 0 it is gone: not down, nothing to revive", !g.units.includes(pack) && packsOf(g, mud).length === 0 && !pack.down && g.log.slice(log0).some((l) => /spirit pack is torn apart and fades/.test(l)), g.log.slice(log0).join(" | "));
  check("...and the fight goes on", g.phase === "players" && liveHeroes(g).length === 4);

  // two packs at most, and a third sends the one out longest away
  nextRound(g);
  mud.uses.conjurePack = 9; mud.pos = { x: 6, y: 6 };
  sol.pos = { x: 22, y: 3 }; near.pos = { x: 22, y: 9 }; far.pos = { x: 24, y: 6 };
  act(g, mud, "conjurePack", { target: { x: 7, y: 4 } }); mud.actions = 1;
  act(g, mud, "conjurePack", { target: { x: 7, y: 8 } }); mud.actions = 1;
  const [p1, p2] = packsOf(g, mud);
  check("a second casting is a second pack", packsOf(g, mud).length === 2 && !!p1 && !!p2 && p1.id !== p2.id);
  const c3 = act(g, mud, "conjurePack", { target: { x: 7, y: 6 } });
  check("a third makes the one out longest leave", c3.ok && packsOf(g, mud).length === 2 && !g.units.includes(p1) && g.units.includes(p2), c3.error ?? packsOf(g, mud).length);
  mud.actions = 1;
  check("a called pack needs free floor: on a taken tile it comes up on the nearest free one", act(g, mud, "conjurePack", { target: { ...knife.pos } }).ok && packsOf(g, mud).every((p) => !(p.pos.x === knife.pos.x && p.pos.y === knife.pos.y)));
  mud.actions = 1;
  check("...and it cannot be called into rock", !act(g, mud, "conjurePack", { target: { x: 6, y: 1 } }).ok);

  // they stay through his changes of shape, and go when he goes down, and when the room ends
  check("the packs stay when he changes shape", act(g, mud, "gnomeBear").ok && packsOf(g, mud).length === 2);
  check("...and a bear can still tell one to guard, but cannot call one", act(g, mud, "sendPack", { targetUnit: knife.id }).ok && !act(g, mud, "conjurePack", { target: { x: 9, y: 6 } }).ok);
  damage(g, null, mud, 999, "piercing");
  check("all his spirits go when Muddle goes down", mud.down === true && !g.units.some(isSpirit) && g.log.some((l) => /Muddle's spirits fade/.test(l)));

  g = hall(); mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  dummy(g, { x: 20, y: 6 });
  beginCombat(g);
  act(g, mud, "conjurePack", { target: { x: 8, y: 6 } }); mud.actions = 1;
  act(g, mud, "conjureElemental", { target: { x: 8, y: 5 } });
  check("(a pack and an earth spirit are out)", g.units.filter(isSpirit).length === 2);
  concedeRoom(g);
  check("they go when the room ends", !g.units.some(isSpirit) && g.phase === "cleared", g.phase);
}

// ---------------------------------------------------------------- how a spirit takes its turn
{
  // a far monster: the pack runs at it at once, cannot reach, and has its bite when it gets there
  let g = hall(); let mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  const far = dummy(g, { x: 22, y: 6 });
  beginCombat(g);
  act(g, mud, "conjurePack", { target: { x: 8, y: 6 } });
  let pack = packsOf(g, mud)[0];
  check("called far from anything, the pack runs at the nearest enemy at once as far as it gets, and has not bitten", pack.pos.x === 16 && pack.moveLeft === 0 && pack.done === false && lost(far) === 0, `${pack.pos.x},${pack.pos.y} move ${pack.moveLeft}`);
  endPlayersPhase(g);
  check("...out of movement, it has nothing more when the party's turn ends", lost(far) === 0 && pack.done === true);
  endDmPhase(g);
  endPlayersPhase(g);
  check("...and arrives and bites when the party's next turn ends, before the hive moves", dist(pack.pos, far.pos) === 1 && lost(far) >= 4, `${pack.pos.x},${pack.pos.y}`);
  endDmPhase(g);

  // within a run of it: it gets there and bites in the same moment it is called
  g = hall(); mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  const mid = dummy(g, { x: 15, y: 6 }), asleep = dummy(g, { x: 13, y: 3 });
  asleep.status.asleep = 9; // (two tiles farther off, as the pack counts it: 5 and 2 against the 6 to the other)
  beginCombat(g);
  act(g, mud, "conjurePack", { target: { x: 8, y: 6 } });
  pack = packsOf(g, mud)[0];
  check("a monster within a run: it walks there and bites in the same moment", dist(pack.pos, mid.pos) === 1 && lost(mid) >= 4 && pack.done === true, `${pack.pos.x},${pack.pos.y}`);
  check("...and a sleeping enemy counts 2 tiles farther off, so it went for the one awake", lost(asleep) === 0);

  // never what the party has not seen, has not shown itself, or is under the ground
  g = hall(undefined, false); mud = hero(g, "muddle"); mud.pos = { x: 4, y: 6 };
  heroes(g).forEach((h) => { if (h !== mud) h.pos = { x: 2, y: h.pos.y }; });
  const unseen = dummy(g, { x: 23, y: 6 });
  const lurker = dummy(g, { x: 9, y: 7 }); lurker.ambush = true;
  const worm = dummy(g, { x: 9, y: 5 }, "burrower"); worm.burrowed = true;
  beginCombat(g);
  const log0 = g.log.length;
  act(g, mud, "conjurePack", { target: { x: 8, y: 6 } });
  pack = packsOf(g, mud)[0];
  check("it goes for nothing the party has not seen, an ambusher that has not shown itself, or a thing under the ground", pack.pos.x === 8 && pack.pos.y === 6 && lost(unseen) === 0 && lost(lurker) === 0 && lost(worm) === 0 && !pack.done, `${pack.pos.x},${pack.pos.y}`);
  endPlayersPhase(g);
  check("...nor when the party's turn ends", pack.pos.x === 8 && lost(unseen) + lost(lurker) + lost(worm) === 0);
  check("...and no line in the journal names them", !g.log.slice(log0).some((l) => /Soldier|Burrower/i.test(l)), g.log.slice(log0).join(" | "));
  check("a spirit shows the party nothing: the far end is still dark to a player", !makeView(g, "player", "knife").units.some((u) => u.id === unseen.id));
}

// ---------------------------------------------------------------- Guard, and Thorn Whip
{
  const g = hall(["knife", "sutha", "fahar", "muddle"]);
  const mud = hero(g, "muddle"), knife = hero(g, "knife"), sutha = hero(g, "sutha"), fahar = hero(g, "fahar");
  mud.pos = { x: 4, y: 8 }; knife.pos = { x: 10, y: 4 }; sutha.pos = { x: 12, y: 4 }; fahar.pos = { x: 2, y: 3 };
  const striker = dummy(g, { x: 11, y: 5 }, "soldier", true); // beside Knife Handle, and beside Sutha
  const other = dummy(g, { x: 10, y: 5 });
  const distant = dummy(g, { x: 20, y: 9 });
  beginCombat(g);
  for (const e of [striker, other]) e.pos = { x: e.pos.x, y: 9 }; // (out of the way while the pack is called)
  act(g, mud, "conjurePack", { target: { x: 5, y: 7 } });
  const pack = packsOf(g, mud)[0];
  pack.done = false; pack.actions = 1; pack.moveLeft = 8; pack.pos = { x: 5, y: 7 }; // (as if it had not found anything yet)
  for (const e of [striker, other, distant]) e.hp = e.maxHp;
  striker.pos = { x: 20, y: 3 }; other.pos = { x: 21, y: 3 };
  const b0 = mud.bonus, f0 = mud.free;
  const gd = act(g, mud, "sendPack", { targetUnit: knife.id });
  check("Guard is free: no action, no bonus action, at any distance, with no line of sight asked", gd.ok && mud.bonus === b0 && mud.free === f0 && pack.ward === "knife", gd.error);
  check("the pack runs to the hero it guards, and has not spent its bite", dist(pack.pos, knife.pos) <= 3 && !pack.done && lost(striker) + lost(other) + lost(distant) === 0, `${pack.pos.x},${pack.pos.y}`);
  check("Guard again and again in one turn", act(g, mud, "sendPack", { targetUnit: knife.id }).ok && act(g, mud, "sendPack", { targetUnit: knife.id }).ok);
  check("...only a hero can be guarded", !act(g, mud, "sendPack", { targetUnit: pack.id }).ok);
  endPlayersPhase(g);
  check("guarding, with nobody within 3 tiles of its hero, it bites nobody and stays by them", lost(distant) + lost(striker) + lost(other) === 0 && dist(pack.pos, knife.pos) <= 1, `${pack.pos.x},${pack.pos.y}`);
  // the hive strikes the guarded hero: the pack answers, that one enemy only, once a round
  striker.pos = { x: 11, y: 5 }; other.pos = { x: 10, y: 5 };
  pack.pos = { x: 11, y: 4 }; // beside Knife Handle and beside both soldiers
  striker.actions = 3; other.actions = 3;
  const s0 = lost(striker), o0 = lost(other);
  const hit = applyAction(g, "dm", { type: "ability", unit: striker.id, ability: TEMPLATES.soldier.abilities[0], targetUnit: knife.id } as any);
  check("an enemy beside the pack strikes the hero it guards: the pack bites that one enemy", hit.ok && lost(striker) > s0 && lost(other) === o0 && pack.sentried === true, hit.error ?? `${lost(striker)} vs ${s0}`);
  check("...and a save halves it and slows it for the rest of this turn (2 tiles off its movement now)", lost(striker) - s0 <= 20 && striker.status.slowed === 1 && striker.moveLeft === Math.max(0, striker.speed - 2), `${lost(striker) - s0}, move ${striker.moveLeft} of ${striker.speed}`);
  check("...and Sutha's Sentinel does not answer the same blow", !sutha.sentried);
  const s1 = lost(striker);
  applyAction(g, "dm", { type: "ability", unit: striker.id, ability: TEMPLATES.soldier.abilities[0], targetUnit: knife.id } as any);
  check("once a round: a second blow at them is not answered by the pack, so Sutha answers it", !!sutha.sentried && lost(striker) >= s1 && pack.sentried === true);
  check("...and a slow is not put on top of a slow", striker.status.slowed === 1);
  const mv0 = striker.moveLeft;
  endDmPhase(g);
  check("the slow is gone when the round ends: it came off once", !striker.status.slowed && mv0 <= striker.speed);
  check("its answer was apart from its turn: it has that again this round", pack.done === false && pack.actions === 1 && !pack.sentried);

  // Thorn Whip: every pack drops what it is doing, guarding included, and goes for what it hit
  striker.pos = { x: 22, y: 3 }; other.pos = { x: 23, y: 3 }; striker.save = -99;
  distant.pos = { x: 9, y: 8 }; distant.def = -99; mud.pos = { x: 4, y: 8 };
  const d0 = lost(distant);
  let whip = { ok: false } as ReturnType<typeof act>, logAt = g.log.length;
  for (let i = 0; i < 6 && lost(distant) === d0; i++) { mud.actions = 1; logAt = g.log.length; whip = act(g, mud, "thornWhip", { targetUnit: distant.id }); }
  check("Thorn Whip sets the pack on what it hit, and calls it off guard", whip.ok && pack.prey === distant.id && pack.ward === undefined, whip.error);
  check("...a pack that has not bitten this round goes at once", spent(pack) && dist(pack.pos, distant.pos) === 1 && g.log.slice(logAt).some((l) => /^Muddle's spirit pack hits/.test(l)), `${pack.pos.x},${pack.pos.y}`);
  const d1 = lost(distant);
  mud.actions = 1;
  for (let i = 0; i < 6 && lost(other) === 0; i++) { mud.actions = 1; mud.pos = { x: 19, y: 4 }; other.def = -99; act(g, mud, "thornWhip", { targetUnit: other.id }); }
  check("...one that has bitten this round is set on the new target and goes next round", pack.prey === other.id && lost(distant) === d1 && spent(pack));
  endPlayersPhase(g); endDmPhase(g);
  other.pos = { x: 13, y: 6 }; // (within a run of the pack)
  const o1 = lost(other);
  endPlayersPhase(g);
  check("...which it does, when the party's next turn ends", lost(other) > o1 && dist(pack.pos, other.pos) === 1, `${pack.pos.x},${pack.pos.y}`);
  endDmPhase(g);
  // it stays on that target until it is dead
  g.units = g.units.filter((u) => u !== other);
  endPlayersPhase(g);
  check("when what it was set on is dead it goes back to the nearest enemy", pack.prey === undefined && spent(pack));
  endDmPhase(g);
  act(g, mud, "sendPack", { targetUnit: fahar.id });
  check("Guard takes it off whatever the whip set it on", pack.ward === "fahar" && pack.prey === undefined);
}

// ---------------------------------------------------------------- Conjure Elemental: an earth spirit that walks for three rounds
{
  const g = hall(); const mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  const a = dummy(g, { x: 12, y: 6 }), b = dummy(g, { x: 12, y: 7 }, "soldier", true);
  beginCombat(g);
  tile(g, { x: 9, y: 9 }).t = "pit";
  check("the earth spirit cannot be called into rock", !act(g, mud, "conjureElemental", { target: { x: 9, y: 2 } }).ok && mud.actions === 1 && mud.uses.conjureElemental === 1);
  const ce = act(g, mud, "conjureElemental", { target: { x: 11, y: 6 } });
  const el = elementalOf(g, mud)!;
  check("Conjure Elemental: an earth spirit where he points, for his action, once a room", ce.ok && !!el && el.pos.x === 11 && el.owner === "muddle" && mud.actions === 0 && mud.uses.conjureElemental === 0, ce.error);
  check("it is a creature: 90 health, defense 15, speed 4, heavy", el.hp === 90 && el.def === 15 && el.speed === 4 && el.tags.includes("heavy") && isSpirit(el), `${el.hp}/${el.def}/${el.speed}`);
  check("it strikes one enemy beside it at once: 5d8, and a failed save is restrained until the round ends", lost(a) >= 5 && lost(a) <= 40 && a.status.restrained === 1 && a.moveLeft === 0 && lost(b) === 0 && el.done === true, `${lost(a)}, ${lost(b)}`);
  check("...and the damage is counted as Muddle's", g.ledger.heroStats.muddle.damage === lost(a));
  check("Thorn Whip and Guard are nothing to it", (act(g, mud, "sendPack", { targetUnit: "knife" }), el.ward === undefined && el.prey === undefined));
  endPlayersPhase(g);
  check("the one it pinned cannot walk on the hive's turn", a.moveLeft === 0 && !!a.status.restrained);
  endDmPhase(g);
  check("...and is loose again when the round is over", !a.status.restrained);
  // round 2: one that saves takes half and is slowed
  a.pos = { x: 20, y: 3 }; // (so the one beside it is the one that saves)
  const b0 = lost(b);
  endPlayersPhase(g);
  check("round 2: it strikes by itself; a save is half, and slowed for its next turn (2 tiles less), not restrained", lost(b) - b0 >= 2 && lost(b) - b0 <= 20 && b.status.slowed === 1 && !b.status.restrained && b.moveLeft === b.speed - 2, `${lost(b) - b0}, move ${b.moveLeft} of ${b.speed}`);
  endDmPhase(g);
  check("...and the slow is off after that turn", !b.status.slowed);
  const b1 = lost(b);
  endPlayersPhase(g);
  check("round 3: it acts a third time", lost(b) > b1 && g.units.includes(el) && g.round === 3, `round ${g.round}`);
  endDmPhase(g);
  check("...and is gone as the fourth round begins", g.round === 4 && !g.units.includes(el) && !elementalOf(g, mud) && g.log.some((l) => /earth spirit has had its time/.test(l)));
}

// ---------------------------------------------------------------- the four shapes, round and round
{
  let g = hall(); let mud = hero(g, "muddle"); mud.pos = { x: 8, y: 6 };
  const hug = dummy(g, { x: 9, y: 6 }), small = dummy(g, { x: 8, y: 7 }), big = dummy(g, { x: 7, y: 5 }, "brute"), sac = spawn(g, "eggsac", { x: 9, y: 5 });
  const off = dummy(g, { x: 20, y: 3 });
  beginCombat(g);
  check("Muddle takes the field as a gnome", shapeKey(mud) === "gnome" && mud.speed === 5 && mud.def === 16 && mud.hp === 120 && TEMPLATES.muddle.threat === -1);
  // turn 1: a bear
  const m0 = mud.moveLeft;
  const gb = act(g, mud, "gnomeBear");
  check("gnome to bear: a bonus action, defense 16, speed 6, two attacks, heavy", gb.ok && mud.form === "bear" && !mud.mounted && mud.def === 16 && mud.speed === 6 && mud.actions === 2 && mud.bonus === 0 && mud.tags.includes("heavy") && mud.moveLeft === m0 + 1, gb.error ?? `${mud.def}/${mud.speed}/${mud.actions} move ${mud.moveLeft}`);
  check("...the hive goes for a bear before the others (threat -3)", kitOf(mud).form?.threat === -3);
  check("he is still Muddle: same id, same wounds, same uses", mud.id === "muddle" && mud.hp === 120 && mud.uses.conjurePack === 2 && mud.uses.remedy === 3);
  check("no plant spells as a bear", !act(g, mud, "plantGrowth", { target: { x: 13, y: 6 } }).ok && !act(g, mud, "thornWhip", { targetUnit: hug.id }).ok);
  mud.hp = 120;
  damage(g, null, mud, 30, "slashing"); const cut = 120 - mud.hp; mud.hp = 120;
  damage(g, null, mud, 30, "fire"); const burn = 120 - mud.hp; mud.hp = 120;
  check("blades, points and blows do a third less to the bear; fire does not", cut === 20 && burn === 30, `${cut}, ${burn}`);
  hug.def = -99;
  const h0 = lost(hug);
  let claw = act(g, mud, "bearClaw", { targetUnit: hug.id });
  for (let i = 0; i < 4 && lost(hug) === h0; i++) { mud.actions = 2; claw = act(g, mud, "bearClaw", { targetUnit: hug.id }); }
  check("Claws: one attack, 2d8+8 slashing", claw.ok && lost(hug) - h0 >= 10 && lost(hug) - h0 <= 48, claw.error ?? lost(hug) - h0);
  mud.actions = 1;
  const h1 = lost(hug);
  check("an egg sac cannot be hugged", !act(g, mud, "bearHug", { targetUnit: sac.id }).ok && mud.actions === 1);
  const bh = act(g, mud, "bearHug", { targetUnit: hug.id });
  check("Bear Hug: one attack, no roll, 3d8, and a failed save is held", bh.ok && mud.actions === 0 && lost(hug) - h1 >= 3 && lost(hug) - h1 <= 24 && !!hug.status.grabbed && !!hug.status.restrained && hug.grabBy === "muddle" && hug.moveLeft === 0, bh.error ?? lost(hug) - h1);
  const h2 = lost(hug);
  endPlayersPhase(g);
  check("when the hive's turn begins, what he holds fails its save: crushed for 2d8 and still held", lost(hug) - h2 >= 2 && lost(hug) - h2 <= 16 && !!hug.status.grabbed && hug.moveLeft === 0, lost(hug) - h2);
  check("...it cannot walk away", !applyAction(g, "dm", { type: "move", unit: hug.id, to: { x: 11, y: 6 } } as any).ok);
  endDmPhase(g);
  check("the hold does not run out with the rounds", !!hug.status.grabbed && !!hug.status.restrained);
  // one at a time
  mud.actions = 1;
  act(g, mud, "bearHug", { targetUnit: small.id });
  check("hugging another lets go of the first", !hug.status.grabbed && !hug.status.restrained && !!small.status.grabbed);
  // a save: half, slowed, not held
  const saver = dummy(g, { x: 7, y: 7 }, "soldier", true);
  mud.actions = 1;
  const sv0 = lost(saver);
  act(g, mud, "bearHug", { targetUnit: saver.id });
  check("a save is half, slowed, and not held (and the one he had is let go)", lost(saver) - sv0 <= 12 && saver.status.slowed === 1 && !saver.status.grabbed && !small.status.grabbed, `${lost(saver) - sv0}`);
  g.units = g.units.filter((u) => u !== saver);
  mud.actions = 1;
  act(g, mud, "bearHug", { targetUnit: hug.id });
  check("(he has hold of the first again)", !!hug.status.grabbed);
  // turn 2: bear to monkey, and everything beside him is thrown
  mud.bonus = 1;
  const bm = act(g, mud, "bearMonkey");
  check("bear to monkey: speed 7, defense 17, two attacks, a climber", bm.ok && mud.form === "monkey" && !mud.mounted && mud.speed === 7 && mud.def === 17 && mud.tags.includes("climber") && !mud.tags.includes("heavy"), bm.error);
  check("leaving the bear lets go of what he held and throws it back 2 tiles", !hug.status.grabbed && !hug.status.restrained && hug.pos.x === 11 && hug.pos.y === 6, `${hug.pos.x},${hug.pos.y}`);
  check("...everything else beside him too: 2 tiles, and a brute 1", small.pos.x === 8 && small.pos.y === 9 && big.pos.x === 6 && big.pos.y === 4, `${small.pos.x},${small.pos.y} and ${big.pos.x},${big.pos.y}`);
  check("...but not an egg sac", sac.pos.x === 9 && sac.pos.y === 5);
  // turn 3: the monkey's leap, onto Bill
  nextRound(g);
  tile(g, { x: 9, y: 6 }).t = "pit"; tile(g, { x: 10, y: 6 }).t = "pit";
  hug.pos = { x: 20, y: 9 }; small.pos = { x: 21, y: 9 }; big.pos = { x: 22, y: 9 };
  const mv = mud.moveLeft;
  check("the leap is 4 tiles at most", !act(g, mud, "monkeyBill", { target: { x: 13, y: 6 } }).ok && mud.form === "monkey" && !mud.mounted && mud.bonus === 1);
  const mb = act(g, mud, "monkeyBill", { target: { x: 12, y: 6 } });
  check("monkey to Bill: he leaps 4 tiles over a pit for free and lands riding", mb.ok && mud.pos.x === 12 && mud.pos.y === 6 && mud.mounted === true && mud.form === "monkey" && shapeKey(mud) === "bill" && mud.moveLeft === mv + 3, mb.error ?? `${mud.pos.x},${mud.pos.y} move ${mud.moveLeft} from ${mv}`);
  check("on Bill: speed 10, defense 17, two attacks, flying", mud.speed === 10 && mud.def === 17 && mud.actions === 2 && mud.tags.includes("flying") && kitOf(mud).abilities.includes("falconDive"), `${mud.speed}/${mud.def}`);
  check("the player's view carries the shape", (() => { const v = makeView(g, "player", "muddle").units.find((u) => u.id === "muddle")!; return v.form === "monkey" && v.mounted === true; })());
  const fly = applyAction(g, "muddle", { type: "move", unit: "muddle", to: { x: 10, y: 6 } } as any);
  check("...and he flies out over the pit", fly.ok && mud.pos.x === 10, fly.error);
  // turn 4: Bill sets him down, a gnome again
  nextRound(g);
  check("over a pit he cannot become a gnome where he is", !act(g, mud, "billGnome", { target: { x: 10, y: 6 } }).ok && shapeKey(mud) === "bill");
  check("...nor be set down more than 5 tiles off, or on somebody", !act(g, mud, "billGnome", { target: { x: 16, y: 6 } }).ok && !act(g, mud, "billGnome", { target: { ...hero(g, "knife").pos } }).ok);
  const bg = act(g, mud, "billGnome", { target: { x: 14, y: 8 } });
  check("Bill to gnome: set down on a free tile within 5, on foot, with his spells", bg.ok && mud.pos.x === 14 && mud.pos.y === 8 && !mud.form && !mud.mounted && !mud.tags.includes("flying") && mud.speed === 5 && mud.def === 16 && mud.actions === 1, bg.error ?? `${mud.pos.x},${mud.pos.y}`);
  check("...and Plant Growth works again", act(g, mud, "plantGrowth", { target: { x: 20, y: 6 } }).ok);
  check("four turns, four shapes, and nothing used up", mud.uses.conjurePack === 2 && g.round === 4);

  // staying where he is, and being held
  g = hall(); mud = hero(g, "muddle"); mud.pos = { x: 8, y: 6 };
  const foe = dummy(g, { x: 20, y: 6 });
  beginCombat(g);
  act(g, mud, "gnomeMonkey");
  nextRound(g);
  const stay = act(g, mud, "monkeyBear", { target: { x: 8, y: 6 } });
  check("he may stay where he is: his own tile", stay.ok && mud.form === "bear" && mud.pos.x === 8 && mud.pos.y === 6, stay.error);
  nextRound(g);
  act(g, mud, "bearMonkey");
  nextRound(g);
  mud.status.restrained = 2; mud.moveLeft = 0;
  check("held fast, he cannot leap away as he changes", !act(g, mud, "monkeyGnome", { target: { x: 10, y: 6 } }).ok && mud.form === "monkey");
  const held = act(g, mud, "monkeyGnome", { target: { x: 8, y: 6 } });
  check("...but can change where he stands, with no movement from it", held.ok && !mud.form && mud.moveLeft === 0 && !!mud.status.restrained, held.error ?? mud.moveLeft);
  delete mud.status.restrained;
  // a tall wall holds only the monkey
  nextRound(g);
  tile(g, { x: 8, y: 5 }).t = "climb";
  act(g, mud, "gnomeMonkey");
  applyAction(g, "muddle", { type: "move", unit: "muddle", to: { x: 8, y: 5 } } as any);
  check("a monkey climbs a tall wall and has the high ground", mud.pos.y === 5 && onHighGround(g, mud) && effDef(g, mud) === mud.def + 2);
  nextRound(g);
  check("up there he cannot become a bear where he stands: the tile must hold the new shape", !act(g, mud, "monkeyBear", { target: { x: 8, y: 5 } }).ok && mud.form === "monkey");
  check("...he comes down as he changes", act(g, mud, "monkeyBear", { target: { x: 9, y: 6 } }).ok && mud.form === "bear" && mud.pos.x === 9 && mud.pos.y === 6);
  // a turn already spent stays spent
  nextRound(g);
  act(g, mud, "bearGnome");
  nextRound(g);
  foe.pos = { x: 13, y: 6 }; foe.def = -99;
  const spent = act(g, mud, "thornWhip", { targetUnit: foe.id });
  const ch = act(g, mud, "gnomeBear");
  check("a turn spent on a spell stays spent when he changes shape", spent.ok && ch.ok && mud.actions === 0, spent.error ?? mud.actions);
  // what ends a hug: he changes, he falls, he is moved away
  nextRound(g);
  foe.pos = { x: mud.pos.x + 1, y: mud.pos.y }; foe.save = -99;
  act(g, mud, "bearHug", { targetUnit: foe.id });
  check("(he has hold of it)", !!foe.status.grabbed);
  mud.pos = { x: mud.pos.x - 3, y: mud.pos.y }; // (shoved or thrown clear)
  applyAction(g, "knife", { type: "endTurn", unit: "knife" } as any);
  check("moved away from it, he no longer holds it", !foe.status.grabbed && !foe.status.restrained);
  nextRound(g);
  foe.pos = { x: mud.pos.x + 1, y: mud.pos.y };
  act(g, mud, "bearHug", { targetUnit: foe.id });
  foe.save = 99;
  endPlayersPhase(g);
  check("one that makes its save when the hive's turn begins is free, with its whole turn", !foe.status.grabbed && !foe.status.restrained && foe.moveLeft === foe.speed, `move ${foe.moveLeft} of ${foe.speed}`);
  endDmPhase(g);
  foe.save = -99; foe.pos = { x: mud.pos.x + 1, y: mud.pos.y };
  act(g, mud, "bearHug", { targetUnit: foe.id });
  damage(g, null, mud, 999, "fire");
  check("when he falls he is a gnome on the ground, and what he held is free", mud.down === true && !mud.form && !foe.status.grabbed && !foe.status.restrained);

  // roots and a hug on the same Vir: letting go leaves it rooted
  g = hall(["knife", "borc", "zidrani", "muddle"]); mud = hero(g, "muddle"); mud.pos = { x: 8, y: 6 };
  const borc = hero(g, "borc"); borc.pos = { x: 5, y: 6 };
  const both = dummy(g, { x: 9, y: 6 });
  beginCombat(g);
  act(g, borc, "entanglingRoots", { targetUnit: both.id });
  act(g, mud, "gnomeBear");
  act(g, mud, "bearHug", { targetUnit: both.id });
  check("(rooted and hugged)", !!both.status.rooted && !!both.status.grabbed && both.status.restrained === 99);
  mud.bonus = 1;
  both.pos = { x: 9, y: 6 };
  tile(g, { x: 10, y: 6 }).t = "wall"; // (so the throw does not carry it off)
  act(g, mud, "bearGnome");
  check("let go while roots also hold it, it is still rooted and restrained", !both.status.grabbed && !!both.status.rooted && both.status.restrained === both.status.rooted, `${both.status.restrained}`);

  // going down on Bill over a pit
  g = hall(); mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  tile(g, { x: 7, y: 6 }).t = "pit";
  dummy(g, { x: 20, y: 6 });
  beginCombat(g);
  act(g, mud, "gnomeBill");
  mud.pos = { x: 7, y: 6 };
  damage(g, null, mud, 999, "piercing");
  check("riding Bill over a pit, a Muddle who goes down is a gnome on solid ground", mud.down === true && !mud.form && !mud.mounted && !mud.tags.includes("flying") && tile(g, mud.pos).t === "sand" && mud.speed === 5, tile(g, mud.pos).t);
  const zid = hero(g, "zidrani");
  zid.pos = { x: mud.pos.x, y: mud.pos.y + 1 };
  check("...and can be healed back up like anyone", act(g, zid, "healWord", { targetUnit: mud.id }).ok && !mud.down && mud.actions === 1);
}

// ---------------------------------------------------------------- the hive's own play, and an old save
{
  // the autopilot treats a pack as something to fight: it can go for it, and can kill it
  let g = hall(); let mud = hero(g, "muddle");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  mud.pos = { x: 3, y: 6 };
  const brute = spawn(g, "soldier", { x: 14, y: 6 });
  beginCombat(g);
  act(g, mud, "conjurePack", { target: { x: 12, y: 6 } });
  const pack = packsOf(g, mud)[0];
  pack.hp = 1;
  let rounds = 0;
  while (g.units.includes(pack) && g.units.includes(brute) && rounds++ < 6) { if (g.phase === "players") endPlayersPhase(g); brute.def = 99; autoActUnit(g, brute); endDmPhase(g); }
  check("the hive's own creatures attack a pack that stands in their way, and kill it", !g.units.includes(pack) && g.phase !== "delveEnd", `rounds ${rounds}`);

  // a fight saved before 2026-12-29, with the old kind of spirits on the board
  g = hall(); mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  const heldOne = dummy(g, { x: 12, y: 6 });
  beginCombat(g);
  mud.uses.conjurePack = 0; mud.uses.conjureElemental = 0; (mud.uses as any).wildShape = 1; delete (mud.uses as any).x;
  g.room!.fx.push({ id: "fx901", kind: "pack", pos: { x: 11, y: 6 }, turns: 999, by: "muddle", bit: [] } as any);
  g.room!.fx.push({ id: "fx902", kind: "pack", pos: { x: 13, y: 6 }, turns: 999, by: "muddle", bit: [] } as any);
  g.room!.fx.push({ id: "fx903", kind: "elemental", pos: { x: 12, y: 5 }, turns: 999, by: "muddle", bit: [], held: heldOne.id } as any);
  heldOne.status.restrained = 99;
  mud.form = "monkey"; mud.mounted = true; // (riding Bill, as an old save has it)
  const old: Game = JSON.parse(JSON.stringify(g));
  const changed = retireOldSpirits(old);
  const om = old.units.find((u) => u.id === "muddle")!, oh = old.units.find((u) => u.id === heldOne.id)!;
  check("an old save's spirits are taken off the board, and he has the castings back", changed && !old.room!.fx.some((f) => f.kind === "pack" || f.kind === "elemental") && om.uses.conjurePack === 2 && om.uses.conjureElemental === 1, `${om.uses.conjurePack}/${om.uses.conjureElemental}`);
  check("...what the old earth spirit held is free", !oh.status.restrained);
  check("...it says so once, and a second look changes nothing", old.log.some((l) => /spirits are creatures now/.test(l)) && !retireOldSpirits(old));
  check("...an old save's monkey on Bill has the bar for it", kitOf(om).abilities.includes("falconDive") && kitOf(om).abilities.includes("billGnome") && shapeKey(om) === "bill");
  const play = applyAction(old, "muddle", { type: "ability", unit: "muddle", ability: "billGnome", target: { x: 7, y: 6 } } as any);
  const go = play.ok ? endPlayersPhase(old) : play;
  check("...and the fight plays on from there", play.ok && go.ok && old.phase === "dm", play.error ?? go.error);
  // a fight saved now, spirits and all, loads and plays on
  g = hall(); mud = hero(g, "muddle"); mud.pos = { x: 6, y: 6 };
  const tgt = dummy(g, { x: 12, y: 6 });
  beginCombat(g);
  act(g, mud, "conjurePack", { target: { x: 11, y: 6 } });
  act(g, mud, "gnomeBear");
  const again: Game = JSON.parse(JSON.stringify(g));
  const t2 = again.units.find((u) => u.id === tgt.id)!, before = t2.maxHp - t2.hp;
  const e1 = endPlayersPhase(again), e2 = endDmPhase(again), e3 = endPlayersPhase(again);
  check("a fight saved with a pack out and Muddle a bear loads and plays on", e1.ok && e2.ok && e3.ok && t2.maxHp - t2.hp > before && again.units.some((u) => u.templ === "spiritpack"), e1.error ?? e2.error ?? e3.error);
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
