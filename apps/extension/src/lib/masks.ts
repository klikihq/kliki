import { findPrivate } from '@kliki/capture';
import type { HiddenPart, Options } from './types';

/**
 * Hides private details in the page itself, so they are never in a picture:
 * - text fields always show dots instead of what's typed;
 * - emails, phone numbers and repeated typed text are covered with a grey bar
 *   (the CSS Highlight API paints them without changing the page);
 * - parts the person picked are made invisible. Not blurred: blurred text can
 *   sometimes be worked out again;
 * - embedded pages we can't see into are left out while a picture is taken.
 */

const HIGHLIGHT = 'demo-recorder-private';
const HIDE = 'data-demo-recorder-hide';
const FRAME_OK = 'data-demo-recorder-ok';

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
:is(iframe, frame):not([${FRAME_OK}]) { opacity: 0 !important; transition: none !important; animation: none !important; }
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
  private hidden: HiddenPart[] = [];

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
    const textChanged =
      options.contacts !== this.options.contacts || typed.length !== this.typed.length;
    this.options = options;
    this.typed = options.typed ? typed : [];
    this.hidden = hidden.filter(
      (h) => h.origin === location.origin && (h.path === null || h.path === location.pathname),
    );
    if (textChanged) for (const root of this.roots) this.scan(root);
    this.hideParts();
  }

  hideFrames(hide: boolean) {
    this.frameSheet.disabled = !hide;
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
    const spans = findPrivate(node.data, { contacts: this.options.contacts, typed: this.typed });
    if (!spans.length) return;
    if (node.parentElement instanceof SVGElement) {
      // Highlights aren't painted on SVG text.
      node.parentElement.setAttribute(HIDE, '');
      return;
    }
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

  hideParts() {
    for (const part of this.hidden)
      for (const root of this.roots) {
        try {
          for (const el of root.querySelectorAll(part.selector))
            if (!el.hasAttribute(HIDE)) el.setAttribute(HIDE, '');
        } catch {
          // A selector this page can't read hides nothing here.
        }
      }
  }

  /** The same rules for a copy of the page: dots in place of what is covered. */
  readonly cover = (text: string): string => {
    let out = text;
    for (const { start, end } of findPrivate(text, {
      contacts: this.options.contacts,
      typed: this.typed,
    }))
      out = out.slice(0, start) + '\u2022'.repeat(end - start) + out.slice(end);
    return out;
  };
  readonly ownSheet = (sheet: CSSStyleSheet) => sheet === this.sheet || sheet === this.frameSheet;

  hideNow(el: Element) {
    el.setAttribute(HIDE, '');
  }

  /** Forgets text that has left the page. */
  tidy() {
    for (const [node, ranges] of this.ranges)
      if (!node.isConnected) {
        for (const range of ranges) this.highlight.delete(range);
        this.ranges.delete(node);
      }
  }

  remove() {
    CSS.highlights.delete(HIGHLIGHT);
    for (const root of this.roots) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (s) => s !== this.sheet && s !== this.frameSheet,
      );
      for (const el of root.querySelectorAll(`[${HIDE}],[${FRAME_OK}]`)) {
        el.removeAttribute(HIDE);
        el.removeAttribute(FRAME_OK);
      }
    }
    this.roots.clear();
  }
}

export const HIDDEN_PARTS = `[${HIDE}]`;
export const frameIsMasked = (el: Element) => el.hasAttribute(FRAME_OK);
export const isOurAttribute = (name: string | null) => name === HIDE || name === FRAME_OK;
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
