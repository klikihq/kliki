import type { Camera } from './stage';

export type Ease = (x: number) => number;
export const clamp = (x: number, from = 0, to = 1) => Math.max(from, Math.min(to, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const out: Ease = (x) => 1 - (1 - x) ** 4;
export const into: Ease = (x) => x ** 3;
export const both: Ease = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2);
/** Starts and ends softly, for the camera and everything that shouldn't hurry. */
export const soft: Ease = (x) => x * x * x * (x * (6 * x - 15) + 10);
/** Goes a little too far and comes back. */
export const pop: Ease = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
export const even: Ease = (x) => x;
/** How far something that lasts from `a` to `b` is at `t`, from 0 to 1. */
export const span = (t: number, a: number, b: number, ease: Ease = out) =>
  ease(clamp((t - a) / Math.max(1e-6, b - a)));

export const REST: Camera = { x: 0, y: 0, zoom: 1, yaw: 0, pitch: 0, roll: 0, ox: 0, oy: 0 };
export type Key = { t: number; cam: Camera; ease?: Ease };

export function between(a: Camera, b: Camera, k: number): Camera {
  const now = { ...REST };
  for (const name of Object.keys(REST) as (keyof Camera)[]) now[name] = mix(a[name], b[name], k);
  // Zooming feels even when it multiplies.
  now.zoom = a.zoom * (b.zoom / a.zoom) ** k;
  return now;
}

/** Moves the camera from key to key. */
export function camera(keys: Key[], t: number): Camera {
  let from = keys[0]!;
  for (const to of keys.slice(1)) {
    if (t < to.t) return between(from.cam, to.cam, span(t, from.t, to.t, to.ease ?? soft));
    from = to;
  }
  return from.cam;
}
