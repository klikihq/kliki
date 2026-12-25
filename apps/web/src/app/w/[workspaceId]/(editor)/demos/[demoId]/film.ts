import type { MessageKey } from '@kliki/i18n';
import { DEMO_LIMITS } from '@kliki/schema';
import type { CanvasSink, Input, WrappedCanvas } from 'mediabunny';
import { apiErrorMessage } from '@/lib/api-errors';

/**
 * All work on film happens here, in the browser of the person who edits: reading what
 * was recorded or chosen, cutting it, and turning it into MP4 with H.264 and AAC, which
 * every browser plays. The server only checks and keeps the result.
 */

/** Before it is turned into something smaller. */
const MAX_INPUT = 1024 * 1024 * 1024;
/** Longest side of what is kept. */
const MAX_SIDE = 1920;
const FRAME_RATE = 30;

export class FilmError extends Error {
  constructor(public readonly key: MessageKey) {
    super(key);
  }
}

export type Film = {
  blob: Blob;
  seconds: number;
  width: number;
  height: number;
  sound: boolean;
};

/** The library is big, so it is only fetched when somebody works with film. */
export async function filmTools() {
  const m = await import('mediabunny');
  if (typeof VideoEncoder === 'undefined' || !(await m.canEncodeVideo('avc')))
    throw new FilmError('film.unsupported');
  if (!(await m.canEncodeAudio('aac')))
    (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  return m;
}

const even = (n: number) => Math.max(16, Math.round(n / 2) * 2);

/** The size to keep: no side over the limit, both even, as H.264 wants it. */
export function filmSize(width: number, height: number) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

/** Goes through the pictures of a film once, from front to back. */
export function walk(pictures: AsyncGenerator<WrappedCanvas, void, unknown>) {
  let current: WrappedCanvas | null = null;
  let next: WrappedCanvas | null | undefined;
  return {
    async at(time: number): Promise<CanvasImageSource | null> {
      if (next === undefined) next = (await pictures.next()).value ?? null;
      while (next && (next.timestamp <= time + 0.001 || !current)) {
        current = next;
        next = (await pictures.next()).value ?? null;
      }
      return current?.canvas ?? null;
    },
    close: () => void pictures.return(),
  };
}

async function open(blob: Blob): Promise<Input> {
  const m = await import('mediabunny');
  return new m.Input({ source: new m.BlobSource(blob), formats: m.ALL_FORMATS });
}

/**
 * Makes an MP4 of (a part of) a film. `face` is a second film, from the camera, shown in
 * a corner. The two were recorded side by side and are only put together here: a page in
 * the background, as this one is while another is recorded, can't draw.
 */
export async function makeFilm(
  source: Blob,
  options: {
    start?: number;
    end?: number;
    face?: Blob | null;
    onProgress?: (part: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<Film> {
  if (source.size > MAX_INPUT) throw new FilmError('film.tooBig');
  const m = await filmTools();
  const input = await open(source);
  const faceInput = options.face ? await open(options.face) : null;
  try {
    if (!(await input.canRead())) throw new FilmError('film.unreadable');
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw new FilmError('film.unreadable');
    const audio = await input.getPrimaryAudioTrack();
    if (audio && !(await audio.canDecode())) throw new FilmError('film.unreadable');
    const start = options.start ?? 0;
    const end = Math.min(options.end ?? Infinity, await input.computeDuration());
    const seconds = end - start;
    // A recording is stopped by a clock that is never exact.
    if (seconds > DEMO_LIMITS.videoSeconds + 1) throw new FilmError('film.tooLong');
    if (!(seconds > 0.1)) throw new FilmError('film.empty');
    const size = filmSize(await video.getDisplayWidth(), await video.getDisplayHeight());

    let corner: ((canvas: OffscreenCanvasRenderingContext2D, at: number) => Promise<void>) | null =
      null;
    const faceTrack = await faceInput?.getPrimaryVideoTrack();
    if (faceTrack) {
      const side = even(Math.min(size.width, size.height) * 0.26);
      const sink: CanvasSink = new m.CanvasSink(faceTrack, {
        width: side,
        height: side,
        fit: 'cover',
        poolSize: 4,
      });
      const face = walk(sink.canvases());
      const margin = Math.round(side * 0.12);
      corner = async (ctx, at) => {
        const picture = await face.at(at);
        if (!picture) return;
        const [x, y] = [margin, size.height - side - margin];
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + side / 2, y + side / 2, side / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(picture, x, y);
        ctx.restore();
      };
    }

    const target = new m.BufferTarget();
    const output = new m.Output({
      format: new m.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });
    const canvas = corner ? new OffscreenCanvas(size.width, size.height) : null;
    const conversion = await m.Conversion.init({
      input,
      output,
      tracks: 'primary',
      tags: {},
      trim: { start, end },
      showWarnings: false,
      video: {
        ...size,
        fit: 'contain',
        codec: 'avc',
        frameRate: FRAME_RATE,
        keyFrameInterval: 2,
        // Sharp for screens, and always under what the server takes.
        bitrate: Math.min(5_000_000, (DEMO_LIMITS.videoBytes * 8 * 0.85) / seconds - 128_000),
        forceTranscode: true,
        allowTransformationMetadata: false,
        ...(canvas && corner
          ? {
              processedWidth: size.width,
              processedHeight: size.height,
              process: async (sample) => {
                const ctx = canvas.getContext('2d')!;
                sample.draw(ctx, 0, 0, size.width, size.height);
                await corner(ctx, sample.timestamp + start);
                return canvas;
              },
            }
          : {}),
      },
      audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48_000, bitrate: 128_000 },
    });
    if (!conversion.isValid) throw new FilmError('film.unreadable');
    conversion.onProgress = (part) => options.onProgress?.(part);
    const stop = () => void conversion.cancel();
    options.signal?.addEventListener('abort', stop);
    try {
      options.signal?.throwIfAborted();
      await conversion.execute();
    } finally {
      options.signal?.removeEventListener('abort', stop);
    }
    return {
      blob: new Blob([target.buffer!], { type: 'video/mp4' }),
      seconds,
      ...size,
      sound: !!audio,
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof FilmError) throw error;
    throw new FilmError('film.unreadable');
  } finally {
    input.dispose();
    faceInput?.dispose();
  }
}

/** Single pictures of a film, as files. The last one when a time is after its end. */
export async function stills(film: Blob, times: number[]): Promise<Blob[]> {
  const m = await import('mediabunny');
  const input = await open(film);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new FilmError('film.unreadable');
    const sink = new m.CanvasSink(track);
    const out: Blob[] = [];
    for (const time of times) {
      const picture = await sink.getCanvas(time);
      if (!picture) throw new FilmError('film.unreadable');
      out.push(await toPng(picture.canvas));
    }
    return out;
  } finally {
    input.dispose();
  }
}

export async function toPng(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> {
  if (canvas instanceof OffscreenCanvas) return canvas.convertToBlob({ type: 'image/png' });
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new FilmError('film.unreadable'))),
      'image/png',
    ),
  );
}

