/**
 * Makes a captured page safe to store and show: an allow-list of elements and
 * attributes, no scripts, no addresses, no form values. Runs on the server; what
 * the recorder sends is never trusted.
 */
import { attributesInCss, cleanCss } from './css';
import {
  PAGE_LIMITS,
  type CapturedNode,
  type PageElement,
  type PageNode,
  type PageProblem,
  type SavedPage,
} from './types';

export class PageError extends Error {
  constructor(public readonly code: 'invalid' | 'too_large') {
    super(code);
    this.name = 'PageError';
  }
}

const HTML = new Set(
  (
    'html head body style a abbr address article aside b bdi bdo blockquote br button canvas caption cite ' +
    'code col colgroup data dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 ' +
    'h3 h4 h5 h6 header hgroup hr i iframe img input ins kbd label legend li main map mark menu meter nav ol ' +
    'optgroup option output p picture pre progress q rp rt ruby s samp search section select slot small source ' +
    'span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul var video wbr center font ' +
    'big tt strike nobr'
  ).split(' '),
);
const SVG = new Set(
  (
    'svg g path rect circle ellipse line polyline polygon text tspan textPath defs symbol use title desc ' +
    'linearGradient radialGradient stop clipPath mask pattern marker image filter feBlend feColorMatrix ' +
    'feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight ' +
    'feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode ' +
    'feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence foreignObject style ' +
    'switch view'
  )
    .split(' ')
    .map((n) => n.toLowerCase()),
);
/** The spelling SVG insists on, by what the capture gives. */
const SVG_NAMES = new Map(
  (
    'textPath linearGradient radialGradient clipPath feBlend feColorMatrix feComponentTransfer feComposite ' +
    'feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB ' +
    'feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight ' +
    'feSpecularLighting feSpotLight feTile feTurbulence foreignObject'
  )
    .split(' ')
    .map((n) => [n.toLowerCase(), n]),
);

const ATTRIBUTES = new Set(
  (
    'class id style title alt role dir lang hidden width height colspan rowspan span scope headers start reversed ' +
    'type placeholder checked selected disabled readonly required multiple size rows cols wrap open label for min max low ' +
    'high optimum align valign bgcolor color face border cellpadding cellspacing nowrap datetime inert slot part ' +
    'exportparts tabindex contenteditable popover'
  ).split(' '),
);
/** Read out, but never seen, so nobody would notice a name in them. */
const UNSEEN = /^aria-(description|valuetext|placeholder|roledescription|braille.*)$/;
/** Attributes that take an address, or something that runs. Never kept as they are. */
const FORBIDDEN =
  /^(on|formaction|action|srcdoc|srcset|imagesrcset|ping|nonce|integrity|manifest|background|poster|data$|codebase|xmlns:|xml:base|href$|xlink:href|src$|value$|is$|sandbox|csp|allow|k$|data-k$|shadowroot)/;
const NAME = /^[a-z][a-z0-9_.:-]{0,60}$/;
const CUSTOM = /^[a-z][a-z0-9._]*-[a-z0-9._-]*$/;
const INLINE =
  /^data:(image\/(png|jpeg|gif|webp|avif|svg\+xml|x-icon|bmp)|font\/[\w-]+|application\/(x-)?font-[\w-]+|application\/octet-stream)[;,]/i;
/** Their text is what the page shows, not something a person entered. */
const BUTTONS = new Set(['button', 'submit', 'reset']);

export type CleanOptions = {
  width: number;
  height: number;
  scroll: [number, number];
  /** Saved files by their address in the page. */
  file: (url: string) => string | null;
  /** The captured number of the element that was clicked. */
  clicked?: number | null;
  quirks?: boolean;
  /** Number the elements as they were captured, instead of anew. */
  keepNumbers?: boolean;
};

