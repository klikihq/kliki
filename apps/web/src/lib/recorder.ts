import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { hotspotFor } from '@kliki/capture';
import { db, type Prisma } from '@kliki/db';
import {
  defaultEnd,
  emptyContent,
  plainStep,
  RECORDING_LIMITS,
  RecordedStep,
  type StartRecordingInput,
} from '@kliki/schema';
import { createImageAsset } from './assets';
import { audit } from './audit';
import { createDemoFromRecording } from './demos';
import { createPageAsset, missingPageFiles, storePageFile, type PageUpload } from './page-assets';
import { can } from './permissions';
import { hashToken, requireAccess, WorkspaceError } from './workspaces';

/**
 * Connected recorders and what they send. A recorder's token belongs to one
 * person and can only record; the person's role is checked on every request,
 * so removing them from a workspace stops their recorder there at once.
 */

export const GRANT_MINUTES = 5;
const newSecret = () => randomBytes(32).toString('base64url');

export type RecorderErrorCode = 'bad_code' | 'finished' | 'steps_missing' | 'too_many_steps';
export class RecorderError extends Error {
  constructor(public readonly code: RecorderErrorCode) {
    super(code);
    this.name = 'RecorderError';
  }
}

// ---------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------

/** Called when the signed-in person approves. Returns the one-time code. */
export async function approveRecorder(userId: string, name: string, challenge: string) {
  const code = newSecret();
  await db.recordingGrant.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.recordingGrant.create({
    data: {
      codeHash: hashToken(code),
      userId,
      name,
      challenge,
      expiresAt: new Date(Date.now() + GRANT_MINUTES * 60_000),
    },
  });
  return code;
}

/** Swaps the code for a token. Each code works once, and only with the secret behind it. */
export async function redeemCode(code: string, verifier: string) {
  // Deleting first means a code can't be used twice, even at the same moment.
  const [grant] = await db.$queryRaw<
    { userId: string; name: string; challenge: string; expiresAt: Date }[]
  >`DELETE FROM "RecordingGrant" WHERE "codeHash" = ${hashToken(code)}
    RETURNING "userId", name, challenge, "expiresAt"`;
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  if (!grant || grant.expiresAt <= new Date() || grant.challenge !== challenge)
    throw new RecorderError('bad_code');
  const token = newSecret();
  await db.$transaction(async (tx) => {
    const device = await tx.recordingDevice.create({
      data: { userId: grant.userId, name: grant.name, tokenHash: hashToken(token) },
    });
    await audit(tx, {
      action: 'recorder.connect',
      actorId: grant.userId,
      targetType: 'recorder',
      targetId: device.id,
    });
  });
  return token;
}

export async function deviceForToken(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const device = await db.recordingDevice.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!device) return null;
  // Once an hour is plenty for "last used".
  if (!device.lastUsedAt || device.lastUsedAt.getTime() < Date.now() - 3_600_000)
    await db.recordingDevice.updateMany({
      where: { id: device.id },
      data: { lastUsedAt: new Date() },
    });
  return device;
}

export async function listRecorders(userId: string) {
  return db.recordingDevice.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true },
  });
}

/** Disconnects one of the person's own recorders. Its token stops working at once. */
export async function revokeRecorder(userId: string, deviceId: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.recordingDevice.deleteMany({ where: { id: deviceId, userId } });
    if (!count) throw new WorkspaceError('not_found');
    await audit(tx, {
      action: 'recorder.revoke',
      actorId: userId,
      targetType: 'recorder',
      targetId: deviceId,
    });
  });
}

