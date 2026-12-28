/** Finds what a video can point at on a saved page: cards, lists and single parts. */
import { openPicture, settledPage } from '@kliki/page/picture';
import type { SavedPage } from '@kliki/page';
import { BOARD_LIMITS, type Board, type Card, type Place } from './board';
import type { Box } from './timing';

export type Row = { k: number; key: string; box: Box };
export type Found = {
  /** Everything worth a close-up, large things first. */
  places: Card[];
  /** Parts that belong together, the best first. */
  groups: Card[][];
};

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
const short = (text: string) =>
  text.length <= BOARD_LIMITS.name ? text : `${text.slice(0, BOARD_LIMITS.name - 1).trimEnd()}…`;
const ONLY_NUMBER = /^[\p{Sc}\s+-]{0,4}\d[\d.,\s]*\s*[\p{Sc}%\w]{0,4}$/u;
const EMPTY =
  /\b(no (data|results?|items?|records?|entries|\w+ (yet|found))|nothing (here|to show|yet))\b/i;
/** Parts that every page of a product has. */
const FRAME =
  'nav,header,footer,aside,[role=navigation],[role=menubar],[role=menu],[role=tablist],[role=banner],[role=contentinfo],table,select';
const SAID =
  'h1,h2,h3,h4,h5,h6,button,a,img,svg,input,textarea,table,form,section,article,canvas,label,[role=button],[role=img],[role=tab]';

/** Runs `look` on the opened page. */
async function opened<T>(
  page: SavedPage,
  file: (id: string) => string,
  look: (tools: Tools) => T,
): Promise<T> {
  const { doc, close } = await openPicture(await settledPage(page, file), file);
  try {
    return look(new Tools(doc, page.width, page.height));
  } finally {
    close();
  }
}

class Tools {
  private readonly view: Window & typeof globalThis;
  constructor(
    readonly doc: Document,
    readonly W: number,
    readonly H: number,
  ) {
    this.view = doc.defaultView!;
  }
  style = (el: Element) => this.view.getComputedStyle(el);
  /** What can be seen of it, or null. */
  box(el: Element): Box | null {
    const r = el.getBoundingClientRect();
    const [x, y] = [Math.max(0, r.left), Math.max(0, r.top)];
    const box = { x, y, w: Math.min(this.W, r.right) - x, h: Math.min(this.H, r.bottom) - y };
    if (box.w < 12 || box.h < 8) return null;
    const style = this.style(el);
    return style.visibility === 'hidden' || style.opacity === '0' ? null : box;
  }
  whole(el: Element, box: Box) {
    const r = el.getBoundingClientRect();
    return r.width * r.height * 0.97 <= box.w * box.h;
  }
  k = (el: Element) => Number(el.getAttribute('data-k'));
  place = (el: Element, b: Box): Place => ({
    k: this.k(el),
    x: b.x / this.W,
    y: b.y / this.H,
    w: Math.min(1 - b.x / this.W, b.w / this.W),
    h: Math.min(1 - b.y / this.H, b.h / this.H),
  });
  /** Its title: what is written largest or boldest, but not a number. */
  name(el: Element): string {
    const said = el.getAttribute('aria-label') ?? el.getAttribute('alt') ?? '';
    let best = { points: -1, text: '' };
    const walker = this.doc.createTreeWalker(el, 4);
    for (let n = 0; n < 60; n++) {
      const node = walker.nextNode();
      if (!node) break;
      const text = tidy(node.textContent ?? '');
      const parent = node.parentElement;
      if (!text || !parent || text.length > 70 || !/[\p{L}\d]/u.test(text)) continue;
      const style = this.style(parent);
      if (style.visibility === 'hidden') continue;
      const points =
        Number.parseFloat(style.fontSize) +
        Number(style.fontWeight) / 90 +
        (/^H\d$/.test(parent.tagName) ? 14 : 0) -
        (ONLY_NUMBER.test(text) ? 60 : 0) -
        (text.length > 32 ? 6 : 0) -
        n * 0.6;
      if (points > best.points || !best.text) best = { points, text };
    }
    return short(best.text || tidy(said));
  }
}

/** Belongs in one row: about as wide and as high. */
const alike = (a: Box, b: Box) =>
  Math.abs(a.w - b.w) < Math.max(a.w, b.w) * 0.12 && Math.abs(a.h - b.h) < Math.max(a.h, b.h) * 0.3;

