/** Finds out where things are on a saved page, so it can be taken apart. */
import { pageSvg } from '@kliki/page/picture';
import type { PageElement, PageNode, SavedPage } from '@kliki/page';
import type { Box } from './timing';

type File = (id: string) => string;

/** Copies a page, changing the attributes of its elements. */
function marked(page: SavedPage, attrs: (node: PageElement) => Record<string, string>): SavedPage {
  const change = (node: PageNode): PageNode =>
    typeof node === 'string'
      ? node
      : {
          ...node,
          attrs: { ...node.attrs, ...attrs(node) },
          ...(node.children ? { children: node.children.map(change) } : {}),
        };
  return { ...page, root: change(page.root) as PageElement };
}

const address = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The page as a picture, without some of its elements. */
export async function pageWithout(page: SavedPage, file: File, hidden: Set<number>) {
  const image = new Image();
  const cut = marked(page, (n) =>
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
  /** A canvas that knows the fonts of the page. */
  canvas: () => HTMLCanvasElement;
  close: () => void;
};

const MOST_BLOCKS = 16;
const NUMBER = /^[^\d\n]{0,4}\d[\d.,\u00a0\u202f ]*[^\d\n]{0,4}$/;

/** Opens the page unseen and lets nothing in it run. */
async function open(page: SavedPage, file: File) {
  const frame = document.createElement('iframe');
  frame.sandbox.add('allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-99999px;top:0;width:${page.width}px;height:${page.height}px;border:0;visibility:hidden`;
  const svg = pageSvg(
    marked(page, (n) => ({ 'data-k': String(n.k) })),
    file,
  );
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const close = () => {
    frame.remove();
    URL.revokeObjectURL(url);
  };
  try {
    await new Promise<void>((resolve, reject) => {
      frame.onload = () => resolve();
      frame.onerror = () => reject(new Error('page'));
      frame.src = url;
      document.body.append(frame);
    });
    const doc = frame.contentDocument;
    if (!doc) throw new Error('page');
    await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    return { doc, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Must be closed again. */
export async function partsOf(page: SavedPage, file: File): Promise<Parts> {
  const [W, H] = [page.width, page.height];
  const { doc, close } = await open(page, file);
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
  const canvas = () =>
    doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas') as HTMLCanvasElement;
  return { blocks: blocks.slice(0, MOST_BLOCKS), numbers, canvas, close };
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
