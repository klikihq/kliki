import 'server-only';
import { db } from '@kliki/db';

/**
 * A fixed-window counter in PostgreSQL, shared by every app server.
 * Returns false once `max` hits in `windowSeconds` have been used.
 */
export async function rateLimit(
  key: string,
  max: number,
  windowSeconds: number,
  now = Date.now(),
): Promise<boolean> {
  const windowStart = BigInt(now - windowSeconds * 1000);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" (id, key, count, "lastRequest")
    VALUES (gen_random_uuid()::text, ${`app:${key}`}, 1, ${BigInt(now)})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN "RateLimit"."lastRequest" < ${windowStart} THEN 1 ELSE "RateLimit".count + 1 END,
      "lastRequest" = CASE WHEN "RateLimit"."lastRequest" < ${windowStart} THEN ${BigInt(now)} ELSE "RateLimit"."lastRequest" END
    RETURNING count`;
  return (rows[0]?.count ?? 1) <= max;
}
