import 'server-only';
import { db, type Prisma } from '@kliki/db';
import { RECORDING_LIMITS } from '@kliki/schema';
import { deleteStoredFiles, tombstone } from './assets';

/** Unused images are kept this long, so undo in an open editor can still bring them back. */
export const UNUSED_GRACE_HOURS = 24;
const MAX_ATTEMPTS = 20;

const referenced = (alias: string) => `(
  EXISTS (SELECT 1 FROM "Demo" d WHERE ${alias}.id = ANY(d."draftAssetIds"))
  OR EXISTS (SELECT 1 FROM "DemoVersion" v WHERE ${alias}.id = ANY(v."assetIds"))
  OR EXISTS (SELECT 1 FROM "RecordingStep" s JOIN "Recording" r ON r.id = s."recordingId"
             WHERE s."assetId" = ${alias}.id AND r."demoId" IS NULL)
  OR EXISTS (SELECT 1 FROM "Theme" t WHERE t."logoAssetId" = ${alias}.id)
)`;

/**
 * Deletes stored files that nothing refers to any more:
 * 1. retries file deletions that failed before;
 * 2. notes when an image stops (or starts again) being used;
 * 3. drops recordings that were never finished, so their images count as unused;
 * 4. deletes images unused for longer than the grace period, with their resized copies.
 */
export async function runFileCleanup(now = new Date()) {
  const pending = await db.storageTombstone.findMany({
    where: { attempts: { lt: MAX_ATTEMPTS } },
    take: 500,
  });
  const retryFailed = await deleteStoredFiles(pending.map((t) => t.key));

  await db.recording.deleteMany({
    where: {
      demoId: null,
      createdAt: { lt: new Date(now.getTime() - RECORDING_LIMITS.keepDays * 86_400_000) },
    },
  });
  await db.$executeRawUnsafe(`UPDATE "Asset" a SET "unreferencedSince" = NULL
    WHERE "unreferencedSince" IS NOT NULL AND ${referenced('a')}`);
  await db.$executeRawUnsafe(
    `UPDATE "Asset" a SET "unreferencedSince" = $1 WHERE "unreferencedSince" IS NULL AND NOT ${referenced('a')}`,
    now,
  );

  const cutoff = new Date(now.getTime() - UNUSED_GRACE_HOURS * 3600_000);
  const keys = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const doomed = await tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT a.id FROM "Asset" a
       WHERE a."unreferencedSince" < $1 AND NOT ${referenced('a')}
       ORDER BY a."unreferencedSince" LIMIT 500 FOR UPDATE SKIP LOCKED`,
      cutoff,
    );
    if (!doomed.length) return [];
    const ids = doomed.map((d) => d.id);
    const assets = await tx.asset.findMany({
      where: { id: { in: ids } },
      include: { variants: true },
    });
    const files = assets.flatMap((a) => [a.key, ...a.variants.map((v) => v.key)]);
    await tombstone(tx, files);
    await tx.asset.deleteMany({ where: { id: { in: ids } } });
    return files;
  });
  const deleteFailed = await deleteStoredFiles(keys);
  return { retried: pending.length, retryFailed, deletedFiles: keys.length - deleteFailed };
}
