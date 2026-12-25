/** Copies the page as it is right now. Runs in the page's browser, inside the recorder. */
import { createMirror, snapshot, stringifyStylesheet } from 'rrweb-snapshot';
import { absolute, fontName } from './css';
import type { CapturedNode } from './types';

export type CaptureOptions = {
  /** Parts to leave out; only their size is kept. */
  hidden: string;
  /** What to show instead of a text or a label. */
  text: (text: string) => string;
  /** Says which contents of fields may be shown. Without it, none are. */
  keep?: (typed: string) => boolean;
  /** The recorder's own elements and style sheets. */
  ownElement?: Element | null;
  ownSheet?: (sheet: CSSStyleSheet) => boolean;
  /** false = an embedded page that isn't masked. */
  frame?: (frame: HTMLIFrameElement) => boolean;
  /** Asks an embedded page of another site for its copy. Gives the name it will come under. */
  askFrame?: (frame: HTMLIFrameElement) => string | null;
};
/** Captured numbers are only unique within one page's script; `clicked` is only about its own. */
export type Captured = {
  page: CapturedNode;
  width: number;
  height: number;
  scroll: [number, number];
  quirks: boolean;
  /** The captured number of the element that was clicked. */
  clicked: number | null;
  /** Fonts the page has loaded, so the others aren't fetched. */
  fonts: string[];
};

const EDITABLE = '[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';
const LABELS = ['title', 'alt', 'placeholder', 'aria-label', 'aria-description', 'label'];
const dots = (text: string) => text.replace(/\S/g, '•');

/**
 * What browsers tell about a style sheet lacks values: "border: 1px solid var(--a);
 * border-bottom: 0" comes back as "border-top-color: ;". So the text is taken as it
 * was written, unless a script has changed the rules since.
 */
function written(n: CapturedNode, el: HTMLStyleElement): CapturedNode {
  const text = el.textContent ?? '';
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    if (!sheet.cssRules.length || sheet.cssRules.length !== el.sheet?.cssRules.length) return n;
  } catch {
    return n;
  }
  return {
    ...n,
    attributes: { ...n.attributes, _cssText: absolute(text, el.baseURI) },
    childNodes: [],
  };
}

/** What an image or film shows, as a picture of its own. null if it is from another site. */
function still(
  from: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
  type: string,
): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1600, width);
    canvas.height = Math.round((canvas.width / width) * height);
    canvas.getContext('2d')!.drawImage(from, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(type, 0.85);
  } catch {
    return null;
  }
}

