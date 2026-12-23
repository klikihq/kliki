import 'server-only';
import { PgBoss } from 'pg-boss';
import { getEnv } from '@/env';
import { runFileCleanup } from './cleanup';

const shared = globalThis as unknown as { __jobs?: Promise<PgBoss> };
const CLEANUP = 'files-cleanup';

/**
 * Background jobs, kept in the same PostgreSQL (schema "jobs"). Several app
 * servers can run this: each scheduled job runs once.
 */
export function startJobs(): Promise<PgBoss> {
  shared.__jobs ??= (async () => {
    const boss = new PgBoss({ connectionString: getEnv().DATABASE_URL, schema: 'jobs' });
    boss.on('error', (error) => console.error('Background jobs:', error.message));
    await boss.start();
    await boss.createQueue(CLEANUP);
    await boss.schedule(CLEANUP, '*/15 * * * *');
    await boss.work(CLEANUP, async () => {
      await runFileCleanup();
    });
    return boss;
  })();
  return shared.__jobs;
}
