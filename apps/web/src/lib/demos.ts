import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { docFromUpdate, encodeDoc, encodeNewDemo, endButtonProblem, readDemo, Y } from '@kliki/doc';
import { db, type Prisma } from '@kliki/db';
import {
  contentAssetIds,
  DEMO_FORMAT_VERSION,
  DemoContent,
  emptyContent,
  isLocalHostname,
  PublishableContent,
  waysOn,
  type SharingInput,
} from '@kliki/schema';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { getEnv } from '@/env';
import { EDITOR_LINK_SECONDS, signAssets } from './assets';
import { audit } from './audit';
import type { Action } from './permissions';
import { requireAccess, WorkspaceError } from './workspaces';

/** Rules for demos. Every function checks the actor's role in the demo's workspace first. */

export type DemoErrorCode =
  | 'invalid_content'
  | 'too_large'
  | 'foreign_asset'
  | 'no_steps'
  | 'end_button'
  | 'local_link'
  | 'not_published'
  | 'form_incomplete'
  | 'variable_fallback'
  | 'broken_path'
  | 'demo_target'
  | 'voice_text';

export class DemoError extends Error {
  constructor(public readonly code: DemoErrorCode) {
    super(code);
    this.name = 'DemoError';
  }
}

export const MAX_UPDATE_BYTES = 2 * 1024 * 1024;
export const MAX_DOC_BYTES = 8 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 72 random bits, URL-safe. */
export function newPublicId(): string {
  return randomBytes(9).toString('base64url');
}

/**
 * Tells whether two demos are the same. Parts that were added later are
 * left out when unused, so demos published before they existed don't look changed.
 */
export function hashContent(content: DemoContent): string {
  const text = JSON.stringify(content, (key, value: unknown) =>
    (['form', 'next', 'voice'].includes(key) && value === null) ||
    (key === 'heading' && value === '') ||
    (key === 'language' && value === 'en') ||
    (['variables', 'choices', 'translations'].includes(key) &&
      Array.isArray(value) &&
      !value.length)
      ? undefined
      : value,
  );
  return createHash('sha256').update(text).digest('hex');
}

/** The demo, if the actor's role allows the action. Unknown ids and other workspaces look the same. */
export async function demoFor(actorId: string, demoId: string, action: Action) {
  if (!UUID.test(demoId)) throw new WorkspaceError('not_found');
  const demo = await db.demo.findUnique({ where: { id: demoId } });
  if (!demo) throw new WorkspaceError('not_found');
  const member = await requireAccess(demo.workspaceId, actorId, action);
  return { demo, member };
}

type Tx = Prisma.TransactionClient;

async function assertOwnAssets(tx: Tx | typeof db, workspaceId: string, ids: string[]) {
  if (!ids.length) return;
  if (ids.some((id) => !UUID.test(id))) throw new DemoError('foreign_asset');
  const count = await tx.asset.count({ where: { workspaceId, id: { in: ids } } });
  if (count !== ids.length) throw new DemoError('foreign_asset');
}

function draftFields(content: DemoContent) {
  return {
    title: content.title.trim(),
    stepCount: content.steps.length,
    coverAssetId: content.steps.find((s) => s.assetId)?.assetId ?? null,
    draftAssetIds: contentAssetIds(content),
    draftHash: hashContent(content),
  };
}

type NewDemoAction = 'demo.create' | 'demo.import' | 'demo.record';

async function insertDemo(
  actorId: string,
  workspaceId: string,
  content: DemoContent,
  action: NewDemoAction,
) {
  return db.$transaction((tx) => insertDemoIn(tx, actorId, workspaceId, content, action));
}

async function insertDemoIn(
  tx: Tx,
  actorId: string,
  workspaceId: string,
  content: DemoContent,
  action: NewDemoAction,
) {
  await assertOwnAssets(tx, workspaceId, contentAssetIds(content));
  const demo = await tx.demo.create({
    data: {
      publicId: newPublicId(),
      workspaceId,
      createdById: actorId,
      ...draftFields(content),
      document: { create: { workspaceId, state: Buffer.from(encodeNewDemo(content)) } },
    },
  });
  await audit(tx, { action, actorId, workspaceId, targetType: 'demo', targetId: demo.id });
  return demo;
}

export async function createDemo(actorId: string, workspaceId: string, title = '') {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  return insertDemo(actorId, workspaceId, emptyContent(title.slice(0, 120)), 'demo.create');
}

/** Creates a demo from already-validated content whose images are in the workspace. */
export async function createDemoFromContent(
  actorId: string,
  workspaceId: string,
  content: DemoContent,
) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  return insertDemo(actorId, workspaceId, DemoContent.parse(content), 'demo.import');
}

