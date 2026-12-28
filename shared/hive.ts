// Hive boons: what the DM gains as the party grows (the DM's ask of 2026-12-22). Every time boons are handed out to
// the heroes, the DM is owed one pick from the list below. A lasting boon changes the hive for the rest of the
// campaign and can be taken once. A one-fight boon is a charge: it can be taken again and again, sits in the DM's
// hand, and is spent in whichever fight he wants made harder, in the hive or out on the Dune Sea.
//
// The ids are what a save file holds, so they never change. The numbers are in HIVE_RULES, to tune after a game night.

import type { Game, Overworld } from "./types";
import { growthOn } from "./growth";

export interface HiveBoon {
  id: string;
  /** lasting: for the rest of the campaign, once. fight: a charge, spent in one fight. */
  kind: "lasting" | "fight";
  name: string;
  text: string;
  /** Only on offer once the DM has made this many picks. */
  after?: number;
}

export const HIVE_RULES = {
  def: 1, // Thickened Carapace
  hp: 0.2, // Swollen Brood: share of its health more, bosses excepted
  dmg: 2, // Venom Glands: on each hit
  speed: 1, // Quickened Legs
  mouths: 1, // Riddled Rock
  income: 1, // Deep Larders: budget a round
  swarm: 12, // Reinforcements: budget at once
  alphaHp: 0.5, alphaAtk: 2, alphaDmg: 4, // Alpha
  frenzyAtk: 2, frenzyRounds: 2, // Frenzy
  surfaceAfter: 3, // Surface Brood is an advanced boon: on offer after this many picks
};

export const HIVE_BOONS: HiveBoon[] = [
  { id: "hb_carapace", kind: "lasting", name: "Thickened Carapace", text: "Every Vir is 1 harder to hit." },
  { id: "hb_brood", kind: "lasting", name: "Swollen Brood", text: "Every Vir that is not a boss has a fifth more health." },
  { id: "hb_venom", kind: "lasting", name: "Venom Glands", text: "Every Vir's attacks deal 2 more damage on each hit." },
  { id: "hb_legs", kind: "lasting", name: "Quickened Legs", text: "Every Vir moves 1 tile farther each turn." },
  { id: "hb_tunnels", kind: "lasting", name: "Riddled Rock", text: "Every room of the hive has one more tunnel mouth." },
  { id: "hb_larder", kind: "lasting", name: "Deep Larders", text: "In the hive you gain 1 more budget every round." },
  { id: "hb_surface", kind: "lasting", after: HIVE_RULES.surfaceAfter, name: "Surface Brood", text: "The Vir leave the hive: you can spawn the hive's creatures (not its bosses) in fights out on the Dune Sea, wherever that place lets its own creatures arrive." },
  { id: "hf_swarm", kind: "fight", name: "Reinforcements", text: "A charge. Spend it in any fight: 12 more budget, at once." },
  { id: "hf_alpha", kind: "fight", name: "Alpha", text: "A charge. Spend it on one creature on your side that is not a boss: it has half again its health, is 2 better to hit and deals 4 more damage on each hit." },
  { id: "hf_frenzy", kind: "fight", name: "Frenzy", text: "A charge. Spend it in any fight: everything on your side is 2 better to hit for 2 rounds." },
];
export const hiveBoonById = (id: string) => HIVE_BOONS.find((b) => b.id === id);

/** Picks the DM has not made yet: one for every time boons were handed to the party. */
export const hiveOwed = (m: Overworld | null | undefined) => (growthOn(m) ? Math.max(0, (m.boonRounds ?? 0) - (m.hivePicks ?? 0)) : 0);
export const hiveHas = (m: Overworld | null | undefined, id: string) => growthOn(m) && !!m.hiveBoons?.includes(id);
export const hiveCharges = (m: Overworld | null | undefined, id: string) => (growthOn(m) ? m.hiveCharges?.[id] ?? 0 : 0);

/** Why this boon cannot be taken right now, or null if it can. */
export function hiveBoonBlocked(m: Overworld | null | undefined, id: string): string | null {
  if (!growthOn(m)) return "There are no boons on this map.";
  const b = hiveBoonById(id);
  if (!b) return "There is no such boon.";
  if (hiveOwed(m) <= 0) return "Nothing is owed to the hive right now. It gets a pick each time the party is handed boons.";
  if (b.kind === "lasting" && m.hiveBoons?.includes(id)) return "The hive already has it.";
  if (b.after && (m.hivePicks ?? 0) < b.after) return `An advanced boon: on offer once the hive has taken ${b.after} others.`;
  return null;
}

/** The DM takes a boon for the hive. Returns the sentence for the journal, or the reason it cannot be done. */
export function takeHiveBoon(m: Overworld | null | undefined, id: string): { ok: boolean; line?: string; error?: string } {
  const why = hiveBoonBlocked(m, id);
  if (why || !growthOn(m)) return { ok: false, error: why ?? "No map." };
  const b = hiveBoonById(id)!;
  m.hivePicks = (m.hivePicks ?? 0) + 1;
  if (b.kind === "lasting") m.hiveBoons = [...(m.hiveBoons ?? []), id];
  else m.hiveCharges = { ...(m.hiveCharges ?? {}), [id]: (m.hiveCharges?.[id] ?? 0) + 1 };
  return { ok: true, line: `The hive changes: ${b.name}. ${b.text}` };
}

/** What the lasting boons add up to, for the engine. All nothing on a map without boons. */
export function hiveMods(g: Game) {
  // Only in a fight that belongs to the expedition (a hex of the map, or a fight at sea on the chart). A delve or a
  // surface fight started from the lobby stands alone: the heroes' boons do not count there, so the hive's do not either
  // (2026-12-28: they did, and a charge could be spent there from the map's hand).
  const d = g.delve, m = d && (d.hex !== undefined || d.sea) ? g.campaign.map : null;
  const has = (id: string) => hiveHas(m, id);
  return {
    def: has("hb_carapace") ? HIVE_RULES.def : 0,
    hp: has("hb_brood") ? HIVE_RULES.hp : 0,
    dmg: has("hb_venom") ? HIVE_RULES.dmg : 0,
    speed: has("hb_legs") ? HIVE_RULES.speed : 0,
    mouths: has("hb_tunnels") ? HIVE_RULES.mouths : 0,
    income: has("hb_larder") ? HIVE_RULES.income : 0,
    surface: has("hb_surface"),
  };
}
