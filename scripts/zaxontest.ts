// Rule checks for Zaxon's Translocate (2026-12-05): a misty step, a bonus action twice a delve.
// Run:  npx tsx scripts/zaxontest.ts
import { applyAction, beginCombat, endDmPhase, endPlayersPhase, heroes, newGame, startDelve, spawnUnit, nextRoom, concedeRoom } from "../shared/engine";
import { ABILITIES, TEMPLATES } from "../shared/data";
import { makeView } from "../shared/view";
import type { Game, Pos, Unit } from "../shared/types";

let pass = 0, failN = 0;
function check(name: string, ok: boolean, note: any = "") {
  if (ok) pass++; else failN++;
  console.log((ok ? "PASS  " : "FAIL  ") + name + (note !== "" ? "  [" + note + "]" : ""));
}
const hero = (g: Game, t: string) => heroes(g).find((h) => h.templ === t)!;
const tile = (g: Game, p: Pos) => g.room!.tiles[p.y * g.room!.w + p.x];
const act = (g: Game, u: Unit, ability: string, extra: any = {}) => applyAction(g, u.id, { type: "ability", unit: u.id, ability, ...extra } as any);
const tl = (g: Game, z: Unit, to: Pos) => act(g, z, "translocate", { target: to });
const nextRound = (g: Game) => { endPlayersPhase(g); endDmPhase(g); };
/** A bare lit hall, x 2..24 by y 3..9, the party down the left wall, and a soldier far off so the fight goes on. */
function hall(rooms = 1): Game {
  const g = newGame();
  g.rngState = 3;
  startDelve(g, rooms, ["knife", "fahar", "zaxon", "zidrani"], 11, { hex: 0, kinds: Array(rooms).fill("skirmish") });
  const r = g.room!;
  for (const t of r.tiles) t.t = "wall";
  for (let y = 3; y <= 9; y++) for (let x = 2; x <= 24; x++) tile(g, { x, y }).t = "sand";
  r.items = []; r.traps = []; r.fx = []; r.mouths = [];
  g.units = g.units.filter((u) => u.side === "hero");
  heroes(g).forEach((h, i) => (h.pos = { x: 2, y: 3 + i * 2 }));
  const far = spawnUnit(g, "soldier", { x: 24, y: 9 })!;
  far.hp = far.maxHp = 9000;
  beginCombat(g);
  return g;
}

// ================================================================ the card
{
  const d = ABILITIES.translocate;
  check("Translocate exists: a bonus action at a tile, range 6, twice a delve", !!d && d.name === "Translocate" && d.cost === "bonus" && d.target === "tile" && d.range === 6 && d.uses === 2 && !!d.perDelve, JSON.stringify(d && { cost: d.cost, range: d.range, uses: d.uses }));
  check("...with a written card", (d?.desc ?? "").length > 60);
  check("it is on Zaxon's bar, before Dash", TEMPLATES.zaxon.abilities.indexOf("translocate") >= 0 && TEMPLATES.zaxon.abilities.indexOf("translocate") < TEMPLATES.zaxon.abilities.indexOf("dashAll"));
  check("...and on nobody else's", Object.entries(TEMPLATES).every(([id, t]) => id === "zaxon" || !(t.abilities ?? []).includes("translocate")));
}

