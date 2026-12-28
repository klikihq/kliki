import { addSamples, editPage, sameElement, textsOf, type SavedPage } from '@kliki/page';
import { direction, type PlayerStep } from '@kliki/player';
import { fingerprint } from '@kliki/schema';
import { BOARD_LIMITS, type Board } from '@kliki/studio/board';
import {
  lookAt,
  type Facts,
  type Found,
  type Material,
  type Moving,
  type ScreenFacts,
  type StepAbout,
  type Still,
  type Stereo,
} from '@kliki/studio';
import { FilmError } from '../film';
import { address, bytes, clipOf, idOf, pictureOf, soundOf, type Demo } from '../exports/source';

/** Turns a demo into what the video engine works with. */

export const stepsAbout = (demo: Demo, facts?: DemoFacts): StepAbout[] =>
  demo.data.steps.map((s) => ({
    id: s.id,
    screen: !!(s.image || s.page),
    chapter: s.kind === 'chapter',
    heading: s.heading ?? '',
    caption: s.caption,
    spot: !!s.hotspot,
    clicked: !!s.hotspot && s.hotspot.style !== 'spotlight',
    cards: facts?.cards?.(s.id)?.map((c) => c.name),
    page: !!s.page && !!demo.file.pages[idOf(s.page.src)],
    voice: s.voice?.src
      ? {
          text: s.voice.text.slice(0, BOARD_LIMITS.voiceText),
          assetId: idOf(s.voice.src),
          seconds: s.voice.seconds,
          from: fingerprint(s.voice.text.slice(0, BOARD_LIMITS.voiceText).trim()),
        }
      : null,
  }));

/** The voice recordings the demo has, in every language, and whether AI made them. */
export const demoSounds = (demo: Demo): Record<string, boolean> =>
  Object.fromEntries(
    demo.data.steps
      .flatMap((s) => (s.voice ? [s.voice, ...Object.values(s.voice.langs ?? {})] : []))
      .filter((v) => v.src)
      .map((v) => [idOf(v.src), !!v.ai]),
  );

const pageOf = (demo: Demo, step: PlayerStep | undefined): SavedPage | null =>
  (step?.page && demo.file.pages[idOf(step.page.src)]) || null;

/** What each screen looks like, in short, to notice when it was recorded again. */
export const marksOf = (demo: Demo): Record<string, string> =>
  Object.fromEntries(
    demo.data.steps.flatMap((s) => {
      const page = pageOf(demo, s);
      if (page) {
        const words = textsOf(page).map((t) => `${t.k} ${t.text}`);
        return [[s.id, fingerprint(`${page.width} ${page.height}\n${words.join('\n')}`)]];
      }
      return s.image ? [[s.id, idOf(s.image.src)]] : [];
    }),
  );

/** The demo with invented data on the screens it was made for. */
export function withSamples(demo: Demo, samples: Board['samples']): Demo {
  if (!samples || !Object.keys(samples).length) return demo;
  const marks = marksOf(demo);
  const pages = { ...demo.file.pages };
  let some = false;
  const steps = demo.data.steps.map((s) => {
    const mine = samples[s.id];
    const page = pageOf(demo, s);
    if (!mine || !page || !s.page || mine.mark !== marks[s.id]) return s;
    some = true;
    const id = `${idOf(s.page.src)}-${s.id}`;
    const said = mine.texts.map((t) => ({ type: 'text' as const, ...t }));
    pages[id] = addSamples(editPage(page, said), mine.tables, demo.data.theme.color);
    return { ...s, page: { ...s.page, src: `ref:${id}` } };
  });
  return some ? { ...demo, data: { ...demo.data, steps }, file: { ...demo.file, pages } } : demo;
}

/** A picture in a few gray dots, to see whether two show the same. */
async function dots(demo: Demo, step: PlayerStep): Promise<number[] | null> {
  const picture = await pictureOf(demo, step);
  if (!picture) return null;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [40, 28];
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture.source, 0, 0, 40, 28);
  const { data } = ctx.getImageData(0, 0, 40, 28);
  return Array.from(
    { length: 40 * 28 },
    (_, i) => (data[i * 4]! + data[i * 4 + 1]! * 2 + data[i * 4 + 2]!) / 1024,
  );
}

const wordsOf = (page: SavedPage) =>
  new Set(
    textsOf(page).flatMap((t) => (t.type === 'text' ? [t.text.replace(/\s+/g, ' ').trim()] : [])),
  );

