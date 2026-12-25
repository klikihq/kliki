import 'server-only';
import { PgBoss } from 'pg-boss';
import { getEnv } from '@/env';
import { runFileCleanup } from './cleanup';
import { emptyOldTrash } from './organise';
import { runRetention } from './people';
import { cleanRuns } from './prompt-recording';
import { tendVoices } from './voices';
import { deliverDue } from './webhooks';

const shared = globalThis as unknown as { __jobs?: Promise<PgBoss> };
const CLEANUP = 'files-cleanup';
const RETENTION = 'visits-retention';
const VOICES = 'voices';
const WEBHOOKS_EVERY_MS = 3000;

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
      await cleanRuns();
      await runFileCleanup();
    });
    await boss.createQueue(RETENTION);
    await boss.schedule(RETENTION, '20 * * * *');
    await boss.work(RETENTION, async () => {
      await runRetention();
      await emptyOldTrash();
    });
    await boss.createQueue(VOICES);
    await boss.schedule(VOICES, '* * * * *');
    await boss.work(VOICES, async () => {
      await tendVoices();
    });
    startWebhooks();
    return boss;
  })();
  return shared.__jobs;
}

/** Looks for webhook messages to send. They wait in their own table, so none is lost in a restart. */
function startWebhooks() {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void (async () => {
      while ((await deliverDue()) === 20);
    })()
      .catch((error: unknown) =>
        console.error('Webhooks:', error instanceof Error ? error.message : error),
      )
      .finally(() => {
        busy = false;
      });
  }, WEBHOOKS_EVERY_MS);
  timer.unref();
}
