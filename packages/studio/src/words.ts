import { clamp, out, pop } from './ease';
import type { Stage, Tex } from './stage';

/** `glue`: no space before it. */
export type Word = { text: string; accent: boolean; glue: boolean };
/** Words between *stars* are in the accent color. A star without a partner is only a star. */
export function wordsOf(text: string): Word[][] {
  return text.split('\n').map((line) => {
    const words: Word[] = [];
    let before = ' ';
    line.split(/\*([^*\n]+)\*/).forEach((piece, i) => {
      if (!piece) return;
      const tight = !/\s$/.test(before) && !/^\s/.test(piece);
      for (const text of piece.split(/\s+/).filter(Boolean))
        words.push({ text, accent: i % 2 === 1, glue: false });
      const first = words.length - piece.split(/\s+/).filter(Boolean).length;
      if (tight && first > 0 && words[first]) words[first].glue = true;
      before = piece;
    });
    return words;
  });
}

/**
 * How words come: they rise out of an edge, fade in, slam down from above, or pop up.
 */
export type Motion = 'rise' | 'fade' | 'slam' | 'pop';
/** `size`: how large a word is while it comes or goes, and how far it is turned. */
function moved(motion: Motion, k: number, gone: number, n: number) {
  const come = (s: number) => clamp(k / s);
  switch (motion) {
    case 'slam': {
      const fast = out(come(0.45));
      return { scale: (1 + 0.9 * (1 - fast)) * (1 - 0.15 * gone), alpha: clamp(fast * 1.6) - gone };
    }
    case 'pop': {
      const grown = k > 0 ? pop(come(0.85)) : 0;
      return {
        scale: grown * (1 - gone),
        rz: (n % 2 ? 0.16 : -0.16) * (1 - out(k)),
        alpha: clamp(k * 6),
      };
    }
    default:
      return { alpha: gone ? 1 - gone : out(k) };
  }
}

const RIGHT = /[\u0590-\u08ff\ufb1d-\ufefc]/;
/** Words of another direction inside a text keep their order by staying together. */
export function together(rows: Word[][]): Word[][] {
  return rows.map((row) => {
    const out: Word[] = [];
    for (const word of row) {
      const last = out.at(-1);
      const fits = last && !word.glue && last.accent === word.accent && last.text.length < 24;
      if (fits && !RIGHT.test(last.text) && !RIGHT.test(word.text)) last.text += ` ${word.text}`;
      else out.push({ ...word });
    }
    return out;
  });
}

type Look = { size: number; weight: number };
type Placed = Word & { w: number };
export type Fitted = Look & { rtl: boolean; lines: Placed[][]; width: number; height: number };
export type Colored = { text: string; accent: string };

/** Lines are this far apart, in sizes. */
const LEADING = 1.1;
const CACHE = 500;

/** Breaks words into lines no wider than `width`. */
export function wrap(
  rows: Word[][],
  width: number,
  measure: (text: string) => number,
  space: number,
): Placed[][] {
  const lines: Placed[][] = [];
  for (const row of rows) {
    let line: Placed[] = [];
    let wide = 0;
    const add = (word: Placed) => {
      const more = (line.length && !word.glue ? space : 0) + word.w;
      if (line.length && wide + more > width) {
        lines.push(line);
        line = [];
        wide = 0;
      }
      wide += (line.length && !word.glue ? space : 0) + word.w;
      line.push(word);
    };
    for (const { text, accent, glue } of row) {
      const w = measure(text);
      if (w <= width) {
        add({ text, accent, w, glue });
        continue;
      }
      // Too long, or a language without spaces: breaks anywhere.
      let part = '';
      for (const letter of text) {
        if (part && measure(part + letter) > width) {
          add({ text: part, accent, w: measure(part), glue: false });
          part = '';
        }
        part += letter;
      }
      if (part) add({ text: part, accent, w: measure(part), glue: true });
    }
    if (line.length) lines.push(line);
  }
  return lines;
}

/** The same number of lines, but about equally long: no word stands alone in the last one. */
export function balanced(
  rows: Word[][],
  width: number,
  measure: (text: string) => number,
  space: number,
): Placed[][] {
  let best = wrap(rows, width, measure, space);
  const longest = Math.max(0, ...rows.flat().map((w) => measure(w.text)));
  // One line for each row needs nothing, and words that must be broken stay as they are.
  if (best.length <= rows.length || longest > width) return best;
  let [low, high] = [longest, width];
  for (let n = 0; n < 7; n++) {
    const middle = (low + high) / 2;
    const lines = wrap(rows, middle, measure, space);
    if (lines.length > best.length) low = middle;
    else [best, high] = [lines, middle];
  }
  return best;
}

export class Words {
  private readonly made = new Map<string, Tex>();
  private readonly ctx = document.createElement('canvas').getContext('2d')!;
  constructor(
    private readonly stage: Stage,
    private readonly font: string,
    readonly rtl: boolean,
    private readonly motion: Motion = 'rise',
  ) {}

  private set(ctx: CanvasRenderingContext2D, { size, weight }: Look) {
    ctx.font = `${weight} ${size}px ${this.font}`;
    ctx.letterSpacing = `${(-size * (size > 60 ? 0.025 : 0.01)).toFixed(2)}px`;
  }

