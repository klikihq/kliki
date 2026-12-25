/**
 * The outside of a frame that shows a saved page. The frame is a closed box: it has an
 * origin of its own, so nothing in it can reach the app, and its policy allows one
 * script, our own (`agent.ts`). The two talk through a message channel, and what
 * comes out of the box is checked before it is used.
 */
import { filesOf } from './files';
import type { SavedPage } from './types';

export const FRAME_SANDBOX = 'allow-scripts';
export const READY = 'page-ready';

/** Our script for the inside: by address, or as text with its hash where there is no server. */
export type PageScript = { src: string } | { text: string; hash: string };
/** In pixels, counted from the corner of the page's window. */
export type Box = { x: number; y: number; w: number; h: number };
export type Seen = { box: Box | null; name: string };

export type Request =
  | { t: 'open'; page: SavedPage; files: Record<string, string>; script: PageScript }
  | { t: 'look'; k: number[] }
  | { t: 'at'; x: number; y: number }
  | { t: 'scroll'; x: number; y: number; dx: number; dy: number };

const LOAD_MS = 15_000;
const ANSWER_MS = 5_000;

const attribute = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The empty document our script starts in. */
function shell(script: PageScript, sources: string[], quirks: boolean): string {
  const allowed = 'src' in script ? script.src.split(/[?#]/)[0] : `'${script.hash}'`;
  const policy = [
    "default-src 'none'",
    `script-src ${allowed}`,
    `img-src data: ${sources.join(' ')}`,
    `font-src data: ${sources.join(' ')}`,
    // Embedded pages, each in a box like this one.
    'frame-src data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  const tag =
    'src' in script
      ? `<script src="${attribute(script.src)}"></script>`
      : `<script>${script.text}</script>`;
  return `${quirks ? '' : '<!doctype html>'}<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${attribute(policy)}">${tag}`;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function readSeen(value: unknown): Seen {
  const v = (value ?? {}) as { box?: Partial<Box> | null; name?: unknown };
  const b = v.box;
  return {
    box:
      b && finite(b.x) && finite(b.y) && finite(b.w) && finite(b.h) && b.w > 0 && b.h > 0
        ? { x: b.x, y: b.y, w: b.w, h: b.h }
        : null,
    name: typeof v.name === 'string' ? v.name.slice(0, 120) : '',
  };
}

export class PageFrame {
  private readonly port: Promise<MessagePort>;
  private readonly waiting = new Map<number, (answer: unknown) => void>();
  private last = 0;

  /** The frame must be in the document, and stay where it is: moving a frame empties it. */
  constructor(
    frame: HTMLIFrameElement,
    private readonly script: PageScript,
    private readonly files: Record<string, string>,
    quirks: boolean,
  ) {
    const sources = new Set<string>();
    for (const address of Object.values(files))
      if (/^https?:/.test(address)) sources.add(new URL(address).origin);
    this.port = new Promise((resolve, reject) => {
      const onMessage = (event: MessageEvent) => {
        // Its origin is "null", as for any closed box, so it is known by its window.
        if (event.source !== frame.contentWindow || event.data !== READY) return;
        stop();
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }: MessageEvent<{ id?: unknown; answer?: unknown }>) => {
          const id = data?.id;
          if (typeof id !== 'number') return;
          this.waiting.get(id)?.(data.answer);
          this.waiting.delete(id);
        };
        frame.contentWindow!.postMessage(READY, '*', [port2]);
        resolve(port1);
      };
      const timer = setTimeout(() => {
        stop();
        reject(new Error('The frame did not start.'));
      }, LOAD_MS);
      const stop = () => {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
      };
      window.addEventListener('message', onMessage);
    });
    this.port.catch(() => undefined);
    for (const name of ['srcdoc', 'allow', 'name']) frame.removeAttribute(name);
    frame.setAttribute('sandbox', FRAME_SANDBOX);
    frame.src = `data:text/html;charset=utf-8,${encodeURIComponent(shell(script, [...sources], quirks))}`;
  }

  private async ask(request: Request, patience = ANSWER_MS): Promise<unknown> {
    const port = await this.port;
    const id = (this.last += 1);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        resolve(null);
      }, patience);
      this.waiting.set(id, (answer) => {
        clearTimeout(timer);
        resolve(answer);
      });
      port.postMessage({ id, request });
    });
  }

  /** Shows a page. Can be called again, with changes. Resolves when its pictures are there. */
  async open(page: SavedPage): Promise<boolean> {
    const files: Record<string, string> = {};
    for (const id of filesOf(page)) if (this.files[id]) files[id] = this.files[id];
    return (await this.ask({ t: 'open', page, files, script: this.script }, LOAD_MS)) === true;
  }
  /** Where elements are now, and what they say. */
  async look(k: number[]): Promise<Map<number, Seen>> {
    if (!k.length) return new Map();
    const answer = await this.ask({ t: 'look', k });
    return new Map(k.map((n, i) => [n, readSeen(Array.isArray(answer) ? answer[i] : null)]));
  }
  /** The element at a place. */
  async at(x: number, y: number): Promise<number | null> {
    const answer = await this.ask({ t: 'at', x, y });
    return Number.isInteger(answer) ? (answer as number) : null;
  }
  /** Scrolls what is at a place. False if there is nothing left to scroll. */
  async scroll(x: number, y: number, dx: number, dy: number): Promise<boolean> {
    return (await this.ask({ t: 'scroll', x, y, dx, dy })) === true;
  }
}

/** From pixels to percent of the page's window. null when it isn't in view. */
export function placeOf(page: { width: number; height: number }, box: Box | null) {
  if (!box) return null;
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  const right = Math.min(page.width, box.x + box.w);
  const bottom = Math.min(page.height, box.y + box.h);
  if (right - left < 1 || bottom - top < 1) return null;
  return {
    x: (left / page.width) * 100,
    y: (top / page.height) * 100,
    w: ((right - left) / page.width) * 100,
    h: ((bottom - top) / page.height) * 100,
  };
}
