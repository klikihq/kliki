/**
 * Draws a saved page as a picture, for videos and documents. The page becomes one SVG
 * image, in which browsers run no script and fetch nothing. Pages inside pages are such
 * images of their own, and what is in a shadow root is put where it shows.
 */
import { addressesInCss, addressInAttribute } from './files';
import type { PageElement, PageNode, SavedPage } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const XHTML = 'http://www.w3.org/1999/xhtml';
/** Characters that can't be in XML. */
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
const clean = (text: string) => text.replace(/\p{Cs}/gu, '\ufffd').replace(NOT_XML, '');

/** In the picture the document is the SVG, so what names the page's root has to name both. */
const forRoot = (css: string) =>
  css.replace(/(^|[},\s;/])html(?=[\s,.:#[{>+~])/g, '$1:is(html,:root)');

/** Styles of a shadow root, for content that is not in one. */
const forHost = (css: string) => {
  const inside = String.raw`\(((?:[^()]|\([^()]*\))*)\)`;
  return css
    .replace(new RegExp(`:host-context${inside}`, 'g'), ':is($1) :scope')
    .replace(new RegExp(`:host${inside}`, 'g'), ':scope:is($1)')
    .replace(/:host(?![\w-])/g, ':scope')
    .replace(new RegExp(`::slotted${inside}`, 'g'), ':is($1)');
};

/**
 * A picture shows the first moment of every animation, when what comes in can't be seen yet.
 * So those that end are at their end here. The ones that go on forever are in the middle.
 */
const SETTLED =
  '*,*::before,*::after{animation-duration:1s!important;animation-delay:-1000.5s!important;animation-play-state:paused!important;transition:none!important}';

const svgAddress = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Returns the page as an SVG document. `file` gives data addresses: nothing else is loaded. */
export function pageSvg(page: SavedPage, file: (id: string) => string, inside = false): string {
  const doc = document.implementation.createDocument(SVG, 'svg', null);
  let shadows = 0;

  const style = (css: string, scope?: string) => {
    const el = doc.createElementNS(XHTML, 'style');
    const text = clean(addressesInCss(css, file));
    el.textContent = scope ? `@scope (${scope}) {${forHost(text)}}` : forRoot(text);
    return el;
  };

  function set(el: Element, name: string, value: string) {
    try {
      el.setAttribute(name, clean(value));
    } catch {
      // A name only the HTML parser accepts.
    }
  }

  function add(parent: Element, nodes: PageNode[], scope?: string, slotted: PageNode[] = []) {
    for (const node of nodes) {
      if (typeof node === 'string') parent.append(doc.createTextNode(clean(node)));
      else if (node.tag === 'style') parent.append(style(String(node.children?.[0] ?? ''), scope));
      else if (scope && node.tag === 'slot') {
        const name = node.attrs?.name ?? '';
        const own = slotted.filter((s) =>
          typeof s === 'string' ? !name : (s.attrs?.slot ?? '') === name,
        );
        add(parent, own.length ? own : (node.children ?? []));
      } else parent.append(make(node, scope, slotted));
    }
  }

  // How far the page is scrolled was also noted at the element that does it.
  const [left, top] = page.scroll;
  const scrolls = (node: PageElement) =>
    !inside && (node === page.root || (page.quirks && node.tag === 'body'));

  function make(node: PageElement, scope?: string, slotted: PageNode[] = []): Element {
    const drawn = node.tag === 'canvas' || node.tag === 'video' || !!node.frame;
    const el = doc.createElementNS(node.svg ? SVG : XHTML, drawn ? 'img' : node.tag);
    for (const [name, value] of Object.entries(node.attrs ?? {}))
      // As in the frame: "#" alone counts as a visited link.
      set(
        el,
        name,
        name === 'href' && value === '#' ? '#_' : addressInAttribute(name, value, file),
      );
    if (node.frame)
      // Without a size of its own it fills its place, as a frame does.
      set(
        el,
        'src',
        svgAddress(pageSvg({ ...page, scroll: [0, 0], root: node.frame }, file, true)),
      );
    if (node.shadow) {
      const id = `s${++shadows}`;
      set(el, 'data-shadow', id);
      add(el, node.shadow, `[data-shadow="${id}"]`, node.children ?? []);
    } else if (!drawn) add(el, node.children ?? [], scope, slotted);
    const css = el.getAttribute('style') ?? '';
    if (node.top)
      set(
        el,
        'style',
        `${css};display:block;position:fixed;inset:0;margin:auto;z-index:2147483647`,
      );
    if (node.scroll?.some(Boolean) && !scrolls(node)) {
      const [left, top] = node.scroll;
      for (const child of el.children)
        set(child, 'style', `${child.getAttribute('style') ?? ''};translate:${-left}px ${-top}px`);
    }
    return el;
  }

  const root = doc.documentElement;
  for (const [name, value] of Object.entries(page.root.attrs ?? {}))
    set(root, name, addressInAttribute(name, value, file));
  for (const side of ['width', 'height'] as const)
    set(root, side, inside ? '100%' : String(page[side]));
  if (!inside) set(root, 'viewBox', `0 0 ${page.width} ${page.height}`);
  // Browsers show pages without a color of their own on white.
  const paper = doc.createElementNS(SVG, 'rect');
  set(paper, 'width', '100%');
  set(paper, 'height', '100%');
  set(paper, 'fill', inside ? 'none' : '#fff');
  const box = doc.createElementNS(SVG, 'foreignObject');
  set(box, 'width', '100%');
  set(box, 'height', '100%');
  const base = style('');
  // Before the page's own rules, which win over it.
  base.textContent = `body{min-height:${inside ? '100vh' : `${page.height}px`}}${SETTLED}`;
  // The window scrolled, whatever these say. Here they would cut off what is further down.
  if (!inside && (left || top)) base.textContent += 'html,body{overflow:visible!important}';
  const html = make(page.root);
  set(
    html,
    'style',
    `${html.getAttribute('style') ?? ''};display:block;position:relative;left:${-left}px;top:${-top}px;min-height:${inside ? '100vh' : `${page.height + top}px`}`,
  );
  html.prepend(base);
  box.append(html);
  root.append(paper, box);
  return new XMLSerializer().serializeToString(doc);
}

/** Opens the picture of a page unseen, to measure in it. Nothing in it runs. */
export async function openPicture(page: SavedPage, file: (id: string) => string) {
  const frame = document.createElement('iframe');
  frame.sandbox.add('allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-99999px;top:0;width:${page.width}px;height:${page.height}px;border:0;visibility:hidden`;
  const svg = pageSvg(
    changed(page, (n) => ({ 'data-k': String(n.k) })),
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

/** Copies a page, changing the attributes of its elements. Pages inside it stay as they are. */
export function changed(
  page: SavedPage,
  attrs: (node: PageElement) => Record<string, string>,
): SavedPage {
  const change = (node: PageNode): PageNode =>
    typeof node === 'string'
      ? node
      : {
          ...node,
          attrs: { ...node.attrs, ...attrs(node) },
          ...(node.children ? { children: node.children.map(change) } : {}),
          ...(node.shadow ? { shadow: node.shadow.map(change) } : {}),
        };
  return { ...page, root: change(page.root) as PageElement };
}

const KEEPS_ITS_PLACE = /\b(sticky|fixed)\b/;
/** Whether something was scrolled, and something may stay where it is while that happens. */
function mayKeepPlace(page: SavedPage): boolean {
  let scrolled = page.scroll.some(Boolean);
  let keeps = false;
  const look = (node: PageNode) => {
    if (typeof node === 'string') return;
    scrolled ||= !!node.scroll?.some(Boolean);
    keeps ||=
      KEEPS_ITS_PLACE.test(node.attrs?.style ?? '') ||
      (node.tag === 'style' && KEEPS_ITS_PLACE.test(String(node.children?.[0] ?? '')));
    node.children?.forEach(look);
    node.shadow?.forEach(look);
  };
  look(page.root);
  return scrolled && keeps;
}

const settled = new WeakMap<SavedPage, Promise<SavedPage>>();
/**
 * In a picture nothing scrolls: what was scrolled is moved instead. Headers that stay in place
 * would move with it. So the page is scrolled once for real, unseen, to see where they end up.
 */
export function settledPage(page: SavedPage, file: (id: string) => string): Promise<SavedPage> {
  let made = settled.get(page);
  if (!made) {
    made = mayKeepPlace(page) ? putInPlace(page, file).catch(() => page) : Promise.resolve(page);
    settled.set(page, made);
  }
  return made;
}

async function putInPlace(page: SavedPage, file: (id: string) => string): Promise<SavedPage> {
  const { doc, close } = await openPicture(page, file);
  try {
    const view = doc.defaultView!;
    const all = [...doc.querySelectorAll<HTMLElement>('body [data-k]')];
    const still = all.filter((el) =>
      ['sticky', 'fixed'].includes(view.getComputedStyle(el).position),
    );
    if (!still.length) return page;
    const corner = (el: Element) => {
      const { left, top } = el.getBoundingClientRect();
      return [left, top] as const;
    };
    const inPicture = new Map(still.map((el) => [el, corner(el)]));
    const looks = new Map(
      still.map((el) => {
        const { transform, zIndex } = view.getComputedStyle(el);
        return [el, { transform, zIndex }];
      }),
    );

    // Now as it was in the browser.
    const byNumber = new Map(all.map((el) => [Number(el.dataset.k), el]));
    const scrolled: [HTMLElement, [number, number]][] = [];
    const look = (node: PageNode) => {
      if (typeof node === 'string') return;
      const el = byNumber.get(node.k);
      if (el && node.scroll?.some(Boolean) && !(page.quirks && node.tag === 'body')) {
        for (const child of el.children) (child as HTMLElement).style.translate = '';
        scrolled.push([el, node.scroll]);
      }
      node.children?.forEach(look);
      node.shadow?.forEach(look);
    };
    look(page.root);
    const html = doc.querySelector<HTMLElement>('foreignObject > *')!;
    const screen = doc.createElementNS(XHTML, 'div') as HTMLElement;
    screen.style.cssText = `width:${page.width}px;height:${page.height}px;overflow:auto;scrollbar-width:none`;
    html.replaceWith(screen);
    screen.append(html);
    html.style.left = html.style.top = '0';
    html.style.minHeight = `${page.height}px`;
    for (const [el, [left, top]] of scrolled)
      el.scrollTo({ left, top, behavior: 'instant' as ScrollBehavior });
    screen.scrollTo(...page.scroll);

    const moved = new Map<number, string>();
    const by = new Map<Element, readonly [number, number]>();
    for (const el of still) {
      const [x, y] = corner(el);
      const [px, py] = inPicture.get(el)!;
      by.set(el, [x - px, y - py]);
      // What it is in may have been moved already, and takes it along.
      const around = still.findLast((other) => other !== el && other.contains(el));
      const [ax, ay] = (around && by.get(around)) ?? [0, 0];
      const [dx, dy] = [Math.round(x - px - ax), Math.round(y - py - ay)];
      if (!dx && !dy) continue;
      const { transform: own, zIndex } = looks.get(el)!;
      moved.set(
        Number(el.dataset.k),
        `transform:translate(${dx}px,${dy}px)${own === 'none' ? '' : ` ${own}`}!important${
          // What is moved for scrolling would cover it.
          zIndex === 'auto' || zIndex === '0' ? ';z-index:1!important' : ''
        }`,
      );
    }
    return changed(page, (node): Record<string, string> => {
      const css = moved.get(node.k);
      return css ? { style: `${node.attrs?.style ?? ''};${css}` } : {};
    });
  } finally {
    close();
  }
}

/** The page as an image that can be drawn on a canvas and read again. */
export async function pagePicture(
  page: SavedPage,
  file: (id: string) => string,
): Promise<HTMLImageElement> {
  const image = new Image();
  image.width = page.width;
  image.height = page.height;
  // A data address: with any other, browsers don't let the canvas be read.
  image.src = svgAddress(pageSvg(await settledPage(page, file), file));
  await image.decode();
  return image;
}
