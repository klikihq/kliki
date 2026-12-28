/** Draws the scenes that are more than one screen and some words. */
import type { Colors, Rgb } from './colors';
import { css, rgbOf } from './colors';
import { both, clamp, even, mix, pop, REST, span } from './ease';
import type { Quad, Stage, Tex } from './stage';
import type { Part } from './timing';
import type { Words } from './words';

/** What they need from the film. */
export type Kit = {
  stage: Stage;
  words: Words;
  colors: Colors;
  W: number;
  H: number;
  wide: boolean;
  /** How much things stand at an angle, from 0 to 1. */
  tilt: number;
  bounce: boolean;
  /** Where the words above end. */
  top: number;
  /** The color of the theme. */
  main: string;
  shadow: (q: Quad, soft: number, alpha: number) => void;
  window: (
    size: { w: number; h: number; phone: boolean },
    tex: Tex,
    more?: { x?: number; y?: number; dim?: number },
  ) => void;
  small: (step: string) => Tex | undefined;
  image: (id: string) => Tex | undefined;
};

const blend = (a: Rgb, b: Rgb, k: number): Rgb => [
  mix(a[0], b[0], k),
  mix(a[1], b[1], k),
  mix(a[2], b[2], k),
];
/** A surface that stands out a little from the ground. */
const surface = (c: Colors): Rgb => (c.text[0] < 0.5 ? [1, 1, 1] : blend(c.ground, c.text, 0.09));
const gone = (part: Part, t: number) => span(t, part.length, part.length + 0.3, even);

export function drawExtra(kit: Kit, part: Part, t: number) {
  switch (part.scene.kind) {
    case 'compare':
      return compare(kit, part, t);
    case 'devices':
      return devices(kit, part, t);
    case 'features':
      return features(kit, part, t);
    case 'logos':
      return logos(kit, part, t);
    case 'quote':
      return quote(kit, part, t);
    default:
  }
}

function label(kit: Kit, text: string, x: number, y: number, k: number, strong: boolean) {
  if (!text || k <= 0.01) return;
  const { colors, stage, words } = kit;
  const fitted = words.fit(text, { w: 420, h: 50 }, { most: 32, least: 20, weight: 700 });
  const box = { flat: true, x, y, w: fitted.width + 48, h: 60, radius: 30, alpha: k };
  stage.draw({ ...box, color: strong ? colors.main : surface(colors) });
  const color = css(strong ? colors.onMain : colors.text);
  words.say(
    { ...fitted, motion: 'fade' },
    k > 0.99 ? 1e5 : k * 0.6,
    { x, y: y - fitted.height / 2, from: 0, to: 1e6, center: true },
    { text: color, accent: color },
  );
}

/** The old one stands back once the new one is there. */
function compare(kit: Kit, part: Part, t: number) {
  const { stage, W, H, wide, tilt, top } = kit;
  const [a, b] = part.pair.map(kit.small);
  if (!a || !b) return;
  const area = { w: W - 140, h: H - top - (wide ? 70 : 90) };
  const cell = wide
    ? { w: (area.w - 40) / 2, h: area.h - 76 }
    : { w: area.w, h: (area.h - 60) / 2 - 76 };
  const second = span(t, part.items[1]!, part.items[1]! + 0.8, both);
  [a, b].forEach((tex, i) => {
    const size = { w: 1280, h: (tex.h / tex.w) * 1280, phone: tex.h > tex.w * 1.2 };
    const zoom = Math.min(cell.w / size.w, cell.h / (size.h + 38));
    const at = part.items[i]!;
    const k = span(t, at, at + 0.9, kit.bounce ? pop : undefined);
    const off = gone(part, t);
    const side = i ? 1 : -1;
    const grow = i ? 1 + 0.02 * span(t, at + 0.9, part.length, even) : 1 - 0.05 * second;
    const x = wide ? side * (area.w / 4 + 10) * (i ? 1 : 1 + 0.01 * second) : 0;
    const high = size.h * zoom + 76;
    const y = wide
      ? top + area.h / 2 - H / 2 + 38
      : top + (i ? area.h - high / 2 : high / 2) - H / 2 + 38;
    stage.cam = {
      ...REST,
      zoom: zoom * grow,
      yaw: -side * 0.16 * tilt,
      pitch: 0.05 * tilt,
      ox: x + (wide ? 0 : 0),
      oy: y + (1 - k) * H * 0.9 + off * H,
    };
    if (t < at) return;
    kit.window(size, tex, { dim: i ? 0 : 0.45 * second });
    const name = part.scene.items[i]?.name ?? '';
    label(
      kit,
      name,
      W / 2 + x,
      H / 2 + y - (size.h * zoom * grow) / 2 - 58 + (1 - k) * H,
      span(t, at + 0.3, at + 0.7) * (1 - off),
      !!i,
    );
  });
}

