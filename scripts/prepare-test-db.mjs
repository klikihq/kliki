// Creates a test database if needed and applies migrations to it.
// Usage: node scripts/prepare-test-db.mjs [ENV_VAR_NAME] [--fresh]
//   ENV_VAR_NAME  which setting holds the URL (default TEST_DATABASE_URL)
//   --fresh       drop and recreate the database first
// Only databases whose name ends in _test or _e2e are touched.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));
config({ path: `${root}.env`, quiet: true });
const args = process.argv.slice(2);
const fresh = args.includes('--fresh');
const variable = args.find((a) => !a.startsWith('--')) ?? 'TEST_DATABASE_URL';
const url = process.env[variable];
if (!url) throw new Error(`${variable} is not set`);
const name = new URL(url).pathname.slice(1);
if (!/_(test|e2e)$/.test(name))
  throw new Error(`Refusing: database name must end in _test or _e2e (got ${name})`);

const admin = new URL(url);
admin.pathname = '/postgres';
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
if (fresh) await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
await client.end();

execFileSync('pnpm', ['--filter', '@kliki/db', 'exec', 'prisma', 'migrate', 'deploy'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: '1' },
});
