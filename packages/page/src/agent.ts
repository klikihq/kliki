/**
 * The inside of a frame that shows a saved page: the only script that runs there.
 * It builds the page, says where things are and scrolls, and answers nobody but the
 * window that made the frame.
 */
import { buildPage, type Built } from './build';
import { PageFrame, READY, type Box, type Request, type Seen } from './frame';
import type { PageElement, PageNode } from './types';

/** Longest wait for pictures and fonts before the page is shown without them. */
const PATIENCE = 2500;

let built: Built | null = null;
type Inner = { el: HTMLIFrameElement; frame: PageFrame };
/** Which embedded page an element is in. */
let inside = new Map<number, Inner>();
let inners = new Map<Element, Inner>();

function numbersIn(root: PageElement): number[] {
  const out: number[] = [];
  const look = (node: PageNode) => {
    if (typeof node === 'string') return;
    out.push(node.k);
    node.children?.forEach(look);
    node.shadow?.forEach(look);
    if (node.frame) look(node.frame);
  };
  look(root);
  return out;
}

async function open({ page, files, script }: Extract<Request, { t: 'open' }>): Promise<boolean> {
  const first = !built;
  inside = new Map();
  inners = new Map();
  const waits: Promise<unknown>[] = [];
  built = buildPage(
    page,
    (id) => files[id] || 'data:,',
    (el, root) => {
      const inner = { el, frame: new PageFrame(el, script, files, false) };
      inners.set(el, inner);
      for (const k of numbersIn(root)) inside.set(k, inner);
      waits.push(
        inner.frame.open({ ...page, scroll: [0, 0], quirks: false, root }).catch(() => false),
      );
    },
  );
  // Pages often come in with a movement. Without it, things are at once where they belong.
  for (const animation of document.getAnimations())
    try {
      animation.finish();
    } catch {
      // One that goes on forever.
    }
  waits.push(document.fonts.ready);
  for (const image of document.images)
    if (!image.complete)
      waits.push(
        new Promise((done) => {
          image.addEventListener('load', done);
          image.addEventListener('error', done);
        }),
      );
  if (first)
    await Promise.race([Promise.all(waits), new Promise((done) => setTimeout(done, PATIENCE))]);
  return true;
}

const nameOf = (el: Element): string =>
  (
    el.getAttribute('aria-label') ||
    el.textContent ||
    el.querySelector('[alt]')?.getAttribute('alt') ||
    el.getAttribute('title') ||
    el.getAttribute('placeholder') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

/** The part of a box that this window shows. */
function clip({ x, y, w, h }: Box): Box | null {
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const right = Math.min(innerWidth, x + w);
  const bottom = Math.min(innerHeight, y + h);
  return right > left && bottom > top
    ? { x: left, y: top, w: right - left, h: bottom - top }
    : null;
}

async function look(ks: number[]): Promise<Seen[]> {
  return Promise.all(
    ks.map(async (k) => {
      const el = built?.element(k);
      if (el) {
        const r = el.getBoundingClientRect();
        return { box: clip({ x: r.left, y: r.top, w: r.width, h: r.height }), name: nameOf(el) };
      }
      const inner = inside.get(k);
      const seen = (await inner?.frame.look([k]))?.get(k);
      if (!inner || !seen) return { box: null, name: '' };
      const corner = cornerOf(inner.el);
      const box = seen.box && { ...seen.box, x: seen.box.x + corner.x, y: seen.box.y + corner.y };
      return { box: box && clip(box), name: seen.name };
    }),
  );
}

function cornerOf(el: HTMLIFrameElement) {
  const r = el.getBoundingClientRect();
  return { x: r.left + el.clientLeft, y: r.top + el.clientTop };
}

/** The deepest element at a place, also inside shadow roots. */
function elementAt(x: number, y: number): Element | null {
  let found = document.elementFromPoint(x, y);
  for (let at = found; at?.shadowRoot;) {
    at = at.shadowRoot.elementFromPoint(x, y);
    if (!at || at === found) break;
    found = at;
  }
  return found;
}

async function at(x: number, y: number): Promise<number | null> {
  const el = elementAt(x, y);
  if (!el) return null;
  const inner = inners.get(el);
  if (inner) {
    const corner = cornerOf(inner.el);
    const k = await inner.frame.at(x - corner.x, y - corner.y);
    if (k !== null) return k;
  }
  return built?.number(el) ?? null;
}

async function scroll(x: number, y: number, dx: number, dy: number): Promise<boolean> {
  let el = elementAt(x, y);
  const inner = el && inners.get(el);
  if (inner) {
    const corner = cornerOf(inner.el);
    if (await inner.frame.scroll(x - corner.x, y - corner.y, dx, dy)) return true;
  }
  for (; el; el = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null)) {
    const style = getComputedStyle(el);
    if (el !== document.scrollingElement && !/auto|scroll/.test(style.overflowX + style.overflowY))
      continue;
    const before = [el.scrollLeft, el.scrollTop];
    el.scrollBy({ left: dx, top: dy, behavior: 'instant' });
    if (el.scrollLeft !== before[0] || el.scrollTop !== before[1]) return true;
  }
  return false;
}

function answer(request: Request): Promise<unknown> | null {
  if (request.t === 'open') return open(request);
  if (request.t === 'look') return look(request.k);
  if (request.t === 'at') return at(request.x, request.y);
  if (request.t === 'scroll') return scroll(request.x, request.y, request.dx, request.dy);
  return null;
}

window.addEventListener('message', function start(event) {
  const [port] = event.ports;
  if (event.source !== window.parent || event.data !== READY || !port) return;
  window.removeEventListener('message', start);
  port.onmessage = ({ data }: MessageEvent<{ id: number; request: Request }>) => {
    void answer(data.request)
      ?.catch((error: unknown) => {
        console.error('A saved page could not be shown.', error);
        return null;
      })
      .then((result) => port.postMessage({ id: data.id, answer: result }));
  };
});
// Nothing in a saved page leads anywhere by itself.
for (const name of ['click', 'auxclick', 'submit', 'keydown'])
  window.addEventListener(name, (event) => event.preventDefault(), true);
window.parent.postMessage(READY, '*');