/** What stands in a field. */
function valueOf(page: SavedPage, k: number): string | null {
  const mine = textsOf(page).filter((t) => t.k === k);
  const value = mine.find((t) => t.type === 'label' && t.name === 'value')?.text;
  return (
    value ??
    mine
      .filter((t) => t.type === 'text')
      .map((t) => t.text)
      .join('')
  );
}
const FIELDS = new Set(['input', 'textarea']);
function tagOf(page: SavedPage, k: number): string {
  const look = (node: SavedPage['root']): string => {
    if (node.k === k) return node.tag;
    for (const c of [...(node.children ?? []), ...(node.shadow ?? [])])
      if (typeof c !== 'string') {
        const found = look(c);
        if (found) return found;
      }
    return node.frame ? look(node.frame) : '';
  };
  return look(page.root);
}

export type DemoFacts = Facts & {
  /** What can be pointed at on a saved page. */
  found: (step: string) => Found | undefined;
  /** What can be read on a saved page. */
  words: (step: string) => string;
};
/** So many pages are opened at the same time. */
const AT_ONCE = 4;

/** Looks through the demo once, so the timing can be worked out without waiting. */
export async function factsOf(demo: Demo, signal?: AbortSignal): Promise<DemoFacts> {
  const steps = new Map(demo.data.steps.map((s) => [s.id, s]));
  const screens = new Map<string, ScreenFacts>();
  const thumbs = new Map<string, number[] | null>();
  const words = new Map<string, Set<string>>();
  for (const s of demo.data.steps) {
    signal?.throwIfAborted();
    const page = pageOf(demo, s);
    const size = page ?? s.image;
    if (!size) continue;
    const h = s.hotspot;
    screens.set(s.id, {
      width: size.width,
      height: size.height,
      spot: h && { x: h.x / 100, y: h.y / 100, w: h.w / 100, h: h.h / 100 },
      clip: s.video?.seconds ?? 0,
    });
    if (page) words.set(s.id, wordsOf(page));
    else thumbs.set(s.id, await dots(demo, s));
  }
  const found = new Map<string, Found>();
  const files = demo.file.pageFiles;
  const file = (id: string) => (files[id] ? address(files[id]) : 'data:,');
  const waiting = demo.data.steps.filter((s) => words.has(s.id));
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let s = waiting.shift(); s; s = waiting.shift()) {
        signal?.throwIfAborted();
        const about = {
          spot: screens.get(s.id)!.spot,
          words: `${s.heading ?? ''} ${s.caption}`,
        };
        // A page that can't be looked through is shown as it is.
        const got = await lookAt(pageOf(demo, s)!, file, about).catch(() => null);
        if (got) found.set(s.id, got);
      }
    }),
  );
  const memory = new Map<string, boolean>();
  const same = (a: string, b: string): boolean => {
    const key = `${a} ${b}`;
    const have = memory.get(key);
    if (have !== undefined) return have;
    const [x, y] = [screens.get(a), screens.get(b)];
    let alike = !!x && !!y && x.width === y.width && x.height === y.height;
    if (alike) {
      const [p, q] = [words.get(a), words.get(b)];
      const [d, e] = [thumbs.get(a), thumbs.get(b)];
      if (p && q) {
        const both = [...p].filter((w) => q.has(w)).length;
        const least = Math.min(p.size, q.size);
        alike =
          both / Math.max(1, p.size + q.size - both) > 0.72 ||
          // A list that was filtered, or a page with a menu opened.
          (both / Math.max(1, least) > 0.9 && least > Math.max(p.size, q.size) * 0.35);
      } else
        alike = !!d && !!e && d.reduce((n, v, i) => n + Math.abs(v - e[i]!), 0) / d.length < 0.035;
    }
    memory.set(key, alike);
    return alike;
  };
  return {
    screen: (id) => screens.get(id),
    found: (id) => found.get(id),
    cards: (id) => found.get(id)?.groups[0],
    words: (id) => [...(words.get(id) ?? [])].join('\n'),
    same,
    typed: (a, b) => {
      const [from, to] = [pageOf(demo, steps.get(a)), pageOf(demo, steps.get(b))];
      const k = steps.get(a)?.hotspot?.k;
      if (!from || !to || typeof k !== 'number' || !FIELDS.has(tagOf(from, k)) || !same(a, b))
        return 0;
      const there = sameElement(from, k, to);
      if (there === null) return 0;
      const [before, after] = [valueOf(from, k) ?? '', valueOf(to, there) ?? ''];
      return after.length > before.length ? after.length : 0;
    },
  };
}

