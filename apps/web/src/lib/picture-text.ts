/**
 * Finding and covering text in a picture. Works on plain pixels (four numbers each), so it
 * runs in the browser and in tests. Reading and drawing letters is up to the browser.
 */
export type Raster = { data: Uint8ClampedArray; width: number; height: number };
/** In pixels of the picture. */
export type PixelBox = { x: number; y: number; w: number; h: number };
export type Rgb = [number, number, number];
export type FoundText = { text: string; box: PixelBox };

const apart = (a: Rgb, b: Rgb) =>
  Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

export function clip(box: PixelBox, to: { width: number; height: number }, pad = 0): PixelBox {
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  return {
    x,
    y,
    w: Math.max(1, Math.min(to.width, Math.ceil(box.x + box.w + pad)) - x),
    h: Math.max(1, Math.min(to.height, Math.ceil(box.y + box.h + pad)) - y),
  };
}

const at = (r: Raster, x: number, y: number): Rgb => {
  const i = (y * r.width + x) * 4;
  return [r.data[i]!, r.data[i + 1]!, r.data[i + 2]!];
};

/** The colour most of these pixels have, near enough. */
function common(pixels: Rgb[]): { colour: Rgb; share: number } {
  const bins = new Map<number, { n: number; sum: Rgb; exact: Map<number, number> }>();
  for (const p of pixels) {
    const key = ((p[0] >> 3) << 10) | ((p[1] >> 3) << 5) | (p[2] >> 3);
    const bin = bins.get(key) ?? { n: 0, sum: [0, 0, 0] as Rgb, exact: new Map() };
    const whole = (p[0] << 16) | (p[1] << 8) | p[2];
    bin.exact.set(whole, (bin.exact.get(whole) ?? 0) + 1);
    bin.n++;
    for (const c of [0, 1, 2] as const) bin.sum[c] += p[c];
    bins.set(key, bin);
  }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0]!;
  // A drawn picture has one exact colour; in a photo they are all a little different.
  const [exact, times] = [...top.exact].sort((a, b) => b[1] - a[1])[0]!;
  const colour: Rgb =
    times > top.n * 0.3
      ? [exact >> 16, (exact >> 8) & 255, exact & 255]
      : (top.sum.map((v) => Math.round(v / top.n)) as Rgb);
  return { colour, share: pixels.filter((p) => apart(p, colour) < 30).length / pixels.length };
}

export type TextLook = {
  background: Rgb;
  colour: Rgb;
  /** Where the letters themselves are. */
  ink: PixelBox;
  /** How much of that is letters, from 0 to 1. Bold text covers more. */
  density: number;
};

