/** Text that is typed into a field: where each letter ends, so it can appear one by one. */
import { openPicture, settledPage } from '@kliki/page/picture';
import type { SavedPage } from '@kliki/page';
import type { Box } from './timing';

export type Line = {
  y: number;
  h: number;
  /** Where the line begins: on the right for languages that are written from there. */
  start: number;
  /** Where each letter ends. */
  stops: number[];
};
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
type Color = [number, number, number];

const MOST_LINES = 8;

const far = (d: Uint8ClampedArray, i: number, c: Color) =>
  Math.abs(d[i]! - c[0]) + Math.abs(d[i + 1]! - c[1]) + Math.abs(d[i + 2]! - c[2]);
/** The color most of a picture has. */
function ground({ data }: Pixels): Color {
  const many = new Map<number, number>();
  let [best, most] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i]! >> 2) << 12) | ((data[i + 1]! >> 2) << 6) | (data[i + 2]! >> 2);
    const n = (many.get(key) ?? 0) + 1;
    many.set(key, n);
    if (n > most) [best, most] = [key, n];
  }
  return [((best >> 12) & 63) * 4 + 2, ((best >> 6) & 63) * 4 + 2, (best & 63) * 4 + 2];
}

/**
 * Reads what was typed from two pictures of the same field, before and after. Null where it
 * doesn't look like typing: a switch, a button, or another page.
 */
export function typedIn(
  before: Pixels,
  after: Pixels,
  rtl = false,
): { color: Color; lines: Line[] } | null {
  const { width: w, height: h, data } = after;
  if (before.width !== w || before.height !== h || w < h * 1.5 || h < 14) return null;
  const color = ground(after);
  const old = ground(before);
  if (Math.abs(color[0] - old[0]) + Math.abs(color[1] - old[1]) + Math.abs(color[2] - old[2]) > 60)
    return null;
  // The border changes too when a field is chosen.
  const edge = Math.max(3, Math.min(14, Math.round(h * 0.09)));
  const ink = (x: number, y: number) => far(data, (y * w + x) * 4, color) > 90;
  const fresh = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const was: Color = [before.data[i]!, before.data[i + 1]!, before.data[i + 2]!];
    return ink(x, y) && far(data, i, was) > 60;
  };
  const bands: [number, number][] = [];
  for (let y = edge; y < h - edge; y++) {
    let some = 0;
    for (let x = edge; x < w - edge && some < 2; x++) if (fresh(x, y)) some++;
    if (some < 2) continue;
    const last = bands.at(-1);
    // The dot of an i, or an accent, belongs to its line.
    if (last && y - last[1] <= 3) last[1] = y;
    else bands.push([y, y]);
  }
  const high = bands.filter(([a, b]) => b - a >= 6);
  if (!high.length || high.length > MOST_LINES) return null;
  const lines: Line[] = [];
  let [filled, room] = [0, 0];
  for (const [top, bottom] of high) {
    const runs: { from: number; to: number; fresh: boolean }[] = [];
    for (let x = edge; x < w - edge; x++) {
      let [some, now] = [0, false];
      for (let y = top; y <= bottom; y++)
        if (ink(x, y)) {
          some++;
          now ||= fresh(x, y);
        }
      filled += some;
      if (!some) continue;
      const last = runs.at(-1);
      if (last && last.to === x - 1) {
        last.to = x;
        last.fresh ||= now;
      } else runs.push({ from: x, to: x, fresh: now });
    }
    // An icon that was there before isn't typed.
    const letters = runs.filter((r) => r.fresh);
    if (!letters.length) continue;
    const [left, right] = [letters[0]!.from, letters.at(-1)!.to + 1];
    room += (right - left) * (bottom - top + 1);
    const air = Math.round((bottom - top) * 0.25) + 1;
    lines.push({
      y: Math.max(0, top - air),
      h: bottom - top + 1 + air * 2,
      start: rtl ? right + 1 : left - 1,
      stops: rtl ? letters.map((r) => r.from - 1).reverse() : letters.map((r) => r.to + 2),
    });
  }
  const first = lines[0];
  if (!first || lines.reduce((n, l) => n + l.stops.length, 0) < 3) return null;
  // Words are thin, begin at the side, and are longer than high.
  if (filled / Math.max(1, room) > 0.6) return null;
  const begins = rtl ? w - first.start : first.start;
  if (begins > w * 0.3 || Math.abs(first.stops.at(-1)! - first.start) < first.h) return null;
  // Lines never cover each other.
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    if (next && l.y + l.h > next.y) {
      const middle = Math.round((l.y + l.h + next.y) / 2);
      next.h -= middle - next.y;
      next.y = middle;
      l.h = middle - l.y;
    }
  });
  return { color, lines };
}

