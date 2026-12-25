import { findPrivate } from '@kliki/capture';
import type { Box, HiddenPart, Options } from './types';

/**
 * Hides private details in the page itself, so they are never in a picture:
 * - text fields always show dots instead of what's typed;
 * - emails, phone numbers and repeated typed text are covered with a grey bar
 *   (the CSS Highlight API paints them without changing the page);
 * - parts the person picked are made invisible. Not blurred: blurred text can
 *   sometimes be worked out again;
 * - embedded pages we can't see into are painted over in the picture, so they stay
 *   as they are on the screen. Ones with something in front are left out of the page
 *   for that moment.
 */

const HIGHLIGHT = 'demo-recorder-private';
const HIDE = 'data-demo-recorder-hide';
const FRAME_OK = 'data-demo-recorder-ok';
const FRAME_PAINTED = 'data-demo-recorder-paint';

const DOTTED = [
  'input:not([type="button"],[type="submit"],[type="reset"],[type="checkbox"],[type="radio"],[type="range"],[type="color"],[type="file"],[type="image"]):not(:placeholder-shown)',
  'textarea:not(:placeholder-shown)',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
].join(',');

const CSS_TEXT = `
:is(${DOTTED}) { -webkit-text-security: disc !important; }
input::-webkit-datetime-edit { color: transparent !important; -webkit-text-fill-color: transparent !important; background: #c9c9d2 !important; }
[${HIDE}] { opacity: 0 !important; transition: none !important; animation: none !important; }
::highlight(${HIGHLIGHT}) { color: transparent; -webkit-text-fill-color: transparent; text-shadow: none; background-color: #c9c9d2; }
`;

const FRAME_CSS = `
:is(iframe, frame):not([${FRAME_OK}], [${FRAME_PAINTED}]) { opacity: 0 !important; transition: none !important; animation: none !important; }
`;

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA']);

export class Masks {
  private readonly sheet = new CSSStyleSheet();
  /** Only on during pictures, so people can still use a card form while recording. */
  private readonly frameSheet = new CSSStyleSheet();
  private readonly roots = new Set<Document | ShadowRoot>();
  private readonly highlight = new Highlight();
  private readonly ranges = new Map<Text, Range[]>();
  private options: Options;
  private typed: string[] = [];
  /** Parts to leave out on this site, and what each one turned out to be on this page. */
  private hidden: HiddenPart[] = [];
  private readonly picked: HiddenPart[] = [];
  private readonly found = new Map<string, Element[]>();
  /** Texts in drawings that are hidden as a whole. */
  private readonly drawn = new Map<Text, Element>();
  private painted = new Map<Element, Box>();

  constructor(
    options: Options,
    /** Called for the document and each shadow root, now and later. */
    private readonly onRoot: (root: Document | ShadowRoot) => void,
  ) {
    this.options = options;
    this.sheet.replaceSync(CSS_TEXT);
    this.frameSheet.replaceSync(FRAME_CSS);
    // An embedded page isn't told about pictures, so there it stays on.
    this.frameSheet.disabled = window.top === window;
    CSS.highlights.set(HIGHLIGHT, this.highlight);
    this.addRoot(document);
  }

  update(options: Options, typed: string[], hidden: HiddenPart[]) {
    const next = options.typed ? typed : [];
    const textChanged =
      options.contacts !== this.options.contacts ||
      next.length !== this.typed.length ||
      next.at(-1) !== this.typed.at(-1);
    this.options = options;
    this.typed = next;
    this.hidden = hidden.filter((h) => h.origin === location.origin);
    if (textChanged) for (const root of this.roots) this.scan(root);
    this.hideParts();
  }

  /** Before a picture: finds the embedded pages to paint over, and leaves out the rest. */
  coverFrames() {
    this.painted.clear();
    // Zoomed in, places on the page and in the picture differ.
    if ((window.visualViewport?.scale ?? 1) === 1)
      for (const root of this.roots)
        for (const frame of root.querySelectorAll(`:is(iframe, frame):not([${FRAME_OK}])`)) {
          const box = boxOf(frame);
          if (!box || !inFront(root, frame, box)) continue;
          frame.setAttribute(FRAME_PAINTED, '');
          this.painted.set(frame, box);
        }
    this.frameSheet.disabled = false;
  }

