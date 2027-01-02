import { HAMLETS } from '../../../shared/map.ts';
import type { Side } from '../../../shared/types.ts';
import { Beast } from './beasts.ts';
import { Wagon } from './frontier.ts';
import { Rider } from './rider.ts';
import { Ram } from './strong.ts';

/** Models that first appear in the middle of a match, when building one would hold up a frame. */
export const models = (sides: readonly Side[]): (() => void)[] => [
  ...(['food', 'stone', 'iron', 'gold'] as const).map((load) => () => { new Wagon(sides[0], 0, load); }),
  ...sides.flatMap((s) => [0, 1].map((kind) => () => { new Rider(s, kind); })),
  ...sides.slice(0, 1).flatMap((s) => (['ram', 'catapult'] as const).map((role) => () => { new Ram(s, role); })),
  ...(['wolf', 'troll'] as const).map((role) => () => { new Beast(role, HAMLETS[0] ?? { x: 0, z: 0 }); }),
];
/** Builds them one at a time while the page has nothing better to do. Returns a way to stop. */
export function warm(sides: readonly Side[]) {
  const left = models(sides), idle = typeof requestIdleCallback === 'function'; let id = 0;
  const next = () => { left.shift()?.(); if (left.length) ask(); }, ask = () => { id = idle ? requestIdleCallback(next, { timeout: 4000 }) : window.setTimeout(next, 250); };
  ask(); return () => { left.length = 0; if (idle) cancelIdleCallback(id); else clearTimeout(id); };
}
