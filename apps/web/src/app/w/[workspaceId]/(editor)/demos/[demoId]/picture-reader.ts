import {
  clip,
  contrast,
  cover,
  lookAt,
  merge,
  tidyLine,
  toHex,
  type FoundText,
  type PixelBox,
  type Raster,
} from '@/lib/picture-text';
import type { Worker } from 'tesseract.js';
import type { SignedImage } from './use-demo-doc';

/** Reads and writes text in pictures, in this browser. Nothing is sent anywhere. */

/** A picture at full size, as it is stored. */
export type Picture = { canvas: HTMLCanvasElement; raster: Raster };

const fonts = {
  sans: 'Inter, Roboto, "Segoe UI", system-ui, "Helvetica Neue", Arial, sans-serif',
  arial: 'Arial, Helvetica, "Liberation Sans", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, Consolas, "Courier New", monospace',
} as const;
export type FontName = keyof typeof fonts;
export const fontNames = Object.keys(fonts) as FontName[];
export const aligns = ['left', 'center', 'right'] as const;

export type TextStyle = {
  text: string;
  bold: boolean;
  /** In pixels of the picture. */
  size: number;
  colour: string;
  font: FontName;
  align: (typeof aligns)[number];
};
/** A text that is being changed. */
export type Target = {
  line: FoundText;
  /** What is covered. */
  ink: PixelBox;
  background: [number, number, number];
  /** Where the letters stand, from the top. */
  baseline: number;
  /** Between letters, so the new text runs as wide as the old one did. */
  spacing: number;
  /** As the old text looks. */
  style: TextStyle;
};

// ---------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------

/** Blurring gives the same picture another file, so it is known by its file. */
const fileOf = (image: SignedImage) => `${image.id} ${image.src.split('?')[0]}`;
/** The last few of something that takes long to make. */
function remember<T>(limit: number, make: (image: SignedImage) => Promise<T>) {
  const known = new Map<string, Promise<T>>();
  return {
    get(image: SignedImage): Promise<T> {
      const key = fileOf(image);
      let found = known.get(key);
      if (!found) {
        found = make(image);
        known.set(key, found);
        found.catch(() => known.delete(key));
        if (known.size > limit) known.delete(known.keys().next().value!);
      }
      return found;
    },
    set: (image: SignedImage, value: T) => known.set(fileOf(image), Promise.resolve(value)),
  };
}

const pictures = remember(3, async (image): Promise<Picture> => {
  const response = await fetch(`/api/assets/${image.id}/picture`);
  if (!response.ok) throw new Error(String(response.status));
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { canvas, raster: context.getImageData(0, 0, canvas.width, canvas.height) };
});
export const pictureOf = pictures.get;

/**
 * `canvas.toBlob` waits until the browser has a quiet moment between two frames. A tab that isn't
 * being drawn has none, so reading or saving a picture could take many seconds there. This doesn't
 * wait.
 */
function savedAs(canvas: HTMLCanvasElement, type: string, quality?: number): Blob {
  const [head, data] = canvas.toDataURL(type, quality).split(',');
  // What a browser answers when the picture is too large for it.
  if (!data) throw new Error('no picture');
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: head!.slice(5, head!.indexOf(';')) });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Two, because every picture is read in two ways. */
let readers: Promise<Worker[]> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let busy = 0;

async function withReaders<T>(work: (readers: Worker[]) => Promise<T>): Promise<T> {
  clearTimeout(idle);
  busy++;
  readers ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js');
    return Promise.all(
      [0, 1].map(() =>
        createWorker('eng', OEM.LSTM_ONLY, {
          workerPath: '/text-reader/worker.min.js',
          corePath: '/text-reader',
          langPath: '/text-reader',
          workerBlobURL: false,
          // Without this, it throws in a place where nobody can catch it.
          errorHandler: () => undefined,
        }),
      ),
    );
  })();
  try {
    return await work(await readers);
  } catch (error) {
    readers = null;
    throw error;
  } finally {
    busy--;
    // They take a lot of memory, so they go when they aren't needed for a while.
    if (!busy)
      idle = setTimeout(() => {
        void readers?.then((all) => all.forEach((r) => void r.terminate()));
        readers = null;
      }, 60_000);
  }
}