/** How a text in the picture looks. null if there is nothing but background. */
export function lookAt(raster: Raster, around: PixelBox): TextLook | null {
  const box = clip(around, raster);
  const pixels: Rgb[] = [];
  for (let y = box.y; y < box.y + box.h; y++)
    for (let x = box.x; x < box.x + box.w; x++) pixels.push(at(raster, x, y));
  const background = common(pixels).colour;
  const far = pixels.map((p) => apart(p, background));
  const most = far.reduce((a, b) => Math.max(a, b), 0);
  if (most < 40) return null;

  // Edges of letters are a mix of both colours; their middle is the real one.
  const middle = pixels.filter((_, i) => far[i]! > most * 0.8);
  const colour = common(middle).colour;
  const inked = far.map((d) => d > most * 0.3);
  let [left, top, right, bottom] = [box.w, box.h, -1, -1];
  let covered = 0;
  for (let i = 0; i < inked.length; i++) {
    if (!inked[i]) continue;
    const x = i % box.w;
    const y = Math.floor(i / box.w);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const full = Math.max(1, apart(colour, background));
  for (const d of far) covered += Math.min(1, d / full);
  const ink = { x: box.x + left, y: box.y + top, w: right - left + 1, h: bottom - top + 1 };
  return { background, colour, ink, density: covered / (ink.w * ink.h) };
}

/**
 * Pixels that cover a box with what is around it: one colour, or, over a gradient or a
 * photo, each row blended from its left end to its right end.
 */
export function cover(raster: Raster, box: PixelBox, background: Rgb): Raster {
  const { x, y, w, h } = clip(box, raster);
  const data = new Uint8ClampedArray(w * h * 4);
  const edge: Rgb[] = [];
  const left = Math.max(0, x - 1);
  const right = Math.min(raster.width - 1, x + w);
  for (let row = y; row < y + h; row++) edge.push(at(raster, left, row), at(raster, right, row));
  const plain = edge.filter((p) => apart(p, background) < 12).length > edge.length * 0.5;
  for (let row = 0; row < h; row++) {
    const a = plain ? background : at(raster, left, y + row);
    const b = plain ? background : at(raster, right, y + row);
    for (let col = 0; col < w; col++) {
      const part = (col + 1) / (w + 1);
      const i = (row * w + col) * 4;
      for (const c of [0, 1, 2] as const) data[i + c] = a[c] + (b[c] - a[c]) * part;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

/**
 * The same picture as dark letters on white, whatever colours it has: how far each pixel is
 * from what is around it. Finds white text on buttons, which reading the picture itself misses.
 */
export function contrast(raster: Raster): Raster {
  const { width, height, data } = raster;
  const STEP = 4;
  const REACH = 5;
  const w = Math.ceil(width / STEP);
  const h = Math.ceil(height / STEP);
  const grey = (i: number) => (data[i]! * 77 + data[i + 1]! * 150 + data[i + 2]! * 29) >> 8;
  const small = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) small[y * w + x] = grey((y * STEP * width + x * STEP) * 4);

  // The middle value of the surroundings, kept up to date from one pixel to the next.
  const around = new Uint8Array(w * h);
  const counts = new Uint16Array(256);
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - REACH);
    const bottom = Math.min(h - 1, y + REACH);
    counts.fill(0);
    let total = 0;
    const column = (x: number, by: 1 | -1) => {
      if (x < 0 || x >= w) return;
      for (let row = top; row <= bottom; row++) counts[small[row * w + x]!]! += by;
      total += by * (bottom - top + 1);
    };
    for (let x = 0; x < REACH; x++) column(x, 1);
    for (let x = 0; x < w; x++) {
      column(x + REACH, 1);
      column(x - REACH - 1, -1);
      let seen = 0;
      let value = 0;
      while ((seen += counts[value]!) * 2 < total) value++;
      around[y * w + x] = value;
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const base = around[Math.floor(y / STEP) * w + Math.floor(x / STEP)]!;
      const v = 255 - Math.min(255, Math.abs(grey(i) - base) * 1.6);
      out[i] = out[i + 1] = out[i + 2] = v;
      out[i + 3] = 255;
    }
  return { data: out, width, height };
}

export type Word = { text: string; confidence: number; box: PixelBox };

/** A line without the bits at its ends that were icons. null if no text is left. */
export function tidyLine(words: Word[]): (FoundText & { score: number }) | null {
  const real = (w: Word) => w.confidence >= 60 && /[\p{L}\p{N}]/u.test(w.text);
  const first = words.findIndex(real);
  if (first < 0) return null;
  const kept = words.slice(first, words.findLastIndex(real) + 1);
  // The edge of a button or an icon can look like a letter: larger than the words, or far off.
  const stray = (w: Word, next: Word | undefined) => {
    if (!next || w.text.length > 2) return false;
    const gap = Math.max(next.box.x - w.box.x - w.box.w, w.box.x - next.box.x - next.box.w);
    return w.box.h > next.box.h * 1.4 || gap > next.box.h * 1.5;
  };
  while (stray(kept[0]!, kept[1])) kept.shift();
  while (stray(kept.at(-1)!, kept.at(-2))) kept.pop();
  const text = kept.map((w) => w.text).join(' ');
  const sure = kept.reduce((sum, w) => sum + w.confidence, 0) / kept.length;
  const letters = text.match(/[\p{L}\p{N}]/gu)!.length;
  // One or two letters on their own are mostly parts of drawings.
  if (sure < 65 || (letters < 3 && sure < 90)) return null;
  const x = Math.min(...kept.map((w) => w.box.x));
  const y = Math.min(...kept.map((w) => w.box.y));
  return {
    text,
    box: {
      x,
      y,
      w: Math.max(...kept.map((w) => w.box.x + w.box.w)) - x,
      h: Math.max(...kept.map((w) => w.box.y + w.box.h)) - y,
    },
    score: letters * sure,
  };
}

const shared = (a: PixelBox, b: PixelBox) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

/** Of texts found twice, the better one. From top to bottom. */
export function merge(found: (FoundText & { score: number })[]): FoundText[] {
  const kept: FoundText[] = [];
  for (const f of [...found].sort((a, b) => b.score - a.score))
    if (!kept.some((k) => shared(k.box, f.box) > 0.3)) kept.push({ text: f.text, box: f.box });
  return kept.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}

const plainText = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whether two readings are of the same text: about one letter in twelve may be read wrongly. */
export function sameText(a: string, b: string): boolean {
  const [x, y] = [plainText(a), plainText(b)];
  if (!x || !y) return a.trim() === b.trim();
  if (x === y) return true;
  // Another number is another text, however alike the rest is.
  if (x.replace(/\D+/g, ' ').trim() !== y.replace(/\D+/g, ' ').trim()) return false;
  const allowed = Math.floor(Math.max(x.length, y.length) / 12);
  if (!allowed || Math.abs(x.length - y.length) > allowed) return false;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++)
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[y.length]! <= allowed;
}

export const toHex = (c: Rgb) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
