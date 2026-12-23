import 'server-only';
import sharp, { type Metadata, type Sharp } from 'sharp';

/**
 * Image checks and processing. The real type is read from the file's contents,
 * never from its name or the browser's claim. SVG and anything else that is
 * not PNG, JPEG or WebP is refused. Metadata (camera, location) is dropped by
 * re-encoding.
 */

export const IMAGE_LIMITS = {
  bytes: 20 * 1024 * 1024,
  minSide: 16,
  maxSide: 12000,
  pixels: 60_000_000,
} as const;

/** Widths made for each image, so phones download small files. */
export const VARIANT_WIDTHS = [480, 960, 1600, 2400] as const;

export type ImageErrorCode =
  'too_big' | 'not_image' | 'unsupported' | 'too_small' | 'too_large' | 'animated';

export class ImageError extends Error {
  constructor(public readonly code: ImageErrorCode) {
    super(code);
    this.name = 'ImageError';
  }
}

const formats = {
  png: { mime: 'image/png', ext: 'png' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  webp: { mime: 'image/webp', ext: 'webp' },
} as const;
type Format = keyof typeof formats;

export type ProcessedImage = {
  master: { bytes: Buffer; mime: string; ext: string; width: number; height: number };
  variants: { bytes: Buffer; width: number; height: number }[];
};

function open(bytes: Uint8Array) {
  return sharp(bytes, { limitInputPixels: IMAGE_LIMITS.pixels, failOn: 'error' });
}

async function encode(image: Sharp, format: Format): Promise<Buffer> {
  if (format === 'png') return image.png({ compressionLevel: 8 }).toBuffer();
  if (format === 'jpeg') return image.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  return image.webp({ quality: 90 }).toBuffer();
}

async function makeVariants(master: Buffer, width: number) {
  const widths = VARIANT_WIDTHS.filter((w) => w < width);
  if (width <= VARIANT_WIDTHS.at(-1)!) widths.push(width as (typeof VARIANT_WIDTHS)[number]);
  return Promise.all(
    widths.map(async (w) => {
      const { data, info } = await open(master)
        .resize({ width: w, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      return { bytes: data, width: info.width, height: info.height };
    }),
  );
}

/** Checks an upload and prepares the stored copy and its smaller versions. */
export async function processImage(bytes: Uint8Array): Promise<ProcessedImage> {
  if (bytes.byteLength > IMAGE_LIMITS.bytes) throw new ImageError('too_big');
  let meta: Metadata;
  try {
    meta = await open(bytes).metadata();
  } catch (error) {
    if (String(error).includes('pixel limit')) throw new ImageError('too_large');
    throw new ImageError('not_image');
  }
  const format = String(meta.format ?? '') === 'jpg' ? 'jpeg' : String(meta.format ?? '');
  if (!Object.hasOwn(formats, format)) throw new ImageError('unsupported');
  if ((meta.pages ?? 1) > 1) throw new ImageError('animated');
  // Width and height after applying the camera's rotation flag.
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = (rotated ? meta.height : meta.width) ?? 0;
  const height = (rotated ? meta.width : meta.height) ?? 0;
  if (width < IMAGE_LIMITS.minSide || height < IMAGE_LIMITS.minSide)
    throw new ImageError('too_small');
  if (width > IMAGE_LIMITS.maxSide || height > IMAGE_LIMITS.maxSide)
    throw new ImageError('too_large');

  let master: Buffer;
  try {
    master = await encode(open(bytes).rotate(), format as Format);
  } catch {
    throw new ImageError('not_image');
  }
  const info = formats[format as Format];
  return {
    master: { bytes: master, mime: info.mime, ext: info.ext, width, height },
    variants: await makeVariants(master, width),
  };
}

export type RedactArea = { x: number; y: number; w: number; h: number };
export type RedactMode = 'blur' | 'redact';

/**
 * Blurs or covers areas (in percent of the image) for good. Blur first shrinks
 * each area to a few pixels, so no detail survives to be sharpened back.
 */
export async function redactImage(
  bytes: Uint8Array,
  mime: string,
  areas: RedactArea[],
  mode: RedactMode,
): Promise<ProcessedImage> {
  const format = (Object.keys(formats) as Format[]).find((f) => formats[f].mime === mime) ?? 'png';
  const base = open(bytes);
  const { width = 0, height = 0 } = await base.metadata();
  const overlays = await Promise.all(
    areas.map(async (area) => {
      const left = Math.max(0, Math.floor((area.x / 100) * width));
      const top = Math.max(0, Math.floor((area.y / 100) * height));
      const w = Math.max(1, Math.min(width - left, Math.ceil((area.w / 100) * width)));
      const h = Math.max(1, Math.min(height - top, Math.ceil((area.h / 100) * height)));
      let input: Buffer;
      if (mode === 'redact') {
        input = await sharp({ create: { width: w, height: h, channels: 3, background: '#17161c' } })
          .png()
          .toBuffer();
      } else {
        const tiny = await open(bytes)
          .extract({ left, top, width: w, height: h })
          .resize({
            width: Math.max(1, Math.round(w / 24)),
            height: Math.max(1, Math.round(h / 24)),
            fit: 'fill',
          })
          .toBuffer();
        input = await sharp(tiny)
          .resize({ width: w, height: h, fit: 'fill', kernel: 'cubic' })
          .blur(6)
          .png()
          .toBuffer();
      }
      return { input, left, top };
    }),
  );
  const master = await encode(open(bytes).composite(overlays), format);
  return {
    master: { bytes: master, mime: formats[format].mime, ext: formats[format].ext, width, height },
    variants: await makeVariants(master, width),
  };
}

/** A JPEG for link previews on social sites (1200 x 630, cropped from the top). */
export async function socialImage(bytes: Uint8Array): Promise<Buffer> {
  return open(bytes)
    .resize({ width: 1200, height: 630, fit: 'cover', position: 'top' })
    .jpeg({ quality: 82 })
    .toBuffer();
}

/** A small raster logo for themes. */
export async function processLogo(bytes: Uint8Array): Promise<ProcessedImage> {
  const image = await processImage(bytes);
  const { data, info } = await open(image.master.bytes)
    .resize({ width: 480, height: 160, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return {
    master: { bytes: data, mime: 'image/png', ext: 'png', width: info.width, height: info.height },
    variants: [],
  };
}
