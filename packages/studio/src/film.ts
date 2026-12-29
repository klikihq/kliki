/** Draws a video from its storyboard, any moment of it. */
import { writeIn, type SavedPage } from '@kliki/page';
import type { Card, Feel, Look, Scene } from './board';
import { colorsFrom, contrast, css, rgbOf, type Colors, type Rgb } from './colors';
import { both, camera, clamp, even, into, mix, pop, REST, soft, span, type Key } from './ease';
import { countAt, countOf, pageWithout, partsOf, type NumberOnPage } from './layout';
import { drawExtra, type Kit } from './extras';
import { changeOf, rowsOf } from './places';
import { Stage, type Camera, type Quad, type Tex } from './stage';
import { subtitles, type Subtitle } from './subtitles';
import {
  partAt,
  STEP_OUT,
  TURN,
  type Box,
  type Entry,
  type Part,
  type Plan,
  type ScreenFacts,
} from './timing';
import { rhythm, typedIn, typedOn, written, type Line, type Pixels } from './typing';
import { Words, type Fitted, type Motion } from './words';

export type Still = {
  source: CanvasImageSource;
  width: number;
  height: number;
  /** Drawn from shapes, so it can be made larger. */ sharp: boolean;
};
export type Moving = {
  at: (seconds: number) => Promise<CanvasImageSource | null>;
  close: () => void;
};

/** What the film is made of. The app gives it; nothing here knows where it is kept. */
export type Material = {
  color: string;
  font: string;
  rtl: boolean;
  phone: boolean;
  /** Under a scene that an AI voice speaks in. */
  aiNote: string;
  logos: Still[];
  screen: (step: string) => ScreenFacts | undefined;
  picture: (step: string) => Promise<Still | null>;
  page: (step: string) => { page: SavedPage; file: (id: string) => string } | null;
  clip: (step: string) => Promise<Moving | null>;
  /** A logo or a photo of a scene. */
  image?: (assetId: string) => Promise<Still | null>;
  /** Somebody who talks in a corner during the whole video. */
  camera?: () => Promise<Moving | null>;
  /** Whether AI made this sound. */
  ai: (assetId: string) => boolean;
};

type Feeling = {
  motion: Motion;
  /** How much of the angle a camera has. */
  tilt: number;
  /** Turned a little, like something put down in a hurry. */
  roll: number;
  /** Windows go a little too far and come back. */
  bounce: boolean;
  /** Slabs of color cover the change from one scene to the next. */
  slabs: boolean;
  /** Words are larger or smaller than usual. */
  words: number;
  shade: number;
};
const FEELINGS: Record<Feel, Feeling> = {
  cinematic: { motion: 'rise', tilt: 1, roll: 0, bounce: false, slabs: false, words: 1, shade: 1 },
  minimal: {
    motion: 'fade',
    tilt: 0,
    roll: 0,
    bounce: false,
    slabs: false,
    words: 0.86,
    shade: 0.55,
  },
  bold: {
    motion: 'slam',
    tilt: 0.25,
    roll: 0,
    bounce: false,
    slabs: true,
    words: 1.16,
    shade: 0.7,
  },
  playful: {
    motion: 'pop',
    tilt: 0.45,
    roll: 0.022,
    bounce: true,
    slabs: false,
    words: 1,
    shade: 0.8,
  },
};

const SIZES = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080] } as const;
export const sizeOf = (shape: Look['shape']) => {
  const [width, height] = SIZES[shape];
  return { width, height };
};
/** The bar above a window, in the units of the room. */
const BAR = 38;
const ROUND = 16;
/** A list has changed after this many seconds. */
const SHIFT = 1.15;
/** And what a click opened is there after this many. */
const OPEN = 0.75;

type Loaded = {
  /** The page in the room, without its bar. */
  w: number;
  h: number;
  phone: boolean;
  full: Tex;
  /** A small copy, to look up colors. */
  small: HTMLCanvasElement;
  /** The page without what steps out of it. */
  holes: Map<string, Tex>;
  build: {
    plate: Tex;
    blocks: Box[];
    numbers: (NumberOnPage & { room: Box; tex?: Tex })[];
    charts: Box[];
    canvas: () => HTMLCanvasElement;
  } | null;
  clip: { moving: Moving; tex?: Tex; at: number } | null;
  /** The opened page, for its fonts. */
  layout: { close: () => void } | null;
  /** Everything to give back when it isn't needed any more. */
  textures: Tex[];
};
type Block = {
  note: Fitted | null;
  number: Fitted | null;
  text: Fitted | null;
  height: number;
};

function sketch(
  w: number,
  h: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
  canvas = document.createElement('canvas'),
) {
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  paint(canvas.getContext('2d')!);
  return canvas;
}

/** Elements that are taken out of a page together, or nothing where a place was drawn by hand. */
const holesOf = (cards: Card[]) =>
  cards.every((c) => c.k !== null) ? cards.map((c) => c.k).join() : '';
/** A place in the pixels of a picture. */
const pixelsOf = (b: Box, W: number, H: number): Box => ({
  x: Math.round(b.x * W),
  y: Math.round(b.y * H),
  w: Math.max(1, Math.round(b.w * W)),
  h: Math.max(1, Math.round(b.h * H)),
});
const cut = (source: CanvasImageSource, { x, y, w, h }: Box): Pixels =>
  sketch(w, h, (ctx) => ctx.drawImage(source, x, y, w, h, 0, 0, w, h))
    .getContext('2d')!
    .getImageData(0, 0, w, h);

/** What is typed, in the room. */
type Writing = {
  /** The screen after typing, with an empty field. */
  blank: Tex;
  lines: Line[];
  /** When each letter comes, from 0 to 1. */
  times: number[];
  color: Rgb;
};
/** A list that changes from one screen to the next. */
type Shift = {
  plate: Tex;
  going: Box[];
  staying: { from: Box; to: Box }[];
  coming: Box[];
};

const shut = (l: Loaded | null) => {
  l?.clip?.moving.close();
  l?.layout?.close();
};

export class Film {
  readonly stage: Stage;
  readonly colors: Colors;
  private readonly words: Words;
  private readonly W: number;
  private readonly H: number;
  private readonly loaded = new Map<string, Promise<Loaded | null>>();
  private readonly ready = new Map<string, Loaded | null>();
  private readonly small = new Map<string, Tex>();
  private readonly images = new Map<string, Tex | null>();
  private readonly feel: Feeling;
  private said: Subtitle[];
  private camera: { moving: Moving; tex?: Tex; at: number; here?: boolean } | null | undefined;
  private readonly cams = new Map<number, Camera>();
  private readonly blocks = new Map<number, Block>();
  private ground!: Tex;
  private bar!: Tex;
  private arrow!: Tex;
  private ring!: Tex;
  private logos: Tex[] = [];
  private closed = false;

  private constructor(
    private plan: Plan,
    private readonly look: Look,
    private readonly material: Material,
    pixels: number,
    canvas?: HTMLCanvasElement,
  ) {
    const { width, height } = sizeOf(look.shape);
    [this.W, this.H] = [width, height];
    this.stage = new Stage(width, height, pixels, canvas);
    this.colors = colorsFrom(material.color, look.ground);
    this.feel = FEELINGS[look.feel];
    this.words = new Words(this.stage, material.font, material.rtl, this.feel.motion);
    this.said = subtitles(plan, look.shape === 'wide' ? 56 : 36);
  }

  /** `pixels`: 1 for 1080 lines. Throws NoStage where nothing can be drawn. */
  static open(
    plan: Plan,
    look: Look,
    material: Material,
    options: { pixels?: number; canvas?: HTMLCanvasElement } = {},
  ): Film {
    const film = new Film(plan, look, material, options.pixels ?? 1, options.canvas);
    film.paint();
    return film;
  }

  /** Changes what happens, but not how it looks. What is loaded stays. */
  replan(plan: Plan) {
    /** What a screen has to be taken apart for. */
    const needs = (p: Plan, step: string) =>
      p.parts
        .filter((x) => x.scene.step === step)
        .map((x) => (x.shot === 'build' ? 'build' : x.cards ? holesOf(x.cards.list) : ''))
        .filter(Boolean)
        .sort()
        .join('|');
    for (const step of [...this.loaded.keys()])
      if (needs(this.plan, step) !== needs(plan, step)) this.forget(step);
    this.plan = plan;
    this.said = subtitles(plan, this.look.shape === 'wide' ? 56 : 36);
    this.blocks.clear();
    this.cams.clear();
  }

  get canvas() {
    return this.stage.canvas;
  }

  close() {
    this.closed = true;
    this.camera?.moving.close();
    for (const waiting of this.loaded.values()) void waiting.then(shut).catch(() => undefined);
    this.stage.close();
  }

  // -------------------------------------------------------------------------
  // What stays the same
  // -------------------------------------------------------------------------