/**
 * Creates the draft for a finished recording. The recording row is locked, so
 * two "finish" requests at once still make one demo.
 */
export async function createDemoFromRecording(
  actorId: string,
  recording: { id: string; workspaceId: string },
  content: DemoContent,
): Promise<string> {
  await requireAccess(recording.workspaceId, actorId, 'demos.edit');
  const valid = DemoContent.parse(content);
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ demoId: string | null }[]>`
      SELECT "demoId" FROM "Recording" WHERE id = ${recording.id} FOR UPDATE`;
    if (!row) throw new WorkspaceError('not_found');
    if (row.demoId) return row.demoId;
    const demo = await insertDemoIn(tx, actorId, recording.workspaceId, valid, 'demo.record');
    await tx.recording.update({
      where: { id: recording.id },
      data: { demoId: demo.id, finishedAt: new Date() },
    });
    return demo.id;
  });
}

export type DemoStatus = 'draft' | 'published' | 'changed';

function statusOf(
  demo: { publishedVersionId: string | null; draftHash: string },
  liveHash: string | null,
): DemoStatus {
  if (!demo.publishedVersionId) return 'draft';
  return liveHash === demo.draftHash ? 'published' : 'changed';
}

export async function listDemos(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.view');
  const demos = await db.demo.findMany({
    where: { workspaceId },
    orderBy: { updatedAt: 'desc' },
    include: { publishedVersion: { select: { contentHash: true } } },
    take: 500,
  });
  const covers = await signAssets(
    workspaceId,
    demos.flatMap((d) => (d.coverAssetId ? [d.coverAssetId] : [])),
    EDITOR_LINK_SECONDS,
  );
  const coverById = new Map(covers.map((c) => [c.id, c]));
  return demos.map((d) => ({
    id: d.id,
    publicId: d.publicId,
    title: d.title,
    stepCount: d.stepCount,
    updatedAt: d.updatedAt.toISOString(),
    status: statusOf(d, d.publishedVersion?.contentHash ?? null),
    cover: d.coverAssetId ? (coverById.get(d.coverAssetId) ?? null) : null,
  }));
}

export async function readDocState(actorId: string, demoId: string): Promise<Uint8Array> {
  await demoFor(actorId, demoId, 'demos.view');
  const doc = await db.collabDocument.findUnique({ where: { demoId } });
  return doc ? new Uint8Array(doc.state) : new Uint8Array();
}

/**
 * Applies an editor's changes. Refused if the result breaks the demo format,
 * points at images outside the workspace or grows too large. Returns what the
 * editor is missing (changes from another tab), given its state vector.
 */
export async function applyDocUpdate(
  actorId: string,
  demoId: string,
  update: Uint8Array,
  stateVector: Uint8Array | null,
): Promise<Uint8Array> {
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  if (update.byteLength > MAX_UPDATE_BYTES) throw new DemoError('too_large');

  return db.$transaction(
    async (tx) => {
      // One writer at a time per document, so concurrent saves can't overwrite each other.
      const rows = await tx.$queryRaw<{ state: Uint8Array }[]>`
        SELECT state FROM "CollabDocument" WHERE "demoId" = ${demoId} FOR UPDATE`;
      const doc = docFromUpdate(rows[0] ? new Uint8Array(rows[0].state) : new Uint8Array());
      try {
        if (update.byteLength) Y.applyUpdate(doc, update);
      } catch {
        throw new DemoError('invalid_content');
      }
      const parsed = DemoContent.safeParse(readDemo(doc));
      if (!parsed.success) throw new DemoError('invalid_content');
      await assertOwnAssets(tx, demo.workspaceId, contentAssetIds(parsed.data));
      const state = encodeDoc(doc);
      if (state.byteLength > MAX_DOC_BYTES) throw new DemoError('too_large');
      await tx.collabDocument.upsert({
        where: { demoId },
        create: { demoId, workspaceId: demo.workspaceId, state: Buffer.from(state) },
        update: { state: Buffer.from(state) },
      });
      await tx.demo.update({ where: { id: demoId }, data: draftFields(parsed.data) });
      return stateVector ? Y.encodeStateAsUpdate(doc, stateVector) : state;
    },
    { timeout: 20_000 },
  );
}

async function draftContent(
  demoId: string,
): Promise<{ content: DemoContent; endProblem: ReturnType<typeof endButtonProblem> }> {
  const row = await db.collabDocument.findUnique({ where: { demoId } });
  const doc = docFromUpdate(row ? new Uint8Array(row.state) : new Uint8Array());
  return { content: readDemo(doc), endProblem: endButtonProblem(doc) };
}

/** The draft as plain data, for previews and exports. */
export async function getDraft(actorId: string, demoId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.view');
  const { content } = await draftContent(demoId);
  return { demo, content: DemoContent.parse(content) };
}

