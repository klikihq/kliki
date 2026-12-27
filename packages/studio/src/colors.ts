/** The colors of a video, all made from the one color of a theme. */
import type { Ground } from './board';

export type Rgb = [number, number, number];
export type Colors = {
  ground: Rgb;
  /** Soft light in the ground. */
  glow: Rgb;
  text: Rgb;
  accent: Rgb;
  /** For buttons and the rectangle that grows into the next screen. */
  main: Rgb;
  onMain: Rgb;
  shadow: Rgb;
};

export function rgbOf(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const css = (c: Rgb, alpha = 1) =>
  `rgb(${c.map((v) => Math.round(v * 255)).join(' ')} / ${alpha})`;

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const bent = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** Lightness, strength and hue the way eyes see them (OKLCH). */
export function toLch([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(a, bb), Math.atan2(bb, a)];
}
function raw(L: number, C: number, h: number): Rgb {
  const [a, b] = [C * Math.cos(h), C * Math.sin(h)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
/** Colors a screen can't show get weaker, not different. */
export function fromLch(L: number, C: number, h: number): Rgb {
  let c = C;
  let rgb = raw(L, c, h);
  while (c > 0.002 && rgb.some((v) => v < -0.001 || v > 1.001)) {
    c *= 0.93;
    rgb = raw(L, c, h);
  }
  return rgb.map((v) => Math.min(1, Math.max(0, bent(Math.max(0, v))))) as Rgb;
}

export function brightness([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [brightness(a), brightness(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE: Rgb = [0.98, 0.98, 0.97];
const INK: Rgb = [0.08, 0.08, 0.1];

export function colorsFrom(hex: string, kind: Ground): Colors {
  const main = rgbOf(hex);
  const [L, C, h] = toLch(main);
  const gray = C < 0.03;
  const onMain = contrast(main, WHITE) >= contrast(main, INK) ? WHITE : INK;
  /** Changes the lightness until it can be read. */
  const readable = (on: Rgb, from: number, step: number): Rgb => {
    for (let l = from; l > 0.05 && l < 0.99; l += step) {
      const c = fromLch(l, C, h);
      if (contrast(c, on) >= 4.5) return c;
    }
    return step > 0 ? WHITE : INK;
  };
  if (kind === 'light') {
    const ground = fromLch(0.955, gray ? 0 : Math.min(C, 0.018), h);
    return {
      ground,
      glow: fromLch(0.9, gray ? 0 : Math.min(C, 0.05), h),
      text: INK,
      accent: gray ? INK : readable(ground, Math.min(L, 0.62), -0.02),
      main,
      onMain,
      shadow: fromLch(0.3, gray ? 0 : 0.04, h),
    };
  }
  const strong = kind === 'brand' && !gray;
  const ground = strong
    ? fromLch(0.36, Math.min(C, 0.13), h)
    : fromLch(0.2, gray ? 0.004 : Math.min(C, 0.045), h);
  return {
    ground,
    glow: strong
      ? fromLch(0.52, Math.min(C, 0.17), h + 0.25)
      : fromLch(0.36, gray ? 0.008 : Math.min(C, 0.1), h),
    text: WHITE,
    accent: gray ? [1, 0.78, 0.36] : readable(ground, Math.max(L, strong ? 0.86 : 0.74), 0.02),
    // On a ground of its own color a button has to be another one.
    main: strong || (gray && L < 0.35) ? WHITE : main,
    onMain: strong || (gray && L < 0.35) ? INK : onMain,
    shadow: [0, 0, 0.02],
  };
}
