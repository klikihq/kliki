import {
  addSamples,
  editPage,
  fieldAt,
  sameElement,
  textsOf,
  writeIn,
  writtenIn,
  type SavedPage,
} from '@kliki/page';
import { direction, type PlayerStep } from '@kliki/player';
import { fingerprint } from '@kliki/schema';
import { BOARD_LIMITS, type Board } from '@kliki/studio/board';
import {
  lookAt,
  typedIn,
  type Entry,
  type Facts,
  type Found,
  type Material,
  type Moving,
  type Pixels,
  type ScreenFacts,
  type StepAbout,
  type Still,
  type Stereo,
} from '@kliki/studio';
import { FilmError } from '../film';
import {
  address,
  bytes,
  clipOf,
  idOf,
  pictureOf,
  soundOf,
  type Demo,
  type Picture,
} from '../exports/source';

/** Turns a demo into what the video engine works with. */

const typesOf = (entry: Entry | undefined) => entry && { to: entry.to, known: entry.letters > 0 };
export const stepsAbout = (demo: Demo, facts?: DemoFacts): StepAbout[] =>
  demo.data.steps.map((s) => ({
    id: s.id,
    types: typesOf(facts?.entry(s.id)),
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
function dots(picture: Picture): number[] {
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

/** Shows other text in fields, as it was typed for this video, and wherever it was shown after. */
export function withTyped(demo: Demo, facts: Facts, scenes: Board['scenes']): Demo {
  const pages = { ...demo.file.pages };
  let { steps } = demo.data;
  for (const s of scenes) {
    const text = s.typed.trim();
    const entry = s.shot === 'type' && s.step && text ? facts.entry(s.step) : undefined;
    const from = steps.findIndex((x) => x.id === entry?.to);
    if (!entry || entry.k === null || from < 0) continue;
    const first = pages[idOf(steps[from]!.page?.src ?? '')];
    if (!first) continue;
    const old = writtenIn(first, entry.k).trim();
    steps = steps.map((step, i) => {
      const page = step.page && pages[idOf(step.page.src)];
      if (!step.page || !page || i < from) return step;
      const again = (
        old.length > 3
          ? textsOf(page).filter((t) => t.type === 'text' && t.text.trim() === old)
          : []
      ).flatMap((t) =>
        t.type === 'text' ? [{ type: 'text' as const, k: t.k, n: t.n, text }] : [],
      );
      if (i > from && !again.length) return step;
      const id = `${idOf(step.page.src)}-typed-${step.id}`;
      const said = editPage(page, again);
      pages[id] = i === from ? writeIn(said, entry.k!, text) : said;
      return { ...step, page: { ...step.page, src: `ref:${id}` } };
    });
  }
  return steps === demo.data.steps
    ? demo
    : { ...demo, data: { ...demo.data, steps }, file: { ...demo.file, pages } };
}

/** The pixels of a place on a picture. */
function pixels(picture: Picture, b: { x: number; y: number; w: number; h: number }): Pixels {
  const canvas = document.createElement('canvas');
  const [W, H] = [picture.width, picture.height];
  canvas.width = Math.max(1, Math.round(b.w * W));
  canvas.height = Math.max(1, Math.round(b.h * H));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture.source, -Math.round(b.x * W), -Math.round(b.y * H));
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export type DemoFacts = Facts & {
  /** What can be pointed at on a saved page. */
  found: (step: string) => Found | undefined;
  /** What can be read on a saved page. */
  words: (step: string) => string;
};
const clickedOn = (s: PlayerStep) => !!s.hotspot && s.hotspot.style !== 'spotlight';
/** So many pages are opened at the same time. */
const AT_ONCE = 4;

/** Looks through the demo once, so the timing can be worked out without waiting. */
export async function factsOf(demo: Demo, signal?: AbortSignal): Promise<DemoFacts> {
  const steps = new Map(demo.data.steps.map((s) => [s.id, s]));
  const screens = new Map<string, ScreenFacts>();
  const thumbs = new Map<string, number[] | null>();
  const words = new Map<string, Set<string>>();
  const entries = new Map<string, Entry>();
  const rtl = direction(demo.language) === 'rtl';
  let before: { step: PlayerStep; picture: Picture } | null = null;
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
    else {
      const picture = await pictureOf(demo, s);
      if (!picture) continue;
      thumbs.set(s.id, dots(picture));
      const was: { step: PlayerStep; picture: Picture } | null = before;
      before = { step: s, picture };
      const field = was && clickedOn(was.step) ? screens.get(was.step.id)!.spot : null;
      if (!was || !field || field.w < 0.1 || field.h > 0.5) continue;
      const alike = was.picture.width === picture.width && was.picture.height === picture.height;
      const typed = alike && typedIn(pixels(was.picture, field), pixels(picture, field), rtl);
      if (typed)
        entries.set(was.step.id, {
          to: s.id,
          field,
          k: null,
          letters: typed.lines.reduce((n, l) => n + l.stops.length, 0),
          send: null,
        });
    }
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
  const { steps: all } = demo.data;
  all.forEach((s, i) => {
    const next = all[i + 1];
    const [from, to] = [pageOf(demo, s), pageOf(demo, next)];
    const k = s.hotspot?.k;
    if (!from || !to || !clickedOn(s) || typeof k !== 'number') return;
    const field = fieldAt(from, k);
    const there = field === null ? null : sameElement(from, field, to);
    if (there === null || fieldAt(to, there) !== there) return;
    const text = writtenIn(to, there).trim();
    const was = writtenIn(from, field!).trim();
    entries.set(s.id, {
      to: next!.id,
      field: screens.get(s.id)!.spot!,
      k: there,
      // Recorders leave out what somebody wrote, unless they know it may be shown.
      letters: text.length > was.length ? text.length : 0,
      send: null,
    });
  });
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
  for (const [id, entry] of entries) {
    if (!same(id, entry.to)) {
      entries.delete(id);
      continue;
    }
    // Clicking the next field doesn't send anything.
    const next = steps.get(entry.to)!;
    const spot = screens.get(entry.to)!.spot;
    const page = pageOf(demo, next);
    const field = page && typeof next.hotspot?.k === 'number' && fieldAt(page, next.hotspot.k);
    if (!spot || !clickedOn(next) || typeof field === 'number' || entries.has(entry.to)) continue;
    const [x, y] = [spot.x + spot.w / 2, spot.y + spot.h / 2];
    const f = entry.field;
    const inside = spot.w >= f.w * 0.6 && x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h;
    if (!inside && spot.w * spot.h < 0.1) entry.send = spot;
  }
  return {
    screen: (id) => screens.get(id),
    found: (id) => found.get(id),
    cards: (id) => found.get(id)?.groups[0],
    words: (id) => [...(words.get(id) ?? [])].join('\n'),
    same,
    entry: (id) => entries.get(id),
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