  /** After a picture: where to paint. Covers the way from the old place to the new one. */
  uncoverFrames(): Box[] {
    this.frameSheet.disabled = window.top === window;
    const boxes = [...this.painted].map(([frame, before]) => {
      frame.removeAttribute(FRAME_PAINTED);
      return around(before, boxOf(frame) ?? before);
    });
    this.painted.clear();
    return boxes;
  }

  private addRoot(root: Document | ShadowRoot) {
    if (this.roots.has(root)) return;
    this.roots.add(root);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, this.sheet, this.frameSheet];
    this.onRoot(root);
    this.scan(root);
  }

  /** Pages that replace their style sheets would drop ours. */
  keepStyles() {
    for (const root of this.roots)
      if (!root.adoptedStyleSheets.includes(this.sheet))
        root.adoptedStyleSheets = [
          ...root.adoptedStyleSheets.filter((s) => s !== this.frameSheet),
          this.sheet,
          this.frameSheet,
        ];
  }

  /** Looks through new or changed parts of the page. */
  scan(node: Node) {
    if (node instanceof Text) return this.checkText(node);
    if (node instanceof Element) {
      if (SKIP.has(node.tagName)) return;
      this.openShadow(node);
    }
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) =>
        n instanceof Element && SKIP.has(n.tagName)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n instanceof Text) this.checkText(n);
      else this.openShadow(n as Element);
    }
  }

  private openShadow(el: Element) {
    if (!(el instanceof HTMLElement)) return;
    // Also reaches closed shadow roots, which only extensions can do.
    const shadow = el.shadowRoot ?? chrome.dom?.openOrClosedShadowRoot(el);
    if (shadow) this.addRoot(shadow);
  }

  private checkText(node: Text) {
    for (const range of this.ranges.get(node) ?? []) this.highlight.delete(range);
    this.ranges.delete(node);
    const wasDrawn = this.drawn.delete(node);
    const spans = findPrivate(node.data, this.privacy());
    if (spans.length && node.parentElement instanceof SVGElement) {
      // Highlights aren't painted on SVG text.
      this.drawn.set(node, node.parentElement);
      node.parentElement.setAttribute(HIDE, '');
      return;
    }
    // A chart that now says something harmless there is shown again.
    if (wasDrawn) this.hideParts();
    if (!spans.length) return;
    this.ranges.set(
      node,
      spans.map(({ start, end }) => {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        this.highlight.add(range);
        return range;
      }),
    );
  }

  private privacy() {
    return { contacts: this.options.contacts, typed: this.typed, whole: true };
  }

  /**
   * Hides the picked parts, and shows what is hidden no longer: single-page apps use the
   * same elements again for other pages.
   */
  hideParts() {
    const wanted = new Set<Element>(this.drawn.values());
    for (const part of [...this.hidden, ...this.picked]) {
      const key = keyOf(part);
      if (part.path !== null && part.path !== location.pathname) {
        this.found.delete(key);
        continue;
      }
      // The same element for as long as it is there: its place in a list can change.
      let elements = (this.found.get(key) ?? []).filter((el) => el.isConnected);
      if (!elements.length)
        elements = [...this.roots].flatMap((root) => {
          try {
            return [...root.querySelectorAll(part.selector)];
          } catch {
            return []; // A selector this page can't read hides nothing here.
          }
        });
      this.found.set(key, elements);
      for (const el of elements) wanted.add(el);
    }
    for (const root of this.roots)
      for (const el of root.querySelectorAll(`[${HIDE}]`))
        if (!wanted.has(el)) el.removeAttribute(HIDE);
    for (const el of wanted) if (!el.hasAttribute(HIDE)) el.setAttribute(HIDE, '');
  }

  /** Every text on the page now, except what is in this field. */
  allText(field: Element): string {
    const out: string[] = [];
    for (const root of this.roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode())
        if (!SKIP.has(n.parentElement?.tagName ?? '') && !field.contains(n))
          out.push((n as Text).data);
    }
    return out.join('\n');
  }

  /** The same rules for a copy of the page: dots in place of what is covered. */
  readonly cover = (text: string): string => {
    let out = text;
    for (const { start, end } of findPrivate(text, this.privacy()))
      out = out.slice(0, start) + '\u2022'.repeat(end - start) + out.slice(end);
    return out;
  };
  readonly ownSheet = (sheet: CSSStyleSheet) => sheet === this.sheet || sheet === this.frameSheet;

  hideNow(el: Element, part: HiddenPart) {
    this.picked.push(part);
    this.found.set(keyOf(part), [el]);
    el.setAttribute(HIDE, '');
  }

  /** Forgets text that has left the page. */
  tidy() {
    for (const [node, ranges] of this.ranges)
      if (!node.isConnected) {
        for (const range of ranges) this.highlight.delete(range);
        this.ranges.delete(node);
      }
    for (const node of this.drawn.keys()) if (!node.isConnected) this.drawn.delete(node);
  }

  remove() {
    CSS.highlights.delete(HIGHLIGHT);
    for (const root of this.roots) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (s) => s !== this.sheet && s !== this.frameSheet,
      );
      for (const el of root.querySelectorAll(`[${HIDE}],[${FRAME_OK}],[${FRAME_PAINTED}]`)) {
        el.removeAttribute(HIDE);
        el.removeAttribute(FRAME_OK);
        el.removeAttribute(FRAME_PAINTED);
      }
    }
    this.roots.clear();
  }
}