function devices(kit: Kit, part: Part, t: number) {
  const { stage, W, H, wide, tilt, top } = kit;
  const [a, b] = part.pair.map(kit.small);
  if (!a || !b) return;
  const area = { w: W * (wide ? 0.6 : 0.88), h: (H - top) * (wide ? 0.78 : 0.55) };
  const desk = { w: 1280, h: (a.h / a.w) * 1280, phone: false };
  const zoom = Math.min(area.w / desk.w, area.h / (desk.h + 38));
  const off = gone(part, t);
  const drift = span(t, 0, part.length, even);
  const middle = top + (H - top) * (wide ? 0.46 : 0.36) - H / 2;
  const come = (at: number) => 1 - span(t, at, at + 1, kit.bounce ? pop : undefined);
  stage.cam = {
    ...REST,
    zoom: zoom * (1 + drift * 0.03),
    yaw: mix(0.22, 0.12, drift) * tilt,
    pitch: 0.06 * tilt,
    ox: wide ? -90 : 0,
    oy: middle + (come(part.items[0]!) + off) * H,
  };
  kit.window(desk, a);
  if (t < part.items[1]!) return;
  const w = 400;
  // A phone shows the upper part of what is too long for it.
  const phone = { w, h: Math.min((b.h / b.w) * w, w * 2.1), phone: true };
  const near = ((H - top) * (wide ? 0.76 : 0.62)) / Math.max(phone.h, w * 1.6);
  stage.cam = {
    ...REST,
    zoom: near * (1 + drift * 0.05),
    yaw: -0.2 * tilt,
    pitch: 0.05 * tilt,
    ox: wide ? (zoom * desk.w) / 2 - 60 : W * 0.24,
    oy: middle + (wide ? 24 : H * 0.17) + (come(part.items[1]!) + off) * H,
  };
  kit.window(phone, b);
}

function features(kit: Kit, part: Part, t: number) {
  const { stage, words, colors, W, H, wide, top } = kit;
  const { items } = part.scene;
  if (!items.length) return;
  const gap = 34;
  const columns = wide ? items.length : 1;
  const rows = Math.ceil(items.length / columns);
  const area = { w: W - (wide ? 160 : 120), h: H - top - (wide ? 90 : 130) };
  const w = (area.w - gap * (columns - 1)) / columns;
  const h = Math.min((area.h - gap * (rows - 1)) / rows, wide ? 460 : 330);
  const from = top + (area.h - (h * rows + gap * (rows - 1))) / 2;
  const pad = Math.min(46, w * 0.1);
  // The number stands above the words, or beside them where there is little height.
  const aside = wide ? 0 : 88;
  const above = wide ? 86 : 0;
  const inner = w - pad * 2 - aside;
  /** All cards have letters of the same size: the one that fits the longest text. */
  const even = (
    texts: string[],
    box: { w: number; h: number },
    sizes: { most: number; least: number; weight: number },
  ) => {
    const most = Math.min(...texts.map((s) => words.fit(s, box, sizes).size));
    return texts.map((s) => words.fit(s, box, { ...sizes, most }));
  };
  const names = even(
    items.map((i) => i.name),
    { w: inner, h: 130 },
    { most: 60, least: 28, weight: 750 },
  );
  const highest = Math.max(...names.map((n) => n.height));
  const abouts = even(
    items.map((i) => i.text),
    { w: inner, h: h - pad * 2 - above - 12 - highest },
    { most: 42, least: 22, weight: 500 },
  );
  items.forEach((item, i) => {
    const at = part.items[i]!;
    const k = span(t, at, at + 0.7, kit.bounce ? pop : undefined);
    const off = gone(part, t);
    if (t < at || off >= 1) return;
    const column = (i % columns) - (columns - 1) / 2;
    const x = W / 2 + (words.rtl ? -1 : 1) * column * (w + gap);
    const y = from + h / 2 + Math.floor(i / columns) * (h + gap) + (1 - k) * 160 + off * H;
    const box = { flat: true, x, y, w, h, radius: 34, alpha: clamp(k * 3) };
    kit.shadow(box, 60, 0.35 * k);
    stage.draw({ ...box, color: surface(colors) });
    const left = words.rtl ? x + w / 2 - pad : x - w / 2 + pad;
    const start = y - h / 2 + pad;
    const text = left + (words.rtl ? -1 : 1) * aside;
    // A mark in the color of the theme, instead of an icon nobody chose.
    stage.draw({
      flat: true,
      x: left + (words.rtl ? -1 : 1) * 28,
      y: start + 28,
      w: 56 * k,
      h: 56 * k,
      radius: 18,
      color: colors.main,
      alpha: box.alpha,
    });
    const mark = words.fit(String(i + 1), { w: 56, h: 60 }, { most: 32, least: 32, weight: 800 });
    const on = css(colors.onMain);
    const still = { from: at + 0.1, to: part.length };
    words.say(
      mark,
      t,
      {
        ...still,
        x: left + (words.rtl ? -1 : 1) * 28,
        y: start + 28 - mark.height / 2,
        center: true,
      },
      { text: on, accent: on },
    );
    const color = { text: css(colors.text), accent: css(colors.accent) };
    words.say(names[i]!, t, { ...still, x: text, y: start + above }, color);
    if (!item.text) return;
    const soft = css(colors.text, 0.78);
    words.say(
      abouts[i]!,
      t,
      { ...still, x: text, y: start + above + 12 + names[i]!.height, gap: 0.03 },
      { text: soft, accent: color.accent },
    );
  });
}