export function capturePage(options: CaptureOptions, clicked?: Element | null): Captured {
  const mirror = createMirror();

  const fonts: string[] = [];
  function take(doc: Document): CapturedNode {
    for (const f of doc.fonts)
      if (f.status !== 'unloaded') fonts.push(fontName(f.family, f.unicodeRange));
    const made = snapshot(doc, {
      mirror,
      blockSelector: options.hidden,
      inlineStylesheet: true,
      maskAllInputs: true,
      recordCanvas: true,
      slimDOM: { script: true, comment: true, headFavicon: true, headMetaSocial: true },
      preserveWhiteSpace: true,
    }) as CapturedNode | null;
    if (!made) throw new Error('nothing captured');
    made.sheets = sheetsOf(doc);
    made.childNodes = made.childNodes?.flatMap((n) => tidy(n, false, false));
    return made;
  }

  const sheetsOf = (root: Document | ShadowRoot): string[] =>
    [...root.adoptedStyleSheets]
      .filter((s) => !s.disabled && !options.ownSheet?.(s))
      .map((s) => {
        const css = stringifyStylesheet(s) ?? '';
        return s.media.mediaText ? `@media ${s.media.mediaText}{${css}}` : css;
      });

  /** Leaves out what can't be seen, and covers what is private. */
  function tidy(n: CapturedNode, unseen: boolean, typed: boolean): CapturedNode[] {
    const node = mirror.getNode(n.id);
    if (n.type === 3) {
      const text = n.textContent ?? '';
      return unseen ? [] : [{ ...n, textContent: typed ? dots(text) : options.text(text) }];
    }
    if (n.type !== 2 || !node) return n.type === 2 && n.tagName === 'style' ? [n] : [];
    const el = node as HTMLElement;
    if (el === options.ownElement) return [];
    if (n.tagName === 'style') return [written(n, el as HTMLStyleElement)];
    if (n.tagName === 'link') {
      // The library drops these once it has read the style sheet.
      const { rel, href } = el as unknown as HTMLLinkElement;
      return [{ ...n, attributes: { ...n.attributes, rel, href } }];
    }
    const attributes: Record<string, unknown> = { ...n.attributes };
    for (const name of LABELS)
      if (typeof attributes[name] === 'string') attributes[name] = options.text(attributes[name]);
    if (el.matches('input:not([type="password"]), textarea')) {
      const { value } = el as HTMLInputElement;
      if (value && options.keep?.(value)) attributes.rr_typed = value;
    }
    const made: CapturedNode = { ...n, attributes };
    const view = el.ownerDocument.defaultView;
    const look = view?.getComputedStyle(el);
    // Drawings keep parts that others refer to in ones that aren't shown.
    const gone = unseen || (look?.display === 'none' && !made.isSVG && n.tagName !== 'svg');
    const inHead = n.tagName === 'head' || n.tagName === 'title';

    if (!gone && el instanceof (view as typeof globalThis).HTMLImageElement && el.currentSrc) {
      attributes.src = el.currentSrc;
      // Such an address means nothing outside of this page.
      if (el.currentSrc.startsWith('blob:'))
        attributes.rr_dataURL = still(el, el.naturalWidth, el.naturalHeight, 'image/png');
    }
    if (!gone && n.tagName === 'video') {
      const shown = still(
        el as HTMLVideoElement,
        (el as HTMLVideoElement).videoWidth,
        (el as HTMLVideoElement).videoHeight,
        'image/jpeg',
      );
      const box = el.getBoundingClientRect();
      if (shown) attributes.rr_dataURL = shown;
      attributes.rr_width = `${box.width}px`;
      attributes.rr_height = `${box.height}px`;
      attributes.style = `${attributes.style ?? ''};object-fit:${look!.objectFit}`;
    }
    if (n.tagName === 'dialog' && el.matches(':modal')) attributes.rr_top = 'modal';
    if (el.popover && el.matches(':popover-open')) attributes.rr_top = 'popover';
    if (!gone && n.tagName === 'iframe') {
      const frame = el as HTMLIFrameElement;
      const inner = frame.contentDocument;
      const { width, height } = frame.getBoundingClientRect();
      const seen = width > 1 && height > 1 && look!.visibility !== 'hidden';
      // Measuring pages that nobody sees aren't worth a warning.
      if (!seen) attributes.rr_shown = '0px';
      else if (options.frame?.(frame) !== false) {
        if (inner?.documentElement)
          try {
            made.frame = take(inner);
          } catch {
            // Shown as an empty part.
          }
        else {
          const name = options.askFrame?.(frame);
          if (name) attributes.rr_frame = name;
        }
      }
    }
    if (el.shadowRoot && !gone) made.sheets = sheetsOf(el.shadowRoot);
    const own = typed || (el.matches(EDITABLE) && !options.keep?.(el.innerText.trim()));
    made.childNodes = n.childNodes?.flatMap((c) => tidy(c, gone && !inHead, own));
    return [made];
  }

  const page = take(document);
  let id = -1;
  for (let at: Node | null = clicked ?? null; at && id < 0;) {
    id = mirror.getId(at);
    at = at.parentNode ?? (at instanceof ShadowRoot ? at.host : null);
  }
  return {
    page,
    width: innerWidth,
    height: innerHeight,
    scroll: [Math.round(scrollX), Math.round(scrollY)],
    quirks: document.compatMode === 'BackCompat',
    clicked: id < 0 ? null : id,
    fonts,
  };
}
