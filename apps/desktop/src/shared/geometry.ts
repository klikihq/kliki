/**
 * Where things are. Everything here uses the listener's own coordinates: points
 * on macOS, real pixels on Windows and Linux, over all monitors together. So
 * nothing has to be converted between monitors with different scaling.
 */
export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Monitor = { id: string; area: Rect; scale: number };
export type OpenWindow = Rect & {
  id: number;
  pid: number;
  app: string;
  title: string;
  /** Hides what is behind it. */
  solid: boolean;
  /** Belongs to the system and not to a program, such as the menu bar. */
  shell?: boolean;
};

/** What Electron says about a monitor. */
export type ScreenInfo = {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  nativeOrigin?: Point;
  scaleFactor: number;
};

export function monitorOf(screen: ScreenInfo, platform: string): Monitor {
  const { x, y, width, height } = screen.bounds;
  const scale = screen.scaleFactor;
  if (platform === 'darwin')
    return { id: String(screen.id), area: { x, y, w: width, h: height }, scale };
  const origin = screen.nativeOrigin ?? { x: x * scale, y: y * scale };
  return {
    id: String(screen.id),
    area: { ...origin, w: Math.round(width * scale), h: Math.round(height * scale) },
    scale,
  };
}

export const contains = (r: Rect, p: Point) =>
  p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

export function overlap(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

const size = (r: Rect | null) => (r ? r.w * r.h : 0);

/** The monitor that shows most of `r`. */
export function monitorAt(monitors: Monitor[], r: Rect): Monitor | null {
  let best: Monitor | null = null;
  for (const m of monitors)
    if (size(overlap(m.area, r)) > size(best && overlap(best.area, r))) best = m;
  return best;
}

/** `inner` in percent of `outer`. */
export const percent = (inner: Rect, outer: Rect): Rect => ({
  x: ((inner.x - outer.x) / outer.w) * 100,
  y: ((inner.y - outer.y) / outer.h) * 100,
  w: (inner.w / outer.w) * 100,
  h: (inner.h / outer.h) * 100,
});

/** The parts of `r` that `hole` leaves. */
function without(r: Rect, hole: Rect): Rect[] {
  const cut = overlap(r, hole);
  if (!cut) return [r];
  const right = cut.x + cut.w;
  const bottom = cut.y + cut.h;
  return [
    { x: r.x, y: r.y, w: r.w, h: cut.y - r.y },
    { x: r.x, y: bottom, w: r.w, h: r.y + r.h - bottom },
    { x: r.x, y: cut.y, w: cut.x - r.x, h: cut.h },
    { x: right, y: cut.y, w: r.x + r.w - right, h: cut.h },
  ].filter((p) => p.w > 0 && p.h > 0);
}

/**
 * Where windows that must stay out of the picture can be seen inside `area`.
 * `windows` go from front to back.
 */
export function hiddenParts(
  windows: OpenWindow[],
  hide: (w: OpenWindow) => boolean,
  area: Rect,
): Rect[] {
  const parts: Rect[] = [];
  const front: OpenWindow[] = [];
  for (const w of windows) {
    if (hide(w)) {
      let seen = overlap(w, area);
      let left = seen ? [seen] : [];
      for (const f of front) left = left.flatMap((p) => without(p, f));
      // A pixel more on each side: scaled monitors don't end on whole pixels.
      for (const p of left) {
        seen = overlap({ x: p.x - 1, y: p.y - 1, w: p.w + 2, h: p.h + 2 }, area);
        if (seen) parts.push(seen);
      }
    } else if (w.solid) front.push(w);
  }
  return parts;
}

/** The window under the pointer. The Dock's own is as big as the screen and in front of all others. */
export const windowAt = (windows: OpenWindow[], p: Point) => {
  const under = windows.filter((w) => contains(w, p));
  return under.find((w) => !w.shell) ?? under[0];
};
