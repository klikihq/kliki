// Applies database migrations at container start, without the Prisma CLI
// (which would add over 200 MB to the image).
//
// It keeps the same records as `prisma migrate deploy` (the _prisma_migrations
// table, SHA-256 checksums, the same advisory lock), so either tool can be
// used on the same database.
//
// Usage: node migrate.mjs <migrations folder>   (reads DATABASE_URL)
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const LOCK = 72707369; // The key Prisma uses, so the two never run at once.
const folder = process.argv[2];
const url = process.env.DATABASE_URL;

if (!folder || !url) {
  console.error('Usage: DATABASE_URL=… node migrate.mjs <migrations folder>');
  process.exit(2);
}

const migrations = readdirSync(folder, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(folder, entry.name, 'migration.sql')))
  .map((entry) => entry.name)
  .sort();

const client = new pg.Client({ connectionString: url });

async function main() {
  await client.connect();
  await client.query('SELECT pg_advisory_lock($1)', [LOCK]);
  await client.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "finished_at" TIMESTAMPTZ,
    "migration_name" VARCHAR(255) NOT NULL,
    "logs" TEXT,
    "rolled_back_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count" INTEGER NOT NULL DEFAULT 0
  )`);

  const { rows } = await client.query(
    'SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"',
  );
  const failed = rows.find((row) => row.finished_at === null && row.rolled_back_at === null);
  if (failed) {
    throw new Error(
      `Migration ${failed.migration_name} failed earlier and needs attention. ` +
        'See https://pris.ly/d/migrate-resolve, then start again.',
    );
  }
  const applied = new Map(
    rows.filter((row) => row.finished_at !== null).map((row) => [row.migration_name, row.checksum]),
  );

  let count = 0;
  for (const name of migrations) {
    const sql = readFileSync(join(folder, name, 'migration.sql'), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(name)) {
      if (applied.get(name) !== checksum)
        console.warn(`Migration ${name} was changed after it was applied.`);
      continue;
    }
    const id = randomUUID();
    await client.query(
      'INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, applied_steps_count) VALUES ($1, $2, $3, now(), 0)',
      [id, checksum, name],
    );
    try {
      await client.query(sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await client.query('UPDATE "_prisma_migrations" SET logs = $2 WHERE id = $1', [id, message]);
      throw new Error(`Migration ${name} failed: ${message}`, { cause: error });
    }
    await client.query(
      'UPDATE "_prisma_migrations" SET finished_at = now(), applied_steps_count = 1 WHERE id = $1',
      [id],
    );
    console.log(`Applied migration ${name}`);
    count += 1;
  }
  console.log(count ? `Database is up to date (${count} applied).` : 'Database is up to date.');
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => client.end().catch(() => {}));
