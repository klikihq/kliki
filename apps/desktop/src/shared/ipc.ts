/** Every message between the pages and the main process. The main process checks each one. */
import { DEMO_LIMITS, RecordedStep, RECORDING_LIMITS } from '@kliki/schema';
import { z } from 'zod';

const Percent = z.number().min(0).max(100);
export const PercentRect = z.object({ x: Percent, y: Percent, w: Percent, h: Percent });
export type PercentRect = z.infer<typeof PercentRect>;

export const shortcutNames = ['capture', 'pause', 'undo', 'finish'] as const;
export type ShortcutName = (typeof shortcutNames)[number];
const Shortcut = z
  .string()
  .max(60)
  .regex(/^((CommandOrControl|Command|Control|Alt|Shift|Super)\+)+([A-Z0-9]|F\d{1,2})$/);

export const Settings = z.object({
  shortcuts: z.object({ capture: Shortcut, pause: Shortcut, undo: Shortcut, finish: Shortcut }),
  excluded: z.array(z.string().trim().min(1).max(80)).max(200),
  /** Keep the recording on this computer after it was uploaded. */
  keep: z.boolean(),
  /** Hide emails and phone numbers in names and captions. */
  contacts: z.boolean(),
  workspaceId: z.string().max(60),
  server: z.string().max(300),
});
export type Settings = z.infer<typeof Settings>;

export const Source = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('screen'), monitor: z.string().max(40) }),
  z.object({ kind: z.literal('window'), id: z.number().int().min(0) }),
  z.object({ kind: z.literal('area'), monitor: z.string().max(40), area: PercentRect }),
]);
export type Source = z.infer<typeof Source>;

const Id = z.uuid();
const Pictures = z
  .instanceof(Uint8Array)
  .refine((b) => b.byteLength > 8 && b.byteLength < 60_000_000 && b[0] === 0x89 && b[1] === 0x50);

const Nothing = z.undefined();

/** What a page may ask, by page. Anything else is refused. */
export const asks = {
  home: {
    state: Nothing,
    connect: z.object({ server: z.string().max(300) }),
    'cancel-connect': Nothing,
    disconnect: Nothing,
    settings: Settings.partial(),
    sources: Nothing,
    'pick-area': z.object({ monitor: z.string().max(40) }),
    'show-source': Source,
    start: z.object({
      source: Source,
      mode: z.enum(['clicks', 'video']),
      microphone: z.boolean(),
      workspaceId: Id,
    }),
    permission: z.object({ name: z.enum(['screen', 'names', 'microphone']) }),
    restart: Nothing,
    recording: z.object({ id: Id }),
    'delete-step': z.object({ id: Id, step: Id }),
    caption: z.object({ id: Id, step: Id, caption: z.string().max(DEMO_LIMITS.caption) }),
    picture: z.object({ id: Id, step: Id, png: Pictures }),
    'video-step': z.object({
      id: Id,
      png: Pictures,
      /** Milliseconds from the start. */
      time: z.number().min(0).max(86_400_000),
      width: z.number().int().min(1).max(20_000),
      height: z.number().int().min(1).max(20_000),
    }),
    'save-video': z.object({ id: Id }),
    upload: z.object({ id: Id }),
    'stop-upload': Nothing,
    'open-demo': z.object({ url: z.url().max(500) }),
    'delete-recording': z.object({ id: Id }),
  },
  control: {
    state: Nothing,
    control: z.object({
      action: z.enum(['pause', 'resume', 'undo', 'capture', 'finish', 'cancel']),
    }),
  },
  area: { area: z.object({ area: PercentRect.nullable() }) },
  outline: {},
  capture: {
    chunk: z.instanceof(Uint8Array).refine((b) => b.byteLength < 200_000_000),
    lost: z.object({ reason: z.string().max(300) }),
  },
} satisfies Record<string, Record<string, z.ZodType>>;
export type Page = keyof typeof asks;
export type Ask<P extends Page> = keyof (typeof asks)[P] & string;
export type Asked<P extends Page, N extends Ask<P>> = z.infer<
  Extract<(typeof asks)[P][N], z.ZodType>
>;

// ---------------------------------------------------------------------------
// What the pages are told

export type Permission = 'granted' | 'denied' | 'ask' | 'restart' | 'none';
export type RecordingInfo = {
  id: string;
  createdAt: number;
  steps: number;
  video: boolean;
  /** Where the demo is, once uploaded. Then it is only here because it was kept. */
  url: string | null;
};
export type HomeState = {
  platform: string;
  account: { server: string; name: string; workspaces: { id: string; name: string }[] } | null;
  problem: 'signed_out' | 'offline' | null;
  connecting: boolean;
  settings: Settings;
  permissions: { screen: Permission; names: Permission; microphone: Permission };
  /** This desktop doesn't tell programs about clicks (Wayland). */
  clicksWork: boolean;
  recordings: RecordingInfo[];
  /** Show this recording's review right away. */
  open: string | null;
  notice: string | null;
  /** Shortcuts that another program already uses. */
  taken: ShortcutName[];
  version: string;
  update: string | null;
};
export type SourceList = {
  monitors: { id: string; name: string; picture: string }[];
  windows: { id: number; app: string; title: string }[];
};

export const StoredStep = z.object({
  details: RecordedStep,
  /** Milliseconds from the start of the recording. */
  time: z.number(),
  /** Changes whenever the picture does, so the page doesn't show an old one. */
  picture: z.number().int(),
});
export type StoredStep = z.infer<typeof StoredStep>;
export const StoredRecording = z.object({
  id: Id,
  /** The id the server knows it by. A new one when steps change after an upload began. */
  remote: Id,
  uploading: z.boolean(),
  workspaceId: Id,
  createdAt: z.number(),
  steps: z.array(StoredStep).max(RECORDING_LIMITS.steps),
  video: z.boolean(),
  url: z.string().nullable(),
});
export type StoredRecording = z.infer<typeof StoredRecording>;

export type ControlState = {
  count: number;
  paused: boolean;
  notice: string | null;
  video: boolean;
  shortcuts: Settings['shortcuts'];
};
export type UploadState =
  | { t: 'progress'; sent: number; total: number; waiting: boolean }
  | { t: 'done'; url: string; check: number[] }
  | { t: 'failed'; code: string };

/** What the main process asks of the page that watches the screen. */
export type CaptureOrder =
  | { t: 'video'; width: number; height: number; microphone: boolean }
  | { t: 'layout'; crop: PercentRect; masks: PercentRect[] }
  | { t: 'pause'; on: boolean }
  | { t: 'grab'; at: number; crop: PercentRect; masks: PercentRect[] }
  | { t: 'stop' };
export type Grabbed = { png: Uint8Array; width: number; height: number; late: boolean } | null;
