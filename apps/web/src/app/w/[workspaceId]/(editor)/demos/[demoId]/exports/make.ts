import type { PlayerStep } from '@kliki/player';
import { AI_COMMENT } from '@/lib/ai-comment';
import { FilmError, filmTools } from '../film';
import { fileOfCanvas } from '../canvas-file';
import { Painter } from './paint';
import { writePdf, type PdfPage } from './pdf';
import {
  clipOf,
  inLanguage,
  loadDemo,
  pictureOf,
  SAMPLE_RATE,
  voiceOf,
  type Demo,
  type Picture,
} from './source';

export type MadeFormat = 'mp4' | 'gif' | 'pdf';
export const speeds = { quick: 1.4, normal: 1, slow: 0.7 } as const;
export type Speed = keyof typeof speeds;
export type MakeOptions = {
  /** Code of a translation; null = as it was written. */
  language: string | null;
  /** For videos and GIFs. */
  speed: Speed;
  signal: AbortSignal;
  onProgress: (part: number) => void;
};

const FPS = 25;
const GIF_FPS = 8;
/** One round of a pulse, in seconds. */
const BEAT = 1.4;
const FADE = 0.24;
const END_SECONDS = 2.5;

/** How long somebody needs to find the place on the screen and read what a step says. */
export function readingSeconds(text: string, speed: Speed, afterClip = false): number {
  // About 20 letters a second, as in subtitles.
  const needed = Math.max(afterClip ? 1.5 : 2.5, 1 + text.length / 20);
  return Math.min(20, needed / speeds[speed]);
}

/** The size of the result: the shape of the first picture, which most of the others share. */
export function frameSize(
  pictures: { width: number; height: number }[],
  phone: boolean,
  longest: number,
) {
  const upright = pictures[0] && pictures[0].height > pictures[0].width;
  const first = !pictures[0] || (phone && upright) ? { width: 16, height: 9 } : pictures[0];
  // Very long or flat pictures would make a strip.
  const shape = Math.min(2.4, Math.max(0.5, first.width / first.height));
  const even = (n: number) => Math.round(n / 2) * 2;
  return shape >= 1
    ? { width: even(longest), height: even(longest / shape) }
    : { width: even(longest * shape), height: even(longest) };
}

