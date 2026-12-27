import type { SavedPage } from '@kliki/page';
import { pagePicture } from '@kliki/page/picture';
import {
  localise,
  PLAYER_DATA_ID,
  withVariables,
  type PlayerData,
  type PlayerStep,
} from '@kliki/player';
import { DEMO_FILE_SCRIPT_ID } from '@kliki/schema';
import { apiErrorMessage } from '@/lib/api-errors';
import { FilmError, walk } from '../film';

/**
 * What a video or document is made of. It comes from the downloaded file: that holds the
 * latest saved draft, whole, without anything that was changed or hidden.
 */
type Files = Record<string, { type: string; data: string }>;
type FileData = {
  demo: { language: string };
  theme?: { logo?: { type: string; data: string } | null };
  images: Files;
  audio: Files;
  videos: Files;
  pages: Record<string, SavedPage>;
  pageFiles: Files;
};

export type Picture = { source: CanvasImageSource; width: number; height: number };
export type Clip = {
  seconds: number;
  /** The picture at a time. Times only go up. */
  at: (time: number) => Promise<CanvasImageSource | null>;
  sound: AudioBuffer | null;
  close: () => void;
};

export const address = (file: { type: string; data: string }) =>
  `data:${file.type};base64,${file.data}`;
export const bytes = (file: { data: string }) =>
  Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));

export async function loadDemo(demoId: string, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(`/api/demos/${demoId}/export`, { signal });
  } catch (error) {
    signal.throwIfAborted();
    throw new FilmError(error instanceof FilmError ? error.key : 'common.errorOffline');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new FilmError(apiErrorMessage(body.error));
  }
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  const read = (id: string) => JSON.parse(page.getElementById(id)!.textContent!) as unknown;
  const file = read(DEMO_FILE_SCRIPT_ID) as FileData;
  return { data: read(PLAYER_DATA_ID) as PlayerData, file, language: file.demo.language };
}

export type Demo = Awaited<ReturnType<typeof loadDemo>>;

/** The demo in one language, as it was written: {{names}} are still in the texts. */
export const translated = (demo: Demo, code: string | null): Demo => ({
  ...demo,
  language: code || demo.language,
  data: localise(
    demo.data,
    demo.data.languages?.find((l) => l.code === code),
  ),
});

/** The demo in one language, with the fallbacks of its variables in the texts. */
export function inLanguage(demo: Demo, code: string | null): Demo {
  const { data } = translated(demo, code);
  const text = (s: string) => withVariables(s, data.variables ?? {});
  return {
    ...demo,
    language: code ?? demo.language,
    data: {
      ...data,
      title: text(data.title),
      steps: data.steps.map((s) => ({
        ...s,
        caption: text(s.caption),
        ...(s.heading ? { heading: text(s.heading) } : {}),
      })),
      end: { ...data.end, message: text(data.end.message) },
    },
  };
}

export const idOf = (src: string) => src.replace(/^ref:/, '');

export async function pictureOf(demo: Demo, step: PlayerStep): Promise<Picture | null> {
  if (step.page) {
    const page = demo.file.pages[idOf(step.page.src)];
    if (!page) return null;
    const files = demo.file.pageFiles;
    try {
      const source = await pagePicture(page, (id) => (files[id] ? address(files[id]) : 'data:,'));
      return { source, width: page.width, height: page.height };
    } catch {
      throw new FilmError('exports.pageFailed');
    }
  }
  const found = step.image && demo.file.images[idOf(step.image.src)];
  if (!found) return null;
  const source = await createImageBitmap(new Blob([bytes(found)], { type: found.type }));
  return { source, width: source.width, height: source.height };
}

/** Any sound this app stores, at the rate a video needs. */
export async function soundOf(data: Uint8Array<ArrayBuffer>): Promise<AudioBuffer> {
  return new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(data.buffer);
}
export const SAMPLE_RATE = 48_000;

export const voiceOf = async (demo: Demo, step: PlayerStep) => {
  const found = step.voice && demo.file.audio[idOf(step.voice.src)];
  return found ? soundOf(bytes(found)) : null;
};

export async function clipOf(demo: Demo, step: PlayerStep, withSound: boolean) {
  const found = step.video && demo.file.videos[idOf(step.video.src)];
  if (!found || !step.video) return null;
  const m = await import('mediabunny');
  const data = bytes(found);
  const input = new m.Input({ source: new m.BufferSource(data), formats: [m.MP4] });
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) throw new FilmError('film.unreadable');
  const pictures = walk(new m.CanvasSink(track, { poolSize: 4 }).canvases());
  const clip: Clip = {
    seconds: step.video.seconds,
    at: (time) => pictures.at(time),
    // Like in the demo: a voiceover replaces the sound of the clip.
    sound: withSound && step.video.sound && !step.voice ? await soundOf(data.slice()) : null,
    close: () => {
      pictures.close();
      input.dispose();
    },
  };
  return clip;
}