  /** The largest size at which a text fits its place. */
  fit(
    text: string,
    box: { w: number; h: number },
    sizes: { most: number; least: number; weight?: number },
  ): Fitted {
    const weight = sizes.weight ?? 700;
    // Each text runs the way its own letters do.
    const rtl = this.rtl && RIGHT.test(text);
    const rows = rtl ? together(wordsOf(text)) : wordsOf(text);
    for (let size = sizes.most; ; size = Math.max(sizes.least, size * 0.92)) {
      this.set(this.ctx, { size, weight });
      const known = new Map<string, number>();
      const measure = (s: string) => {
        const w = known.get(s) ?? this.ctx.measureText(s).width;
        known.set(s, w);
        return w;
      };
      const space = measure(' ');
      const longest = Math.max(
        0,
        ...wordsOf(text)
          .flat()
          .map((w) => measure(w.text)),
      );
      const lines = balanced(rows, box.w, measure, space);
      const height = lines.length * size * LEADING;
      const small = size <= sizes.least;
      if (small || (height <= box.h && longest <= box.w)) {
        const most = Math.max(1, Math.floor(box.h / (size * LEADING)));
        const kept = lines.length > most ? lines.slice(0, most) : lines;
        if (kept.length < lines.length) {
          const last = kept.at(-1)!.at(-1)!;
          last.text += '…';
          last.w = measure(last.text);
        }
        const widths = kept.map((l) =>
          l.reduce((n, w, i) => n + w.w + (i && !w.glue ? space : 0), 0),
        );
        return {
          size,
          weight,
          rtl,
          lines: kept,
          width: Math.max(0, ...widths),
          height: kept.length * size * LEADING,
        };
      }
    }
  }

  measure(text: string, look: Look): number {
    this.set(this.ctx, look);
    return this.ctx.measureText(text).width;
  }

  private tex(text: string, look: Look, color: string): Tex {
    const key = `${color}|${look.weight}|${look.size}|${text}`;
    const have = this.made.get(key);
    if (have) {
      this.made.delete(key);
      this.made.set(key, have);
      return have;
    }
    const canvas = document.createElement('canvas');
    let ctx = canvas.getContext('2d')!;
    this.set(ctx, look);
    const pad = look.size * 0.12;
    canvas.width = Math.ceil(ctx.measureText(text).width + pad * 2);
    canvas.height = Math.ceil(look.size * 1.36);
    ctx = canvas.getContext('2d')!;
    this.set(ctx, look);
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.direction = RIGHT.test(text) ? 'rtl' : 'ltr';
    ctx.fillText(text, pad, look.size * 1.02);
    const tex = this.stage.texture(canvas);
    this.made.set(key, tex);
    if (this.made.size > CACHE) {
      const [oldest, old] = this.made.entries().next().value!;
      this.stage.free(old);
      this.made.delete(oldest);
    }
    return tex;
  }

  /** Words rise one after the other out of an unseen edge, and leave upwards. `x`: the start of the line, or its middle. */
  say(
    fitted: Fitted & { motion?: Motion },
    t: number,
    at: { x: number; y: number; from: number; to: number; center?: boolean; gap?: number },
    colors: Colored,
  ) {
    const { size, lines } = fitted;
    if (t < at.from - 0.05 || t > at.to + 1) return;
    this.set(this.ctx, fitted);
    const space = this.ctx.measureText(' ').width;
    const count = lines.flat().length;
    // Long texts don't take longer to appear than somebody needs to read them.
    const gap = Math.min(at.gap ?? 0.06, 1.1 / Math.max(1, count));
    let n = 0;
    lines.forEach((line, row) => {
      const wide = line.reduce((sum, w, i) => sum + w.w + (i && !w.glue ? space : 0), 0);
      const dir = fitted.rtl ? -1 : 1;
      // `x` is where lines of the whole film begin, which can be the right.
      let x = at.center
        ? at.x - (dir * wide) / 2
        : fitted.rtl === this.rtl
          ? at.x
          : at.x - fitted.width;
      line.forEach((w, i) => {
        if (i && !w.glue) x += dir * space;
        const start = at.from + n++ * gap;
        const shown = out(clamp((t - start) / 0.6));
        const gone = clamp((t - at.to - n * 0.012) / 0.26) ** 3;
        const part = gone ? 1 - gone : shown;
        const motion = fitted.motion ?? this.motion;
        if (part > 0.001 && motion !== 'rise') {
          const tex = this.tex(w.text, fitted, w.accent ? colors.accent : colors.text);
          const top = at.y + row * size * LEADING - size * 0.13;
          this.stage.draw({
            flat: true,
            tex,
            x: x + (dir * w.w) / 2,
            y: top + tex.h / 2,
            w: tex.w,
            h: tex.h,
            ...moved(motion, clamp((t - start) / 0.6), gone, n),
            ...(motion === 'fade' ? { y: top + tex.h / 2 + size * 0.14 * (1 - part) } : {}),
          });
        } else if (part > 0.001) {
          const tex = this.tex(w.text, fitted, w.accent ? colors.accent : colors.text);
          const top = at.y + row * size * LEADING - size * 0.13;
          const middle = x + (dir * w.w) / 2;
          this.stage.draw({
            flat: true,
            tex,
            x: middle,
            // Coming, its top shows first, at the bottom edge. Leaving, its bottom stays at the top.
            y: gone ? top + (tex.h * part) / 2 : top + tex.h - (tex.h * part) / 2,
            w: tex.w,
            h: tex.h * part,
            uv: gone ? [0, 1 - part, 1, 1] : [0, 0, 1, part],
            alpha: clamp(part * 2),
          });
        }
        x += dir * w.w;
      });
    });
  }
}
