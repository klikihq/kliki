/**
 * Builds a saved page inside the frame that shows it. It is built element by element,
 * because a page written as HTML changes when it is read again (a block inside a
 * paragraph, a table made by a script). Style sheets are made as objects, which works
 * under a policy without inline styles.
 */
import { addressesInCss, addressInAttribute } from './files';
import type { PageElement, PageNode, SavedPage } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const XHTML = 'http://www.w3.org/1999/xhtml';
export type Built = {
  /** The elements by their number. */
  element: (k: number) => Element | undefined;
  /** The number of an element, or of the closest one around it that has one. */
  number: (element: Element) => number | null;
};

/** Puts an embedded page into its frame, which is a closed box like the one around it. */
export type Nest = (frame: HTMLIFrameElement, root: PageElement) => void;

function paint(canvas: HTMLCanvasElement, address: string) {
  const picture = new Image();
  picture.onload = () =>
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.src = address;
}

/** Replaces the content of this document with the saved page. */
export function buildPage(page: SavedPage, file: (id: string) => string, nest: Nest): Built {
  const elements = new Map<number, Element>();
  const numbers = new WeakMap<Element, number>();
  const later: (() => void)[] = [];

  const sheet = (node: PageElement): CSSStyleSheet | null => {
    const made = new CSSStyleSheet(node.attrs?.media ? { media: node.attrs.media } : {});
    try {
      made.replaceSync(addressesInCss(String(node.children?.[0] ?? ''), file));
      return made;
    } catch {
      return null;
    }
  };

  function add(parent: Node, nodes: PageNode[], sheets: CSSStyleSheet[]) {
    for (const node of nodes) {
      if (typeof node === 'string') parent.appendChild(document.createTextNode(node));
      else if (node.tag === 'style') {
        const made = sheet(node);
        if (made) sheets.push(made);
      } else parent.appendChild(make(node, sheets));
    }
  }

  function dress(el: Element, node: PageElement, sheets: CSSStyleSheet[]) {
    elements.set(node.k, el);
    numbers.set(el, node.k);
    for (const [name, value] of Object.entries(node.attrs ?? {})) {
      // "#" would be this very document, which counts as a visited link.
      const shown = name === 'href' && value === '#' ? '#_' : addressInAttribute(name, value, file);
      if (name === 'style') (el as HTMLElement).style.cssText = shown;
      else if (name === 'src' && node.tag === 'canvas') paint(el as HTMLCanvasElement, shown);
      else if (name === 'src' && node.tag === 'video') el.setAttribute('poster', shown);
      else
        try {
          el.setAttribute(name, shown);
        } catch {
          // A name only the HTML parser accepts.
        }
    }
    add(el, node.children ?? [], sheets);
    if (node.shadow) {
      const inner: CSSStyleSheet[] = [];
      try {
        const shadow = el.attachShadow({ mode: 'open' });
        add(shadow, node.shadow, inner);
        shadow.adoptedStyleSheets = inner;
      } catch {
        // This element can't have one here; its own content is shown instead.
      }
    }
    if (node.top)
      later.push(() => {
        try {
          if (node.top === 'popover') (el as HTMLElement).showPopover();
          else {
            (el as HTMLDialogElement).open = false;
            (el as HTMLDialogElement).showModal();
          }
        } catch {
          // Shown where it stands in the page.
        }
      });
    if (node.scroll) later.push(() => el.scrollTo(...node.scroll!));
    if (node.frame) later.push(() => nest(el as HTMLIFrameElement, node.frame!));
  }

  function make(node: PageElement, sheets: CSSStyleSheet[]): Element {
    const el = document.createElementNS(node.svg ? SVG : XHTML, node.tag);
    dress(el, node, sheets);
    return el;
  }

  const sheets: CSSStyleSheet[] = [];
  const html = document.documentElement;
  html.replaceChildren();
  for (const name of html.getAttributeNames()) html.removeAttribute(name);
  dress(html, page.root, sheets);
  document.adoptedStyleSheets = sheets;
  for (const next of later) next();
  window.scrollTo(...page.scroll);

  return {
    element: (k) => elements.get(k),
    number(element) {
      for (let at: Element | null = element; at;) {
        const k = numbers.get(at);
        if (k !== undefined) return k;
        at = at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null;
      }
      return null;
    },
  };
}