/** The font of the theme. The plain one is ours, so a video looks the same on every computer. */
export function fontOf(theme: string): string {
  if (!theme.startsWith('ui-sans-serif')) return theme;
  const ours = getComputedStyle(document.documentElement)
    .getPropertyValue('--font-geist-sans')
    .trim();
  return ours ? `${ours}, ${theme}` : theme;
}

export async function stillOf(blob: Blob): Promise<Still> {
  try {
    const source = await createImageBitmap(blob);
    return { source, width: source.width, height: source.height, sharp: false };
  } catch {
    // Browsers make no bitmap of an SVG file.
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    try {
      await image.decode();
    } catch {
      throw new FilmError('video.errors.logo');
    } finally {
      URL.revokeObjectURL(image.src);
    }
    const [width, height] = [image.naturalWidth || 400, image.naturalHeight || 400];
    return { source: image, width, height, sharp: true };
  }
}

export async function ownLogo(demo: Demo): Promise<Still | null> {
  const logo = demo.file.theme?.logo;
  return logo ? stillOf(new Blob([bytes(logo)], { type: logo.type })).catch(() => null) : null;
}

/** Pictures that were drawn a moment ago are often needed again. */
const KEPT = 6;

export async function materialOf(
  demo: Demo,
  facts: Facts,
  more: {
    logos: Still[];
    ai: (assetId: string) => boolean;
    camera?: (() => Promise<Moving>) | undefined;
  },
): Promise<Material> {
  const steps = new Map(demo.data.steps.map((s) => [s.id, s]));
  const { theme, labels, settings } = demo.data;
  const font = fontOf(theme.font);
  await Promise.all(
    [600, 700, 800].map((w) => document.fonts.load(`${w} 40px ${font}`, 'Aa').catch(() => [])),
  );
  const files = demo.file.pageFiles;
  const file = (id: string) => (files[id] ? address(files[id]) : 'data:,');
  const pictures = new Map<string, Promise<Still | null>>();
  const images = new Map<string, Promise<Still | null>>();
  return {
    ...(more.camera ? { camera: more.camera } : {}),
    image: (id) => {
      const have = images.get(id);
      if (have) return have;
      // A logo that can't be read is left out.
      const got = fetch(`/api/assets/${id}/picture`)
        .then(async (r) => (r.ok ? stillOf(await r.blob()) : null))
        .catch(() => null);
      images.set(id, got);
      return got;
    },
    color: theme.color,
    font,
    rtl: direction(demo.language) === 'rtl',
    phone: settings.frame === 'phone',
    aiNote: labels.aiVoice,
    logos: more.logos,
    ai: more.ai,
    screen: facts.screen,
    picture: (id) => {
      const have = pictures.get(id);
      if (have) return have;
      const step = steps.get(id);
      const made = step
        ? pictureOf(demo, step).then((p) => p && { ...p, sharp: !!step.page })
        : Promise.resolve(null);
      made.catch(() => pictures.delete(id));
      pictures.set(id, made);
      if (pictures.size > KEPT) pictures.delete(pictures.keys().next().value!);
      return made;
    },
    page: (id) => {
      const page = pageOf(demo, steps.get(id));
      return page && { page, file };
    },
    clip: async (id) => {
      const step = steps.get(id);
      return step ? clipOf(demo, step, false) : null;
    },
  };
}

const stereo = (sound: AudioBuffer): Stereo => {
  const left = sound.getChannelData(0);
  return [left, sound.numberOfChannels > 1 ? sound.getChannelData(1) : left];
};

export async function clipSound(demo: Demo, id: string): Promise<Stereo | null> {
  const step = demo.data.steps.find((s) => s.id === id);
  if (!step?.video?.sound) return null;
  const found = demo.file.videos[idOf(step.video.src)];
  return found ? stereo(await soundOf(bytes(found))) : null;
}

export async function voiceSound(demoId: string, assetId: string): Promise<Stereo> {
  const response = await fetch(`/api/demos/${demoId}/storyboard?sound=${assetId}`);
  if (!response.ok) throw new FilmError('video.errors.voice');
  return stereo(await soundOf(new Uint8Array(await response.arrayBuffer())));
}

const MUSIC_BYTES = 40 * 1024 * 1024;
export async function musicFrom(file: File): Promise<Stereo> {
  if (file.size > MUSIC_BYTES) throw new FilmError('video.errors.musicSize');
  try {
    return stereo(await soundOf(new Uint8Array(await file.arrayBuffer())));
  } catch {
    throw new FilmError('video.errors.music');
  }
}