const targetsOf = (content: DemoContent) =>
  content.steps.flatMap((s) => waysOn(s).flatMap((w) => (w.target ? [w.target] : [])));

function hasLocalLinks(content: DemoContent): boolean {
  const urls = targetsOf(content).flatMap((x) => (x.to === 'url' ? [x.url] : []));
  if (content.end.button) urls.push(content.end.button.url);
  return urls.some((url) => isLocalHostname(new URL(url.trim()).hostname));
}

/** Published demos that steps can lead to, for the editor's list. */
export async function demosToLinkTo(actorId: string, workspaceId: string, exceptId: string) {
  await requireAccess(workspaceId, actorId, 'demos.view');
  return db.demo.findMany({
    where: { workspaceId, publishedVersionId: { not: null }, id: { not: exceptId } },
    select: { publicId: true, title: true },
    orderBy: { updatedAt: 'desc' },
    take: 500,
  });
}

/** Demos that this one leads to and viewers can open: public id -> title. */
export async function linkedDemos(
  workspaceId: string,
  content: DemoContent,
): Promise<Map<string, string>> {
  const ids = targetsOf(content).flatMap((x) => (x.to === 'demo' ? [x.demo] : []));
  if (!ids.length) return new Map();
  const demos = await db.demo.findMany({
    where: { workspaceId, publicId: { in: ids }, publishedVersionId: { not: null } },
    select: { publicId: true, title: true },
  });
  return new Map(demos.map((d) => [d.publicId, d.title]));
}

/** Saves the draft as a new fixed version and makes it the live one. */
export async function publishDemo(actorId: string, demoId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.publish');
  const { content, endProblem } = await draftContent(demoId);
  if (endProblem) throw new DemoError('end_button');
  const parsed = PublishableContent.safeParse(content);
  if (!parsed.success) {
    const has = (message: string) => parsed.error.issues.some((i) => i.message === message);
    throw new DemoError(
      has('demo.noSteps')
        ? 'no_steps'
        : has('demo.formIncomplete')
          ? 'form_incomplete'
          : has('demo.variableFallback')
            ? 'variable_fallback'
            : has('demo.brokenPath')
              ? 'broken_path'
              : has('demo.voiceText')
                ? 'voice_text'
                : 'invalid_content',
    );
  }
  if (getEnv().NODE_ENV === 'production' && hasLocalLinks(parsed.data))
    throw new DemoError('local_link');
  const linked = await linkedDemos(demo.workspaceId, parsed.data);
  if (targetsOf(parsed.data).some((x) => x.to === 'demo' && !linked.has(x.demo)))
    throw new DemoError('demo_target');
  const assetIds = contentAssetIds(parsed.data);
  await assertOwnAssets(db, demo.workspaceId, assetIds);
  const contentHash = hashContent(parsed.data);

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Demo" WHERE id = ${demoId} FOR UPDATE`;
    const latest = await tx.demoVersion.findFirst({
      where: { demoId },
      orderBy: { number: 'desc' },
    });
    const version =
      latest && latest.contentHash === contentHash
        ? latest
        : await tx.demoVersion.create({
            data: {
              demoId,
              workspaceId: demo.workspaceId,
              number: (latest?.number ?? 0) + 1,
              formatVersion: DEMO_FORMAT_VERSION,
              content: parsed.data as unknown as Prisma.InputJsonObject,
              contentHash,
              assetIds,
              createdById: actorId,
            },
          });
    await tx.demo.update({
      where: { id: demoId },
      data: { publishedVersionId: version.id, publishedAt: new Date() },
    });
    await audit(tx, {
      action: 'demo.publish',
      actorId,
      workspaceId: demo.workspaceId,
      targetType: 'demo',
      targetId: demoId,
      metadata: { version: version.number },
    });
    return { number: version.number, publicId: demo.publicId };
  });
}

export async function unpublishDemo(actorId: string, demoId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.publish');
  await db.$transaction(async (tx) => {
    await tx.demo.update({
      where: { id: demoId },
      data: { publishedVersionId: null, publishedAt: null },
    });
    await audit(tx, {
      action: 'demo.unpublish',
      actorId,
      workspaceId: demo.workspaceId,
      targetType: 'demo',
      targetId: demoId,
    });
  });
}

export async function listVersions(actorId: string, demoId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.view');
  const versions = await db.demoVersion.findMany({
    where: { demoId },
    orderBy: { number: 'desc' },
    select: { id: true, number: true, createdAt: true, createdById: true, content: true },
  });
  const people = await db.user.findMany({
    where: { id: { in: versions.flatMap((v) => (v.createdById ? [v.createdById] : [])) } },
    select: { id: true, name: true },
  });
  const names = new Map(people.map((p) => [p.id, p.name]));
  return versions.map((v) => ({
    id: v.id,
    number: v.number,
    createdAt: v.createdAt.toISOString(),
    by: v.createdById ? (names.get(v.createdById) ?? null) : null,
    steps: (v.content as { steps?: unknown[] }).steps?.length ?? 0,
    live: v.id === demo.publishedVersionId,
  }));
}

