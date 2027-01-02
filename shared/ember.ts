import { CFG } from './config.ts';

/**
 * The dragon under the volcano breathes: lava beside the crater crusts over, now in the west and now in the east.
 * Everything follows from the time of the match, so the page and the bots know it without being told.
 */
export interface Crust { /** Can one walk on it? */ open: boolean; /** Seconds until that changes. */ left: number; /** From 0 (molten) to 1 (firm), for the picture. */ firm: number; /** Does it crack already? */ cracks: boolean }
/** State of the crossing in the west (0) or in the east (1). */
export function crust(side: number, time: number): Crust {
  const C = CFG.siege.crust, turn = C.rest + C.open, t = time - C.first, n = Math.floor(t / turn), at = t - n * turn;
  // Before the first breath the western one waits for `first` seconds and the eastern one for a turn more.
  const mine = n >= 0 && n % 2 === side;
  if (mine && at < C.open) { const left = C.open - at; return { open: true, left, firm: Math.min(1, 0.55 + (at / C.set) * 0.45, 0.2 + (left / C.warn) * 0.8), cracks: left < C.warn }; }
  const next = n < 0 ? (side === 0 ? -t : turn - t) : mine ? 2 * turn - at : turn - at;
  return { open: false, left: next, firm: Math.max(0, 0.55 * (1 - next / C.set)), cracks: false };
}
/** Which crossings are open, as bits. */
export const firm = (time: number) => (crust(0, time).open ? 1 : 0) | (crust(1, time).open ? 2 : 0);