export const wordsIn = (text: string) =>
  new Set(tidy(text.toLowerCase()).match(/[\p{L}\p{N}]{3,}/gu) ?? []);

function groupsIn(tools: Tools, about: { spot: Box | null; words: string }): Card[][] {
  const { doc, W, H } = tools;
  const said = wordsIn(about.words);
  const found: { cards: Card[]; score: number }[] = [];
  for (const el of doc.querySelectorAll('body, body *')) {
    if (el.children.length < 2 || el.closest(FRAME)) continue;
    const seen = [...el.children].flatMap((c) => {
      const box = c.hasAttribute('data-k') && !c.matches(FRAME) ? tools.box(c) : null;
      return box && tools.whole(c, box) ? [{ el: c, box }] : [];
    });
    if (seen.length < 2) continue;
    // The largest set of its children that look the same.
    let set = seen;
    if (!seen.every((s) => alike(s.box, seen[0]!.box) && s.el.tagName === seen[0]!.el.tagName)) {
      const sets = seen.map((a) =>
        seen.filter((b) => a.el.tagName === b.el.tagName && alike(a.box, b.box)),
      );
      set = sets.reduce((a, b) => (b.length > a.length ? b : a));
    }
    const { w, h } = set[0]!.box;
    const share = (w * h) / (W * H);
    if (set.length < 2 || w < 90 || h < 44 || w / h > 6 || h / w > 4) continue;
    if (share < 0.006 || share > 0.32) continue;
    // Next to each other, not only below each other: that is a list.
    if (!set.some((a) => set.some((b) => Math.abs(a.box.y - b.box.y) < h / 2 && a !== b))) continue;
    const cards = set
      .slice(0, BOARD_LIMITS.cards)
      .map(({ el, box }) => ({ ...tools.place(el, box), name: tools.name(el), el }));
    const names = new Set(cards.map((c) => c.name));
    if (names.has('') || names.size < cards.length) continue;
    const middle = {
      x: cards.reduce((n, c) => n + c.x + c.w / 2, 0) / cards.length,
      y: cards.reduce((n, c) => n + c.y + c.h / 2, 0) / cards.length,
    };
    const { spot } = about;
    const inside = (x: number, y: number) =>
      cards.some((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
    const texts = cards.map((c) => tidy(c.el.textContent ?? ''));
    const told = cards.filter((c) => [...wordsIn(c.name)].some((n) => said.has(n))).length;
    const rich = cards.filter(
      (c) => c.el.querySelector('svg,img,canvas') || /\d/.test(c.el.textContent ?? ''),
    );
    const empty = texts.filter(
      (t) => EMPTY.test(t) || /(^|[^\d.,])0(?![\d.,]*[1-9])([^\d]|$)/.test(t),
    ).length;
    const score =
      (spot && spot.w * spot.h < 0.5 && inside(spot.x + spot.w / 2, spot.y + spot.h / 2) ? 4 : 0) +
      (3 * told) / cards.length +
      2 * Math.min(1, (share * cards.length) / 0.2) +
      1 -
      Math.hypot(middle.x - 0.5, middle.y - 0.5) * 1.6 +
      rich.length / cards.length +
      (cards.length >= 3 && set.length <= BOARD_LIMITS.cards ? 0.6 : 0) -
      (3 * empty) / cards.length;
    found.push({ cards: cards.map(({ el: _, ...c }) => c), score });
  }
  return found
    .filter((g) => g.score >= 1.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((g) => g.cards);
}

function placesIn(tools: Tools): Card[] {
  const { doc, W, H } = tools;
  const out: Card[] = [];
  const kept: Box[] = [];
  for (const el of doc.querySelectorAll('body [data-k]')) {
    if (out.length >= 150) break;
    const style = tools.style(el);
    const framed =
      style.borderTopWidth !== '0px' || style.boxShadow !== 'none' || style.borderRadius !== '0px';
    if (!framed && !el.matches(SAID)) continue;
    const box = tools.box(el);
    if (!box || box.w < 20 || box.h < 14 || box.w * box.h > W * H * 0.85) continue;
    // A box in a box of the same size is the same thing to people.
    if (
      kept.some(
        (b) =>
          Math.abs(b.x - box.x) +
            Math.abs(b.y - box.y) +
            Math.abs(b.w - box.w) +
            Math.abs(b.h - box.h) <
          10,
      )
    )
      continue;
    kept.push(box);
    out.push({ ...tools.place(el, box), name: tools.name(el) });
  }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

export function lookAt(
  page: SavedPage,
  file: (id: string) => string,
  about: { spot: Box | null; words: string },
): Promise<Found> {
  return opened(page, file, (tools) => ({
    places: placesIn(tools),
    groups: groupsIn(tools, about),
  }));
}

/** Lists of things below each other, each with what tells its rows apart. */
export function rowsOf(page: SavedPage, file: (id: string) => string): Promise<Row[][]> {
  return opened(page, file, (tools) => {
    const lists: Row[][] = [];
    for (const el of tools.doc.querySelectorAll('body *')) {
      if (el.children.length < 1 || el.closest('nav,select')) continue;
      const rows = [...el.children].flatMap((c) => {
        const box = c.hasAttribute('data-k') ? tools.box(c) : null;
        const key = tidy(c.textContent ?? '').slice(0, 200);
        return box && key ? [{ k: tools.k(c), key, box, tag: c.tagName }] : [];
      });
      // Between them can be a heading or an open menu.
      const sets = rows.map((a) =>
        rows.filter(
          (b) =>
            a.tag === b.tag && Math.abs(a.box.w - b.box.w) < 6 && Math.abs(a.box.h - b.box.h) < 6,
        ),
      );
      const same = sets.reduce((a, b) => (b.length > a.length ? b : a), []);
      if (!same.length || same[0]!.box.w < tools.W * 0.25 || same[0]!.box.h > tools.H * 0.3)
        continue;
      if (new Set(same.map((r) => r.key)).size < same.length) continue;
      lists.push(same.map(({ k, key, box }) => ({ k, key, box })));
    }
    return lists;
  });
}

export type Change = {
  /** Of the page before. */
  going: Box[];
  staying: { from: Box; to: Box }[];
  /** Of the page after. */
  coming: Box[];
  /** The rows of the page after, to take them out of it. */
  rows: number[];
};
/** What happens to a list between two pages, or null where nothing was filtered, sorted or added. */
export function changeOf(before: Row[][], after: Row[][]): Change | null {
  let best: { a: Row[]; b: Row[]; shared: number } | null = null;
  for (const a of before)
    for (const b of after) {
      const keys = new Set(a.map((r) => r.key));
      const shared = b.filter((r) => keys.has(r.key)).length;
      const differ = shared < a.length || shared < b.length;
      // Three rows at least in one of them, or it is not a list.
      if (!shared || !differ || Math.max(a.length, b.length) < 3) continue;
      if (Math.abs(a[0]!.box.w - b[0]!.box.w) > 40) continue;
      if (!best || shared > best.shared) best = { a, b, shared };
    }
  if (!best) return null;
  const { a, b } = best;
  const now = new Map(b.map((r) => [r.key, r]));
  const had = new Set(a.map((r) => r.key));
  return {
    going: a.filter((r) => !now.has(r.key)).map((r) => r.box),
    staying: a.flatMap((r) => (now.has(r.key) ? [{ from: r.box, to: now.get(r.key)!.box }] : [])),
    coming: b.filter((r) => !had.has(r.key)).map((r) => r.box),
    rows: b.map((r) => r.k),
  };
}

/**
 * Finds chosen cards again after a screen was recorded anew: elements have other numbers then,
 * and may stand elsewhere. The same storyboard comes back if nothing has to change.
 */
export function settle(board: Board, found: (step: string) => Found | undefined): Board {
  let changed = false;
  const scenes = board.scenes.map((s) => {
    const on = s.step && (s.cards.length || s.focus) ? found(s.step) : undefined;
    if (!on) return s;
    const all = [...on.groups.flat(), ...on.places];
    const near = (a: Place, b: Place) =>
      Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 0.03;
    const cards = s.cards.map((c) => {
      if (c.k === null || all.some((p) => p.k === c.k && near(p, c))) return c;
      const same = c.name ? all.find((p) => p.name === c.name) : undefined;
      changed = true;
      // Not there any more: what stands in its place is shown.
      return same ?? { ...c, k: null };
    });
    const { focus } = s;
    if (!focus || focus.k === null || all.some((p) => p.k === focus.k && near(p, focus)))
      return { ...s, cards };
    changed = true;
    return { ...s, cards, focus: { ...focus, k: null } };
  });
  return changed ? { ...board, scenes } : board;
}