// ================================================================ stepping
{
  const g = hall();
  const z = hero(g, "zaxon");
  check("Zaxon starts a delve with 2", z.uses.translocate === 2, z.uses.translocate);
  check("the player's screen shows them", makeView(g, "player", z.id).units.find((u) => u.id === z.id)!.uses.translocate === 2);
  const from = { ...z.pos }, to = { x: from.x + 6, y: from.y + 1 };
  const move0 = z.moveLeft, acts0 = z.actions;
  const r = tl(g, z, to);
  check("he steps 6 tiles", r.ok && z.pos.x === to.x && z.pos.y === to.y, r.error);
  check("...for his bonus action and one use, keeping his attacks and his walk", z.bonus === 0 && z.uses.translocate === 1 && z.actions === acts0 && z.moveLeft === move0, `bonus ${z.bonus} uses ${z.uses.translocate} actions ${z.actions} move ${z.moveLeft}`);
  check("...and the board sees a teleport, with its own sound name", r.events.some((e: any) => e.t === "tele" && e.id === z.id && e.ability === "translocate"));
  check("a second one in the same turn is refused: no bonus action left", !tl(g, z, { x: to.x + 2, y: to.y }).ok && z.uses.translocate === 1);

  nextRound(g);
  const here = { ...z.pos };
  const refused = (name: string, p: Pos, why: RegExp) => {
    const rr = tl(g, z, p);
    check(name, !rr.ok && why.test(rr.error ?? "") && z.uses.translocate === 1 && z.bonus === 1 && z.pos.x === here.x && z.pos.y === here.y, rr.error);
  };
  refused("7 tiles is out of range", { x: here.x + 7, y: here.y }, /range/i);
  refused("onto rock: refused", { x: here.x, y: 2 }, /rock/i);
  const knife = hero(g, "knife");
  knife.pos = { x: here.x + 2, y: here.y };
  refused("onto a friend: refused", knife.pos, /already there/i);
  tile(g, { x: here.x + 3, y: here.y }).t = "pit";
  refused("into a pit: refused", { x: here.x + 3, y: here.y }, /stand/i);
  // a wall between: the tile beyond it is out of sight
  for (let y = 3; y <= 9; y++) tile(g, { x: here.x + 4, y }).t = "wall";
  refused("to a tile behind a wall: refused, he must see it", { x: here.x + 5, y: here.y }, /see/i);
  for (let y = 3; y <= 9; y++) tile(g, { x: here.x + 4, y }).t = "sand";
  tile(g, { x: here.x + 3, y: here.y }).t = "sand";
  knife.pos = { x: 2, y: 3 };
  refused("to where he stands: refused", here, /already/i);

  // a tall wall: his spider climb lets him land on one
  tile(g, { x: here.x - 2, y: here.y }).t = "climb";
  const up = tl(g, z, { x: here.x - 2, y: here.y });
  check("he can step up onto a tall wall", up.ok && z.pos.x === here.x - 2, up.error);
  check("...and that was his last", z.uses.translocate === 0);
  nextRound(g);
  const none = tl(g, z, { x: z.pos.x + 2, y: z.pos.y });
  check("a third in the delve is refused", !none.ok && /no uses/i.test(none.error ?? ""), none.error);
}

// ================================================================ held fast
{
  const g = hall();
  const z = hero(g, "zaxon");
  z.status.restrained = 2;
  z.moveLeft = 0;
  const r = tl(g, z, { x: z.pos.x + 4, y: z.pos.y });
  check("restrained, he can still translocate", r.ok, r.error);
  check("...and it shakes off the hold", !z.status.restrained);
  check("...and says so", r.events.some((e: any) => e.t === "text" && /free/i.test(e.msg)));
  const g2 = hall();
  const z2 = hero(g2, "zaxon");
  z2.status.sunk = 2;
  const r2 = tl(g2, z2, { x: z2.pos.x + 3, y: z2.pos.y });
  check("sinking in quicksand, he steps out of it", r2.ok && !z2.status.sunk, r2.error);
}

// ================================================================ twice a delve, not twice a room
{
  const g = hall(3);
  const z = hero(g, "zaxon");
  tl(g, z, { x: z.pos.x + 3, y: z.pos.y });
  concedeRoom(g);
  nextRoom(g);
  const z2 = hero(g, "zaxon");
  check("in the next room the spent one stays spent", z2.uses.translocate === 1, z2.uses.translocate);
  check("...while his once-a-room abilities are back", z2.uses.haste === 1 && z2.uses.smite === 3 && z2.uses.challenge === 2, JSON.stringify(z2.uses));
  check("a new delve brings both back", hero(hall(), "zaxon").uses.translocate === 2);
}

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