  private paint() {
    const { stage, colors } = this;
    const [w, h] = [this.W / 2, this.H / 2];
    this.ground = stage.texture(
      sketch(w, h, (ctx) => {
        ctx.fillStyle = css(colors.ground);
        ctx.fillRect(0, 0, w, h);
        const large = Math.max(w, h);
        const { feel } = this.look;
        if (feel === 'bold') {
          // Two flat fields with a hard edge.
          ctx.fillStyle = css(colors.glow, 0.55);
          ctx.beginPath();
          ctx.moveTo(w * 0.62, 0);
          ctx.lineTo(w, 0);
          ctx.lineTo(w, h);
          ctx.lineTo(w * 0.34, h);
          ctx.fill();
        }
        const glow = { cinematic: 1, minimal: 0.25, bold: 0, playful: 0.6 }[feel];
        for (const [x, y, r, a] of [
          [0.74, 0.1, 0.66, 0.85],
          [0.1, 0.98, 0.5, 0.7],
        ] as const) {
          const g = ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * large);
          g.addColorStop(0, css(colors.glow, a * glow));
          g.addColorStop(1, css(colors.glow, 0));
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        }
        // A little grain, so the soft colors don't show steps.
        const all = ctx.getImageData(0, 0, w, h);
        let seed = 7;
        for (let i = 0; i < all.data.length; i += 4) {
          seed = (seed * 16807) % 2147483647;
          const n = (seed % 5) - 2;
          for (let c = 0; c < 3; c++) all.data[i + c]! += n;
        }
        ctx.putImageData(all, 0, 0);
      }),
    );
    this.bar = stage.texture(
      sketch(2560, BAR * 2, (ctx) => {
        ctx.fillStyle = '#e8e8ea';
        ctx.fillRect(0, 0, 2560, BAR * 2);
        ctx.fillStyle = '#fafafa';
        ctx.beginPath();
        ctx.roundRect(880, 14, 800, BAR * 2 - 28, 16);
        ctx.fill();
        ctx.fillStyle = '#c6c6cc';
        for (const i of [0, 1, 2]) {
          ctx.beginPath();
          ctx.arc(48 + i * 40, BAR, 12, 0, 7);
          ctx.fill();
        }
      }),
    );
    this.arrow = stage.texture(
      sketch(160, 200, (ctx) => {
        ctx.shadowColor = 'rgb(0 0 0 / .4)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 6;
        const path = new Path2D('M20 16 L20 144 L52 114 L74 164 L98 153 L76 105 L120 102 Z');
        ctx.lineJoin = 'round';
        ctx.lineWidth = 12;
        ctx.strokeStyle = '#fff';
        ctx.stroke(path);
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = '#111';
        ctx.fill(path);
      }),
    );
    this.ring = stage.texture(
      sketch(256, 256, (ctx) => {
        ctx.strokeStyle = this.material.color;
        ctx.lineWidth = 12;
        ctx.arc(128, 128, 118, 0, 7);
        ctx.stroke();
      }),
    );
    this.logos = this.material.logos.map((logo) => stage.texture(this.logoCard(logo)));
  }

  /** Dark logos stand on a white card, so they can be seen on dark. */
  private logoCard(logo: Still) {
    const h = 240;
    const w = Math.min(960, (logo.width / logo.height) * h);
    const scale = Math.min(w / logo.width, h / logo.height);
    const [lw, lh] = [logo.width * scale, logo.height * scale];
    const plain = sketch(lw, lh, (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(logo.source, 0, 0, lw, lh);
    });
    const { data } = plain.getContext('2d')!.getImageData(0, 0, plain.width, plain.height);
    let [sum, weight, empty] = [0, 0, 0];
    for (let i = 0; i < data.length; i += 16) {
      const a = data[i + 3]! / 255;
      const c: Rgb = [data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255];
      sum += Math.min(3, contrast(c, this.colors.ground)) * a;
      weight += a;
      empty += 1 - a;
    }
    const readable = !weight || sum / weight > 2.2;
    // A logo with a ground of its own only gets round corners.
    const filled = empty < 1;
    const pad = readable || filled ? 0 : 44;
    return sketch(lw + pad * 2, lh + pad * 2, (ctx) => {
      ctx.beginPath();
      ctx.roundRect(0, 0, lw + pad * 2, lh + pad * 2, filled || pad ? 36 : 0);
      if (pad) {
        ctx.fillStyle = '#fff';
        ctx.fill();
      }
      ctx.clip();
      ctx.drawImage(plain, pad, pad);
    });
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  private load1(step: string): Promise<Loaded | null> {
    const have = this.loaded.get(step);
    if (have) return have;
    const loading = this.make(step).then((l) => {
      this.ready.set(step, l);
      return l;
    });
    loading.catch(() => this.loaded.delete(step));
    this.loaded.set(step, loading);
    return loading;
  }

  private async make(step: string): Promise<Loaded | null> {
    const { stage, material } = this;
    const facts = material.screen(step);
    const still = await material.picture(step);
    if (!still || !facts || this.closed) return null;
    const [W, H] = [still.width, still.height];
    const phone = H > W * (material.phone ? 1.2 : 1.7);
    // A window of the usual shape is 1280 by 800 in the room.
    const scale = Math.min(1280 / W, (H > W ? 1000 : 800) / H);
    const [w, h] = [W * scale, H * scale];
    const sharpness = still.sharp
      ? Math.min(2, 3200 / Math.max(W, H))
      : Math.min(1, 3600 / Math.max(W, H));
    const flat = (source: CanvasImageSource) =>
      sketch(W * sharpness, H * sharpness, (ctx) => {
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, W * sharpness, H * sharpness);
        ctx.drawImage(source, 0, 0, W * sharpness, H * sharpness);
      });
    const picture = flat(still.source);
    const room = (b: Box): Box => ({
      x: (b.x + b.w / 2) * scale - w / 2,
      y: (b.y + b.h / 2) * scale - h / 2,
      w: b.w * scale,
      h: b.h * scale,
    });
    const full = stage.texture(picture);
    const loaded: Loaded = {
      w,
      h,
      phone,
      full,
      small: sketch(Math.min(800, W), (Math.min(800, W) * H) / W, (ctx) => {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(picture, 0, 0, ctx.canvas.width, ctx.canvas.height);
      }),
      holes: new Map(),
      build: null,
      clip: null,
      layout: null,
      textures: [full],
    };

    const uses = this.plan.parts.filter((p) => p.scene.step === step);
    if (uses.some((p) => p.shot === 'build')) {
      const source = material.page(step);
      if (source)
        try {
          const layout = await partsOf(source.page, source.file);
          loaded.layout = layout;
          const { blocks, numbers, charts, canvas } = layout;
          if (blocks.length > 1) {
            const counted = numbers.filter((n) => countOf(n.text));
            const plate = stage.texture(
              flat(await pageWithout(source.page, source.file, new Set(blocks.map((b) => b.k)))),
            );
            // The blocks are cut out of a page whose numbers are missing: they are drawn on top.
            // A chart waits too, until it grows.
            const later = [...counted, ...charts].map((n) => n.k);
            const without = later.length
              ? stage.texture(flat(await pageWithout(source.page, source.file, new Set(later))))
              : full;
            loaded.textures.push(plate);
            if (without !== full) loaded.textures.push(without);
            loaded.build = {
              plate,
              blocks: blocks.map((b) => room(b.box)),
              numbers: counted.map((n) => ({ ...n, room: room(n.box) })),
              charts: charts.map((c) => room(c.box)),
              canvas,
            };
            this.numberless.set(loaded, without);
          }
        } catch {
          // Then the page comes as a whole.
        }
    }
    for (const p of uses) {
      const key = p.cards && holesOf(p.cards.list);
      const source = key && !loaded.holes.has(key) ? material.page(step) : null;
      if (!key || !source) continue;
      const without = await pageWithout(
        source.page,
        source.file,
        new Set(p.cards!.list.map((c) => c.k!)),
      )
        .then(flat)
        .catch(() => null);
      if (!without) continue;
      const tex = stage.texture(without);
      loaded.textures.push(tex);
      loaded.holes.set(key, tex);
    }
    if (uses.some((p) => p.clip)) {
      const moving = await material.clip(step);
      if (moving) loaded.clip = { moving, at: -1 };
    }
    return loaded;
  }
  private readonly numberless = new WeakMap<Loaded, Tex>();

  /** The color most of a place has, such as that of a button. */
  private colorIn(picture: HTMLCanvasElement, s: Box): Rgb {
    const tiny = sketch(12, 6, (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        picture,
        s.x * picture.width,
        s.y * picture.height,
        Math.max(1, s.w * picture.width),
        Math.max(1, s.h * picture.height),
        0,
        0,
        12,
        6,
      );
    });
    const { data } = tiny.getContext('2d')!.getImageData(0, 0, 12, 6);
    const middle = (c: number) => {
      const all = Array.from({ length: 72 }, (_, i) => data[i * 4 + c]!).sort((a, b) => a - b);
      return all[36]! / 255;
    };
    return [middle(0), middle(1), middle(2)];
  }

  /** What a scene goes to, in the room. */
  private spot(part: Part, l: Loaded): Box | null {
    return part.spot && this.inRoom(l, part.spot);
  }
  /** What the camera goes to: a field together with its button, so it needn't move in between. */
  private aim(part: Part, l: Loaded): Box | null {
    const spot = this.spot(part, l);
    const send = part.entry?.send;
    if (!spot || !send) return spot;
    const b = this.inRoom(l, send);
    const [x1, x2] = [
      Math.min(spot.x - spot.w / 2, b.x - b.w / 2),
      Math.max(spot.x + spot.w / 2, b.x + b.w / 2),
    ];
    const [y1, y2] = [
      Math.min(spot.y - spot.h / 2, b.y - b.h / 2),
      Math.max(spot.y + spot.h / 2, b.y + b.h / 2),
    ];
    if (x2 - x1 > l.w * 0.75 || y2 - y1 > l.h * 0.6) return spot;
    return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: x2 - x1, h: y2 - y1 };
  }
  private inRoom(l: Loaded, s: Box): Box {
    const [w, h] = [Math.max(6, s.w * l.w), Math.max(6, s.h * l.h)];
    return { x: s.x * l.w + w / 2 - l.w / 2, y: s.y * l.h + h / 2 - l.h / 2, w, h };
  }

  private readonly shifts = new Map<string, Promise<void>>();
  private readonly shifted = new Map<string, Shift>();
  /** Finds out how a list changes from one screen to the next. */
  private shift(a: string, b: string): Promise<void> {
    const key = `${a} ${b}`;
    const have = this.shifts.get(key);
    if (have) return have;
    const made = (async () => {
      const [from, to] = [this.material.page(a), this.material.page(b)];
      if (!from || !to || a === b) return;
      const change = changeOf(await rowsOf(from.page, from.file), await rowsOf(to.page, to.file));
      const l = change && (await this.load1(b));
      if (!change || !l || this.closed) return;
      const [W, H] = [to.page.width, to.page.height];
      const plain = await pageWithout(to.page, to.file, new Set(change.rows));
      const scale = Math.min(2, 3200 / Math.max(W, H));
      const plate = this.stage.texture(
        sketch(W * scale, H * scale, (ctx) => {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, W * scale, H * scale);
          ctx.drawImage(plain, 0, 0, W * scale, H * scale);
        }),
      );
      const room = (x: Box) => this.inRoom(l, { x: x.x / W, y: x.y / H, w: x.w / W, h: x.h / H });
      this.shifted.set(key, {
        plate,
        going: change.going.map(room),
        staying: change.staying.map((s) => ({ from: room(s.from), to: room(s.to) })),
        coming: change.coming.map(room),
      });
    })();
    // Then the screens only fade.
    const safe = made.catch(() => undefined);
    this.shifts.set(key, safe);
    return safe;
  }

  private forget(step: string) {
    for (const key of [...this.shifts.keys()])
      if (key.split(' ').includes(step)) {
        this.shifts.delete(key);
        const old = this.shifted.get(key);
        this.shifted.delete(key);
        if (old) this.stage.free(old.plate);
      }
    for (const key of [...this.reading.keys()])
      if (key.split(' ').includes(step)) {
        this.reading.delete(key);
        const old = this.writings.get(key);
        this.writings.delete(key);
        if (old) this.stage.free(old.blank);
      }
    const waiting = this.loaded.get(step);
    this.loaded.delete(step);
    const l = this.ready.get(step);
    this.ready.delete(step);
    if (l) {
      for (const tex of l.textures) this.stage.free(tex);
      if (l.clip?.tex) this.stage.free(l.clip.tex);
      shut(l);
    } else void waiting?.then(shut).catch(() => undefined);
  }

  /** Gets everything ready that shows at `t`. Must be waited for before drawing it. */
  async load(t: number): Promise<void> {
    const part = partAt(this.plan, t);
    const { parts } = this.plan;
    const near = [part.index - 1, part.index, part.index + 1];
    const wanted = near.flatMap((i) => parts[i] ?? []);
    const stepsOf = (p: Part) => [...new Set([p.scene.step, p.last])].filter((s) => s !== null);
    const steps = new Set(wanted.flatMap(stepsOf));
    for (const step of [...this.loaded.keys()]) if (!steps.has(step)) this.forget(step);
    const now = wanted.filter((p) => p.index <= part.index);
    await Promise.all(now.flatMap(stepsOf).map((step) => this.load1(step)));
    await Promise.all(now.map((p) => this.write(p)));
    const [last] = part.index ? [parts[part.index - 1]!] : [];
    if (part.turn === 'stay' && t - part.from < SHIFT && last?.last && part.scene.step)
      await this.shift(last.last, part.scene.step);
    // The one after can come while this one shows.
    for (const step of steps) void this.load1(step).catch(() => undefined);
    for (const p of wanted) void this.write(p);
    for (const step of [...part.wall, ...part.pair, ...(parts[part.index - 1]?.pair ?? [])])
      if (!this.small.has(step)) await this.loadSmall(step);
    for (const p of now) for (const id of p.scene.images) await this.loadImage(id);
    await this.person(t);
    for (const p of now) if (p.clip && p.scene.step) await this.frame(p, t - p.from);
  }

  private async loadImage(id: string) {
    if (this.images.has(id)) return;
    const still = await this.material.image?.(id).catch(() => null);
    if (this.closed) return;
    if (!still) {
      this.images.set(id, null);
      return;
    }
    const s = Math.min(still.sharp ? 3 : 1, 700 / Math.max(still.width, still.height));
    const [w, h] = [still.width * s, still.height * s];
    const canvas = sketch(w, h, (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(still.source, 0, 0, w, h);
    });
    this.images.set(id, this.stage.texture(canvas));
  }

  /** The next picture of who talks in the corner. */
  private async person(t: number) {
    if (this.camera === undefined) {
      const moving = await this.material.camera?.();
      this.camera = moving ? { moving, at: -1 } : null;
    }
    const { camera } = this;
    if (!camera || camera.at === t || this.closed) return;
    if (t < camera.at) {
      camera.moving.close();
      const again = await this.material.camera?.();
      if (!again) return;
      camera.moving = again;
    }
    const source = await camera.moving.at(t);
    camera.at = t;
    camera.here = !!source;
    if (source) camera.tex = this.stage.texture(source as HTMLCanvasElement, camera.tex);
  }
  private corner() {
    const tex = this.camera?.tex;
    if (!tex || !this.camera?.here) return;
    const { W, H, colors, stage } = this;
    const size = this.look.shape === 'wide' ? 250 : 270;
    const [x, y] = [this.words.rtl ? size / 2 + 48 : W - size / 2 - 48, H - size / 2 - 48];
    const ratio = tex.w / tex.h;
    const [cx, cy] = [Math.min(1, 1 / ratio) / 2, Math.min(1, ratio) / 2];
    const round = { flat: true, x, y, radius: 999 };
    this.shadow({ ...round, w: size, h: size }, 50, 0.4);
    stage.draw({ ...round, w: size + 12, h: size + 12, color: colors.main });
    stage.draw({ ...round, w: size, h: size, tex, uv: [0.5 - cx, 0.5 - cy, 0.5 + cx, 0.5 + cy] });
  }

  private async loadSmall(step: string) {
    const still = await this.material.picture(step);
    if (!still || this.closed) return;
    const w = 900;
    const h = (still.height / still.width) * w;
    const canvas = sketch(w, Math.min(h, w * (h > w ? 2.2 : 0.625)), (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(still.source, 0, 0, w, h);
    });
    this.small.set(step, this.stage.texture(canvas));
  }

  /** The picture of the clip at this moment. */
  private async frame(part: Part, local: number) {
    const l = this.ready.get(part.scene.step!);
    if (!l?.clip || !part.clip || local > part.clip[1]) return;
    const at = clamp(local - part.clip[0], 0, part.clip[1] - part.clip[0]);
    if (l.clip.at === at) return;
    if (at < l.clip.at) {
      // Films only run forwards: going back means starting again.
      l.clip.moving.close();
      const again = await this.material.clip(part.scene.step!);
      if (!again) return;
      l.clip.moving = again;
    }
    const source = await l.clip.moving.at(at);
    l.clip.at = at;
    if (source) l.clip.tex = this.stage.texture(source as HTMLCanvasElement, l.clip.tex);
  }

  // -------------------------------------------------------------------------
  // Where the camera is
  // -------------------------------------------------------------------------

  /** Seen from the side, with the words next to it. */
  private beside(part: Part, l: Loaded, drift: number): Camera {
    const { W, H } = this;
    const bare = !part.scene.text && !part.scene.number && !part.scene.note;
    const { side } = part;
    const high = l.h + (l.phone ? 0 : BAR);
    if (this.look.shape === 'wide') {
      const place = bare ? { w: 1420, h: 880 } : { w: 1190, h: 800 };
      const zoom = Math.min(place.w / l.w, place.h / high);
      const yaw = (bare ? 0.12 : 0.28) * side * (1 - drift * 0.4);
      return {
        ...REST,
        zoom: zoom * (1 + drift * 0.02),
        yaw,
        pitch: 0.07 - drift * 0.03,
        ox: bare ? 0 : 390 * side,
        oy: 20,
      };
    }
    const tall = this.look.shape === 'tall';
    const place = bare
      ? { w: W * 0.94, h: H * 0.8 }
      : tall
        ? { w: 1000, h: 1120 }
        : { w: 920, h: 640 };
    const zoom = Math.min(place.w / l.w, place.h / high);
    return {
      ...REST,
      zoom: zoom * (1 + drift * 0.03),
      yaw: 0.16 * side * (1 - drift * 0.4),
      pitch: 0.12 - drift * 0.05,
      oy: bare ? 10 : tall ? 260 : 180,
    };
  }

  /** `fill`: how much of the picture it may take. What is read there needs more. */
  private close1(l: Loaded, b: Box, card: boolean, fill = 0.42): Camera {
    const { W, H } = this;
    const least = Math.min(W / l.w, H / (l.h + BAR)) * 1.12;
    const zoom = clamp(Math.min((W * fill) / b.w, (H * 0.3) / b.h), least, Math.max(least, 2.3));
    /** Keeps the window filling the picture where it can. */
    const hold = (at: number, half: number, view: number) =>
      half > view * 0.92 ? clamp(at, -half + view * 0.92, half - view * 0.92) : at * 0.4;
    return {
      ...REST,
      x: hold(b.x, l.w / 2, W / 2 / zoom),
      y: hold(b.y, l.h / 2 + BAR / 2, H / 2 / zoom),
      zoom,
      yaw: 0.03,
      pitch: 0.03,
      oy: card ? -H * 0.03 : 0,
    };
  }

  private under(l: Loaded, drift: number): Camera {
    const { W, H } = this;
    const wide = this.look.shape === 'wide';
    return {
      ...REST,
      zoom: ((wide ? 1240 : W * 0.95) / l.w) * (1 + drift * 0.05),
      yaw: -0.22 + drift * 0.14,
      pitch: 0.5 - drift * 0.1,
      roll: 0.03,
      y: -l.h * 0.1,
      oy: wide ? H * 0.42 : H * 0.3,
    };
  }

  private cam(part: Part, local: number): Camera {
    return this.tilted(part, this.camOf(part, local));
  }
  private tilted(part: Part, cam: Camera): Camera {
    const { tilt, roll } = this.feel;
    return {
      ...cam,
      yaw: cam.yaw * tilt,
      pitch: cam.pitch * tilt,
      roll: cam.roll * tilt + roll * part.side,
    };
  }
  private camOf(part: Part, local: number): Camera {
    const l = part.scene.step ? this.ready.get(part.scene.step) : null;
    if (!l) return REST;
    const { W, H } = this;
    const before = this.plan.parts[part.index - 1];
    const spot = this.aim(part, l);
    const fill = part.typing ? (this.look.shape === 'wide' ? 0.62 : 0.88) : undefined;
    const keys: Key[] = [];
    const goesOn = (part.turn === 'stay' || part.turn === 'grow') && !!before;
    const start = goesOn ? this.endCam(before) : null;
    if (part.scene.kind === 'title') {
      keys.push(
        { t: 0, cam: this.under(l, 0) },
        { t: part.length, cam: this.under(l, 1), ease: even },
      );
      return camera(keys, local);
    }
    if (part.cards) {
      const [first, end] = [part.cards.at[0]!, part.cards.at.at(-1)! + STEP_OUT];
      const zoom = Math.min((W * 0.86) / l.w, (H * 0.84) / (l.h + BAR));
      const front = { ...REST, zoom, oy: 16 };
      keys.push(
        { t: 0, cam: start ?? { ...front, yaw: 0.16 * part.side, pitch: 0.08 } },
        {
          t: first,
          cam: { ...front, yaw: 0.05 * part.side, pitch: 0.03 },
          ease: start ? both : even,
        },
        { t: end, cam: front },
      );
      return camera(keys, local);
    }
    if (part.card && spot) {
      const close = this.close1(l, spot, true, fill);
      const nearer = { ...close, zoom: close.zoom * 1.035 };
      keys.push(
        { t: 0, cam: start ?? close },
        { t: 1.05, cam: close },
        { t: part.length, cam: nearer, ease: even },
      );
      return camera(keys, local);
    }
    const [a, b] = [this.beside(part, l, 0), this.beside(part, l, 1)];
    keys.push({ t: 0, cam: start ?? a }, { t: start ? TURN + 0.05 : 0.01, cam: a });
    if (part.move !== null && spot) {
      const close = this.close1(l, spot, false, fill);
      keys.push(
        { t: Math.max(TURN + 0.1, part.move), cam: b, ease: even },
        { t: part.move + 1, cam: close },
        { t: part.length + 0.01, cam: { ...close, zoom: close.zoom * 1.02 }, ease: even },
      );
    } else keys.push({ t: part.length, cam: b, ease: even });
    return camera(keys, local);
  }
  private endCam(part: Part): Camera {
    const have = this.cams.get(part.index);
    if (have) return have;
    const cam = this.camOf(part, part.length);
    // Only once everything it depends on is there.
    if (part.scene.step && this.ready.get(part.scene.step)) this.cams.set(part.index, cam);
    return cam;
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  private shadow(q: Quad, soft: number, alpha: number, down = soft * 0.4) {
    const { tex: _, dim: __, ...rest } = q;
    this.stage.draw({ ...rest, color: this.colors.shadow, blur: soft, alpha, y: q.y + down });
  }

  private window(
    l: Pick<Loaded, 'w' | 'h' | 'phone'>,
    tex: Tex,
    more: { x?: number; y?: number; dim?: number; shade?: number } = {},
  ) {
    const { stage } = this;
    const [x, y, dim] = [more.x ?? 0, more.y ?? 0, more.dim ?? 0];
    const light = (this.look.ground === 'light' ? 0.55 : 1) * this.feel.shade;
    if (l.phone) {
      const whole = { x, y, w: l.w + 26, h: l.h + 26, radius: 52 };
      this.shadow(whole, 80, 0.5 * light * (more.shade ?? 1), 44);
      stage.draw({ ...whole, color: [0.06, 0.06, 0.07] });
      stage.draw({ x, y, w: l.w, h: l.h, tex, radius: 40, dim });
      return;
    }
    const whole = { x, y: y - BAR / 2, w: l.w, h: l.h + BAR, radius: ROUND };
    this.shadow(whole, 90, 0.5 * light * (more.shade ?? 1), 50);
    stage.draw({ ...whole, color: [0.91, 0.91, 0.918], dim });
    const lines = { x, y: y - l.h / 2 - BAR / 2, w: l.w, h: BAR, radius: ROUND };
    // The dots keep their shape in a narrow window: only the left end of the bar is shown.
    if (l.w >= 1000) stage.draw({ ...lines, tex: this.bar, dim });
    else
      stage.draw({
        ...lines,
        w: 170,
        x: x - l.w / 2 + 85,
        tex: this.bar,
        uv: [0, 0, 170 / 1280, 1],
        dim,
      });
    // Only the lower corners of the page are round; the upper ones lie under the bar.
    stage.draw({ x, y, w: l.w, h: l.h, tex, radius: ROUND, dim });
    stage.draw({
      x,
      y: y - l.h / 2 + ROUND / 2,
      w: l.w,
      h: ROUND,
      tex,
      uv: [0, 0, 1, ROUND / l.h],
      dim,
    });
  }

  /** A part of the picture, on its own. */
  private cutout(l: Loaded, tex: Tex, b: Box, more: Partial<Quad> = {}): Quad {
    return {
      ...b,
      tex,
      uv: [
        (b.x - b.w / 2 + l.w / 2) / l.w,
        (b.y - b.h / 2 + l.h / 2) / l.h,
        (b.x + b.w / 2 + l.w / 2) / l.w,
        (b.y + b.h / 2 + l.h / 2) / l.h,
      ],
      ...more,
    };
  }

  private cursor(part: Part, l: Loaded, local: number) {
    const spot = this.spot(part, l);
    if (part.click === null || !spot) return;
    const { stage } = this;
    const touch = (b: Box) => [b.x, b.y + Math.min(b.h * 0.12, 6)] as const;
    const before = this.plan.parts[part.index - 1];
    const from = part.card && before?.click ? this.ready.get(before.scene.step!) : null;
    const old = from
      ? before!.send
        ? this.inRoom(from, before!.send.box)
        : this.spot(before!, from)
      : null;
    const send = part.send && this.inRoom(l, part.send.box);
    const sending = !!send && !!part.send && local >= part.send.from;
    const [tx, ty] = touch(sending ? send : spot);
    let [begin, click] = [part.move !== null ? part.move + 0.1 : 0.15, part.click];
    let start: readonly [number, number] = old
      ? [old.x, old.y]
      : [tx + (tx > l.w * 0.2 ? -260 : 260), ty + (ty > l.h * 0.25 ? -190 : 210)];
    if (sending) [begin, click, start] = [part.send!.from, part.send!.click, touch(spot)];
    if (local < (old ? 0 : begin)) return;
    const k = span(local, begin, Math.min(click - 0.12, begin + 1.05), soft);
    const x = mix(start[0], tx, k);
    // People's hands move in a slight bow.
    const y = mix(start[1], ty, k) - Math.sin(k * Math.PI) * 26;
    // Always the same size on the screen, however close the camera is.
    const size = 1 / stage.cam.zoom;
    const wave = span(local, click, click + 0.55);
    if (local > click && wave < 1)
      stage.draw({
        x: tx,
        y: ty,
        w: 190 * wave * size,
        h: 190 * wave * size,
        tex: this.ring,
        alpha: 1 - wave,
      });
    const press = Math.max(0, 1 - Math.abs(local - click) / 0.13);
    const s = size * (1 - 0.18 * press) * 0.5;
    let alpha = old || sending ? 1 : span(local, begin, begin + 0.25);
    // Nobody moves the mouse while typing, and it would cover the words.
    if (part.typing && !sending)
      alpha *= 1 - span(local, part.typing[0] - 0.15, part.typing[0] + 0.1);
    else if (sending) alpha = span(local, begin, begin + 0.2);
    stage.draw({ x: x + 60 * s, y: y + 84 * s, w: 160 * s, h: 200 * s, tex: this.arrow, alpha });
  }

  /** One scene with a window. `tx`, `ty` move it on the screen, while it comes or goes. */
  private screen(part: Part, local: number, cam: Camera) {
    const l = part.scene.step ? this.ready.get(part.scene.step) : null;
    if (!l) return;
    const { stage } = this;
    stage.cam = cam;
    const filmed = part.clip && local < part.clip[1] && l.clip?.tex ? l.clip.tex : null;
    const tex = filmed ?? l.full;
    const inside = this.plan.parts[part.index + 1]?.turn;

    if (part.shot === 'build' && l.build) {
      this.building(l, local);
      return;
    }
    if (part.cards) {
      this.steppingOut(part, part.cards, l, tex, local);
      return;
    }
    const spot = this.spot(part, l);
    if (part.lift && spot) {
      const back = inside === 'stay' ? 1 - span(local, part.length - 0.4, part.length, both) : 1;
      const k = span(local, part.lift[0], part.lift[0] + 0.75, both) * back;
      this.window(l, tex, { dim: 0.42 * k });
      if (k > 0) this.lifted(l, spot, tex, k);
      return;
    }
    if (part.typing && part.click !== null && spot && local >= part.click) {
      this.typing(part, part.typing, l, tex, spot, local);
      return;
    }
    if (!this.shifting(part, l, local) && !this.opening(part, l, local)) this.window(l, tex);
    if (part.click !== null && spot) {
      const lit =
        span(local, part.click - 0.45, part.click - 0.15) *
        (1 - span(local, part.length + 0.05, part.length + 0.3));
      this.pressed(l, spot, tex, lit, local - part.click);
      this.cursor(part, l, local);
    }
  }

  /** What is about to be clicked is outlined, and gives way a little at the click. */
  private pressed(l: Loaded, spot: Box, tex: Tex, lit: number, since: number) {
    if (lit <= 0) return;
    this.outline(l, spot, tex, lit);
    const dim = 0.16 * Math.max(0, 1 - Math.abs(since) / 0.16);
    if (dim > 0)
      this.stage.draw(this.cutout(l, tex, spot, { radius: Math.min(14, spot.h / 3), dim }));
  }

  /** A line around what is clicked. */
  private outline(l: Loaded, b: Box, tex: Tex, k: number) {
    const line = 5 / this.stage.cam.zoom + 1;
    const radius = Math.min(14, b.h / 3);
    this.stage.draw({
      ...b,
      w: b.w + line * 2 * k,
      h: b.h + line * 2 * k,
      radius: radius + line,
      color: rgbOf(this.material.color),
      alpha: k,
    });
    this.stage.draw(this.cutout(l, tex, b, { radius }));
  }

  private readonly openings = new Map<string, Box | null>();
  /** The place where two pictures of the same page differ, if it is one: a menu or a window. */
  private differs(a: Loaded, b: Loaded, key: string, near: Box): Box | null {
    const have = this.openings.get(key);
    if (have !== undefined) return have;
    const [w, h] = [160, Math.round((160 * a.h) / a.w)];
    const read = (l: Loaded) =>
      sketch(w, h, (ctx) => {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(l.small, 0, 0, w, h);
      })
        .getContext('2d')!
        .getImageData(0, 0, w, h).data;
    const [p, q] = [read(a), read(b)];
    let [x1, y1, x2, y2, many] = [w, h, -1, -1, 0];
    for (let i = 0; i < p.length; i += 4) {
      const far =
        Math.abs(p[i]! - q[i]!) + Math.abs(p[i + 1]! - q[i + 1]!) + Math.abs(p[i + 2]! - q[i + 2]!);
      if (far < 36) continue;
      const [x, y] = [(i / 4) % w, Math.floor(i / 4 / w)];
      [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
      many++;
    }
    const box = { x: x1 / w, y: y1 / h, w: (x2 + 1 - x1) / w, h: (y2 + 1 - y1) / h };
    const share = box.w * box.h;
    let found: Box | null = null;
    // Large enough to be something, small enough not to be another page, and mostly filled.
    if (x2 > 0 && share > 0.006 && share < 0.5 && many / (w * h) > share * 0.12) {
      const room = this.inRoom(b, box);
      const gap = Math.hypot(
        Math.max(0, Math.abs(room.x - near.x) - (room.w + near.w) / 2),
        Math.max(0, Math.abs(room.y - near.y) - (room.h + near.h) / 2),
      );
      if (gap < a.w * 0.3) found = room;
    }
    this.openings.set(key, found);
    return found;
  }
  /** What a click opened grows out of the place that was clicked. */
  private opening(part: Part, l: Loaded, local: number): boolean {
    const before = this.plan.parts[part.index - 1];
    if (part.turn !== 'stay' || local >= OPEN || !before?.pressed) return false;
    const old = this.ready.get(before.last!);
    if (!old || old === l) return false;
    const spot = this.inRoom(old, before.pressed);
    const box = this.differs(old, l, `${before.last} ${part.scene.step}`, spot);
    if (!box) return false;
    const k = span(local, 0.04, OPEN - 0.05, this.feel.bounce ? pop : soft);
    this.window(old, old.full);
    const at = {
      x: clamp(spot.x, box.x - box.w / 2, box.x + box.w / 2),
      y: clamp(spot.y, box.y - box.h / 2, box.y + box.h / 2),
    };
    const s = mix(0.8, 1, k);
    const q = {
      ...this.cutout(l, l.full, box),
      x: at.x + (box.x - at.x) * s,
      y: at.y + (box.y - at.y) * s,
      w: box.w * s,
      h: box.h * s,
      alpha: clamp(k * 1.6),
    };
    this.shadow(q, 26, 0.3 * k * (1 - span(local, OPEN - 0.15, OPEN, even)));
    this.stage.draw(q);
    return true;
  }

  /** Rows that don't fit leave, the others close up, and new ones come in below. */
  private shifting(part: Part, l: Loaded, local: number): boolean {
    const before = this.plan.parts[part.index - 1];
    if (part.turn !== 'stay' || local >= SHIFT || !before?.last) return false;
    const shift = this.shifted.get(`${before.last} ${part.scene.step}`);
    const old = this.ready.get(before.last);
    if (!shift || !old) return false;
    const { stage } = this;
    this.window(l, shift.plate);
    // Everything around the list changes at once.
    stage.draw({
      x: 0,
      y: 0,
      w: old.w,
      h: old.h,
      tex: old.full,
      radius: ROUND,
      alpha: 1 - span(local, 0, 0.2, even),
    });
    shift.going.forEach((b, i) => {
      const k = span(local, 0.15 + i * 0.045, 0.6 + i * 0.045, into);
      stage.draw({
        ...this.cutout(old, old.full, b),
        x: b.x + k * 380,
        z: k * 120,
        rz: k * 0.05,
        alpha: 1 - k,
      });
    });
    shift.coming.forEach((b, i) => {
      const from = Math.min(0.5, 0.35 + i * 0.05);
      const k = span(local, from, SHIFT - 0.05);
      stage.draw({ ...this.cutout(l, l.full, b), y: b.y + 90 * (1 - k), alpha: k });
    });
    for (const { from, to } of shift.staying) {
      const k = span(local, 0.3, SHIFT - 0.1, both);
      stage.draw({
        ...this.cutout(old, old.full, from),
        y: mix(from.y, to.y, k),
        alpha: 1 - span(local, SHIFT - 0.2, SHIFT, even),
      });
    }
    for (const { to } of shift.staying)
      stage.draw({
        ...this.cutout(l, l.full, to),
        alpha: span(local, SHIFT - 0.25, SHIFT - 0.1, even),
      });
    return true;
  }

  /** Where the cards line up, on the screen: as large as they fit under the words. */
  private lineUp(part: Part, l: Loaded, cards: Box[]): Box[] {
    const { W, H } = this;
    const block = this.block(part);
    const wide = this.look.shape === 'wide';
    const top = block.height ? this.wordsTop() + block.height + (wide ? 50 : 70) : 70;
    const area = { w: W - (wide ? 150 : 90), h: H - top - (wide ? 70 : 110) };
    const [cw, ch] = [Math.max(...cards.map((c) => c.w)), Math.max(...cards.map((c) => c.h))];
    const gap = wide ? 34 : 28;
    let best = { scale: 0, columns: 1 };
    for (let columns = 1; columns <= cards.length; columns++) {
      const rows = Math.ceil(cards.length / columns);
      const scale = Math.min(
        2.5,
        (area.w - gap * (columns - 1)) / columns / cw,
        (area.h - gap * (rows - 1)) / rows / ch,
      );
      // One row, unless two make them clearly larger.
      if (scale > best.scale * (columns === cards.length ? 0.72 : 1.02)) best = { scale, columns };
    }
    const { scale, columns } = best;
    const rows = Math.ceil(cards.length / columns);
    const high = rows * ch * scale + gap * (rows - 1);
    return cards.map((c, i) => {
      const row = Math.floor(i / columns);
      const many = Math.min(columns, cards.length - row * columns);
      const at = (i % columns) - (many - 1) / 2;
      return {
        x: W / 2 + (this.words.rtl ? -1 : 1) * at * (cw * scale + gap),
        y: top + (area.h - high) / 2 + (row + 0.5) * ch * scale + row * gap,
        w: c.w * scale,
        h: c.h * scale,
      };
    });
  }
  /** Where words over a row of cards begin. */
  private wordsTop() {
    return { wide: 90, tall: 210, square: 70 }[this.look.shape];
  }

  /** Cards leave the window one by one and line up, while the window sinks. */
  private steppingOut(
    part: Part,
    { at, list }: NonNullable<Part['cards']>,
    l: Loaded,
    tex: Tex,
    local: number,
  ) {
    const { stage, H, W } = this;
    const { cam } = stage;
    const boxes = list.map((c) => this.inRoom(l, c));
    const [first, last] = [at[0]!, at.at(-1)!];
    const sink = span(local, first + 0.25, last + STEP_OUT, both);
    const down = (sink * H * 1.05) / cam.zoom;
    const plate = l.holes.get(holesOf(list));
    if (sink < 1) {
      const dim = 0.55 * span(local, first, first + 0.6, both);
      const whole = local < first;
      this.window(l, whole ? tex : (plate ?? tex), { y: down, dim });
      if (!whole && !plate)
        // A place that was drawn by hand is covered with the color next to it.
        list.forEach((c, i) => {
          if (local < at[i]!) return;
          const edge = { x: c.x, y: Math.max(0, c.y - 0.012), w: c.w, h: 0.008 };
          const b = boxes[i]!;
          stage.draw({
            ...b,
            y: b.y + down,
            w: b.w + 2,
            h: b.h + 2,
            color: this.colorIn(l.small, edge),
            dim,
          });
        });
    }
    if (local < first) return;
    this.lineUp(part, l, boxes).forEach((to, i) => {
      const from = boxes[i]!;
      const k = span(local, at[i]!, at[i]! + STEP_OUT, both);
      const target = {
        x: (to.x - W / 2 - cam.ox) / cam.zoom + cam.x,
        y: (to.y - H / 2 - cam.oy) / cam.zoom + cam.y,
      };
      const after = local - at[i]! - STEP_OUT;
      const bob = after > 0 ? Math.sin(after * 1.6 + i) * 5 * Math.min(1, after) : 0;
      const lean = i - (list.length - 1) / 2;
      const q: Quad = {
        ...this.cutout(l, tex, from),
        x: mix(from.x, target.x, k),
        y: mix(from.y + down * (1 - k), target.y + bob, k) - Math.sin(k * Math.PI) * 40,
        z: Math.sin(k * Math.PI) * 160,
        ry: -lean * 0.12 * Math.sin(k * Math.PI),
        w: mix(from.w, to.w / cam.zoom, k),
        h: mix(from.h, to.h / cam.zoom, k),
        radius: mix(Math.min(8, from.h / 6), Math.min(26, to.h / 8) / cam.zoom, k),
      };
      if (k > 0) this.shadow(q, mix(4, 60, k), 0.5 * Math.min(1, k * 2));
      stage.draw(q);
    });
  }

  private lifted(l: Loaded, b: Box, tex: Tex, k: number) {
    const grow = clamp(Math.min((l.w * 0.6) / b.w, (l.h * 0.5) / b.h), 1.08, 2.4);
    const m = mix(1, grow, k);
    // It comes a little to the middle, but never so far that its old place shows.
    const shift = (at: number, size: number) =>
      clamp(-at * 0.35, -((m - 1) * size) / 2, ((m - 1) * size) / 2) * 0.8;
    const q = this.cutout(l, tex, b);
    const moved = {
      ...q,
      x: b.x + shift(b.x, b.w) * k,
      y: b.y + shift(b.y, b.h) * k,
      w: b.w * m,
      h: b.h * m,
      radius: Math.min(16, b.h / 4) * m,
    };
    this.shadow(moved, mix(4, 60, k), 0.55 * Math.min(1, k * 2));
    this.stage.draw(moved);
  }

  private building(l: Loaded, local: number) {
    const { stage } = this;
    const { plate, blocks, numbers, charts, canvas } = l.build!;
    const start = 0.45;
    const each = Math.min(0.09, 0.9 / blocks.length);
    const end = start + blocks.length * each + 0.7;
    const counted = end + 0.9;
    if (local >= counted) {
      this.window(l, l.full);
      return;
    }
    const without = this.numberless.get(l)!;
    if (local < end) {
      this.window(l, plate);
      blocks.forEach((b, i) => {
        const k = span(local, start + i * each, start + i * each + 0.7);
        if (k <= 0) return;
        const q = this.cutout(l, without, b);
        if (k < 1)
          this.shadow(
            { ...q, y: q.y + 70 * (1 - k), z: 170 * (1 - k) },
            30,
            0.25 * k * (1 - k) * 4,
          );
        stage.draw({ ...q, y: q.y + 70 * (1 - k), z: 170 * (1 - k), alpha: clamp(k * 3) });
      });
    } else this.window(l, without);
    /** When the block comes that something stands in. */
    const comes = (b: Box) => {
      const i = blocks.findIndex(
        (x) => Math.abs(b.x - x.x) < x.w / 2 && Math.abs(b.y - x.y) < x.h / 2,
      );
      return start + Math.max(0, i) * each;
    };
    // Charts and bars grow the way they are read.
    charts.forEach((b, i) => {
      const from = comes(b) + 0.45 + Math.min(0.3, i * 0.04);
      const k = span(local, from, counted - 0.05, both);
      if (k <= 0) return;
      const rtl = this.material.rtl ? -1 : 1;
      const part = { ...b, w: b.w * k, x: b.x - (rtl * b.w * (1 - k)) / 2 };
      stage.draw(this.cutout(l, l.full, part));
    });
    for (const n of numbers) {
      const i = Math.max(
        0,
        blocks.findIndex(
          (b) => Math.abs(n.room.x - b.x) < b.w / 2 && Math.abs(n.room.y - b.y) < b.h / 2,
        ),
      );
      const from = start + i * each;
      const k = span(local, from, from + 0.7);
      if (k <= 0) continue;
      const text = countAt(countOf(n.text)!, span(local, from + 0.15, counted));
      n.tex = stage.texture(this.numeral(n, text, canvas()), n.tex);
      if (!l.textures.includes(n.tex)) l.textures.push(n.tex);
      const at = { ...n.room, w: n.room.w * 1.3, x: n.room.x + n.room.w * 0.15 };
      stage.draw({
        ...at,
        y: at.y + 70 * (1 - k),
        z: 170 * (1 - k),
        tex: n.tex,
        alpha: clamp(k * 3),
      });
    }
  }
  private numeral(n: NumberOnPage, text: string, canvas: HTMLCanvasElement) {
    return sketch(
      n.box.w * 1.3 * 2,
      n.box.h * 2,
      (ctx) => {
        ctx.scale(2, 2);
        ctx.font = n.font;
        ctx.letterSpacing = n.spacing;
        ctx.fillStyle = n.color;
        const m = ctx.measureText('0');
        const high = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
        ctx.fillText(text, 0, (n.box.h - high) / 2 + m.fontBoundingBoxAscent);
      },
      canvas,
    );
  }

  /** From the click into a field on: what was typed appears letter by letter, and is sent. */
  private typing(
    part: Part,
    [from, to]: [number, number],
    l: Loaded,
    empty: Tex,
    spot: Box,
    local: number,
  ) {
    const { stage } = this;
    const { send } = part;
    const next = this.ready.get(part.entry!.to);
    const text = this.writings.get(`${part.scene.step} ${part.entry!.to}`);
    const same = next && Math.abs(next.w - l.w) < 1 && Math.abs(next.h - l.h) < 1 ? next : null;
    const begun = local >= from;
    const done = local >= to;
    const tex = !same || !begun ? empty : done || !text ? same.full : text.blank;
    this.window(l, begun && same && !text ? empty : tex);
    // It can't be told where the letters are: then it only appears.
    if (begun && same && !text)
      stage.draw({ ...this.whole(l), tex, alpha: span(local, from, to, soft) });
    const left = send ? send.from + 0.1 : part.length + 0.05;
    const lit = 1 - span(local, left, left + 0.25);
    // A box doesn't give way like a button.
    if (lit > 0) this.outline(l, spot, tex, lit);
    if (send) {
      const on =
        span(local, send.click - 0.4, send.click - 0.1) *
        (1 - span(local, part.length + 0.05, part.length + 0.3));
      this.pressed(l, this.inRoom(l, send.box), tex, on, local - send.click);
    }
    if (text && same) {
      const { times, lines } = text;
      const k = span(local, from, to, even);
      const count = !begun ? 0 : done ? times.length : times.filter((t) => t <= k).length;
      const { shown, caret } = written(lines, count);
      if (!done) for (const b of shown) stage.draw(this.cutout(l, same.full, b));
      // It blinks while nothing is typed.
      const resting = !begun ? local - part.click! : done ? local - to + 0.5 : 0;
      if (lit > 0.5 && resting % 1 < 0.55)
        stage.draw({ ...caret, w: Math.max(1.2, 2.5 / stage.cam.zoom), color: text.color });
    }
    this.cursor(part, l, local);
  }
  private whole = (l: Loaded) => ({ x: 0, y: 0, w: l.w, h: l.h, radius: ROUND });

  private readonly writings = new Map<string, Writing | null>();
  private readonly reading = new Map<string, Promise<void>>();
  /** Finds out where the letters of what is typed are. */
  private write(part: Part): Promise<void> {
    const { entry, scene } = part;
    if (!entry || !part.typing || !scene.step) return Promise.resolve();
    const key = `${scene.step} ${entry.to}`;
    const have = this.reading.get(key);
    if (have) return have;
    const made = this.writing(scene.step, entry)
      .catch(() => null)
      .then((w) => {
        // Meanwhile its screen may be gone again.
        if (this.reading.get(key) === made && !this.closed) this.writings.set(key, w);
        else if (w && !this.closed) this.stage.free(w.blank);
      });
    this.reading.set(key, made);
    return made;
  }
  private async writing(step: string, entry: Entry): Promise<Writing | null> {
    const { material } = this;
    const l = await this.load1(entry.to);
    if (!l) return null;
    const page = material.page(entry.to);
    let found: { lines: Line[]; blank: (ctx: CanvasRenderingContext2D) => void } | null = null;
    let [W, H] = [0, 0];
    if (page) {
      if (entry.k === null) return null;
      [W, H] = [page.page.width, page.page.height];
      const lines = await typedOn(page.page, page.file, entry.k);
      // Not even a hint stands in a field with a letter in it.
      const none = writeIn(page.page, entry.k, '\u00a0');
      const image = lines && (await pageWithout(none, page.file, new Set()));
      if (lines && image) found = { lines, blank: (ctx) => ctx.drawImage(image, 0, 0, W, H) };
    } else {
      const [a, b] = [await material.picture(step), await material.picture(entry.to)];
      if (!a || !b) return null;
      [W, H] = [b.width, b.height];
      const at = pixelsOf(entry.field, W, H);
      const typed = typedIn(cut(a.source, at), cut(b.source, at), material.rtl);
      if (typed) {
        const lines = typed.lines.map((l) => ({
          ...l,
          y: l.y + at.y,
          start: l.start + at.x,
          stops: l.stops.map((x) => x + at.x),
        }));
        found = {
          lines,
          blank: (ctx) => {
            ctx.drawImage(b.source, 0, 0, W, H);
            ctx.fillStyle = `rgb(${typed.color.join()})`;
            for (const l of lines) {
              const end = l.stops.at(-1)!;
              ctx.fillRect(Math.min(l.start, end), l.y, Math.abs(end - l.start), l.h);
            }
          },
        };
      }
    }
    if (!found || this.closed) return null;
    const { lines, blank } = found;
    const canvas = sketch(l.full.w, l.full.h, (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, l.full.w, l.full.h);
      ctx.scale(l.full.w / W, l.full.h / H);
      blank(ctx);
    });
    const [x, y] = [(v: number) => (v / W - 0.5) * l.w, (v: number) => (v / H - 0.5) * l.h];
    const light = this.colorIn(canvas, entry.field).reduce((n, c) => n + c, 0) / 3;
    return {
      blank: this.stage.texture(canvas),
      lines: lines.map((line) => ({
        y: y(line.y),
        h: (line.h / H) * l.h,
        start: x(line.start),
        stops: line.stops.map(x),
      })),
      times: rhythm(lines.reduce((n, line) => n + line.stops.length, 0)),
      color: light > 0.5 ? [0.1, 0.1, 0.13] : [0.95, 0.95, 0.97],
    };
  }

  // -------------------------------------------------------------------------
  // Words
  // -------------------------------------------------------------------------

  private block(part: Part): Block {
    const have = this.blocks.get(part.index);
    if (have) return have;
    const { scene } = part;
    const { shape } = this.look;
    // Over a row of cards, words are as large as in a title.
    const top = this.onTop(part);
    const over = top || (scene.kind !== 'screen' && !!scene.step);
    const title = over || scene.kind !== 'screen';
    const wide = shape === 'wide';
    const w = title ? this.W * (wide ? 0.8 : 0.86) : wide ? 600 : 930;
    const h = title
      ? over || this.logos.length
        ? wide
          ? top
            ? 260
            : 330
          : top
            ? 400
            : 620
        : this.H * 0.55
      : wide
        ? scene.number
          ? 420
          : 760
        : shape === 'tall'
          ? scene.number
            ? 260
            : 440
          : scene.number
            ? 110
            : 250;
    const size = this.feel.words;
    const most = (title ? (wide ? 150 : 132) : wide ? 98 : shape === 'tall' ? 96 : 66) * size;
    const block: Block = {
      note: scene.note
        ? this.words.fit(
            scene.note,
            { w, h: 90 },
            { most: title ? 40 : 34, least: 24, weight: 600 },
          )
        : null,
      number: scene.number
        ? this.words.fit(
            scene.number,
            { w, h: shape === 'square' ? 150 : 330 },
            { most: wide ? 280 : shape === 'tall' ? 260 : 130, least: 60, weight: 800 },
          )
        : null,
      text: scene.text
        ? this.words.fit(
            scene.text,
            { w, h },
            { most, least: title ? 46 : 36, weight: title ? 800 : 700 },
          )
        : null,
      height: 0,
    };
    const parts = [block.note, block.number, block.text].filter((x) => x !== null);
    block.height = parts.reduce((n, x) => n + x.height, 0) + Math.max(0, parts.length - 1) * 22;
    this.blocks.set(part.index, block);
    return block;
  }

  /** The words stand above what is shown. */
  private onTop(part: Part): boolean {
    return !!part.cards || ['compare', 'devices', 'features', 'logos'].includes(part.scene.kind);
  }

  private say(part: Part, local: number) {
    if (part.scene.kind === 'quote') return;
    if (part.card) {
      this.card(part, local);
      return;
    }
    const { scene } = part;
    const { W, H, colors, words } = this;
    const block = this.block(part);
    const { shape } = this.look;
    const top = this.onTop(part);
    const title = scene.kind !== 'screen' || top;
    const [from, to] = part.words;
    const row =
      title && !top && this.logos.length && (scene.kind === 'end' || part.index === 0)
        ? scene.kind === 'end'
          ? 130
          : 84
        : 0;
    const pill = scene.kind === 'end' && scene.button ? 130 : 0;
    const tall = block.height + (row ? row + 54 : 0) + pill;
    let y = top
      ? this.wordsTop()
      : title && scene.step
        ? H * (shape === 'wide' ? 0.33 : 0.27) - tall / 2
        : title
          ? H / 2 - tall / 2
          : shape === 'wide'
            ? H / 2 - block.height / 2
            : (shape === 'tall' ? 400 : 190) - block.height / 2;
    y = Math.max(shape === 'wide' ? 60 : 50, y);
    if (row) {
      this.logoRow(local, from - 0.15, to, y + row / 2, row);
      y += row + 54;
    }
    const center = title || shape !== 'wide';
    // Words stand on the side the window leaves free.
    const left = part.side === 1 ? 95 : W - 85 - 600;
    const x = center ? W / 2 : words.rtl ? left + 600 : left;
    const text = css(colors.text);
    const accent = css(colors.accent);
    if (block.note) {
      words.say(
        block.note,
        local,
        { x, y, from: from - 0.1, to, center },
        { text: accent, accent },
      );
      y += block.note.height + 22;
    }
    if (block.number) {
      const counted = countOf(scene.number);
      const k = span(local, from, from + 1.4);
      const now = counted && k < 1 ? countAt(counted, k) : scene.number;
      const fitted = {
        ...block.number,
        lines: [[{ text: now, accent: true, glue: false, w: block.number.width }]],
      };
      if (now !== scene.number) fitted.lines[0]![0]!.w = words.measure(now, block.number);
      words.say(fitted, local, { x, y, from, to, center }, { text: accent, accent });
      y += block.number.height + 22;
    }
    if (block.text) {
      words.say(
        block.text,
        local,
        { x, y, from: from + (block.number ? 0.35 : 0), to, center, gap: 0.07 },
        { text, accent },
      );
      y += block.text.height;
    }
    if (pill) this.pill(scene, local, from + 0.6, y + 40);
  }

  private pill(scene: Scene, local: number, from: number, y: number) {
    const label = this.words.fit(
      scene.button,
      { w: this.W * 0.7, h: 60 },
      { most: 42, least: 26, weight: 700 },
    );
    const k = span(local, from, from + 0.55, pop);
    if (local < from) return;
    this.stage.draw({
      flat: true,
      x: this.W / 2,
      y: y + 42,
      w: (label.width + 104) * k,
      h: 84 * k,
      radius: 42,
      color: this.colors.main,
    });
    const color = css(this.colors.onMain);
    this.words.say(
      label,
      local,
      { x: this.W / 2, y: y + 42 - label.height / 2, from: from + 0.15, to: 1e6, center: true },
      { text: color, accent: color },
    );
  }

  private logoRow(local: number, from: number, to: number, y: number, high: number) {
    const gap = high * 0.55;
    const sizes = this.logos.map((tex) => {
      const s = Math.min(high / tex.h, (this.W * 0.36) / tex.w);
      return { tex, w: tex.w * s, h: tex.h * s };
    });
    const whole = sizes.reduce((n, s) => n + s.w, 0) + gap * (sizes.length - 1);
    let x = this.W / 2 - whole / 2;
    sizes.forEach((s, i) => {
      const k =
        span(local, from + i * 0.14, from + i * 0.14 + 0.6, pop) *
        (1 - span(local, to, to + 0.25, into));
      if (local > from + i * 0.14 && k > 0.001) {
        this.stage.draw({ flat: true, x: x + s.w / 2, y, w: s.w * k, h: s.h * k, tex: s.tex });
        if (i)
          for (const turn of [Math.PI / 4, -Math.PI / 4])
            this.stage.draw({
              flat: true,
              x: x - gap / 2,
              y,
              w: high * 0.24 * k,
              h: 3,
              rz: turn,
              color: this.colors.text,
              alpha: 0.7,
            });
      }
      x += s.w + gap;
    });
  }

  /** Words over a picture need a ground of their own. */
  private card(part: Part, local: number) {
    const { text, note, number } = part.scene;
    const whole = [note, number, text].filter(Boolean).join(' ');
    if (!whole) return;
    const wide = this.look.shape === 'wide';
    const fitted = this.words.fit(
      whole,
      { w: wide ? 1180 : 860, h: wide ? 210 : 330 },
      { most: 52, least: 32, weight: 650 },
    );
    const [from, to] = [part.words[0] - 0.1, part.words[1]];
    const k = span(local, from, from + 0.55) * (1 - span(local, to, to + 0.3, into));
    if (k <= 0.001) return;
    const h = fitted.height + 56;
    const l = this.ready.get(part.scene.step!);
    const cam = this.cam(part, 1.05);
    const spot = l && this.spot(part, l);
    const target = spot ? this.H / 2 + cam.oy + (spot.y - cam.y) * cam.zoom : 0;
    const top = target > this.H * 0.6;
    const low = this.look.subtitles ? 170 : 64;
    const y = top ? 64 + h / 2 - (1 - k) * (h + 90) : this.H - low - h / 2 + (1 - k) * (h + 90);
    const box = { flat: true, x: this.W / 2, y, w: fitted.width + 96, h, radius: 26 };
    this.shadow(box, 50, 0.4 * k);
    this.stage.draw({ ...box, color: this.colors.ground });
    this.words.say(
      fitted,
      local,
      {
        x: this.words.rtl ? this.W / 2 + fitted.width / 2 : this.W / 2 - fitted.width / 2,
        y: y - fitted.height / 2,
        from: from + 0.12,
        to: 1e6,
        gap: 0.04,
      },
      { text: css(this.colors.text), accent: css(this.colors.accent) },
    );
  }

  private aiNote(part: Part) {
    const id = part.scene.voice?.assetId;
    if (!id || !this.material.ai(id) || !this.material.aiNote) return;
    const label = this.words.fit(
      this.material.aiNote,
      { w: 600, h: 40 },
      { most: 22, least: 22, weight: 500 },
    );
    const [x, y] = [28, this.H - 28 - 42];
    this.stage.draw({
      flat: true,
      x: x + label.width / 2 + 16,
      y: y + 21,
      w: label.width + 32,
      h: 42,
      radius: 10,
      color: this.colors.ground,
      alpha: 0.85,
    });
    const color = css(this.colors.text, 0.85);
    this.words.say(
      label,
      1e5,
      {
        x: this.words.rtl ? x + 16 + label.width : x + 16,
        y: y + 21 - label.height / 2,
        from: 0,
        to: 1e6,
      },
      { text: color, accent: color },
    );
  }

  // -------------------------------------------------------------------------

  private end(part: Part, local: number) {
    const { stage, W, H } = this;
    if (part.wall.length) {
      const wide = this.look.shape === 'wide';
      const [cw, ch] = [1400, 940];
      const fall = span(local, part.logo - 0.6, part.logo + 0.2, both);
      const zoom = (wide ? W * 1.0 : W * 1.5) / (cw * 2);
      const k = span(local, 0, part.logo, both);
      stage.cam = {
        ...REST,
        x: cw / 2,
        y: ch / 2,
        zoom:
          mix(zoom * 1.3, zoom * 0.98, k) * (1 - 0.02 * span(local, part.logo, part.length, even)),
        yaw: mix(-0.1, -0.34, k),
        pitch: mix(0.12, 0.5, k),
        roll: mix(0.02, 0.13, k),
      };
      part.wall.forEach((step, i) => {
        const tex = this.small.get(step);
        if (!tex) return;
        const high = (tex.h / tex.w) * 1280;
        const l = { w: 1280, h: high, phone: false } as Loaded;
        const x = (i % 2) * cw;
        const y = Math.floor(i / 2) * ch + (1 - span(local, i * 0.09, i * 0.09 + 0.9)) * 1900;
        this.window(l, tex, { x, y });
      });
      stage.draw({
        flat: true,
        x: W / 2,
        y: H / 2,
        w: W,
        h: H,
        color: this.colors.ground,
        alpha: 0.94 * fall,
      });
    }
  }

  private scene(part: Part, local: number, cam?: Camera) {
    const { kind } = part.scene;
    if (kind === 'end') this.end(part, local);
    else if (kind !== 'screen' && kind !== 'title') drawExtra(this.kit(part), part, local);
    else if (part.scene.step) this.screen(part, local, cam ?? this.cam(part, local));
  }

  private kit(part: Part): Kit {
    const { stage, words, colors, W, H, look } = this;
    const block = this.block(part);
    const wide = look.shape === 'wide';
    return {
      stage,
      words,
      colors,
      W,
      H,
      wide,
      tilt: this.feel.tilt,
      bounce: this.feel.bounce,
      top: block.height ? this.wordsTop() + block.height + (wide ? 40 : 60) : 60,
      main: this.material.color,
      shadow: (q, soft, alpha) => this.shadow(q, soft, alpha * this.feel.shade),
      window: (size, tex, more) => this.window(size, tex, more),
      small: (step) => this.small.get(step),
      image: (id) => this.images.get(id) ?? undefined,
    };
  }

  /** Round things that float behind a playful video. */
  private toys(t: number, round: number) {
    const { W, H, colors, stage } = this;
    const list = [
      [0.08, 0.16, 90, 0],
      [0.93, 0.2, 130, 1],
      [0.05, 0.78, 150, 1],
      [0.9, 0.86, 80, 0],
      [0.5, 0.06, 46, 1],
      [0.3, 0.95, 60, 0],
    ] as const;
    list.forEach(([x, y, size, open], i) => {
      const s = t * round * (i % 2 ? 1 : 2) + i * 1.7;
      const at = { flat: true, x: x * W + Math.sin(s) * 26, y: y * H + Math.cos(s) * 34 };
      const color = i % 3 ? colors.accent : colors.main;
      if (open) {
        stage.draw({ ...at, w: size, h: size, radius: 999, color, alpha: 0.5 });
        stage.draw({ ...at, w: size - 26, h: size - 26, radius: 999, color: colors.ground });
      } else stage.draw({ ...at, w: size, h: size, radius: size / 4, rz: s, color, alpha: 0.38 });
    });
  }

  /** What is said, where it can be read. */
  private subtitle(t: number) {
    if (!this.look.subtitles) return;
    const now = this.said.find((s) => t >= s.from && t < s.to + 0.05);
    if (!now) return;
    const { W, H, words } = this;
    const wide = this.look.shape === 'wide';
    const fitted = words.fit(
      now.text,
      { w: W * (wide ? 0.62 : 0.8), h: 130 },
      { most: wide ? 42 : 46, least: 30, weight: 650 },
    );
    const y = H - (wide ? 46 : 150) - fitted.height;
    const box = { flat: true, x: W / 2, y: y + fitted.height / 2 };
    this.stage.draw({
      ...box,
      w: fitted.width + 44,
      h: fitted.height + 22,
      radius: 14,
      color: [0.04, 0.04, 0.05],
      alpha: 0.82,
    });
    words.say(
      { ...fitted, motion: 'fade' },
      1e5,
      { x: W / 2, y, from: 0, to: 1e6, center: true },
      { text: '#fff', accent: '#fff' },
    );
  }

  /** Two slabs of color run over the screen. In their middle the scene changes. */
  private slabs(local: number) {
    const { W, H, colors, stage } = this;
    [
      [0, colors.accent],
      [0.09, colors.main],
    ].forEach(([late, color]) => {
      const k = span(local, late as number, 0.78 + (late as number), both);
      if (k <= 0 || k >= 1) return;
      const x = mix(W * 2.2, -W * 1.2, k) - W * 0.1;
      stage.draw({
        flat: true,
        x,
        y: H / 2,
        w: W * 1.35,
        h: H * 1.6,
        rz: 0.16,
        color: color as Rgb,
      });
    });
  }

  /** Draws the moment `t`. Everything it needs must be loaded. */
  draw(t: number) {
    const { stage, W, H, plan } = this;
    const part = partAt(plan, t);
    const local = t - part.from;
    const before = plan.parts[part.index - 1];
    // The ground moves too, and in a loop it ends where it began.
    const round = ((2 * Math.PI) / plan.seconds) * Math.max(1, Math.round(plan.seconds / 21));
    stage.draw({
      flat: true,
      x: W / 2 + Math.sin(t * round) * W * 0.026,
      y: H / 2 + Math.cos(t * round) * H * 0.026,
      w: W * 1.08,
      h: H * 1.08,
      tex: this.ground,
    });
    if (this.look.feel === 'playful') this.toys(t, round);
    const turning = local < TURN && !!before;
    const hard = this.feel.slabs && turning && part.turn === 'slide';
    if (hard) {
      // Before the slabs meet, the old scene is still there.
      if (local < 0.43) {
        this.scene(before, before.length - 0.001);
        this.say({ ...before, words: [before.words[0], 1e6] }, before.length);
      } else {
        this.scene(part, local);
        this.say(part, local);
      }
      this.slabs(local);
      this.over(part, t);
      return;
    }
    const wide = this.look.shape === 'wide';

    if (turning && part.turn === 'grow') this.grow(before, part, local);
    else {
      if (turning && part.turn === 'slide') {
        const k = span(local, 0, 0.5, into);
        if (k < 1) {
          const cam = this.cam(before, before.length);
          const off =
            wide && before.scene.kind === 'screen'
              ? { ox: cam.ox + before.side * W * 1.2 * k }
              : { oy: cam.oy + H * 1.25 * k };
          // What stood in the middle leaves downwards.
          this.scene(before, before.length + local, {
            ...cam,
            ...off,
            yaw: cam.yaw + before.side * 0.3 * k,
          });
        }
      }
      // Old words go under what comes.
      if (turning && part.turn === 'slide') this.say(before, before.length + local);
      let cam = part.scene.step ? this.cam(part, local) : undefined;
      if (cam && (part.turn === 'slide' || part.turn === 'start') && local < TURN + 0.2) {
        const k =
          1 - span(local, before ? 0.12 : 0, TURN + 0.15, this.feel.bounce ? pop : undefined);
        cam =
          wide && part.scene.kind === 'screen'
            ? { ...cam, ox: cam.ox + part.side * W * 0.95 * k, yaw: cam.yaw + part.side * 0.5 * k }
            : { ...cam, oy: cam.oy + H * 0.95 * k, pitch: cam.pitch + 0.25 * k };
      }
      this.scene(part, local, cam);
      if (turning && part.turn === 'stay') this.fadeOld(before, part, local);
    }
    if (turning && part.turn !== 'slide') this.say(before, before.length + local);
    this.say(part, local);
    this.over(part, t);
  }
  /** What stays on top of everything. */
  private over(part: Part, t: number) {
    this.corner();
    this.subtitle(t);
    this.aiNote(part);
  }

  /** The same window with another picture in it: the old one fades over the new. */
  private fadeOld(before: Part, part: Part, local: number) {
    const k = 1 - span(local, 0, 0.5, soft);
    const [a, b] = [this.ready.get(before.last!), this.ready.get(part.scene.step!)];
    if (k <= 0 || !a || !b || before.last === part.scene.step) return;
    const key = `${before.last} ${part.scene.step}`;
    if (this.shifted.has(key) || (before.pressed && this.openings.get(key))) return;
    this.stage.draw({ x: 0, y: 0, w: a.w, h: a.h, tex: a.full, radius: ROUND, alpha: k });
    if (part.card) this.cursor(part, b, local);
  }

  /** The next screen comes out of what was clicked, while the old one steps back. */
  private grow(before: Part, part: Part, local: number) {
    const a = this.ready.get(before.last ?? before.scene.step!);
    const b = this.ready.get(part.scene.step!);
    if (!a || !b) {
      this.scene(part, local);
      return;
    }
    const { stage } = this;
    // One movement of the camera, from the close-up to where the next scene begins.
    const cam = this.cam(part, local);
    const k = span(local, 0.04, 0.86, soft);
    if (k >= 1) {
      this.scene(part, local, cam);
      return;
    }
    const next = (part.clip && b.clip?.tex) || b.full;
    const away = Math.sin(k * Math.PI);
    stage.cam = { ...cam, zoom: cam.zoom * (1 - 0.05 * away) };
    this.window(a, a.full, { dim: 0.32 * away });
    if (before.pressed) {
      const spot = this.inRoom(a, before.pressed);
      this.pressed(a, spot, a.full, 1 - span(local, 0, 0.3), 1);
      stage.cam = cam;
      const [w, h] = [mix(spot.w, b.w, k), mix(spot.h, b.h, k)];
      // It keeps its shape while it grows: what doesn't fit yet is cut off.
      const scale = Math.max(w / b.w, h / b.h);
      const [u, v] = [w / b.w / scale / 2, h / b.h / scale / 2];
      const q: Quad = {
        x: mix(spot.x, 0, k),
        y: mix(spot.y, 0, k),
        w,
        h,
        radius: mix(Math.min(12, spot.h / 3), ROUND, k),
        tex: next,
        uv: [0.5 - u, 0.5 - v, 0.5 + u, 0.5 + v],
        alpha: span(local, 0.04, 0.4, soft),
      };
      this.shadow(q, 60, 0.45 * away);
      stage.draw(q);
    } else stage.draw({ ...this.whole(b), tex: next, alpha: k });
  }
}