function logos(kit: Kit, part: Part, t: number) {
  const { stage, W, H, wide, top } = kit;
  const found = part.scene.images.flatMap((id) => kit.image(id) ?? []);
  if (!found.length) return;
  const columns = wide ? Math.min(4, Math.ceil(found.length / (found.length > 4 ? 2 : 1))) : 2;
  const rows = Math.ceil(found.length / columns);
  const gap = 30;
  const w = Math.min(380, (W - 160 - gap * (columns - 1)) / columns);
  const h = Math.min(w * 0.52, (H - top - 120 - gap * (rows - 1)) / rows);
  const from = top + (H - top - 60 - (h * rows + gap * (rows - 1))) / 2;
  found.forEach((tex, i) => {
    const row = Math.floor(i / columns);
    const many = Math.min(columns, found.length - row * columns);
    const at = part.items[i] ?? 0.5;
    const k = span(t, at, at + 0.6, pop) * (1 - gone(part, t));
    if (t < at || k <= 0) return;
    const x = W / 2 + ((i % columns) - (many - 1) / 2) * (w + gap);
    const y = from + h / 2 + row * (h + gap) + Math.sin(t * 1.3 + i) * 4;
    const box = { flat: true, x, y, w: w * k, h: h * k, radius: 26 * k };
    kit.shadow(box, 40, 0.3 * k);
    // Most logos are made for white.
    stage.draw({ ...box, color: [1, 1, 1] });
    const scale = Math.min((w * 0.72) / tex.w, (h * 0.6) / tex.h) * k;
    stage.draw({ flat: true, x, y, w: tex.w * scale, h: tex.h * scale, tex });
  });
}

function quote(kit: Kit, part: Part, t: number) {
  const { stage, words, colors, W, H, wide } = kit;
  const { scene } = part;
  const photo = scene.images[0] ? kit.image(scene.images[0]) : undefined;
  const width = W * (wide ? 0.7 : 0.84);
  const said = words.fit(
    scene.text,
    { w: width, h: H * (wide ? 0.42 : 0.4) },
    { most: wide ? 86 : 78, least: 36, weight: 650 },
  );
  const who = scene.note
    ? words.fit(scene.note, { w: width, h: 100 }, { most: 38, least: 24, weight: 600 })
    : null;
  const face = photo ? 150 : 0;
  const foot = Math.max(face, who?.height ?? 0);
  const high = 120 + said.height + (foot ? foot + 56 : 0);
  const [from, to] = part.words;
  let y = (H - high) / 2;
  const accent = css(colors.accent);
  const mark = words.fit('“', { w: 300, h: 300 }, { most: 260, least: 260, weight: 800 });
  words.say(
    mark,
    t,
    { x: W / 2, y: y - 40, from: from - 0.2, to, center: true },
    { text: accent, accent },
  );
  y += 120;
  words.say(
    said,
    t,
    { x: W / 2, y, from, to, center: true, gap: 0.05 },
    { text: css(colors.text), accent },
  );
  y += said.height + 56 + foot / 2;
  const row = face + (face && who ? 30 : 0) + (who?.width ?? 0);
  const k = span(t, from + 0.5, from + 1.1, pop) * (1 - gone(part, t));
  const dir = words.rtl ? -1 : 1;
  const start = W / 2 - (dir * row) / 2;
  if (photo && k > 0 && t > from + 0.5) {
    const x = start + (dir * face) / 2;
    stage.draw({
      flat: true,
      x,
      y,
      w: (face + 10) * k,
      h: (face + 10) * k,
      radius: 999,
      color: rgbOf(kit.main),
    });
    const ratio = photo.w / photo.h;
    const [cx, cy] = [Math.min(1, 1 / ratio) / 2, Math.min(1, ratio) / 2];
    // The middle of a wide photo, the upper part of a high one: that is where faces are.
    const upper = ratio < 1 ? Math.min(0.5, cy + (0.5 - cy) * 0.5) : 0.5;
    stage.draw({
      flat: true,
      x,
      y,
      w: face * k,
      h: face * k,
      radius: 999,
      tex: photo,
      uv: [0.5 - cx, upper - cy, 0.5 + cx, upper + cy],
    });
  }
  if (who) {
    const color = css(colors.text, 0.85);
    words.say(
      who,
      t,
      {
        x: face ? start + dir * (face + 30) : W / 2,
        y: y - who.height / 2,
        from: from + 0.6,
        to,
        center: !face,
      },
      { text: color, accent },
    );
  }
}