export type StoredFilm = {
  id: string;
  src: string;
  seconds: number;
  width: number;
  height: number;
  sound: boolean;
};

export async function uploadFilm(demoId: string, film: Blob): Promise<StoredFilm> {
  if (film.size > DEMO_LIMITS.videoBytes) throw new FilmError('film.tooBig');
  let response: Response;
  try {
    response = await fetch(`/api/demos/${demoId}/video`, {
      method: 'POST',
      body: film,
      headers: { 'Content-Type': 'video/mp4' },
    });
  } catch {
    throw new FilmError('common.errorOffline');
  }
  const body = (await response.json().catch(() => ({}))) as StoredFilm & { error?: string };
  if (!response.ok) throw new FilmError(apiErrorMessage(body.error));
  return body;
}

// ---- Recording --------------------------------------------------------------------

export type RecordWhat = { screen: boolean; camera: boolean; microphone: boolean };

export type Recording = {
  /** Ends the recording and gives what was recorded. */
  stop: () => void;
  /** Throws it away. */
  cancel: () => void;
  /** Resolves when it ends, also when sharing is ended in the browser's own bar. */
  done: Promise<{ main: Blob; face: Blob | null } | null>;
};

export const canRecordScreen = () =>
  typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
export const canRecordCamera = () =>
  typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

