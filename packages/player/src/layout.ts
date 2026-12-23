/** Pure layout maths, kept apart from the DOM so it can be tested. */
import type { CaptionSide } from './types';

/** Puts values into {{name}}. Always shown as text, never as HTML. */
export function withVariables(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-z][a-z0-9_]{0,39})\s*\}\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : whole,
  );
}

export type Rect = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };

/** Below this stage width the caption moves under the image and the view zooms to the hotspot. */
export const NARROW_WIDTH = 560;
const GAP = 14;
const EDGE = 8;

/**
 * Where the caption bubble goes, in stage pixels. `auto` picks the side with
 * room, preferring below, then above, right and left.
 */
export function placeBubble(
  stage: Size,
  hotspot: Rect | null,
  bubble: Size,
  side: CaptionSide,
): { left: number; top: number; side: Exclude<CaptionSide, 'auto'> | 'center' } {
  const clampX = (x: number) => Math.max(EDGE, Math.min(stage.w - bubble.w - EDGE, x));
  const clampY = (y: number) => Math.max(EDGE, Math.min(stage.h - bubble.h - EDGE, y));
  if (!hotspot) {
    return {
      left: clampX((stage.w - bubble.w) / 2),
      top: clampY(stage.h - bubble.h - EDGE * 2),
      side: 'center',
    };
  }
  const room = {
    bottom: stage.h - (hotspot.y + hotspot.h) - GAP,
    top: hotspot.y - GAP,
    right: stage.w - (hotspot.x + hotspot.w) - GAP,
    left: hotspot.x - GAP,
  };
  const fits = {
    bottom: room.bottom >= bubble.h,
    top: room.top >= bubble.h,
    right: room.right >= bubble.w,
    left: room.left >= bubble.w,
  };
  let chosen: Exclude<CaptionSide, 'auto'>;
  if (side !== 'auto' && fits[side]) chosen = side;
  else chosen = (['bottom', 'top', 'right', 'left'] as const).find((s) => fits[s]) ?? 'bottom';

  const centerX = hotspot.x + hotspot.w / 2 - bubble.w / 2;
  const centerY = hotspot.y + hotspot.h / 2 - bubble.h / 2;
  switch (chosen) {
    case 'bottom':
      return { left: clampX(centerX), top: clampY(hotspot.y + hotspot.h + GAP), side: chosen };
    case 'top':
      return { left: clampX(centerX), top: clampY(hotspot.y - GAP - bubble.h), side: chosen };
    case 'right':
      return { left: clampX(hotspot.x + hotspot.w + GAP), top: clampY(centerY), side: chosen };
    case 'left':
      return { left: clampX(hotspot.x - GAP - bubble.w), top: clampY(centerY), side: chosen };
  }
}

/**
 * Zoom for small screens: enlarge a wide screenshot around the hotspot so it
 * stays readable, without showing anything outside the image.
 */
export function zoomTo(
  stage: Size,
  image: Size,
  hotspot: Rect | null,
): { scale: number; x: number; y: number } {
  if (!hotspot || stage.w >= NARROW_WIDTH || image.w <= image.h) return { scale: 1, x: 0, y: 0 };
  // Aim for the hotspot to cover about a third of the width, between 1x and 2.2x.
  const scale = Math.max(1, Math.min(2.2, stage.w / 3 / Math.max(hotspot.w, 1)));
  const cx = (hotspot.x + hotspot.w / 2) * scale;
  const cy = (hotspot.y + hotspot.h / 2) * scale;
  const x = Math.min(0, Math.max(stage.w - stage.w * scale, stage.w / 2 - cx));
  const y = Math.min(0, Math.max(stage.h - stage.h * scale, stage.h / 2 - cy));
  return { scale, x, y };
}

/** Links the player will open: https, or http on this computer. */
export function isSafeLink(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
