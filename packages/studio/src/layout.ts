/** Finds out where things are on a saved page, so it can be taken apart. */
import { changed, openPicture, pageSvg, settledPage } from '@kliki/page/picture';
import type { PageElement, SavedPage } from '@kliki/page';
import type { Box } from './timing';

type File = (id: string) => string;

const address = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The page as a picture, without some of its elements. */
export async function pageWithout(page: SavedPage, file: File, hidden: Set<number>) {
  const image = new Image();
  const cut = changed(await settledPage(page, file), (n) =>
    hidden.has(n.k) ? ({ 'data-cut': '' } as Record<string, string>) : {},
  );
  const style: PageElement = {
    k: -1,
    tag: 'style',
    children: ['[data-cut],[data-cut] *{visibility:hidden!important}'],
  };
  const root = { ...cut.root, children: [...(cut.root.children ?? []), style] };
  image.src = address(pageSvg({ ...cut, root }, file));
  await image.decode();
  return image;
}

export type NumberOnPage = {
  k: number;
  box: Box;
  text: string;
  font: string;
  color: string;
  spacing: string;
};
export type Parts = {
  blocks: { k: number; box: Box }[];
  numbers: NumberOnPage[];
  /** Charts and bars, which grow from their start. */
  charts: { k: number; box: Box }[];
  /** A canvas that knows the fonts of the page. */
  canvas: () => HTMLCanvasElement;
  close: () => void;
};

const MOST_BLOCKS = 16;
const NUMBER = /^[^\d\n]{0,4}\d[\d.,\u00a0\u202f ]*[^\d\n]{0,4}$/;

/** Must be closed again. */
export async function partsOf(page: SavedPage, file: File): Promise<Parts> {
  const [W, H] = [page.width, page.height];
  const { doc, close } = await openPicture(await settledPage(page, file), file);
  const view = doc.defaultView!;
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    const [x, y] = [Math.max(0, r.left), Math.max(0, r.top)];
    return { x, y, w: Math.min(W, r.right) - x, h: Math.min(H, r.bottom) - y };
  };
  const seen = (el: Element, box: Box) => {
    if (box.w < 12 || box.h < 8) return false;
    const style = view.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.opacity !== '0';
  };
  const kOf = (el: Element) => Number(el.getAttribute('data-k'));

  const blocks: Parts['blocks'] = [];
  const split = (el: Element, depth: number) => {
    const box = boxOf(el);
    if (!seen(el, box)) {
      // Something without a size of its own can hold things that have one.
      if (depth < 14) for (const c of el.children) split(c, depth + 1);
      return;
    }
    const inside = [...el.children].filter((c) => c.hasAttribute('data-k') && seen(c, boxOf(c)));
    const share = (box.w * box.h) / (W * H);
    const rows = inside.length >= 3 && box.h > H * 0.22;
    const large = share > 0.3 || box.h > H * 0.6;
    if (depth < 14 && inside.length && (large || rows)) for (const c of inside) split(c, depth + 1);
    else if (share > 0.0012 && el.hasAttribute('data-k')) blocks.push({ k: kOf(el), box });
  };
  const body = doc.querySelector('body');
  if (body) split(body, 0);
  blocks.sort((a, b) => Math.round(a.box.y / 60) - Math.round(b.box.y / 60) || a.box.x - b.box.x);

  const numbers: NumberOnPage[] = [];
  for (const el of doc.querySelectorAll('body [data-k]')) {
    if (numbers.length >= 8) break;
    const text =
      el.childNodes.length === 1 && el.firstChild!.nodeType === 3 ? el.textContent!.trim() : '';
    if (!NUMBER.test(text)) continue;
    const style = view.getComputedStyle(el);
    const size = Number.parseFloat(style.fontSize);
    if (size < 20 || !seen(el, boxOf(el))) continue;
    const range = doc.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    if (r.width < 8 || r.right > W || r.bottom > H || r.left < 0 || r.top < 0) continue;
    numbers.push({
      k: kOf(el),
      box: { x: r.left, y: r.top, w: r.width, h: r.height },
      text,
      font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      color: style.color,
      spacing: style.letterSpacing === 'normal' ? '0px' : style.letterSpacing,
    });
  }
  const charts: Parts['charts'] = [];
  for (const el of doc.querySelectorAll('body svg, body canvas, body div, body span')) {
    if (charts.length >= 14) break;
    const own = el.closest('[data-k]');
    const box = own === el ? boxOf(el) : null;
    if (!box || !seen(el, box)) continue;
    const drawn = /^(svg|canvas)$/i.test(el.tagName);
    // An icon is small and square; a chart has many parts.
    if (drawn && box.w > 130 && box.h > 50 && box.w * box.h < W * H * 0.5) {
      if (el.tagName !== 'canvas' && el.querySelectorAll('path,rect,line,circle').length < 2)
        continue;
      charts.push({ k: kOf(el), box });
      continue;
    }
    // A bar: colored, without words, in a place that is longer than it.
    if (drawn || el.children.length || el.textContent || box.h < 4 || box.h > 40 || box.w < 24)
      continue;
    const place = el.parentElement!.getBoundingClientRect();
    const bar = Math.abs(place.height - box.h) < 5 && place.width > box.w + 4;
    if (bar && view.getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)')
      charts.push({ k: kOf(el), box });
  }
  const canvas = () =>
    doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas') as HTMLCanvasElement;
  return { blocks: blocks.slice(0, MOST_BLOCKS), numbers, charts, canvas, close };
}

export type Counted = {
  before: string;
  value: number;
  after: string;
  decimals: number;
  group: string;
  point: string;
};
/** Reads a number the way it is written, so it can count up to exactly that. */
export function countOf(text: string): Counted | null {
  const found = /\d[\d.,\u00a0\u202f' ]*/.exec(text);
  if (!found) return null;
  const digits = found[0].replace(/[^\d]+$/, '');
  const before = text.slice(0, found.index);
  const after = text.slice(found.index + digits.length);
  const last = /([.,])(\d+)$/.exec(digits);
  const marks = digits.replace(/\d/g, '');
  // "1,200" is grouped; "4.8" and "1.234,50" have decimals.
  const decimal =
    !!last && !(last[2]!.length === 3 && new Set(marks).size === 1 && digits !== `0${last[0]}`);
  const point = decimal ? last[1]! : '';
  const whole = decimal ? digits.slice(0, -last[0].length) : digits;
  const group = /[^\d]/.exec(whole)?.[0] ?? '';
  const value = Number(whole.replace(/[^\d]/g, '') + (decimal ? `.${last[2]}` : ''));
  // Not a quantity: a phone number or an order number.
  if (!Number.isFinite(value) || value > 1e12 || /^0\d/.test(whole)) return null;
  return { before, value, after, decimals: decimal ? last[2]!.length : 0, group, point };
}
export function countAt(c: Counted, k: number): string {
  const [whole, part] = (c.value * Math.min(1, Math.max(0, k))).toFixed(c.decimals).split('.');
  const grouped = c.group ? whole!.replace(/\B(?=(\d{3})+(?!\d))/g, c.group) : whole!;
  return `${c.before}${grouped}${part ? c.point + part : ''}${c.after}`;
}
