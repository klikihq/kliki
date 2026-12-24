import { overlap, type Point, type Rect } from './geometry';

type Desk = { work: Rect; main: boolean };
const GAP = 12;

/**
 * Where to put the control so that it isn't in the picture. On systems that
 * leave it out of recordings by themselves it can be anywhere. null: there is
 * no room outside of what is recorded, so it has to go to the menu bar.
 */
export function placeControl(
  target: Rect,
  desks: Desk[],
  size: { w: number; h: number },
  leftOut: boolean,
): Point | null {
  const home = desks.find((d) => overlap(d.work, target)) ?? desks[0];
  if (!home) return null;
  const middle = (r: Rect) => r.x + (r.w - size.w) / 2;
  const bottom = (r: Rect) => ({ x: middle(r), y: r.y + r.h - size.h - GAP });
  if (leftOut) return bottom(home.work);
  const spots: Point[] = [
    { x: middle(target), y: target.y + target.h + GAP },
    { x: middle(target), y: target.y - size.h - GAP },
    { x: target.x + target.w + GAP, y: target.y },
    { x: target.x - size.w - GAP, y: target.y },
    ...desks.filter((d) => d !== home).map((d) => bottom(d.work)),
  ];
  for (const spot of spots)
    for (const { work } of desks) {
      const inside = {
        x: Math.min(Math.max(spot.x, work.x), work.x + work.w - size.w),
        y: Math.min(Math.max(spot.y, work.y), work.y + work.h - size.h),
      };
      if (!overlap({ ...inside, ...size }, target)) return inside;
    }
  return null;
}
