import { clamp, mix, out } from './motion';
import type { Stage, Tex } from './stage';

type Look = { size: number; color?: string; weight?: number; font?: string };
const made = new Map<string, Tex & { ascent: number }>();

function word(stage: Stage, text: string, look: Look) {
  const key = JSON.stringify([text, look]);
  const have = made.get(key);
  if (have) return have;
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d')!;
  const font = `${look.weight ?? 700} ${look.size}px '${look.font ?? 'Bricolage Grotesque'}'`;
  ctx.font = font;
  ctx.letterSpacing = `${-look.size * 0.03}px`;
  canvas.width = Math.ceil(ctx.measureText(text).width + look.size * 0.12);
  canvas.height = Math.ceil(look.size * 1.24);
  ctx = canvas.getContext('2d')!;
  ctx.font = font;
  ctx.letterSpacing = `${-look.size * 0.03}px`;
  ctx.fillStyle = look.color ?? '#f6f5ee';
  ctx.fillText(text, look.size * 0.04, look.size * 0.94);
  const tex = { ...stage.texture(canvas), ascent: look.size };
  made.set(key, tex);
  return tex;
}
export const widthOf = (stage: Stage, text: string, look: Look) => word(stage, text, look).w;

/** Words rise one after the other out of an unseen edge, and leave upwards. */
export function say(
  stage: Stage,
  t: number,
  lines: string[],
  at: { x: number; y: number; from: number; to?: number; center?: boolean; gap?: number },
  look: Look,
) {
  let n = 0;
  lines.forEach((line, row) => {
    const words = line.split(' ').map((w) => word(stage, w, look));
    const space = look.size * 0.17;
    const wide = words.reduce((sum, w) => sum + w.w, space * (words.length - 1));
    let x = at.center ? at.x - wide / 2 : at.x;
    for (const w of words) {
      const start = at.from + n++ * (at.gap ?? 0.07);
      const shown = out(clamp((t - start) / 0.6));
      const gone = at.to === undefined ? 0 : clamp((t - at.to - n * 0.02) / 0.3) ** 3;
      const y = at.y + row * look.size * 1.04;
      const part = gone ? 1 - gone : shown;
      if (part > 0.001)
        stage.draw({
          flat: true,
          tex: w,
          x: x + w.w / 2,
          // Coming, its top shows first, at the bottom edge. Leaving, its bottom stays at the top.
          y: gone ? y + (w.h * part) / 2 : y + w.h - (w.h * part) / 2,
          w: w.w,
          h: w.h * part,
          uv: gone ? [0, 1 - part, 1, 1] : [0, 0, 1, part],
          alpha: mix(0, 1, clamp(part * 2)),
        });
      x += w.w + space;
    }
  });
}
