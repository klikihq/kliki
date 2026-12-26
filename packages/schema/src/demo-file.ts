/**
 * Exported demo files: a self-contained HTML page that plays offline and can
 * be imported again. The data sits in
 *   <script type="application/json" id="demo-file">…</script>
 * and is read as JSON only; nothing in an imported file is ever run.
 *
 * Every file says which format version it uses. Older versions are upgraded
 * by `migrations` one version at a time; newer ones are refused with a clear
 * message.
 */
import { z } from 'zod';
import { AssetId, DEMO_FORMAT_VERSION, DemoContent, voiceSounds } from './demo';
import { Theme } from './theme';

export const DEMO_FILE_KIND = 'interactive-demo';
export const DEMO_FILE_SCRIPT_ID = 'demo-file';

export const imageTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const ImageType = z.enum(imageTypes);

export const FileImage = z.object({
  type: ImageType,
  width: z.number().int().min(1).max(20000),
  height: z.number().int().min(1).max(20000),
  /** Base64, no data: prefix. */
  data: z.string().min(1),
});
export type FileImage = z.infer<typeof FileImage>;

/** Voiceover is always 16-bit mono WAV, which plays everywhere. */
export const FileAudio = z.object({
  type: z.literal('audio/wav'),
  seconds: z.number().positive().max(1000),
  data: z.string().min(1),
  /** Speech made by AI. The sound itself says so too. */
  ai: z.boolean().default(false),
});
export type FileAudio = z.infer<typeof FileAudio>;

/** H.264 with AAC, which plays everywhere. */
export const FileVideo = z.object({ type: z.literal('video/mp4'), data: z.string().min(1) });
export type FileVideo = z.infer<typeof FileVideo>;

export const FilePageFile = z.object({ type: z.string().max(100), data: z.string() });
export type FilePageFile = z.infer<typeof FilePageFile>;

export const DemoFile = z.object({
  kind: z.literal(DEMO_FILE_KIND),
  version: z.literal(DEMO_FORMAT_VERSION),
  exportedAt: z.iso.datetime(),
  demo: DemoContent,
  theme: Theme.extend({ logo: FileImage.nullable() }),
  images: z.record(AssetId, FileImage),
  audio: z.record(AssetId, FileAudio).default({}),
  videos: z.record(AssetId, FileVideo).default({}),
  /** Saved web pages (packages/page). Cleaned again when they are imported. */
  pages: z.record(AssetId, z.unknown()).default({}),
  /** What the pages show, by name. Shared, because pages of one demo use the same files. */
  pageFiles: z.record(z.string().regex(/^[0-9a-f]{64}$/), FilePageFile).default({}),
});
export type DemoFile = z.infer<typeof DemoFile>;

export class DemoFileError extends Error {
  constructor(public readonly code: 'not_a_demo' | 'too_new' | 'invalid') {
    super(code);
    this.name = 'DemoFileError';
  }
}

/** version n -> version n + 1. */
const migrations: Record<number, (file: Record<string, unknown>) => Record<string, unknown>> = {
  // Version 2 added forms and variables. Both have defaults, so nothing needs filling in.
  1: (file) => ({ ...file, version: 2 }),
  // Version 3 added chapters, branches, voiceover and translations, also with defaults.
  2: (file) => ({ ...file, version: 3 }),
  // Version 4 added saved web pages.
  3: (file) => ({ ...file, version: 4 }),
  // Version 5 added clips and the phone frame, with defaults.
  4: (file) => ({ ...file, version: 5 }),
  // Version 6 added spoken text: captions with times and other languages, with defaults.
  5: (file) => ({ ...file, version: 6 }),
  // Version 7 added the spotlight, a new hotspot style.
  6: (file) => ({ ...file, version: 7 }),
};

/** Upgrades and validates parsed file data. */
export function readDemoFile(data: unknown): DemoFile {
  if (!data || typeof data !== 'object' || (data as { kind?: unknown }).kind !== DEMO_FILE_KIND) {
    throw new DemoFileError('not_a_demo');
  }
  let file = data as Record<string, unknown>;
  let version = file['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new DemoFileError('invalid');
  }
  if (version > DEMO_FORMAT_VERSION) throw new DemoFileError('too_new');
  while (version < DEMO_FORMAT_VERSION) {
    const step = migrations[version];
    if (!step) throw new DemoFileError('invalid');
    file = step(file);
    version += 1;
  }
  const parsed = DemoFile.safeParse(file);
  if (!parsed.success) throw new DemoFileError('invalid');
  const { demo, images, audio, pages, videos } = parsed.data;
  const missing = demo.steps.some(
    (s) =>
      (s.assetId && !images[s.assetId]) ||
      voiceSounds(s.voice).some((sound) => !audio[sound.assetId]) ||
      (s.page && !pages[s.page.assetId]) ||
      (s.video && !videos[s.video.assetId]),
  );
  if (missing) throw new DemoFileError('invalid');
  return parsed.data;
}

/** JSON that is safe inside a <script> element: no "</script>" or HTML comment tricks. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Finds the data in an exported HTML file without running anything in it. */
export function extractDemoFileJson(html: string): unknown {
  const pattern = new RegExp(
    `<script[^>]*\\bid=["']${DEMO_FILE_SCRIPT_ID}["'][^>]*>([\\s\\S]*?)</script>`,
    'i',
  );
  const match = pattern.exec(html);
  if (!match?.[1]) throw new DemoFileError('not_a_demo');
  try {
    return JSON.parse(match[1]);
  } catch {
    throw new DemoFileError('invalid');
  }
}
