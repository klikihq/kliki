import 'server-only';
import { db } from '@kliki/db';
import { keyedHash } from './secrets';

const stored = (key: string) => `app:${keyedHash('rate-limit', key).toString('base64url')}`;

/** Whether `max` hits were already used, without counting this look. */
export async function limitReached(key: string, max: number, windowSeconds: number) {
  const row = await db.rateLimit.findUnique({ where: { key: stored(key) } });
  return !!row && row.count >= max && Number(row.lastRequest) > Date.now() - windowSeconds * 1000;
}

/**
 * A fixed-window counter in PostgreSQL, shared by every app server.
 * Keys often hold a visitor's address, so only a keyed hash of them is stored.
 * Returns false once `max` hits in `windowSeconds` have been used.
 */
export async function rateLimit(
  key: string,
  max: number,
  windowSeconds: number,
  now = Date.now(),
): Promise<boolean> {
  const id = stored(key);
  const windowStart = BigInt(now - windowSeconds * 1000);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" (id, key, count, "lastRequest")
    VALUES (gen_random_uuid()::text, ${id}, 1, ${BigInt(now)})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN "RateLimit"."lastRequest" < ${windowStart} THEN 1 ELSE "RateLimit".count + 1 END,
      "lastRequest" = CASE WHEN "RateLimit"."lastRequest" < ${windowStart} THEN ${BigInt(now)} ELSE "RateLimit"."lastRequest" END
    RETURNING count`;
  return (rows[0]?.count ?? 1) <= max;
}
