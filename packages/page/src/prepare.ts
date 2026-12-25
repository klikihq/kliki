/**
 * Finishes a captured page inside the recorder: joins the copies of embedded pages,
 * and fetches the style sheets, pictures and fonts, which only the person's own
 * browser may be allowed to see. Runs outside of the page.
 */
import type { Captured } from './capture';
import { cleanPage } from './clean';
import { absolute, INCOMPLETE, onlyFonts } from './css';
import { PAGE_LIMITS, type CapturedNode } from './types';

/** Puts the copies of embedded pages in their places. */
export function joinFrames(page: CapturedNode, copies: Map<string, CapturedNode>): void {
  const look = (n: CapturedNode) => {
    const name = n.attributes?.rr_frame;
    const copy = typeof name === 'string' ? copies.get(name) : undefined;
    // Each is used once, so none can hold itself.
    if (copy && !n.frame) {
      n.frame = copy;
      copies.delete(name as string);
    }
    n.childNodes?.forEach(look);
    if (n.frame) look(n.frame);
  };
  look(page);
}

/**
 * Fetches the style sheets a page may show but not read, because they come from
 * another site. Runs where that is allowed.
 */
export async function fillSheets(
  page: CapturedNode,
  fetchText: (url: string) => Promise<string | null>,
): Promise<void> {
  const links: CapturedNode[] = [];
  const look = (n: CapturedNode) => {
    const a = n.attributes;
    if (
      n.tagName === 'link' &&
      (typeof a?._cssText !== 'string' || INCOMPLETE.test(a._cssText)) &&
      /stylesheet/i.test(String(a?.rel ?? ''))
    )
      links.push(n);
    n.childNodes?.forEach(look);
    if (n.frame) look(n.frame);
  };
  look(page);
  const read = async (url: string, depth: number): Promise<string | null> => {
    const css = await fetchText(url);
    if (css === null) return null;
    const parts: string[] = [];
    const rest = css.replace(
      /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi,
      (_, address: string, media: string) => {
        parts.push(address, media.trim());
        return '';
      },
    );
    const before: string[] = [];
    if (depth < 3)
      for (let i = 0; i < parts.length; i += 2) {
        const inner = await read(new URL(parts[i]!, url).href, depth + 1).catch(() => null);
        const media = parts[i + 1]!;
        if (inner)
          before.push(media && !/layer|supports/.test(media) ? `@media ${media}{${inner}}` : inner);
      }
    return [...before, absolute(rest, url)].join('\n');
  };
  await Promise.all(
    links.map(async (n) => {
      const css = await read(String(n.attributes?.href), 0).catch(() => null);
      if (css !== null) n.attributes!._cssText = css;
    }),
  );
}

export type Prepared = {
  /** What is sent, as JSON. */
  json: string;
  /** The files it shows, by their SHA-256. */
  files: Map<string, Uint8Array<ArrayBuffer>>;
};

/** Fetches one address. null if there is nothing. */
export type FetchBytes = (url: string) => Promise<Uint8Array<ArrayBuffer> | null>;

export async function preparePage(
  captured: Captured,
  frames: Map<string, Captured>,
  fetchBytes: FetchBytes,
): Promise<Prepared> {
  const { page, fonts, ...rest } = captured;
  const all = [...frames.values()];
  joinFrames(page, new Map([...frames].map(([name, f]) => [name, f.page])));
  await fillSheets(page, async (url) => {
    const bytes = await fetchBytes(url).catch(() => null);
    return bytes && new TextDecoder().decode(bytes);
  });
  const loaded = new Set([...fonts, ...all.flatMap((f) => f.fonts)]);
  const thin = (n: CapturedNode) => {
    if (typeof n.attributes?._cssText === 'string')
      n.attributes._cssText = onlyFonts(n.attributes._cssText, loaded);
    if (n.sheets) n.sheets = n.sheets.map((s) => onlyFonts(s, loaded));
    n.childNodes?.forEach(thin);
    if (n.frame) thin(n.frame);
  };
  thin(page);

  const wanted = new Set<string>();
  cleanPage(page, {
    ...rest,
    file: (url) => {
      if (/^https?:/.test(url) && wanted.size < PAGE_LIMITS.files) wanted.add(url);
      return null;
    },
  });
  const urls: Record<string, string> = {};
  const files: Prepared['files'] = new Map();
  const queue = [...wanted];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let url = queue.shift(); url; url = queue.shift()) {
        const bytes = await fetchBytes(url).catch(() => null);
        if (!bytes?.byteLength || bytes.byteLength > PAGE_LIMITS.fileBytes) continue;
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const hash = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
        urls[url] = hash;
        files.set(hash, bytes);
      }
    }),
  );
  return { json: JSON.stringify({ ...rest, page, files: urls }), files };
}
