/** Shows a saved web page in place of a picture. */
import { editPage, PageFrame, placeOf, type PageScript, type SavedPage } from '@kliki/page';
import type { PlayerWebPage } from './types';

export type Place = { x: number; y: number; w: number; h: number };
export type WebPageView = {
  node: HTMLElement;
  /** True once it can be shown; false if it couldn't be fetched. */
  done: Promise<boolean>;
  /** Fits it into a stage of this width. */
  fit(width: number): void;
  /** Where one of its spots was when last looked at, in percent. null when out of view. */
  place(k: number): Place | null;
  /** The words of a spot, for people who can't see it. */
  nameOf(k: number): string;
  /** Scrolls what is at this place (in percent). False if there is nothing left to scroll. */
  scroll(x: number, y: number, dx: number, dy: number): Promise<boolean>;
};

export function openWebPage(
  host: HTMLElement,
  page: PlayerWebPage,
  files: Record<string, string>,
  script: PageScript,
  /** The elements whose places will be asked for. */
  spots: number[],
): WebPageView {
  const node = document.createElement('div');
  node.className = 'kp-web';
  node.setAttribute('aria-hidden', 'true');
  const frame = document.createElement('iframe');
  frame.tabIndex = -1;
  frame.style.width = `${page.width}px`;
  frame.style.height = `${page.height}px`;
  node.append(frame);
  // In place at once, so nothing has to move it later.
  host.append(node);
  let inner: PageFrame | null = null;
  let seen = new Map<number, { place: Place | null; name: string }>();

  async function look() {
    const found = await inner!.look(spots);
    seen = new Map([...found].map(([k, s]) => [k, { place: placeOf(page, s.box), name: s.name }]));
  }
  async function open(): Promise<boolean> {
    let saved = page.data;
    if (!saved) {
      const response = await fetch(page.src);
      if (!response.ok) throw new Error(String(response.status));
      saved = (await response.json()) as SavedPage;
    }
    inner = new PageFrame(frame, script, files, saved.quirks);
    if (!(await inner.open(editPage(saved, page.edits ?? [])))) return false;
    await look();
    return true;
  }

  return {
    node,
    done: open().catch((error: unknown) => {
      console.error('A saved page could not be shown.', error);
      return false;
    }),
    fit(width) {
      frame.style.transform = `scale(${width / page.width})`;
    },
    place: (k) => seen.get(k)?.place ?? null,
    nameOf: (k) => seen.get(k)?.name ?? '',
    async scroll(x, y, dx, dy) {
      const moved = await inner?.scroll((x / 100) * page.width, (y / 100) * page.height, dx, dy);
      if (moved) await look();
      return !!moved;
    },
  };
}
