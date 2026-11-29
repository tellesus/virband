// Names and wording for the overworld map, shared by the rules and the screen. No rules live here.
import type { HexKind, PathKind } from "./types";
import { ROSTER, TEMPLATES } from "./data";

export const HEX_INFO: Record<HexKind | "unknown", { name: string; blurb: string }> = {
  entrance: { name: "The Way In", blurb: "Where the party broke into the hive. Quiet, for now." },
  cache: { name: "Cache", blurb: "Something worth carrying off, left where the Vir dropped it." },
  fight: { name: "Nest", blurb: "A knot of Vir. One room, one fight." },
  lore: { name: "Strange Place", blurb: "Something here wants telling. The DM takes this one." },
  delve: { name: "Primordium Node", blurb: "A guarded node feeding the Heart. Three rooms, a boss in the last." },
  heart: { name: "The Primordium Heart", blurb: "The device that holds the portal to Mechanus open. Take it and the hive dies." },
  unknown: { name: "Unknown", blurb: "Nobody has been this way yet." },
};

/**
 * What bars a path. Who deals with it for free is not written here: it is a talent on the hero (`talents` in data.ts),
 * so a mercenary can have one too, and a party without the right hero simply has to force its way through.
 */
export const PATH_INFO: Record<PathKind, { name: string; act: string; desc: string }> = {
  open: { name: "Open tunnel", act: "", desc: "" },
  gate: { name: "Sealed gate", act: "Force the gate", desc: "A slab of soapy green metal bars the tunnel." },
  rubble: { name: "Collapsed tunnel", act: "Blow it open", desc: "The roof has come down. Tons of sand and stone fill the way." },
  dark: { name: "Lightless way", act: "Light the way", desc: "A dark no torch will push back. Anyone walking in blind would not walk out." },
  climb: { name: "Sheer drop", act: "Climb down and fix a rope", desc: "The tunnel ends at a wall of glass-smooth resin, straight down." },
};

/** The heroes among `among` (everyone, by default) who open this kind of barred path for free, main characters first. */
export const pathOpeners = (kind: PathKind, among: string[] = ROSTER): string[] =>
  ROSTER.filter((id) => among.includes(id) && !!TEMPLATES[id]?.talents?.[kind]);

export const LORE_OUTCOMES: Record<string, string> = {
  gold: "Gift: gold", gem: "Gift: a gem", reagents: "Gift: 2 reagents", mend: "Mend the party (+50% HP)",
  scout: "Show the hexes next door", stir: "The hive stirs (+1 generation)", ambush: "It was a trap: fight!", done: "Done, move on",
};
