import type { Hotspot, RecordedBox, RecordedStep } from '@kliki/schema';

const MIN = { w: 2, h: 3 };
/** Bigger than this and the box says nothing about where to click. */
const MAX_AREA = 2500; // percent x percent: a quarter of the picture
const FALLBACK = { w: 5, h: 7 };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const round = (n: number) => Math.round(n * 100) / 100;

/** The hotspot for a recorded click: the element, or a small box around the pointer. */
export function hotspotFor(
  click: { x: number; y: number } | null,
  box: RecordedBox | null,
): Hotspot | null {
  let area = box;
  if (!area || area.w <= 0 || area.h <= 0 || area.w * area.h > MAX_AREA) {
    if (!click) return null;
    area = { x: click.x - FALLBACK.w / 2, y: click.y - FALLBACK.h / 2, ...FALLBACK };
  }
  return { ...grown(area), style: null, side: 'auto' };
}

/** The hotspot of a recorded step. With nothing clicked, a box is what the step points out. */
export function recordedHotspot({
  action,
  click,
  box,
}: Pick<RecordedStep, 'action' | 'click' | 'box'>): Hotspot | null {
  if (action !== 'manual') return hotspotFor(click, box);
  return box && box.w > 0 && box.h > 0 ? { ...grown(box), style: 'spotlight', side: 'auto' } : null;
}

/** Tiny targets grow around their centre so viewers can hit them. */
function grown(area: RecordedBox) {
  const w = clamp(area.w, MIN.w, 100);
  const h = clamp(area.h, MIN.h, 100);
  return {
    x: round(clamp(area.x + (area.w - w) / 2, 0, 100 - w)),
    y: round(clamp(area.y + (area.h - h) / 2, 0, 100 - h)),
    w: round(w),
    h: round(h),
  };
}