const keyOf = (part: HiddenPart) => `${part.path ?? ''} ${part.selector}`;

/** Where it is on the screen, or null when nobody can see it. */
function boxOf(el: Element): Box | null {
  const r = el.getBoundingClientRect();
  const x = Math.max(0, r.left);
  const y = Math.max(0, r.top);
  const w = Math.min(innerWidth, r.right) - x;
  const h = Math.min(innerHeight, r.bottom) - y;
  const shown =
    w > 0 && h > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  return shown ? { x, y, w, h } : null;
}

const around = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};

/** Nothing of the page lies over it or cuts it off, as far as nine points can tell. */
const inFront = (root: Document | ShadowRoot, el: Element, box: Box) =>
  [0.08, 0.5, 0.92].every((across) =>
    [0.08, 0.5, 0.92].every(
      (down) => root.elementFromPoint(box.x + box.w * across, box.y + box.h * down) === el,
    ),
  );

export const HIDDEN_PARTS = `[${HIDE}]`;
export const frameIsMasked = (el: Element) => el.hasAttribute(FRAME_OK);
export const isOurAttribute = (name: string | null) =>
  name === HIDE || name === FRAME_OK || name === FRAME_PAINTED;
export const markFrame = (el: Element, ok: boolean) =>
  ok ? el.setAttribute(FRAME_OK, '') : el.removeAttribute(FRAME_OK);

/** A selector that finds this part again after a reload. */
export function selectorFor(el: Element): Pick<HiddenPart, 'path' | 'selector'> {
  if (el.id && !/\d{3,}/.test(el.id)) return { path: null, selector: `#${CSS.escape(el.id)}` };
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node !== document.documentElement) {
    if (node !== el && node.id && !/\d{3,}/.test(node.id)) {
      parts.unshift(`#${CSS.escape(node.id)}`);
      break;
    }
    const tag = node.tagName.toLowerCase();
    const same = [...(node.parentNode?.children ?? [])].filter((n) => n.tagName === node!.tagName);
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
    node = node.parentElement;
  }
  // Position alone means nothing on other pages, so it only counts on this one.
  return { path: location.pathname, selector: parts.join('>') };
}
