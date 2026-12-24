/**
 * Watches one monitor and keeps its last pictures in memory, so there is one
 * from just before each click. Never shown to anyone.
 */
import type { CaptureOrder, Grabbed, PercentRect } from '../shared/ipc';
import { asker } from './common';

const ask = asker<'capture'>();
const KEEP = 6;
/** Milliseconds between the pictures that are kept. */
const APART = 90;
const LONGEST = 3840;

// Not in TypeScript's own list yet.
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack });
  readable: ReadableStream<VideoFrame>;
}

type Kept = { at: number; bitmap: ImageBitmap };
let frames: Kept[] = [];
let track: MediaStreamTrack | null = null;

type Layout = { crop: PercentRect; masks: PercentRect[] };
let layout: Layout = { crop: { x: 0, y: 0, w: 100, h: 100 }, masks: [] };
let video: {
  canvas: HTMLCanvasElement;
  recorder: MediaRecorder;
  sent: Promise<unknown>;
} | null = null;

const forget = () => {
  for (const f of frames) f.bitmap.close();
  frames = [];
};

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** The part of the monitor being recorded, with everything private painted over. */
function draw(g: Context, bitmap: ImageBitmap, view: Layout, width: number, height: number) {
  const { crop, masks } = view;
  g.fillStyle = '#17161c';
  g.fillRect(0, 0, width, height);
  const w = (crop.w / 100) * bitmap.width;
  const h = (crop.h / 100) * bitmap.height;
  if (w < 1 || h < 1) return;
  // A video keeps its size when the window changes; the picture is fitted into it.
  const scale = Math.min(width / w, height / h);
  const [dw, dh] = [w * scale, h * scale];
  const [dx, dy] = [(width - dw) / 2, (height - dh) / 2];
  g.drawImage(
    bitmap,
    (crop.x / 100) * bitmap.width,
    (crop.y / 100) * bitmap.height,
    w,
    h,
    dx,
    dy,
    dw,
    dh,
  );
  for (const m of masks)
    g.fillRect(
      Math.floor(dx + (m.x / 100) * dw),
      Math.floor(dy + (m.y / 100) * dh),
      Math.ceil((m.w / 100) * dw) + 1,
      Math.ceil((m.h / 100) * dh) + 1,
    );
}

function drawVideo() {
  const latest = frames.at(-1);
  if (!video || !latest) return;
  const { canvas } = video;
  draw(canvas.getContext('2d')!, latest.bitmap, layout, canvas.width, canvas.height);
}

async function read(from: MediaStreamTrack) {
  const reader = new MediaStreamTrackProcessor({ track: from }).readable.getReader();
  for (;;) {
    const { value: frame, done } = await reader.read();
    if (done || !frame) return;
    const at = Date.now();
    if (from !== track) {
      frame.close();
      return;
    }
    const bitmap = await createImageBitmap(frame);
    frame.close();
    const [before, last] = [frames.at(-2), frames.at(-1)];
    // The newest is always kept: when nothing moves, no other may follow for a long time.
    if (before && last && last.at - before.at < APART) frames.pop()!.bitmap.close();
    frames.push({ at, bitmap });
    while (frames.length > KEEP) frames.shift()!.bitmap.close();
    drawVideo();
  }
}

/** Starts watching whatever monitor the main process picked. */
async function watch(): Promise<void> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: false,
    video: { frameRate: { max: 12 }, cursor: 'never' } as MediaTrackConstraints,
  });
  track?.stop();
  forget();
  const mine = stream.getVideoTracks()[0]!;
  track = mine;
  mine.addEventListener('ended', () => {
    if (mine === track) void ask('lost', { reason: 'ended' });
  });
  void read(mine).catch((e: unknown) => void ask('lost', { reason: String(e).slice(0, 300) }));
  for (let i = 0; i < 100 && !frames.length; i++) await new Promise((r) => setTimeout(r, 50));
  if (!frames.length) throw new Error('no_picture');
}

async function grab(at: number, view: Layout): Promise<Grabbed> {
  // Arrived before the click, so taken before it too.
  const before = frames.findLast((f) => f.at <= at);
  const frame = before ?? frames[0];
  if (!frame) return null;
  let width = Math.max(1, Math.round((view.crop.w / 100) * frame.bitmap.width));
  let height = Math.max(1, Math.round((view.crop.h / 100) * frame.bitmap.height));
  const scale = Math.min(1, LONGEST / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));
  const canvas = new OffscreenCanvas(width, height);
  draw(canvas.getContext('2d')!, frame.bitmap, view, width, height);
  const png = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  return { png: new Uint8Array(png), width, height, late: !before };
}

async function startVideo(width: number, height: number, microphone: boolean) {
  const canvas = document.createElement('canvas');
  // Encoders want even numbers.
  canvas.width = Math.max(2, width - (width % 2));
  canvas.height = Math.max(2, height - (height % 2));
  const stream = canvas.captureStream(12);
  if (microphone) {
    const sound = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const s of sound.getAudioTracks()) stream.addTrack(s);
  }
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(
    (t) => MediaRecorder.isTypeSupported(t),
  );
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
  const mine = { canvas, recorder, sent: Promise.resolve() as Promise<unknown> };
  // Written to disk every second, one piece after another.
  recorder.ondataavailable = ({ data }) => {
    mine.sent = mine.sent.then(async () => {
      if (data.size) await ask('chunk', new Uint8Array(await data.arrayBuffer()));
    });
  };
  video = mine;
  drawVideo();
  recorder.start(1000);
}

async function stop() {
  if (video) {
    const { recorder } = video;
    const ended = new Promise((r) => recorder.addEventListener('stop', r, { once: true }));
    recorder.stop();
    await ended;
    await video.sent;
    for (const s of recorder.stream.getTracks()) s.stop();
    video = null;
  }
  track?.stop();
  track = null;
  forget();
}

Object.assign(window, {
  watch,
  async order(order: CaptureOrder): Promise<unknown> {
    switch (order.t) {
      case 'grab':
        return grab(order.at, order);
      case 'layout':
        layout = { crop: order.crop, masks: order.masks };
        return drawVideo();
      case 'video':
        return startVideo(order.width, order.height, order.microphone);
      case 'pause':
        if (order.on) video?.recorder.pause();
        else video?.recorder.resume();
        return;
      case 'stop':
        return stop();
    }
  },
});
