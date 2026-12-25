import 'server-only';
import { db, type Prisma } from '@kliki/db';
import { z } from 'zod';
import { EDITOR_LINK_SECONDS, signAssets } from './assets';
import { audit, type AuditAction } from './audit';
import { demoFor, statusOf } from './demos';
import { RuleError } from './rule-error';
import { requireAccess, WorkspaceError } from './workspaces';

/** Finding demos again: folders, tags, search, the archive and the trash. */

/** Demos in the trash can be restored for this long. */
export const TRASH_DAYS = 30;
const MOST_FOLDERS = 200;
const SHOWN = 500;

type Tx = Prisma.TransactionClient;

export const DemoFilter = z.object({
  view: z.enum(['open', 'archive', 'trash']).catch('open'),
  search: z.string().trim().max(200).catch(''),
  folder: z.uuid().nullable().catch(null),
  tag: z.string().max(40).catch(''),
});
export type DemoFilter = z.infer<typeof DemoFilter>;

const everything = (): DemoFilter => ({ view: 'open', search: '', folder: null, tag: '' });

export async function listDemos(actorId: string, workspaceId: string, filter = everything()) {
  const { view, search, folder, tag } = filter;
  await requireAccess(workspaceId, actorId, view === 'trash' ? 'demos.delete' : 'demos.view');
  // Every word has to be in the title, a tag or the folder's name.
  const words = search.split(/\s+/).filter(Boolean).slice(0, 10);
  const [tagged, folders] = await Promise.all([
    words.length ? tagsOf(workspaceId) : [],
    words.length ? db.folder.findMany({ where: { workspaceId } }) : [],
  ]);
  const demos = await db.demo.findMany({
    where: {
      workspaceId,
      deletedAt: view === 'trash' ? { not: null } : null,
      ...(view === 'trash' ? {} : { archivedAt: view === 'archive' ? { not: null } : null }),
      ...(folder ? { folderId: folder } : {}),
      ...(tag ? { tags: { has: tag } } : {}),
      AND: words.map((word): Prisma.DemoWhereInput => {
        const has = (text: string) => text.toLowerCase().includes(word.toLowerCase());
        return {
          OR: [
            { title: { contains: word, mode: 'insensitive' } },
            { tags: { hasSome: tagged.filter(has) } },
            { folderId: { in: folders.filter((f) => has(f.name)).map((f) => f.id) } },
          ],
        };
      }),
    },
    orderBy: view === 'trash' ? { deletedAt: 'desc' } : { updatedAt: 'desc' },
    include: {
      publishedVersion: { select: { contentHash: true } },
      folder: { select: { id: true, name: true } },
    },
    take: SHOWN,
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
    folder: d.folder,
    tags: d.tags,
    /** When it is gone for good. */
    goneAt: d.deletedAt
      ? new Date(d.deletedAt.getTime() + TRASH_DAYS * 86_400_000).toISOString()
      : null,
  }));
}
export type ListedDemo = Awaited<ReturnType<typeof listDemos>>[number];

async function tagsOf(workspaceId: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ tag: string }[]>`
    SELECT DISTINCT unnest(tags) AS tag FROM "Demo"
    WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL ORDER BY tag LIMIT 500`;
  return rows.map((r) => r.tag);
}