function canvasOf(raster: Raster) {
  const canvas = document.createElement('canvas');
  canvas.width = raster.width;
  canvas.height = raster.height;
  const pixels = new ImageData(raster.width, raster.height);
  pixels.data.set(raster.data);
  canvas.getContext('2d')!.putImageData(pixels, 0, 0);
  return canvas;
}
function scaled(from: HTMLCanvasElement, box: PixelBox, scale: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(box.w * scale));
  canvas.height = Math.max(1, Math.round(box.h * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(from, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Small letters are read better when they are larger. */
const READ_WIDTH = 2400;
const READ_PIXELS = 12_000_000;

const texts = remember(60, async (image): Promise<FoundText[]> => {
  const { canvas } = await pictureOf(image);
  const { width, height } = canvas;
  const scale = Math.min(2, READ_WIDTH / width, Math.sqrt(READ_PIXELS / (width * height)));
  const large = scaled(canvas, { x: 0, y: 0, w: width, h: height }, scale);
  const pixels = large.getContext('2d')!.getImageData(0, 0, large.width, large.height);
  const both = [large, canvasOf(contrast(pixels))];
  const found = await withReaders((all) =>
    Promise.all(
      both.map(async (picture, i) => {
        const reader = all[i]!;
        // Texts all over the place, not a page of a book.
        await reader.setParameters({ tessedit_pageseg_mode: '11' as never });
        const { data } = await reader.recognize(
          savedAs(picture, 'image/png'),
          {},
          { blocks: true },
        );
        const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
        return lines.flatMap((line) => {
          const words = line.words.map(({ text, confidence, bbox }) => ({
            text,
            confidence,
            box: {
              x: bbox.x0 / scale,
              y: bbox.y0 / scale,
              w: (bbox.x1 - bbox.x0) / scale,
              h: (bbox.y1 - bbox.y0) / scale,
            },
          }));
          return tidyLine(words) ?? [];
        });
      }),
    ),
  );
  return merge(found.flat());
});
export const textsIn = texts.get;
/** What is in a picture that was just made from another one. */
export const knownTexts = texts.set;

/** Reads one place that a person marked. An empty text if it can't be read. */
export async function readPlace(picture: Picture, area: PixelBox): Promise<FoundText> {
  const look = lookAt(picture.raster, area);
  if (!look) return { text: '', box: area };
  const box = clip(look.ink, picture.raster, Math.ceil(look.ink.h * 0.4));
  const scale = Math.max(1, Math.min(4, 64 / look.ink.h));
  const large = scaled(picture.canvas, box, scale);
  const pixels = large.getContext('2d')!.getImageData(0, 0, large.width, large.height);
  // Dark on light is what it knows best.
  const light = (c: [number, number, number]) => c[0] * 77 + c[1] * 150 + c[2] * 29;
  if (light(look.background) < light(look.colour))
    for (let i = 0; i < pixels.data.length; i++)
      if (i % 4 !== 3) pixels.data[i] = 255 - pixels.data[i]!;
  const text = await withReaders(async ([reader]) => {
    await reader!.setParameters({ tessedit_pageseg_mode: '7' as never });
    const { data } = await reader!.recognize(savedAs(canvasOf(pixels), 'image/png'));
    return data.confidence >= 50 ? data.text.replace(/\s+/g, ' ').trim() : '';
  }).catch(() => '');
  return { text, box: look.ink };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const fontOf = (style: Pick<TextStyle, 'bold' | 'size' | 'font'>) =>
  `${style.bold ? 700 : 400} ${style.size}px ${fonts[style.font]}`;

function measure(text: string, style: Pick<TextStyle, 'bold' | 'size' | 'font'>) {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = fontOf(style);
  const m = context.measureText(text);
  return {
    up: m.actualBoundingBoxAscent,
    down: m.actualBoundingBoxDescent,
    left: m.actualBoundingBoxLeft,
    width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
  };
}

/** The same text drawn this way, measured just like the one in the picture. */
function lookOf(text: string, style: Pick<TextStyle, 'bold' | 'size' | 'font'>) {
  const m = measure(text, style);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(m.width)) + 4;
  canvas.height = Math.max(1, Math.ceil(m.up + m.down)) + 4;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  context.font = fontOf(style);
  context.fillText(text, m.left + 2, m.up + 2);
  const { width, height } = canvas;
  return lookAt(context.getImageData(0, 0, width, height), { x: 0, y: 0, w: width, h: height });
}

/** Works out how a text is written, so that a new one can look the same. */
export function targetFor(picture: Picture, line: FoundText): Target {
  const look = lookAt(picture.raster, clip(line.box, picture.raster, 2));
  const ink = look?.ink ?? line.box;
  const sample = line.text.trim() || 'Text';
  // Each font as high as the old letters are; the one that is as wide and as dark fits best.
  const tries = fontNames.flatMap((font) =>
    [false, true].map((bold) => {
      const hundred = measure(sample, { bold, size: 100, font });
      const size = Math.max(4, (ink.h / Math.max(1, hundred.up + hundred.down)) * 100);
      const style = { bold, size: Math.round(size * 2) / 2, font };
      const wide = Math.abs(measure(sample, style).width / ink.w - 1);
      const dark = Math.abs((lookOf(sample, style)?.density ?? 0) - (look?.density ?? 0));
      // These two are rare on screens, so they have to fit clearly better.
      const rare = font === 'serif' || font === 'mono' ? 0.3 : 0;
      return { style, off: wide * 2 + dark * 3 + rare };
    }),
  );
  const style = line.text ? tries.sort((a, b) => a.off - b.off)[0]!.style : tries[0]!.style;
  const m = measure(sample, style);
  const loose = line.text.length > 1 ? (ink.w - m.width) / (line.text.length - 1) : 0;
  return {
    line,
    ink,
    background: look?.background ?? [255, 255, 255],
    baseline: ink.y + m.up,
    spacing: Math.max(-0.08, Math.min(0.08, loose / style.size)),
    style: {
      ...style,
      text: line.text,
      colour: toHex(look?.colour ?? [0, 0, 0]),
      align: 'left',
    },
  };
}

/** Draws the changed text over the picture. The rest of the canvas is left alone. */
export function drawText(
  context: CanvasRenderingContext2D,
  picture: Picture,
  target: Target,
  style: TextStyle,
) {
  const { ink, spacing } = target;
  // Soft edges of the old letters reach a little further.
  const box = clip(ink, picture.raster, Math.max(2, Math.round(ink.h * 0.12)));
  context.drawImage(canvasOf(cover(picture.raster, box, target.background)), box.x, box.y);
  context.save();
  context.font = fontOf(style);
  context.fillStyle = style.colour;
  // Safari doesn't know it and writes a little wider or narrower.
  context.letterSpacing = `${(spacing * style.size).toFixed(2)}px`;
  const m = context.measureText(style.text);
  const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const free = ink.w - width;
  const x = ink.x + (style.align === 'right' ? free : style.align === 'center' ? free / 2 : 0);
  // Another size stays in the middle of the line.
  const shift = (style.size - target.style.size) * 0.36;
  context.fillText(style.text, x + m.actualBoundingBoxLeft, target.baseline + shift);
  context.restore();
  return { x, y: ink.y, w: Math.max(1, width), h: ink.h };
}

/** The whole picture with the changed text in it. */
export async function changedPicture(picture: Picture, target: Target, style: TextStyle) {
  const canvas = document.createElement('canvas');
  canvas.width = picture.canvas.width;
  canvas.height = picture.canvas.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(picture.canvas, 0, 0);
  const box = drawText(context, picture, target, style);
  let blob = savedAs(canvas, 'image/png');
  // Photos get very large that way.
  if (blob.size > 12 * 1024 * 1024) blob = savedAs(canvas, 'image/jpeg', 0.95);
  return { blob, box };
}

/** A small piece of the picture, to show what would change. */
export function pieceOf(picture: Picture, box: PixelBox): string {
  const piece = clip(box, picture.raster, Math.round(box.h * 0.6));
  return scaled(picture.canvas, piece, Math.min(1, 480 / piece.w)).toDataURL('image/png');
}
