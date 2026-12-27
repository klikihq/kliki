import type { Camera } from './stage';

export type Ease = (x: number) => number;
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const out: Ease = (x) => 1 - (1 - x) ** 4;
export const into: Ease = (x) => x ** 3;
export const both: Ease = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2);
/** Goes a little too far and comes back. */
export const pop: Ease = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
/** How far something that lasts from `a` to `b` is at `t`, from 0 to 1. */
export const span = (t: number, a: number, b: number, ease: Ease = out) =>
  ease(clamp((t - a) / (b - a)));

type Key = Partial<Camera> & { t: number };
const REST: Camera = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0, roll: 0, ox: 0, oy: 0 };
/** Moves from key to key. Each holds what it doesn't name from the one before. */
export function camera(keys: Key[], t: number): Camera {
  let from = { ...REST, ...keys[0]! };
  for (const key of keys.slice(1)) {
    const to = { ...from, ...key };
    if (t < key.t) {
      const k = both(clamp((t - from.t) / (to.t - from.t)));
      const now = { ...REST };
      for (const name of Object.keys(REST) as (keyof Camera)[])
        now[name] = mix(from[name], to[name], k);
      // Zooming feels even when it multiplies.
      now.zoom = from.zoom * (to.zoom / from.zoom) ** k;
      return now;
    }
    from = to;
  }
  return from;
}