const LIKE = [
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'fontFamily',
  'fontKerning',
  'fontFeatureSettings',
  'letterSpacing',
  'wordSpacing',
  'textTransform',
  'textIndent',
  'lineHeight',
  'direction',
  'textAlign',
  'tabSize',
] as const;

/** Measures the text in a field of a saved page, in the pixels of the page. */
export async function typedOn(
  page: SavedPage,
  file: (id: string) => string,
  k: number,
): Promise<Line[] | null> {
  const { doc, close } = await openPicture(await settledPage(page, file), file);
  try {
    const view = doc.defaultView!;
    const el = doc.querySelector<HTMLElement>(`[data-k="${k}"]`);
    if (!el) return null;
    const outer = el.getBoundingClientRect();
    const style = view.getComputedStyle(el);
    const single = el.localName === 'input';
    let text: Text | null = null;
    let [dx, dy] = [0, 0];
    if (single || el.localName === 'textarea') {
      // Nobody can look into a field: a copy of it is measured.
      const value = single ? el.getAttribute('value') : el.textContent;
      if (!value) return null;
      const copy = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
      for (const name of LIKE) copy.style[name] = style[name];
      const px = (v: string) => Number.parseFloat(v) || 0;
      const left = px(style.borderLeftWidth) + px(style.paddingLeft);
      const top = px(style.borderTopWidth) + px(style.paddingTop);
      const wide = outer.width - left - px(style.borderRightWidth) - px(style.paddingRight);
      const high = outer.height - top - px(style.borderBottomWidth) - px(style.paddingBottom);
      copy.style.cssText += `;position:absolute;left:0;top:0;margin:0;padding:0;border:0;width:${wide}px;white-space:${single ? 'pre' : 'pre-wrap'};overflow-wrap:break-word`;
      text = doc.createTextNode(value);
      copy.append(text);
      el.parentElement!.append(copy);
      const at = copy.getBoundingClientRect();
      dx = outer.left + left - at.left;
      dy = outer.top + top - at.top + (single ? (high - at.height) / 2 : 0);
    } else {
      const walker = doc.createTreeWalker(el, 4);
      while (!text?.data.trim() && walker.nextNode()) text = walker.currentNode as Text;
      if (!text?.data.trim()) return null;
    }
    const rtl = style.direction === 'rtl';
    const lines: Line[] = [];
    const range = doc.createRange();
    for (let i = 0; i < text.data.length; i++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const [x1, x2, y] = [r.left + dx, r.right + dx, r.top + dy];
      // What doesn't fit can't be seen.
      if (y + r.height > outer.bottom + 2 || x2 > outer.right || x1 < outer.left) break;
      const last = lines.at(-1);
      if (last && Math.abs(last.y - y) < r.height / 2) last.stops.push(rtl ? x1 : x2);
      else lines.push({ y, h: r.height, start: rtl ? x2 : x1, stops: [rtl ? x1 : x2] });
    }
    return lines.length ? lines : null;
  } finally {
    close();
  }
}

/** When each letter is there, from 0 to 1: people are a little uneven, and wait after a word. */
export function rhythm(count: number): number[] {
  let seed = 11;
  let sum = 0;
  const at = Array.from({ length: count }, (_, i) => {
    seed = (seed * 16807) % 2147483647;
    sum += 0.65 + ((seed % 1000) / 1000) * 0.7 + (i % 6 === 5 ? 0.5 : 0);
    return sum;
  });
  return at.map((x) => (x - at[0]!) / Math.max(1e-6, sum - at[0]!));
}

/** The pieces of the text that can be seen after `count` letters, and where the next one comes. */
export function written(lines: Line[], count: number): { shown: Box[]; caret: Box } {
  const shown: Box[] = [];
  const first = lines[0]!;
  let caret = { x: first.start, y: first.y + first.h / 2, w: 0, h: first.h };
  let left = count;
  for (const l of lines) {
    const end = l.stops[Math.min(left, l.stops.length) - 1];
    if (end === undefined) break;
    const w = Math.abs(end - l.start);
    shown.push({ x: (l.start + end) / 2, y: l.y + l.h / 2, w, h: l.h });
    caret = { x: end, y: l.y + l.h / 2, w: 0, h: l.h };
    left -= l.stops.length;
    if (left <= 0) break;
  }
  return { shown, caret };
}
