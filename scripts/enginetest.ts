// Engine unit checks for fixes: ambushers reveal after acting; rejoin logic is covered by nettest.
import { beginCombat, dmAction, endPlayersPhase, enemies, heroes, newGame, startDelve, unitById, endDmPhase } from "../shared/engine";
import { autoActUnit } from "../shared/ai";
import { makeView } from "../shared/view";
const g = newGame();
g.rngState = 7;
startDelve(g, 4, ["knife", "fahar", "zaxon", "zidrani"], 5);
const knife = heroes(g)[0];
let spot = null;
for (let y = 1; y < g.room.h - 1 && !spot; y++) for (let x = 6; x < g.room.w - 1; x++) if (g.room.tiles[y * g.room.w + x].t === "sand" && !heroes(g).some((h) => h.pos.x === x && h.pos.y === y)) { spot = { x, y }; break; }
const r = dmAction(g, { type: "spawn", templ: "maggotling", pos: { x: knife.pos.x + 2, y: knife.pos.y }, ambush: true });
console.log("spawn ok:", r.ok, r.error ?? "");
const m = enemies(g)[0];
console.log("ambush flag before:", m.ambush);
const before = makeView(g, "player", "knife").units.some((u) => u.id === m.id);
beginCombat(g);
endPlayersPhase(g);
autoActUnit(g, m);
const after = makeView(g, "player", "knife").units.some((u) => u.id === m.id);
console.log("ambush flag after acting:", m.ambush, "| visible to player before:", before, "after:", after);
process.exit(m.ambush === false && after && !before ? 0 : 1);