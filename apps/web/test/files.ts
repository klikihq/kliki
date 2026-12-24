import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '@kliki/storage';
import sharp from 'sharp';
import { afterAll } from 'vitest';
import { fileSigningSecret, setStorageForTests } from '@/lib/storage';

/** Stores files in a throwaway folder for the current test file. */
export function setupTempStorage() {
  const root = mkdtempSync(join(tmpdir(), 'demo-files-'));
  const storage = createStorage({
    driver: 'local',
    root,
    publicBaseUrl: process.env['APP_URL'] ?? 'http://localhost:3000',
    signingSecret: fileSigningSecret(),
  });
  setStorageForTests(storage);
  afterAll(() => {
    setStorageForTests(undefined);
    rmSync(root, { recursive: true, force: true });
  });
  return storage;
}

/** A plain PNG with a black square in the top-left eighth, so edits are measurable. */
export async function makePng(width = 800, height = 500, color = { r: 30, g: 90, b: 200 }) {
  const square = await sharp({
    create: {
      width: Math.round(width / 2),
      height: Math.round(height / 2),
      channels: 3,
      background: { r: 250, g: 250, b: 250 },
    },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: Math.round(width / 4),
            height: Math.round(height / 4),
            channels: 3,
            background: { r: 0, g: 0, b: 0 },
          },
        })
          .png()
          .toBuffer(),
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
  return sharp({ create: { width, height, channels: 3, background: color } })
    .composite([{ input: square, left: 0, top: 0 }])
    .png()
    .toBuffer();
}

/** Mean colour of a region of an image, in percent coordinates. */
export async function meanColour(
  bytes: Uint8Array,
  area: { x: number; y: number; w: number; h: number },
) {
  const meta = await sharp(bytes).metadata();
  const left = Math.round((area.x / 100) * meta.width!);
  const top = Math.round((area.y / 100) * meta.height!);
  const width = Math.max(1, Math.round((area.w / 100) * meta.width!));
  const height = Math.max(1, Math.round((area.h / 100) * meta.height!));
  // stats() reads the input image, so cut the region out first.
  const region = await sharp(bytes).extract({ left, top, width, height }).png().toBuffer();
  const stats = await sharp(region).stats();
  return stats.channels.slice(0, 3).map((c) => Math.round(c.mean));
}

export async function readAll(
  storage: ReturnType<typeof createStorage>,
  key: string,
): Promise<Buffer> {
  const file = await storage.get(key);
  if (!file) throw new Error(`missing ${key}`);
  const chunks: Buffer[] = [];
  for await (const chunk of file.body) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

/** A short tone as a WAV file. */
export function makeWav({ seconds = 1, rate = 16_000, channels = 1, extra = '' } = {}): Buffer {
  const samples = Buffer.alloc(Math.round(seconds * rate) * channels * 2);
  for (let i = 0; i < samples.length / 2; i++)
    samples.writeInt16LE(Math.round(8000 * Math.sin(i / 12)), i * 2);
  const chunk = (tag: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.write(tag, 0, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const format = Buffer.alloc(16);
  format.writeUInt16LE(1, 0);
  format.writeUInt16LE(channels, 2);
  format.writeUInt32LE(rate, 4);
  format.writeUInt32LE(rate * channels * 2, 8);
  format.writeUInt16LE(channels * 2, 12);
  format.writeUInt16LE(16, 14);
  const body = Buffer.concat([
    Buffer.from('WAVE', 'latin1'),
    ...(extra ? [chunk('LIST', Buffer.from(extra))] : []),
    chunk('fmt ', format),
    chunk('data', samples),
  ]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