/** `clicked` is that element's number in the saved page. */
export function cleanPage(
  captured: CapturedNode,
  options: CleanOptions,
): { page: SavedPage; clicked: number | null } {
  let clicked: number | null = null;
  const problems = new Set<PageProblem>();
  let count = 0;

  const file = (url: string): string | null => {
    if (!url || url === 'about:blank') return null;
    if (/^data:/i.test(url)) return INLINE.test(url) ? url : null;
    const found = options.file(url);
    if (!found) problems.add('files');
    return found;
  };

  // Which attributes the style sheets look at has to be known before the first element.
  const styled = new Set<string>();
  const cssOf = (n: CapturedNode): string[] => [
    ...(typeof n.attributes?._cssText === 'string' ? [n.attributes._cssText] : []),
    ...(n.tagName === 'style' ? (n.childNodes ?? []).map((c) => String(c.textContent ?? '')) : []),
    ...(Array.isArray(n.sheets) ? n.sheets.filter((s) => typeof s === 'string') : []),
  ];
  const look = (n: CapturedNode, depth: number) => {
    if (!n || typeof n !== 'object' || depth > PAGE_LIMITS.depth || ++count > PAGE_LIMITS.nodes)
      throw new PageError(depth > PAGE_LIMITS.depth ? 'invalid' : 'too_large');
    if (n.childNodes !== undefined && !Array.isArray(n.childNodes)) throw new PageError('invalid');
    for (const css of cssOf(n)) for (const name of attributesInCss(css)) styled.add(name);
    for (const child of n.childNodes ?? []) look(child, depth + 1);
    if (n.frame) look(n.frame, depth + 1);
  };
  look(captured, 0);

  let last = 0;
  let current = 0;
  const used = new Set<number>();
  const number = () => {
    if (!options.keepNumbers) return ++last;
    if (!Number.isInteger(current) || current < 0 || current > 1_000_000 || used.has(current))
      throw new PageError('invalid');
    used.add(current);
    return current;
  };
  const element = (tag: string, more: Partial<PageElement> = {}): PageElement => ({
    k: number(),
    tag,
    ...more,
  });
  const style = (css: string, media?: unknown): PageElement =>
    element('style', {
      children: [cleanCss(css, file)],
      ...(typeof media === 'string' && media.trim()
        ? { attrs: { media: media.slice(0, 500) } }
        : {}),
    });

  function attributes(n: CapturedNode, tag: string, svg: boolean): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [raw, value] of Object.entries(n.attributes ?? {})) {
      const name = raw.toLowerCase();
      if (value === null || value === undefined || value === false || typeof value === 'object')
        continue;
      if (
        raw.startsWith('rr_') ||
        raw.startsWith('_') ||
        !NAME.test(name) ||
        FORBIDDEN.test(name) ||
        UNSEEN.test(name)
      )
        continue;
      const text = value === true ? '' : String(value);
      if (name === 'style') out.style = cleanCss(text, file);
      else if (svg && !name.startsWith('data-')) {
        // Paint can name an address: fill="url(#a)".
        const kept = /url\(/i.test(text) ? cleanCss(text, file) : text;
        out[raw] = kept.slice(0, 200_000);
      } else if (ATTRIBUTES.has(name) || name.startsWith('aria-') || styled.has(name))
        out[name] = text.slice(0, 2000);
    }
    const source = (name: string) => {
      const v = n.attributes?.[name];
      return typeof v === 'string' ? v.trim() : '';
    };
    if (tag === 'img' || (svg && tag === 'image') || (svg && tag === 'feImage')) {
      const inline = source('rr_dataURL');
      const url = inline || source('src') || source('href') || source('xlink:href');
      const saved = url ? file(url) : null;
      if (saved) out[tag === 'img' ? 'src' : 'href'] = saved;
    }
    // Without an address it wouldn't look like a link.
    if (tag === 'a' && (source('href') || source('xlink:href'))) out.href = '#';
    if (tag === 'slot' && source('name')) out.name = source('name').slice(0, 200);
    if (svg && (tag === 'use' || tag === 'textPath')) {
      const href = source('href') || source('xlink:href');
      if (href.startsWith('#')) out.href = href;
    }
    if (tag === 'input') {
      const type = (out.type ?? 'text').toLowerCase();
      const value = source('value');
      if (BUTTONS.has(type) && value) out.value = value.slice(0, 200);
      // Only what the recorder says may be shown: text of a plan that a person approved.
      else if (type !== 'password' && source('rr_typed'))
        out.value = source('rr_typed').slice(0, 2000);
      if (type === 'file') out.disabled = '';
    }
    if (tag === 'progress' || tag === 'meter' || tag === 'li') {
      const value = source('value');
      if (/^-?[\d.]+$/.test(value)) out.value = value;
    }
    const blocked = [source('rr_width'), source('rr_height')];
    if (blocked.every((v) => /^[\d.]+px$/.test(v)))
      out.style = `${out.style ? `${out.style};` : ''}width:${blocked[0]};height:${blocked[1]}`;
    return out;
  }

  function convert(n: CapturedNode, inSvg: boolean): PageNode[] {
    if (n.type === 3) return typeof n.textContent === 'string' ? [n.textContent] : [];
    if (n.type !== 2 || typeof n.tagName !== 'string') return [];
    const name = n.tagName.toLowerCase();
    current = n.id;
    const svg = inSvg || n.isSVG === true || name === 'svg';
    if (name === 'link') {
      const rel = String(n.attributes?.rel ?? '');
      // Style sheets the page has turned off.
      if (/alternate/i.test(rel) || (n.attributes?.disabled ?? false) !== false) return [];
      if (typeof n.attributes?._cssText === 'string')
        return [style(n.attributes._cssText, n.attributes.media)];
      if (/stylesheet/i.test(rel)) problems.add('styles');
      return [];
    }
    if (name === 'style') return [style(cssOf(n).join('\n'), n.attributes?.media)];
    if (name === 'input' && String(n.attributes?.type ?? '').toLowerCase() === 'hidden') return [];
    if (
      name === 'canvas' ||
      name === 'video' ||
      name === 'audio' ||
      name === 'embed' ||
      name === 'object'
    ) {
      if (name === 'audio') return [];
      // Its picture is shown in it: drawn on a canvas, or as what a film shows before it starts.
      const data = n.attributes?.rr_dataURL;
      const picture = typeof data === 'string' && INLINE.test(data) ? data : null;
      if (!picture) problems.add('media');
      const tag = name === 'video' ? 'video' : 'canvas';
      return [
        element(tag, {
          attrs: { ...attributes(n, name, false), ...(picture && { src: picture }) },
        }),
      ];
    }
    const known = svg ? SVG.has(name) || HTML.has(name) : HTML.has(name) || CUSTOM.test(name);
    // What isn't known goes, but what is in it stays, unless it was never meant to be seen.
    if (!known)
      return /^(script|noscript|template|title|base|meta|param|track|frameset|frame|applet|portal|animate|set|animatemotion|animatetransform|metadata)$/.test(
        name,
      )
        ? []
        : children(n, svg);
    const tag = svg ? (SVG_NAMES.get(name) ?? name) : name;
    if (tag === 'source') return [];
    const made = element(tag);
    const attrs = attributes(n, tag, svg);
    if (Object.keys(attrs).length) made.attrs = attrs;
    if (svg) made.svg = true;
    const above = n.attributes?.rr_top;
    if (above === 'modal' || above === 'popover') made.top = above;
    if (made.k && n.id === options.clicked) clicked = made.k;
    if (tag === 'iframe') {
      const inner = n.frame ? root(n.frame) : null;
      if (inner) made.frame = inner;
      else if (!/^(0px|1px)$/.test(String(n.attributes?.rr_shown))) problems.add('frames');
      return [made];
    }
    // What a person wrote there is not for others, unless the recorder says so.
    if (tag === 'textarea') {
      const typed = n.attributes?.rr_typed;
      if (typeof typed === 'string' && typed) made.children = [typed.slice(0, 10_000)];
      return [made];
    }
    const plain = (n.childNodes ?? []).filter((c) => !c.isShadow);
    const shadow = (n.childNodes ?? []).filter((c) => c.isShadow);
    const kids = plain.flatMap((c) => convert(c, svg && tag !== 'foreignObject'));
    if (kids.length) made.children = kids;
    const sheets = (n.sheets ?? []).filter((s) => typeof s === 'string').map((s) => style(s));
    if (shadow.length || sheets.length)
      made.shadow = [...sheets, ...shadow.flatMap((c) => convert(c, false))];
    const [left, top] = [n.attributes?.rr_scrollLeft, n.attributes?.rr_scrollTop].map(Number);
    if (left! > 0 || top! > 0) made.scroll = [Math.round(left || 0), Math.round(top || 0)];
    return [made];
  }
  const children = (n: CapturedNode, svg: boolean) =>
    (n.childNodes ?? []).flatMap((c) => convert(c, svg));

  /** The html element of a captured document. */
  function root(document: CapturedNode): PageElement | null {
    const html = (document.childNodes ?? []).find((c) => c.type === 2 && c.tagName === 'html');
    if (!html) return null;
    const [made] = convert(html, false);
    if (!made || typeof made === 'string') return null;
    const sheets = (document.sheets ?? [])
      .filter((s) => typeof s === 'string')
      .map((s) => style(s));
    if (sheets.length) {
      const head = made.children?.find((c) => typeof c !== 'string' && c.tag === 'head');
      if (head && typeof head !== 'string') head.children = [...(head.children ?? []), ...sheets];
      else made.children = [element('head', { children: sheets }), ...(made.children ?? [])];
    }
    return made;
  }

  const page = root(captured);
  if (!page) throw new PageError('invalid');
  const saved: SavedPage = {
    v: 1,
    width: options.width,
    height: options.height,
    scroll: options.scroll,
    quirks: options.quirks ?? false,
    root: page,
    problems: [...problems],
  };
  return { page: saved, clicked };
}

