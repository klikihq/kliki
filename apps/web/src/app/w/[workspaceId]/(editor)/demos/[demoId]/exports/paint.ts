import { direction, placeBubble, type PlayerData, type PlayerStep } from '@kliki/player';
import type { Picture } from './source';

type Ctx = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };

const INK = '#17161c';
const MUTED = '#5b5a66';
const PAPER = '#ffffff';
const GROUND = '#f2f2f5';

/** Breaks a text into lines. A word that is too long, or a language without spaces, breaks anywhere. */
export function lines(measure: (text: string) => number, text: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (measure((line + word).trimEnd()) <= width) {
        line += word;
        continue;
      }
      if (line) out.push(line.trimEnd());
      line = '';
      for (const letter of word) {
        if (line && measure(line + letter) > width) {
          out.push(line);
          line = '';
        }
        line += letter;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Where a picture goes to show whole and undistorted. */
export function contain(picture: { width: number; height: number }, box: Box, grow = true): Box {
  const fit = Math.min(box.w / picture.width, box.h / picture.height);
  const scale = grow ? fit : Math.min(1, fit);
  const [w, h] = [picture.width * scale, picture.height * scale];
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Draws the moments of a demo, the way the player shows them. */
export class Painter {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: Ctx;
  /** One pixel of the player at this size. */
  readonly unit: number;
  readonly rtl: boolean;

  constructor(
    readonly data: PlayerData,
    readonly width: number,
    readonly height: number,
    language: string,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.unit = Math.max(0.6, Math.min(width / 1120, height / 600));
    this.rtl = direction(language) === 'rtl';
  }

  private font(size: number, weight = 400) {
    this.ctx.font = `${weight} ${size}px ${this.data.theme.font}`;
    this.ctx.direction = this.rtl ? 'rtl' : 'ltr';
    this.ctx.textBaseline = 'top';
  }

  private round(box: Box, radius: number, color: string) {
    const { ctx } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, radius);
    ctx.fill();
  }

  /** Writes lines from the top and returns where they end. */
  private write(
    text: string,
    size: number,
    box: Omit<Box, 'h'>,
    more: { weight?: number; color?: string; center?: boolean; most?: number } = {},
  ): number {
    const { ctx } = this;
    this.font(size, more.weight);
    ctx.fillStyle = more.color ?? INK;
    ctx.textAlign = more.center ? 'center' : 'start';
    const x = more.center ? box.x + box.w / 2 : this.rtl ? box.x + box.w : box.x;
    let all = lines((s) => ctx.measureText(s).width, text, box.w);
    if (more.most && all.length > more.most) {
      all = all.slice(0, Math.max(1, more.most));
      all.push(`${all.pop()!.slice(0, -1)}…`);
    }
    all.forEach((line, i) => ctx.fillText(line, x, box.y + i * size * 1.45));
    return box.y + all.length * size * 1.45;
  }

  private bubble(step: PlayerStep, stage: Box, spot: Box | null) {
    if (!step.caption) return;
    const { ctx, unit } = this;
    const [size, pad] = [16 * unit, 16 * unit];
    this.font(size);
    const most = Math.min(340 * unit, stage.w - 16 * unit) - pad * 2;
    let text = lines((s) => ctx.measureText(s).width, step.caption, most);
    const fits = Math.max(1, Math.floor((stage.h * 0.7) / (size * 1.45)));
    if (text.length > fits) text = [...text.slice(0, fits - 1), `${text[fits - 1]!.slice(0, -1)}…`];
    const w = Math.max(...text.map((l) => ctx.measureText(l).width)) + pad * 2;
    const h = text.length * size * 1.45 + pad * 1.7;
    const at = placeBubble(
      { w: stage.w, h: stage.h },
      spot && { ...spot, x: spot.x - stage.x, y: spot.y - stage.y },
      { w, h },
      step.hotspot?.side ?? 'auto',
    );
    const box = { x: stage.x + at.left, y: stage.y + at.top, w, h };
    ctx.save();
    ctx.shadowColor = 'rgb(0 0 0 / 0.25)';
    ctx.shadowBlur = 24 * unit;
    ctx.shadowOffsetY = 6 * unit;
    this.round(box, this.data.theme.radius * unit, PAPER);
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.textAlign = 'start';
    const x = this.rtl ? box.x + w - pad : box.x + pad;
    text.forEach((l, i) =>
      ctx.fillText(l, x, box.y + (h - (text.length * 1.45 - 0.35) * size) / 2 + i * size * 1.45),
    );
  }

  /** `beat` goes from 0 to 1 again and again and moves the ring of a pulse. */
  private mark(step: PlayerStep, spot: Box, stage: Box, beat: number) {
    const { ctx, unit } = this;
    const { color } = this.data.theme;
    const style = step.hotspot!.style;
    ctx.save();
    ctx.beginPath();
    ctx.rect(stage.x, stage.y, stage.w, stage.h);
    ctx.clip();
    const [cx, cy] = [spot.x + spot.w / 2, spot.y + spot.h / 2];
    if (style === 'pulse') {
      ctx.globalAlpha = 0.5 * (1 - beat);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, (9 + 18 * beat) * unit, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      for (const [radius, fill] of [
        [12, PAPER],
        [9, color],
      ] as const) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * unit, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const shape = () => {
        ctx.beginPath();
        if (style === 'ring')
          ctx.ellipse(cx, cy, spot.w / 2 + 4 * unit, spot.h / 2 + 4 * unit, 0, 0, Math.PI * 2);
        else
          ctx.roundRect(
            spot.x - 3 * unit,
            spot.y - 3 * unit,
            spot.w + 6 * unit,
            spot.h + 6 * unit,
            (this.data.theme.radius / 2) * unit,
          );
      };
      const light = style === 'spotlight';
      if (light || style === 'box') {
        shape();
        ctx.rect(stage.x, stage.y, stage.w, stage.h);
        ctx.fillStyle = light ? 'rgb(0 0 0 / 0.5)' : 'rgb(0 0 0 / 0.18)';
        ctx.fill('evenodd');
      }
      const lines: [number, string][] = light
        ? [[4, PAPER]]
        : [
            [6, PAPER],
            [3, color],
          ];
      for (const [w, stroke] of lines) {
        ctx.lineWidth = w * unit;
        ctx.strokeStyle = stroke;
        shape();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private ground(color = GROUND) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  step(
    step: PlayerStep,
    picture: Picture | null,
    now: { moving?: CanvasImageSource | null; pointing: boolean; beat: number; words?: boolean },
  ) {
    const { ctx, unit } = this;
    const all = { x: 0, y: 0, w: this.width, h: this.height };
    if (step.kind === 'chapter') {
      this.ground(PAPER);
      const wide = Math.min(this.width * 0.8, 760 * unit);
      const left = (this.width - wide) / 2;
      let y = this.height * 0.3;
      if (picture) {
        const box = contain(picture, {
          x: left,
          y: this.height * 0.07,
          w: wide,
          h: this.height * 0.5,
        });
        ctx.drawImage(now.moving ?? picture.source, box.x, box.y, box.w, box.h);
        y = this.height * 0.62;
      }
      if (step.heading)
        y =
          this.write(
            step.heading,
            32 * unit,
            { x: left, y, w: wide },
            { weight: 650, center: true, most: 2 },
          ) +
          12 * unit;
      const room = Math.floor((this.height * 0.96 - y) / (17 * 1.45 * unit));
      if (step.caption && room > 0)
        this.write(
          step.caption,
          17 * unit,
          { x: left, y, w: wide },
          { color: MUTED, center: true, most: room },
        );
      return;
    }
    this.ground();
    if (!picture) return;
    const phone = this.data.settings.frame === 'phone' && picture.height > picture.width;
    const edge = 10 * unit;
    let stage = contain(picture, all);
    if (phone) {
      const h = this.height * 0.88 - edge * 2;
      const w = Math.min(this.width * 0.42, (h * picture.width) / picture.height);
      const tall = (w * picture.height) / picture.width;
      stage = {
        x: now.words === false ? (this.width - w) / 2 : this.width * 0.32 - w / 2,
        y: (this.height - tall) / 2,
        w,
        h: tall,
      };
      this.round(
        {
          x: stage.x - edge,
          y: stage.y - edge,
          w: stage.w + edge * 2,
          h: stage.h + edge * 2,
        },
        40 * unit,
        '#1c1b22',
      );
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(stage.x, stage.y, stage.w, stage.h, 30 * unit);
      ctx.clip();
    }
    ctx.drawImage(now.moving ?? picture.source, stage.x, stage.y, stage.w, stage.h);
    if (phone) ctx.restore();
    const h = step.hotspot;
    const spot = h && {
      x: stage.x + (h.x / 100) * stage.w,
      y: stage.y + (h.y / 100) * stage.h,
      w: (h.w / 100) * stage.w,
      h: (h.h / 100) * stage.h,
    };
    if (spot && now.pointing) this.mark(step, spot, stage, now.beat);
    if (now.words === false) return;
    if (phone) {
      const x = this.width * 0.55;
      const w = this.width * 0.38;
      this.font(19 * unit);
      const count = lines((s) => ctx.measureText(s).width, step.caption, w).length;
      const most = Math.floor((this.height * 0.9) / (19 * 1.45 * unit));
      const tall = Math.min(count, most) * 19 * 1.45 * unit;
      this.write(step.caption, 19 * unit, { x, y: (this.height - tall) / 2, w }, { most });
    } else this.bubble(step, stage, now.pointing ? spot : null);
  }

  /** Says in the corner that the voice being heard was made by AI. */
  note(text: string) {
    const { ctx, unit } = this;
    const [size, pad] = [13 * unit, 8 * unit];
    this.font(size, 600);
    const w = ctx.measureText(text).width + pad * 2;
    const h = size + pad * 1.4;
    const x = this.rtl ? this.width - w - pad : pad;
    const y = this.height - h - pad;
    this.round({ x, y, w, h }, h / 2, 'rgb(20 20 25 / 0.8)');
    ctx.fillStyle = PAPER;
    ctx.textAlign = 'center';
    ctx.fillText(text, x + w / 2, y + pad * 0.7);
  }

  end() {
    const { data, unit } = this;
    this.ground(PAPER);
    const wide = Math.min(this.width * 0.8, 640 * unit);
    const left = (this.width - wide) / 2;
    let y = this.write(
      data.end.message || data.labels.endTitle,
      26 * unit,
      { x: left, y: this.height * 0.36, w: wide },
      { weight: 600, center: true, most: 6 },
    );
    if (data.end.button) {
      y += 20 * unit;
      this.write(
        data.end.button.text,
        18 * unit,
        { x: left, y, w: wide },
        { weight: 600, center: true, most: 1 },
      );
      this.write(
        data.end.button.url,
        15 * unit,
        { x: left, y: y + 30 * unit, w: wide },
        { color: MUTED, center: true, most: 1 },
      );
    }
  }
}
