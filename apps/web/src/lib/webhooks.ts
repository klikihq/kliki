import 'server-only';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { db, type Prisma } from '@kliki/db';
import { BlockedAddress, checkUrl, guardedPost, type BlockReason } from '@kliki/netguard';
import type { WebhookEvent } from '@kliki/schema';
import { getEnv } from '@/env';
import { audit } from './audit';
import { rateLimit } from './rate-limit';
import { RuleError } from './rule-error';
import { seal, unseal } from './secrets';
import { requireAccess, WorkspaceError } from './workspaces';

/**
 * Webhooks. Messages are stored together with the thing they report, then
 * sent in the background. Signed the "Standard Webhooks" way:
 * https://www.standardwebhooks.com
 */

/** Seconds to wait after each failed try. After the last one the message is given up. */
export const RETRY_AFTER = [30, 120, 600, 3600, 6 * 3600, 24 * 3600];
/** Deliveries are kept this long, as a log. */
export const DELIVERY_DAYS = 30;
const MAX_WEBHOOKS = 10;
/** A try that hasn't reported back by now belongs to a server that stopped. */
const CLAIM_SECONDS = 60;

type Tx = Prisma.TransactionClient;

export async function queueWebhooks(
  tx: Tx,
  workspaceId: string,
  event: WebhookEvent,
  data: Prisma.InputJsonObject,
  about: { sessionId?: string | null; responseId?: string | null; questionId?: string | null },
) {
  const hooks = await tx.webhook.findMany({
    where: { workspaceId, enabled: true, events: { has: event } },
    select: { id: true },
  });
  if (!hooks.length) return;
  const payload = { type: event, timestamp: new Date().toISOString(), data };
  await tx.webhookDelivery.createMany({
    data: hooks.map((h) => ({
      webhookId: h.id,
      event,
      payload,
      sessionId: about.sessionId ?? null,
      responseId: about.responseId ?? null,
      questionId: about.questionId ?? null,
    })),
  });
}

/** The signature for a message, as receivers compute it. */
export function signWebhook(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

export type DeliveryError = BlockReason | 'timeout' | 'failed' | 'status';

function errorName(error: unknown): DeliveryError {
  if (error instanceof BlockedAddress) return error.reason;
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))
    return 'timeout';
  return 'failed';
}

type Claimed = {
  id: string;
  payload: unknown;
  attempts: number;
  url: string;
  secret: string;
};

async function send(row: Claimed): Promise<void> {
  const body = JSON.stringify(row.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  let httpStatus: number | null = null;
  let error: DeliveryError | null = null;
  try {
    const answer = await guardedPost(row.url, {
      body,
      allowPrivate: getEnv().ALLOW_PRIVATE_NETWORK,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'demo-webhooks/1',
        'webhook-id': row.id,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': signWebhook(
          unseal('webhook-secret', row.secret),
          row.id,
          timestamp,
          body,
        ),
      },
    });
    httpStatus = answer.status;
    if (httpStatus < 200 || httpStatus > 299) error = 'status';
  } catch (reason) {
    error = errorName(reason);
  }
  const wait = RETRY_AFTER[row.attempts - 1];
  // updateMany: the message may have been deleted meanwhile, with the person it is about.
  await db.webhookDelivery.updateMany({
    where: { id: row.id },
    data: !error
      ? { status: 'sent', sentAt: new Date(), httpStatus, error: null }
      : wait === undefined
        ? { status: 'failed', httpStatus, error }
        : { httpStatus, error, nextAt: new Date(Date.now() + wait * 1000) },
  });
}