function refused(error: unknown, what: 'screen' | 'devices'): FilmError {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return new FilmError('film.noDevice');
  if (name === 'NotReadableError') return new FilmError('film.busyDevice');
  return new FilmError(what === 'screen' ? 'film.deniedScreen' : 'film.denied');
}

/** Collects what a recorder gives. */
function keep(stream: MediaStream, bits: number) {
  const parts: Blob[] = [];
  const recorder = new MediaRecorder(stream, { videoBitsPerSecond: bits });
  recorder.addEventListener('dataavailable', (e) => parts.push(e.data));
  const done = new Promise<Blob>((resolve) =>
    recorder.addEventListener('stop', () => resolve(new Blob(parts, { type: recorder.mimeType }))),
  );
  return { recorder, done };
}

export async function record(what: RecordWhat): Promise<Recording> {
  const streams: MediaStream[] = [];
  let context: AudioContext | null = null;
  const release = () => {
    streams.forEach((s) => s.getTracks().forEach((track) => track.stop()));
    void context?.close();
    context = null;
  };
  try {
    let screen: MediaStream | null = null;
    let own: MediaStream | null = null;
    if (what.screen) {
      try {
        screen = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: FRAME_RATE },
          audio: true,
        });
      } catch (error) {
        throw refused(error, 'screen');
      }
      streams.push(screen);
    }
    if (what.camera || what.microphone) {
      try {
        own = await navigator.mediaDevices.getUserMedia({
          video: what.camera ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
          audio: what.microphone,
        });
      } catch (error) {
        throw refused(error, 'devices');
      }
      streams.push(own);
    }

    const picture = (screen ?? own)!.getVideoTracks();
    // What the shared page plays and what is said are mixed into one track.
    const sounds = streams.filter((s) => s.getAudioTracks().length);
    let sound = sounds[0]?.getAudioTracks() ?? [];
    if (sounds.length > 1) {
      context = new AudioContext();
      const mix = context.createMediaStreamDestination();
      for (const s of sounds) context.createMediaStreamSource(s).connect(mix);
      sound = mix.stream.getAudioTracks();
    }
    const main = keep(new MediaStream([...picture, ...sound]), 8_000_000);
    const face = screen && what.camera ? keep(new MediaStream(own!.getVideoTracks()), 2e6) : null;
    let cancelled = false;
    const stop = () => {
      for (const r of [main, face]) if (r && r.recorder.state !== 'inactive') r.recorder.stop();
    };
    // Ending the share in the browser's own bar ends the recording.
    picture[0]?.addEventListener('ended', stop);
    const done = Promise.all([main.done, face?.done ?? null]).then(([a, b]) => {
      release();
      return cancelled ? null : { main: a, face: b };
    });
    main.recorder.start(1000);
    face?.recorder.start(1000);
    return {
      stop,
      cancel: () => {
        cancelled = true;
        stop();
      },
      done,
    };
  } catch (error) {
    release();
    throw error;
  }
}

// ---- Cutting ----------------------------------------------------------------------

export type PartKind = 'clip' | 'picture' | 'none';
export type Part = { start: number; end: number; kind: PartKind };
export const SHORTEST_PART = 0.3;

/** The parts between the chosen moments, in order. What was chosen for a part stays with its start. */
export function partsOf(
  seconds: number,
  moments: number[],
  kinds: ReadonlyMap<number, PartKind> = new Map(),
): Part[] {
  const edges = [0];
  for (const m of [...moments].sort((a, b) => a - b))
    if (m - edges.at(-1)! >= SHORTEST_PART && seconds - m >= SHORTEST_PART) edges.push(m);
  return edges.map((start, i) => ({
    start,
    end: edges[i + 1] ?? seconds,
    kind: kinds.get(start) ?? 'clip',
  }));
}

export function clock(seconds: number): string {
  const tenths = Math.max(0, Math.round(seconds * 10));
  const s = Math.floor(tenths / 10);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${tenths % 10}`;
}