/** What there is to choose from, and how many demos are out of sight. */
export async function shelves(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.view');
  const [folders, tags, open, archived, trashed] = await Promise.all([
    db.folder.findMany({
      where: { workspaceId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    tagsOf(workspaceId),
    db.demo.count({ where: { workspaceId, deletedAt: null, archivedAt: null } }),
    db.demo.count({ where: { workspaceId, deletedAt: null, archivedAt: { not: null } } }),
    db.demo.count({ where: { workspaceId, deletedAt: { not: null } } }),
  ]);
  return { folders, tags, open, archived, trashed };
}

// ---------------------------------------------------------------------------
// Folders and tags
// ---------------------------------------------------------------------------

export const FolderName = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(60, 'validation.tooLong');

export const Place = z.object({
  folderId: z.uuid().nullable(),
  /** Makes this folder, or uses the one with that name. */
  newFolder: z.union([z.literal(''), FolderName]),
  tags: z
    .array(z.string().trim().min(1).max(40, 'validation.tooLong'))
    .max(20, 'validation.tooLong')
    .transform((tags) => [...new Map(tags.map((t) => [t.toLowerCase(), t])).values()]),
});
export type Place = z.input<typeof Place>;

export async function placeDemo(actorId: string, demoId: string, raw: Place) {
  const input = Place.parse(raw);
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  const { workspaceId } = demo;
  const known = new Map((await tagsOf(workspaceId)).map((t) => [t.toLowerCase(), t]));
  // "sales" becomes "Sales" if that is what the others have.
  const tags = input.tags.map((t) => known.get(t.toLowerCase()) ?? t);
  await db.$transaction(async (tx) => {
    let { folderId } = input;
    if (input.newFolder) folderId = await folderNamed(tx, actorId, workspaceId, input.newFolder);
    else if (folderId && !(await tx.folder.count({ where: { id: folderId, workspaceId } })))
      throw new WorkspaceError('not_found');
    // By hand, so that sorting doesn't count as changing the demo.
    await tx.$executeRaw`UPDATE "Demo" SET "folderId" = ${folderId}, tags = ${tags} WHERE id = ${demoId}`;
  });
}

async function folderNamed(tx: Tx, actorId: string, workspaceId: string, name: string) {
  const found = await tx.folder.findFirst({
    where: { workspaceId, name: { equals: name, mode: 'insensitive' } },
  });
  if (found) return found.id;
  if ((await tx.folder.count({ where: { workspaceId } })) >= MOST_FOLDERS)
    throw new RuleError('organise.tooManyFolders');
  const { id } = await tx.folder.upsert({
    where: { workspaceId_name: { workspaceId, name } },
    create: { workspaceId, name },
    update: {},
  });
  await audit(tx, {
    action: 'folder.create',
    actorId,
    workspaceId,
    targetType: 'folder',
    targetId: id,
    metadata: { name },
  });
  return id;
}

async function folderFor(actorId: string, folderId: string) {
  const folder = await db.folder.findUnique({ where: { id: folderId } });
  if (!folder) throw new WorkspaceError('not_found');
  await requireAccess(folder.workspaceId, actorId, 'demos.edit');
  return folder;
}

export async function renameFolder(actorId: string, folderId: string, raw: string) {
  const name = FolderName.parse(raw);
  const { workspaceId } = await folderFor(actorId, folderId);
  await db.$transaction(async (tx) => {
    const other = await tx.folder.count({
      where: { workspaceId, id: { not: folderId }, name: { equals: name, mode: 'insensitive' } },
    });
    if (other) throw new RuleError('organise.nameTaken');
    await tx.folder.update({ where: { id: folderId }, data: { name } });
    await audit(tx, {
      action: 'folder.rename',
      actorId,
      workspaceId,
      targetType: 'folder',
      targetId: folderId,
      metadata: { name },
    });
  });
}

/** The demos in it stay, without a folder. */
export async function deleteFolder(actorId: string, folderId: string) {
  const { workspaceId, name } = await folderFor(actorId, folderId);
  await db.$transaction(async (tx) => {
    await tx.folder.delete({ where: { id: folderId } });
    await audit(tx, {
      action: 'folder.delete',
      actorId,
      workspaceId,
      targetType: 'folder',
      targetId: folderId,
      metadata: { name },
    });
  });
}

// ---------------------------------------------------------------------------
// Archive and trash
// ---------------------------------------------------------------------------

const note = (
  tx: Tx,
  action: AuditAction,
  actorId: string | null,
  demo: { id: string; workspaceId: string; title: string },
) =>
  audit(tx, {
    action,
    actorId,
    workspaceId: demo.workspaceId,
    targetType: 'demo',
    targetId: demo.id,
    metadata: { title: demo.title },
  });

export async function archiveDemo(actorId: string, demoId: string, archived: boolean) {
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "Demo" SET "archivedAt" = ${archived ? new Date() : null}
      WHERE id = ${demoId}`;
    await note(tx, archived ? 'demo.archive' : 'demo.unarchive', actorId, demo);
  });
}

/** Nobody can open it from here on, not by its public link either. */
export async function trashDemo(actorId: string, demoId: string): Promise<string> {
  const { demo } = await demoFor(actorId, demoId, 'demos.delete');
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "Demo" SET "deletedAt" = ${new Date()} WHERE id = ${demoId}`;
    await note(tx, 'demo.trash', actorId, demo);
  });
  return demo.workspaceId;
}

async function trashed(actorId: string, demoId: string) {
  if (!z.uuid().safeParse(demoId).success) throw new WorkspaceError('not_found');
  const demo = await db.demo.findUnique({ where: { id: demoId } });
  if (!demo) throw new WorkspaceError('not_found');
  await requireAccess(demo.workspaceId, actorId, 'demos.delete');
  if (!demo.deletedAt) throw new WorkspaceError('not_found');
  return demo;
}

/** As it was: with its link, its versions and its results. */
export async function restoreDemo(actorId: string, demoId: string) {
  const demo = await trashed(actorId, demoId);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "Demo" SET "deletedAt" = NULL WHERE id = ${demoId}`;
    await note(tx, 'demo.restore', actorId, demo);
  });
}

/** With its versions and results. The clean-up job removes files that nothing else uses. */
export async function deleteForGood(actorId: string, demoId: string) {
  const demo = await trashed(actorId, demoId);
  await db.$transaction(async (tx) => {
    // Not if someone restored it just now.
    const { count } = await tx.demo.deleteMany({
      where: { id: demoId, deletedAt: { not: null } },
    });
    if (count) await note(tx, 'demo.delete', actorId, demo);
  });
}

export async function emptyOldTrash(now = new Date()): Promise<number> {
  const old = { lt: new Date(now.getTime() - TRASH_DAYS * 86_400_000) };
  const demos = await db.demo.findMany({
    where: { deletedAt: old },
    select: { id: true, workspaceId: true, title: true },
    take: 500,
  });
  for (const demo of demos)
    await db.$transaction(async (tx) => {
      const { count } = await tx.demo.deleteMany({ where: { id: demo.id, deletedAt: old } });
      if (count) await note(tx, 'demo.delete', null, demo);
    });
  return demos.length;
}
