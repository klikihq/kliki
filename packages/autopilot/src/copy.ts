/**
 * Copies the page itself beside its picture, so that texts in the demo can be changed later.
 * It follows the same rules as the picture: private details are covered before anything
 * leaves the page, and of what fields hold only the plan's own text is copied.
 */
import type { Captured } from '@kliki/page/capture';
import { preparePage, type FetchBytes, type Prepared } from '@kliki/page/prepare';
import type { BrowserContext, ElementHandle, Frame, Page } from 'playwright-core';
import { inPageScript } from '../dist/in-page.mjs';
import type { CopyOptions } from './in-page';
import { originOf, type Mask } from './page';

type CopyMask = Mask & { known: readonly string[] };
export type PageCopy = { captured: Captured; frames: Map<string, Captured> };

const COPY_MS = 10_000;
/** Embedded pages in embedded pages; advertisements go on for ever. */
const MAX_FRAMES = 20;

async function copyFrame(frame: Frame, mask: CopyMask, clicked: ElementHandle<Element> | null) {
  await frame.evaluate(inPageScript);
  try {
    const options: CopyOptions = {
      words: [...mask.words],
      known: mask.known.map((text) => text.trim()).filter(Boolean),
      parts: mask.parts.filter((p) => p.origin === originOf(frame)).map((p) => p.selector),
    };
    return await frame.evaluate(([o, el]) => window.__recorderCopy!.copy(o, el), [
      options,
      clicked,
    ] as const);
  } finally {
    await frame.evaluate(() => delete window.__recorderCopy).catch(() => undefined);
  }
}

/** The page as it is now. null if it can't be copied; the step then shows its picture. */
export async function copyPage(
  page: Page,
  mask: CopyMask,
  clicked: ElementHandle<Element> | null,
): Promise<PageCopy | null> {
  const work = async (): Promise<PageCopy> => {
    const main = page.mainFrame();
    const inMain = clicked && (await clicked.ownerFrame()) === main ? clicked : null;
    const frames = new Map<string, Captured>();
    const captured = await copyFrame(main, mask, inMain);
    const others = page.frames().filter((f) => f !== main && !f.isDetached());
    // Outer pages come first, because they say which of the inner ones they want.
    for (const frame of others.slice(0, MAX_FRAMES))
      try {
        const name = await (
          await frame.frameElement()
        ).evaluate((el) => {
          const box = el as HTMLIFrameElement;
          const wanted = box.__recorderFrame;
          delete box.__recorderFrame;
          return wanted ?? null;
        });
        if (name) frames.set(name, await copyFrame(frame, mask, null));
      } catch {
        // That part stays empty, and the editor says so.
      }
    return { captured, frames };
  };
  const copying = work();
  copying.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      copying,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), COPY_MS);
      }),
    ]);
  } catch (error) {
    console.warn(
      'Prompt recording, copying a page:',
      error instanceof Error ? error.message.split('\n')[0] : error,
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches what copied pages show, with the sign-in of the recording browser and through the
 * same guarded way out, so a page can't lead it to addresses of this server's own network.
 */
export function fileFetcher(context: BrowserContext): FetchBytes {
  const known = new Map<string, ReturnType<FetchBytes>>();
  return (url) => {
    let found = known.get(url);
    if (!found) {
      found = context.request.get(url, { timeout: 10_000, maxRedirects: 5 }).then(
        async (response) => {
          const bytes = response.ok() ? new Uint8Array(await response.body()) : null;
          await response.dispose();
          return bytes;
        },
        () => null,
      );
      known.set(url, found);
    }
    return found;
  };
}

export const prepareCopy = (copy: PageCopy, fetchBytes: FetchBytes): Promise<Prepared> =>
  preparePage(copy.captured, copy.frames, fetchBytes);