/** Sends what is due. Several servers can run this; each message is taken by one. */
export async function deliverDue(now = new Date()): Promise<number> {
  const rows = await db.$queryRaw<Claimed[]>`
    UPDATE "WebhookDelivery" d
    SET attempts = d.attempts + 1, "nextAt" = ${new Date(now.getTime() + CLAIM_SECONDS * 1000)}
    FROM "Webhook" w
    WHERE w.id = d."webhookId" AND d.id IN (
      SELECT x.id FROM "WebhookDelivery" x JOIN "Webhook" y ON y.id = x."webhookId"
      WHERE x.status = 'waiting' AND x."nextAt" <= ${now} AND y.enabled
      ORDER BY x."nextAt" LIMIT 20 FOR UPDATE OF x SKIP LOCKED)
    RETURNING d.id, d.payload, d.attempts, w.url, w.secret`;
  await Promise.all(rows.map(send));
  return rows.length;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

async function hookFor(actorId: string, webhookId: string) {
  const hook = await db.webhook.findUnique({ where: { id: webhookId } });
  if (!hook) throw new WorkspaceError('not_found');
  await requireAccess(hook.workspaceId, actorId, 'webhooks.manage');
  return hook;
}

export async function listWebhooks(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'webhooks.manage');
  const hooks = await db.webhook.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'asc' },
    include: { deliveries: { orderBy: { createdAt: 'desc' }, take: 10 } },
  });
  return hooks.map((h) => ({
    id: h.id,
    url: h.url,
    events: h.events as WebhookEvent[],
    enabled: h.enabled,
    deliveries: h.deliveries.map((d) => ({
      id: d.id,
      event: d.event,
      status: d.status as 'waiting' | 'sent' | 'failed',
      attempts: d.attempts,
      httpStatus: d.httpStatus,
      error: d.error as DeliveryError | null,
      createdAt: d.createdAt.toISOString(),
      nextAt: d.status === 'waiting' && d.attempts ? d.nextAt.toISOString() : null,
    })),
  }));
}

const urlProblems = {
  bad_address: 'webhooks.badUrl',
  not_https: 'webhooks.notHttps',
  private_address: 'webhooks.private',
  not_found: 'webhooks.badUrl',
} as const;

/** Returns the signing secret. It is shown this once. */
export async function addWebhook(
  actorId: string,
  workspaceId: string,
  input: { url: string; events: WebhookEvent[] },
): Promise<string> {
  await requireAccess(workspaceId, actorId, 'webhooks.manage');
  let url: URL;
  try {
    url = checkUrl(input.url, getEnv().ALLOW_PRIVATE_NETWORK);
  } catch (error) {
    if (error instanceof BlockedAddress) throw new RuleError(urlProblems[error.reason]);
    throw error;
  }
  if ((await db.webhook.count({ where: { workspaceId } })) >= MAX_WEBHOOKS)
    throw new RuleError('webhooks.tooMany');
  const secret = `whsec_${randomBytes(24).toString('base64')}`;
  await db.$transaction(async (tx) => {
    const hook = await tx.webhook.create({
      data: {
        workspaceId,
        url: url.href,
        events: input.events,
        secret: seal('webhook-secret', secret),
      },
    });
    await audit(tx, {
      action: 'webhook.create',
      actorId,
      workspaceId,
      targetType: 'webhook',
      targetId: hook.id,
      metadata: { host: url.host },
    });
  });
  return secret;
}

export async function setWebhookEnabled(actorId: string, webhookId: string, enabled: boolean) {
  const hook = await hookFor(actorId, webhookId);
  await db.$transaction(async (tx) => {
    await tx.webhook.update({ where: { id: hook.id }, data: { enabled } });
    await audit(tx, {
      action: 'webhook.update',
      actorId,
      workspaceId: hook.workspaceId,
      targetType: 'webhook',
      targetId: hook.id,
      metadata: { enabled },
    });
  });
}

export async function removeWebhook(actorId: string, webhookId: string) {
  const hook = await hookFor(actorId, webhookId);
  await db.$transaction(async (tx) => {
    await tx.webhook.delete({ where: { id: hook.id } });
    await audit(tx, {
      action: 'webhook.delete',
      actorId,
      workspaceId: hook.workspaceId,
      targetType: 'webhook',
      targetId: hook.id,
    });
  });
}

/** Sends a made-up message right away. It is tried once and appears in the log. */
export async function testWebhook(actorId: string, webhookId: string) {
  const hook = await hookFor(actorId, webhookId);
  if (!(await rateLimit(`webhook-test:${hook.workspaceId}`, 20, 300)))
    throw new RuleError('webhooks.testLimit');
  const row = await db.webhookDelivery.create({
    data: {
      id: randomUUID(),
      webhookId: hook.id,
      event: 'test',
      payload: { type: 'test', timestamp: new Date().toISOString(), data: {} },
      // Past the last retry, so a failed test isn't repeated for a day.
      attempts: RETRY_AFTER.length + 1,
      nextAt: new Date(Date.now() + CLAIM_SECONDS * 1000),
    },
  });
  await send({ ...row, url: hook.url, secret: hook.secret });
  const after = await db.webhookDelivery.update({ where: { id: row.id }, data: { attempts: 1 } });
  return {
    ok: after.status === 'sent',
    httpStatus: after.httpStatus,
    error: after.error as DeliveryError | null,
  };
}