/**
 * Cleans a page that was saved before, such as one from an imported file. Its
 * elements keep their numbers, because the demo's changes and links use them.
 */
export function recleanPage(page: SavedPage, file: (id: string) => string | null): SavedPage {
  const back = (node: PageNode, depth = 0): CapturedNode => {
    if (depth > PAGE_LIMITS.depth) throw new PageError('invalid');
    if (typeof node === 'string') return { type: 3, id: 0, textContent: node };
    if (!node || typeof node !== 'object' || typeof node.tag !== 'string')
      throw new PageError('invalid');
    const attributes: Record<string, unknown> = { ...node.attrs };
    if (node.tag === 'canvas' || node.tag === 'video') attributes.rr_dataURL = attributes.src;
    if (node.tag === 'input') attributes.rr_typed = attributes.value;
    if (node.tag === 'textarea') attributes.rr_typed = node.children?.[0];
    if (node.top) attributes.rr_top = node.top;
    if (node.scroll) [attributes.rr_scrollLeft, attributes.rr_scrollTop] = node.scroll;
    const inside = (node.shadow ?? []).map((n) => ({ ...back(n, depth + 1), isShadow: true }));
    return {
      type: 2,
      id: node.k,
      tagName: node.tag,
      attributes,
      childNodes: [...inside, ...(node.children ?? []).map((n) => back(n, depth + 1))],
      ...(node.svg ? { isSVG: true } : {}),
      ...(node.frame
        ? { frame: { type: 0, id: 0, childNodes: [back(node.frame, depth + 1)] } }
        : {}),
    };
  };
  const cleaned = cleanPage(
    { type: 0, id: 0, childNodes: [back(page.root)] },
    {
      ...page,
      keepNumbers: true,
      file: (url) => {
        const id = url.startsWith('file:') ? file(url.slice(5)) : null;
        return id ? `file:${id}` : null;
      },
    },
  ).page;
  return { ...cleaned, problems: page.problems };
}
