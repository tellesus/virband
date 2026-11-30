import type { Overworld } from "./types";

// Royal jelly and what too much of it does (the DM's rule of 2026-11-30): "A dose shared among the party giving them
// a full rest with no time lost is a great effect for royal jelly. But if it is used more than once in a day it can
// create addiction, and then you need some just to rest normally, it only gives a short rest for the party, and you
// have to survive a week of withdrawal where you are considered poisoned."
//
// This file only keeps the party's count (on the hive map, where the rest of the party's state lives). The doses
// themselves are in the campaign's pack; shop.ts shares them out.

/** Numbers in one place. The week is the DM's, and he confirmed the roll ("Yes, keep the roll"); the last two are the game author's reading of his words. */
export const JELLY = {
  withdrawalDays: 7, // "a week of withdrawal"
  die: 20, // "it can create addiction": a second dose in one day rolls this die where everyone can see...
  addictOn: 10, // ...and on this or lower the party is addicted
  shortRest: 0.5, // "only gives a short rest": each hero gets back this share of their health, and nothing else
  toHit: 4, // "considered poisoned": every hero is this much worse to hit while it lasts
};

export const addicted = (m: Overworld | null | undefined): boolean => !!m?.jelly?.addicted;
/** Days of withdrawal still to get through, while addicted. */
export const withdrawalLeft = (m: Overworld | null | undefined): number => (addicted(m) ? Math.max(1, JELLY.withdrawalDays - (m!.jelly!.clean ?? 0)) : 0);
/** Doses the party has had since it last slept. */
export const dosesToday = (m: Overworld | null | undefined): number => m?.jelly?.today ?? 0;

/** A dose is taken: one more today, and an addicted party's week of withdrawal starts again. */
export function jellyDosed(m: Overworld) {
  const j = m.jelly ?? (m.jelly = { today: 0 });
  j.today++;
  if (j.addicted) j.clean = 0;
}

/** Nights pass with no dose. True when that was the last of the withdrawal: the party is free of it. */
export function jellyNights(m: Overworld, n: number): boolean {
  const j = m.jelly;
  if (!j || n <= 0) return false;
  j.today = 0;
  if (!j.addicted) return false;
  j.clean = (j.clean ?? 0) + n;
  if (j.clean < JELLY.withdrawalDays) return false;
  m.jelly = { today: 0 };
  return true;
}