/** Workspaces the person may create demos in. */
export async function recorderWorkspaces(userId: string) {
  const members = await db.member.findMany({
    where: { userId },
    include: { workspace: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return members.filter((m) => can(m.role, 'demos.edit')).map((m) => m.workspace);
}

// ---------------------------------------------------------------------------
// Recordings
// ---------------------------------------------------------------------------

type Actor = { userId: string; deviceId: string | null };

async function recordingFor(actor: Actor, recordingId: string) {
  const recording = await db.recording.findUnique({ where: { id: recordingId } });
  if (!recording || recording.userId !== actor.userId) throw new WorkspaceError('not_found');
  await requireAccess(recording.workspaceId, actor.userId, 'demos.edit');
  return recording;
}

export async function startRecording(actor: Actor, input: StartRecordingInput) {
  await requireAccess(input.workspaceId, actor.userId, 'demos.edit');
  await db.recording.createMany({
    data: [
      {
        id: input.id,
        workspaceId: input.workspaceId,
        userId: actor.userId,
        deviceId: actor.deviceId,
        title: input.title,
      },
    ],
    skipDuplicates: true,
  });
  const recording = await recordingFor(actor, input.id);
  const steps = await db.recordingStep.findMany({
    where: { recordingId: recording.id },
    select: { id: true, pageAssetId: true },
  });
  return {
    demoId: recording.demoId,
    received: steps.map((s) => s.id),
    /** Steps whose saved web page has arrived too. */
    pages: steps.flatMap((s) => (s.pageAssetId ? [s.id] : [])),
  };
}

/** Stores one step. Sending the same step again changes nothing. */
export async function addRecordedStep(
  actor: Actor,
  recordingId: string,
  step: RecordedStep,
  image: Uint8Array,
  planKey: string | null = null,
) {
  const recording = await recordingFor(actor, recordingId);
  if (await db.recordingStep.findFirst({ where: { id: step.id, recordingId } })) return;
  if (recording.demoId) throw new RecorderError('finished');
  if ((await db.recordingStep.count({ where: { recordingId } })) >= RECORDING_LIMITS.steps)
    throw new RecorderError('too_many_steps');
  const asset = await createImageAsset(actor.userId, recording.workspaceId, image);
  await db.recordingStep.createMany({
    data: [
      {
        id: step.id,
        recordingId,
        index: step.index,
        assetId: asset.id,
        planKey,
        data: step as unknown as Prisma.InputJsonObject,
      },
    ],
    skipDuplicates: true, // A second copy sent at the same time: the clean-up job removes its image.
  });
}

async function openRecording(actor: Actor, recordingId: string) {
  const recording = await recordingFor(actor, recordingId);
  if (recording.demoId) throw new RecorderError('finished');
  return recording;
}

/** Of the files a recorder would send, those that aren't here yet. */
export async function missingFiles(actor: Actor, recordingId: string, hashes: string[]) {
  return missingPageFiles((await openRecording(actor, recordingId)).workspaceId, hashes);
}

/** Stores a picture or font of a saved web page. False if pages can't show it. */
export async function addPageFile(actor: Actor, recordingId: string, bytes: Uint8Array) {
  return !!(await storePageFile((await openRecording(actor, recordingId)).workspaceId, bytes));
}

/** Adds the saved web page to a step that has arrived. */
export async function addRecordedPage(
  actor: Actor,
  recordingId: string,
  stepId: string,
  upload: PageUpload,
) {
  const recording = await openRecording(actor, recordingId);
  const step = await db.recordingStep.findFirst({ where: { id: stepId, recordingId } });
  if (!step) throw new WorkspaceError('not_found');
  if (step.pageAssetId) return;
  const { id, clicked } = await createPageAsset(actor.userId, recording.workspaceId, upload);
  await db.recordingStep.updateMany({
    where: { id: stepId, recordingId, pageAssetId: null },
    data: { pageAssetId: id, pageElement: clicked },
  });
}

/** Turns the uploaded steps into a draft. Asking twice returns the same demo. */
export async function finishRecording(
  actor: Actor,
  recordingId: string,
  expectedSteps: number,
  endMessage = '',
) {
  const recording = await recordingFor(actor, recordingId);
  if (recording.demoId) return { demoId: recording.demoId, workspaceId: recording.workspaceId };
  const rows = await db.recordingStep.findMany({
    where: { recordingId },
    orderBy: { index: 'asc' },
  });
  // Never make a demo with a step quietly missing.
  if (rows.length !== expectedSteps) throw new RecorderError('steps_missing');
  const demoId = await createDemoFromRecording(actor.userId, recording, {
    ...emptyContent(recording.title),
    steps: rows.map((row) => {
      const step = RecordedStep.parse(row.data);
      const hotspot = hotspotFor(step.click, step.box);
      return {
        ...plainStep,
        id: row.id,
        assetId: row.assetId,
        caption: step.caption,
        hotspot: hotspot && row.pageElement !== null ? { ...hotspot, k: row.pageElement } : hotspot,
        page: row.pageAssetId
          ? { assetId: row.pageAssetId, edits: [], links: [], guide: true }
          : null,
      };
    }),
    end: { ...defaultEnd, message: endMessage },
  });
  return { demoId, workspaceId: recording.workspaceId };
}

/** Throws away an unfinished recording. Its images go with the next clean-up. */
export async function discardRecording(actor: Actor, recordingId: string) {
  const recording = await recordingFor(actor, recordingId);
  if (!recording.demoId) await db.recording.delete({ where: { id: recording.id } });
}