/** Waits a moment, so the page stays usable while this goes on. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

async function painterFor(demo: Demo, longest: number) {
  const { steps, settings } = demo.data;
  const first = steps.find((s) => s.kind !== 'chapter');
  const picture = first && (await pictureOf(demo, first));
  const size = frameSize(picture ? [picture] : [], settings.frame === 'phone', longest);
  return new Painter(demo.data, size.width, size.height, demo.language);
}

export async function makeExport(
  demoId: string,
  format: MadeFormat,
  options: MakeOptions,
): Promise<Blob> {
  const loaded = await loadDemo(demoId, options.signal);
  const demo = inLanguage(loaded, options.language);
  if (!demo.data.steps.length) throw new FilmError('exports.empty');
  if (format === 'pdf') return makePdf(demo, options);
  return format === 'gif' ? makeGif(demo, options) : makeMp4(demo, options);
}

async function makePdf(demo: Demo, { signal, onProgress }: MakeOptions): Promise<Blob> {
  const painter = await painterFor(demo, 1600);
  const pages: PdfPage[] = [];
  const { steps } = demo.data;
  const add = async () => {
    const blob = fileOfCanvas(painter.canvas, 'image/jpeg', 0.9);
    pages.push({
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      width: painter.width,
      height: painter.height,
    });
  };
  for (const [i, step] of steps.entries()) {
    signal.throwIfAborted();
    painter.step(step, await pictureOf(demo, step), { pointing: true, beat: 0.4 });
    await add();
    onProgress((i + 1) / (steps.length + 1));
  }
  painter.end();
  await add();
  return writePdf(pages, demo.data.title, demo.language);
}

async function makeGif(demo: Demo, { speed, signal, onProgress }: MakeOptions): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const painter = await painterFor(demo, 800);
  const gif = GIFEncoder();
  const { steps } = demo.data;
  const add = (seconds: number) => {
    const { data } = painter.ctx.getImageData(0, 0, painter.width, painter.height);
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), painter.width, painter.height, {
      palette,
      delay: Math.round(seconds * 1000),
    });
  };
  for (const [i, step] of steps.entries()) {
    const picture = await pictureOf(demo, step);
    const clip = await clipOf(demo, step, false);
    try {
      const count = clip ? Math.ceil(clip.seconds * GIF_FPS) : 0;
      for (let n = 0; n < count; n++) {
        signal.throwIfAborted();
        painter.step(step, picture, {
          moving: await clip!.at(n / GIF_FPS),
          pointing: false,
          beat: 0,
        });
        add(1 / GIF_FPS);
        onProgress((i + n / count) / steps.length);
        await breathe();
      }
    } finally {
      clip?.close();
    }
    signal.throwIfAborted();
    painter.step(step, picture, { pointing: true, beat: 0.4 });
    add(readingSeconds(step.caption, speed, !!clip));
    onProgress((i + 1) / steps.length);
    await breathe();
  }
  painter.end();
  add(END_SECONDS);
  gif.finish();
  return new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
}

async function makeMp4(demo: Demo, { speed, signal, onProgress }: MakeOptions): Promise<Blob> {
  const m = await filmTools();
  const painter = await painterFor(demo, 1600);
  const { steps } = demo.data;
  const speaks = steps.some((s) => s.voice || s.video?.sound);
  const target = new m.BufferTarget();
  const output = new m.Output({
    format: new m.Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  const pictures = new m.CanvasSource(painter.canvas, {
    codec: 'avc',
    bitrate: 4_000_000,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(pictures, { frameRate: FPS });
  const sounds = speaks ? new m.AudioBufferSource({ codec: 'aac', bitrate: 128_000 }) : null;
  if (sounds) output.addAudioTrack(sounds);
  const ai = steps.some((s) => s.voice?.ai);
  output.setMetadataTags({
    title: demo.data.title,
    ...(ai ? { comment: AI_COMMENT } : {}),
  });
  await output.start();

  // The last moment of the step before fades into the next one.
  const before = document.createElement('canvas');
  before.width = painter.width;
  before.height = painter.height;
  let frame = 0;

  /** Shows one part for a whole number of pictures, with its sound. */
  async function show(
    seconds: number,
    parts: (AudioBuffer | null)[],
    draw: (time: number) => Promise<void> | void,
    progress: (part: number) => void,
  ) {
    const count = Math.max(1, Math.ceil(seconds * FPS));
    if (sounds) {
      const mix = new OfflineAudioContext(2, (count * SAMPLE_RATE) / FPS, SAMPLE_RATE);
      for (const part of parts) {
        if (!part) continue;
        const source = mix.createBufferSource();
        source.buffer = part;
        source.connect(mix.destination);
        source.start();
      }
      await sounds.add(await mix.startRendering());
    }
    for (let n = 0; n < count; n++) {
      signal.throwIfAborted();
      await draw(n / FPS);
      if (frame > n && n / FPS < FADE) {
        painter.ctx.globalAlpha = 1 - n / FPS / FADE;
        painter.ctx.drawImage(before, 0, 0);
        painter.ctx.globalAlpha = 1;
      }
      await pictures.add(frame / FPS, 1 / FPS);
      frame += 1;
      if (n % 10 === 0) {
        progress(n / count);
        await breathe();
      }
    }
    before.getContext('2d')!.drawImage(painter.canvas, 0, 0);
  }

  try {
    for (const [i, step] of steps.entries()) await showStep(step, i);
    await show(
      END_SECONDS,
      [],
      () => painter.end(),
      () => undefined,
    );
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }
  return new Blob([target.buffer!], { type: 'video/mp4' });

  async function showStep(step: PlayerStep, i: number) {
    const picture: Picture | null = await pictureOf(demo, step);
    const voice = await voiceOf(demo, step);
    const clip = await clipOf(demo, step, true);
    try {
      const length = clip?.seconds ?? 0;
      const rest = voice
        ? Math.max(voice.duration + 0.4 - length, 1.5)
        : readingSeconds(step.caption, speed, !!clip);
      await show(
        length + rest,
        [voice, clip?.sound ?? null],
        async (time) => {
          const moving = clip && time < length ? await clip.at(time) : null;
          painter.step(step, picture, {
            moving,
            pointing: !moving,
            beat: ((((time - length) % BEAT) + BEAT) % BEAT) / BEAT,
          });
          if (step.voice?.ai) painter.note(demo.data.labels.aiVoice);
        },
        (part) => onProgress((i + part) / steps.length),
      );
    } finally {
      clip?.close();
    }
  }
}
