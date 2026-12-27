import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import { Stage } from './stage';
import { LENGTH, prepare } from './story';

declare const FONTS: string;
const [W, H] = [1920, 1080];

async function start() {
  const style = document.createElement('style');
  style.textContent = FONTS;
  document.head.append(style);
  await Promise.all(
    [
      "800 40px 'Bricolage Grotesque'",
      "700 40px 'Bricolage Grotesque'",
      '500 20px Manrope',
      '700 20px Manrope',
    ].map((f) => document.fonts.load(f, 'a1.')),
  );
  const stage = new Stage(W, H);
  const before = performance.now();
  const draw = await prepare(stage, FONTS);
  const ready = performance.now() - before;
  const sum = document.createElement('canvas');
  sum.width = W;
  sum.height = H;
  document.body.append(sum);
  const ctx = sum.getContext('2d', { alpha: false })!;

  /** One still. More than one moment of it gives quick movements a natural blur. */
  function still(t: number, fps: number, moments: number) {
    for (let i = 0; i < moments; i++) {
      draw(Math.max(0, t + ((i / moments) * 0.5) / fps));
      ctx.globalAlpha = 1 / (i + 1);
      ctx.drawImage(stage.canvas, 0, 0);
    }
    ctx.globalAlpha = 1;
  }

  async function film(fps: number, moments: number, from = 0, to = LENGTH) {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const source = new CanvasSource(sum, {
      codec: 'avc',
      bitrate: 12_000_000,
      keyFrameInterval: 2,
    });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    const first = Math.round(from * fps);
    for (let n = first; n < to * fps; n++) {
      still(n / fps, fps, moments);
      await source.add((n - first) / fps, 1 / fps);
    }
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  }
  Object.assign(window, { studio: { still, film, ready, LENGTH } });
}
void start().catch((e: unknown) =>
  Object.assign(window, { failed: String((e as Error).stack ?? e) }),
);
