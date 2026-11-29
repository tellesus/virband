// Debug: run just the boss room with optional extra spawns and print round-by-round state.
import { applyAction, beginCombat, dist, dmAction, endDmPhase, endPlayersPhase, enemies, liveHeroes, newGame, startDelve, nextRoom, heroes } from "../shared/engine";
import { autoActAll, autoActUnit } from "../shared/ai";
import type { Game } from "../shared/types";
import { heroTurn } from "./botlib";

const g: Game = newGame();
g.rngState = 4242;
startDelve(g, 4, ["knife", "fahar", "zaxon", "zidrani"], 99);
// jump to boss room
g.delve!.index = 3;
(g as any)._carry = undefined;
// @ts-ignore reuse nextRoom machinery
g.delve!.index = 2;
nextRoom(g);
console.log("room kind", g.room!.kind, "budget", g.budget, "enemies", enemies(g).map((e) => e.name + "@" + e.pos.x + "," + e.pos.y).join(" | "));
console.log("hero starts", heroes(g).map((h) => h.id + "@" + h.pos.x + "," + h.pos.y).join(" "));
beginCombat(g);
for (let r = 0; r < 14 && g.phase !== "delveEnd"; r++) {
  for (const h of liveHeroes(g)) heroTurn(g, h);
  if ((g.phase as string) === "delveEnd" || (g.phase as string) === "cleared") break;
  endPlayersPhase(g);
  if (g.phase !== "dm") break;
  autoActAll(g);
  for (const e of enemies(g)) if (e.manual) autoActUnit(g, e, true);
  console.log(`R${g.round}: heroes ${heroes(g).map((h) => h.templ + ":" + h.hp).join(" ")} | enemies ${enemies(g).map((e) => e.templ + ":" + e.hp).join(" ")}`);
  endDmPhase(g);
}
console.log("final phase", g.phase, g.delve!.result);
