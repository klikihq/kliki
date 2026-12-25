import { docFromUpdate, encodeDoc, readDemo, Y } from '@kliki/doc';
import { draftFields, MAX_DOC_BYTES } from '@kliki/doc/server';
import { contentAssetIds, DemoContent, type Role } from '@kliki/schema';
import type { Pool } from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Access = { name: string; role: Role; workspaceId: string };

/** The person's role in the demo's workspace, if they are still signed in and a member. */
export async function accessTo(
  pool: Pool,
  who: { user: string; session: string; demo: string },
): Promise<Access | null> {
  if (!UUID.test(who.demo)) return null;
  const { rows } = await pool.query<Access>(
    `SELECT u."name", m."role"::text AS "role", d."workspaceId"
       FROM "Demo" d
       JOIN "Member" m ON m."workspaceId" = d."workspaceId" AND m."userId" = $1
       JOIN "User" u ON u."id" = m."userId"
       JOIN "Session" s ON s."id" = $2 AND s."userId" = u."id" AND s."expiresAt" > now()
      WHERE d."id" = $3 AND d."deletedAt" IS NULL`,
    [who.user, who.session, who.demo],
  );
  return rows[0] ?? null;
}

export async function readState(pool: Pool, demoId: string): Promise<Uint8Array> {
  const { rows } = await pool.query<{ state: Buffer }>(
    `SELECT "state" FROM "CollabDocument" WHERE "demoId" = $1`,
    [demoId],
  );
  return rows[0] ? new Uint8Array(rows[0].state) : new Uint8Array();
}

/**
 * Adds what is in memory to what is stored. Editors save their own changes through
 * the web app, so normally there is nothing left to add; this keeps the changes of
 * someone whose computer died right after sending them. Something that breaks the
 * demo format is never stored.
 */
export async function storeDoc(
  pool: Pool,
  demoId: string,
  doc: Y.Doc,
): Promise<'same' | 'stored' | 'refused' | 'gone'> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    // The demo first, in the same order as deleting it does.
    await client.query(`SELECT 1 FROM "Demo" WHERE "id" = $1 FOR UPDATE`, [demoId]);
    const { rows } = await client.query<{ state: Buffer; workspaceId: string }>(
      `SELECT "state", "workspaceId" FROM "CollabDocument" WHERE "demoId" = $1 FOR UPDATE`,
      [demoId],
    );
    const row = rows[0];
    if (!row) return 'gone';
    const merged = docFromUpdate(new Uint8Array(row.state));
    const before = Buffer.from(encodeDoc(merged));
    Y.applyUpdate(merged, encodeDoc(doc));
    const state = Buffer.from(encodeDoc(merged));
    if (state.equals(before)) return 'same';
    const parsed = DemoContent.safeParse(readDemo(merged));
    if (!parsed.success || state.byteLength > MAX_DOC_BYTES) return 'refused';
    const ids = contentAssetIds(parsed.data);
    if (ids.some((id) => !UUID.test(id))) return 'refused';
    const own = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM "Asset" WHERE "workspaceId" = $1 AND "id" = ANY($2)`,
      [row.workspaceId, ids],
    );
    if (own.rows[0]?.n !== ids.length) return 'refused';
    const fields = draftFields(parsed.data);
    await client.query(
      `UPDATE "CollabDocument" SET "state" = $2, "updatedAt" = now() WHERE "demoId" = $1`,
      [demoId, state],
    );
    await client.query(
      `UPDATE "Demo" SET "title" = $2, "stepCount" = $3, "coverAssetId" = $4,
              "draftAssetIds" = $5, "draftHash" = $6, "updatedAt" = now() WHERE "id" = $1`,
      [
        demoId,
        fields.title,
        fields.stepCount,
        fields.coverAssetId,
        fields.draftAssetIds,
        fields.draftHash,
      ],
    );
    await client.query('COMMIT');
    return 'stored';
  } catch (error) {
    broken = error as Error;
    throw error;
  } finally {
    // Nothing to undo after a commit; PostgreSQL then only gives a notice.
    if (!broken) await client.query('ROLLBACK').catch((error: Error) => (broken = error));
    client.release(broken);
  }
}
