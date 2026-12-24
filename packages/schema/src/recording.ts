/**
 * What a recorder sends for each step. Shared by the browser extension, the
 * server and prompt-based recording, so every recorder makes the same demos.
 *
 * Never part of a recorded step: typed text, field values and page addresses.
 */
import { z } from 'zod';
import { DEMO_LIMITS } from './demo';

const Percent = z.number().min(0).max(100);

export const RECORDING_LIMITS = {
  steps: DEMO_LIMITS.steps,
  label: 120,
  role: 40,
  pageTitle: 200,
  /** An unfinished recording left on the server is deleted after this many days. */
  keepDays: 7,
} as const;

export const recordedActions = ['click', 'double_click', 'right_click', 'manual'] as const;
export const RecordedAction = z.enum(recordedActions);
export type RecordedAction = z.infer<typeof RecordedAction>;

export const RecordedBox = z.object({ x: Percent, y: Percent, w: Percent, h: Percent });
export type RecordedBox = z.infer<typeof RecordedBox>;

export const RecordedStep = z.object({
  /** Made by the recorder, so sending a step twice stores it once. */
  id: z.uuid(),
  /** Position in the recording, from 0. Gaps are fine: undone steps leave them. */
  index: z.number().int().min(0).max(100_000),
  action: RecordedAction,
  /** Where the pointer was, in percent of the picture. null for a manual capture. */
  click: z.object({ x: Percent, y: Percent }).nullable(),
  /** The clicked element's box, in percent of the picture. */
  box: RecordedBox.nullable(),
  /** The element's visible name and role, with private details masked. */
  label: z.string().max(RECORDING_LIMITS.label),
  role: z.string().max(RECORDING_LIMITS.role),
  pageTitle: z.string().max(RECORDING_LIMITS.pageTitle),
  viewport: z.object({
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    scale: z.number().min(0.1).max(10),
  }),
  caption: z.string().max(DEMO_LIMITS.caption),
  /** The picture may show the page a moment too early or late. */
  uncertain: z.boolean(),
});
export type RecordedStep = z.infer<typeof RecordedStep>;

export const StartRecordingInput = z.object({
  /** Made by the recorder, so starting twice makes one recording. */
  id: z.uuid(),
  workspaceId: z.uuid(),
  title: z.string().trim().max(DEMO_LIMITS.title),
});
export type StartRecordingInput = z.infer<typeof StartRecordingInput>;

export const FinishRecordingInput = z.object({
  /** How many steps the recorder sent, so a missing one is noticed. */
  steps: z.number().int().min(1).max(RECORDING_LIMITS.steps),
});

const base64url = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The approval page's address parameters. */
export const ConnectRequest = z.object({
  /**
   * Chrome and Edge give each extension its own address that only it can read. A program
   * listens on this computer; whoever else listened there would still lack the secret below.
   */
  redirect: z
    .string()
    .regex(/^(https:\/\/[a-p]{32}\.chromiumapp\.org\/|http:\/\/127\.0\.0\.1:\d{4,5}\/connected)$/),
  /** base64url SHA-256 of a secret that stays in the extension. */
  challenge: base64url,
  state: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  name: z.string().trim().min(1).max(60),
});
export type ConnectRequest = z.infer<typeof ConnectRequest>;

export const ConnectTokenInput = z.object({ code: base64url, verifier: base64url });