/** A version's content, for restoring it into the editor. */
export async function getVersionContent(
  actorId: string,
  demoId: string,
  versionId: string,
): Promise<DemoContent> {
  await demoFor(actorId, demoId, 'demos.edit');
  if (!UUID.test(versionId)) throw new WorkspaceError('not_found');
  const version = await db.demoVersion.findFirst({ where: { id: versionId, demoId } });
  if (!version) throw new WorkspaceError('not_found');
  return DemoContent.parse(version.content);
}

/** Puts an earlier version live again, without touching the draft. */
export async function makeVersionLive(actorId: string, demoId: string, versionId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.publish');
  if (!UUID.test(versionId)) throw new WorkspaceError('not_found');
  const version = await db.demoVersion.findFirst({ where: { id: versionId, demoId } });
  if (!version) throw new WorkspaceError('not_found');
  await db.$transaction(async (tx) => {
    await tx.demo.update({
      where: { id: demoId },
      data: { publishedVersionId: version.id, publishedAt: new Date() },
    });
    await audit(tx, {
      action: 'demo.version_live',
      actorId,
      workspaceId: demo.workspaceId,
      targetType: 'demo',
      targetId: demoId,
      metadata: { version: version.number },
    });
  });
}

export async function updateSharing(actorId: string, input: SharingInput) {
  const { demo } = await demoFor(actorId, input.demoId, 'demos.publish');
  const passwordHash = input.removePassword
    ? null
    : input.password
      ? await hashPassword(input.password)
      : demo.passwordHash;
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  await db.$transaction(async (tx) => {
    await tx.demo.update({
      where: { id: demo.id },
      data: {
        visibility: input.visibility,
        passwordHash,
        expiresAt,
        ...(input.allowedEmails ? { allowedEmails: input.allowedEmails } : {}),
      },
    });
    await audit(tx, {
      action: 'demo.sharing',
      actorId,
      workspaceId: demo.workspaceId,
      targetType: 'demo',
      targetId: demo.id,
      metadata: {
        visibility: input.visibility,
        password: passwordHash ? 'set' : 'none',
        approvedEmails: (input.allowedEmails ?? demo.allowedEmails).length,
        expiresAt: expiresAt?.toISOString() ?? null,
      },
    });
  });
}

/** Deletes a demo and its versions. Its images are removed by the clean-up job once nothing uses them. */
export async function deleteDemo(actorId: string, demoId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.delete');
  await db.$transaction(async (tx) => {
    await tx.demo.delete({ where: { id: demoId } });
    await audit(tx, {
      action: 'demo.delete',
      actorId,
      workspaceId: demo.workspaceId,
      targetType: 'demo',
      targetId: demoId,
      metadata: { title: demo.title },
    });
  });
  return demo.workspaceId;
}

// ---------------------------------------------------------------------------
// Public access
// ---------------------------------------------------------------------------

export type PublicDemo =
  | { status: 'not_found' | 'not_published' | 'expired' }
  | {
      status: 'ok';
      demo: {
        id: string;
        publicId: string;
        workspaceId: string;
        visibility: 'public' | 'unlisted';
        passwordHash: string | null;
        allowedEmails: string[];
        askFirst: boolean;
      };
      versionId: string;
      content: DemoContent;
    };

export async function resolvePublicDemo(publicId: string, now = new Date()): Promise<PublicDemo> {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(publicId)) return { status: 'not_found' };
  const demo = await db.demo.findUnique({
    where: { publicId },
    include: { publishedVersion: true, workspace: { select: { askFirst: true } } },
  });
  if (!demo) return { status: 'not_found' };
  if (!demo.publishedVersion) return { status: 'not_published' };
  if (demo.expiresAt && demo.expiresAt <= now) return { status: 'expired' };
  return {
    status: 'ok',
    demo: {
      id: demo.id,
      publicId: demo.publicId,
      workspaceId: demo.workspaceId,
      visibility: demo.visibility,
      passwordHash: demo.passwordHash,
      allowedEmails: demo.allowedEmails,
      askFirst: demo.workspace.askFirst,
    },
    versionId: demo.publishedVersion.id,
    content: DemoContent.parse(demo.publishedVersion.content),
  };
}

export async function checkDemoPassword(hash: string, password: string): Promise<boolean> {
  if (!password || password.length > 128) return false;
  return verifyPassword({ hash, password });
}
