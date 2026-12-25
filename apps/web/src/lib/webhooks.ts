import 'server-only';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { db, type Prisma } from '@kliki/db';
import { BlockedAddress, checkUrl, guardedRequest, type BlockReason } from '@kliki/netguard';
import {
  personEvents,
  type ConnectionInput,
  type ConnectionKind,
  type WebhookEvent,
  type WhatsappConfig,
  type ZanooInput,
} from '@kliki/schema';
import { getEnv } from '@/env';
import { audit } from './audit';
import {
  HUBSPOT,
  outcome,
  requestFor,
  scriptAnswerAt,
  wants,
  WHATSAPP,
  zanooAlert,
  zanooLead,
  type Message,
} from './connections';
import { rateLimit } from './rate-limit';
import { RuleError } from './rule-error';
import { seal, unseal } from './secrets';
import { requireAccess, WorkspaceError } from './workspaces';
import { callZanoo, revokeZanoo, unsealKeys, ZanooError } from './zanoo';

/**
 * Webhooks, and the tools that get their messages in another form (see
 * connections.ts). Messages are stored together with the thing they report,
 * then sent in the background. Webhooks are signed the "Standard Webhooks" way:
 * https://www.standardwebhooks.com
 */

/** Seconds to wait after each failed try. After the last one the message is given up. */
export const RETRY_AFTER = [30, 120, 600, 3600, 6 * 3600, 24 * 3600];
/** Deliveries are kept this long, as a log. */
export const DELIVERY_DAYS = 30;
const MAX_WEBHOOKS = 10;
/** A try that hasn't reported back by now belongs to a server that stopped. */
const CLAIM_SECONDS = 90;

type Tx = Prisma.TransactionClient;

export async function queueWebhooks(
  tx: Tx,
  workspaceId: string,
  event: WebhookEvent,
  data: Prisma.InputJsonObject,
  about: { sessionId?: string | null; responseId?: string | null; questionId?: string | null },
) {
  const found = await tx.webhook.findMany({
    where: { workspaceId, enabled: true, events: { has: event } },
    select: { id: true, kind: true },
  });
  const hooks = found.filter((h) => wants(h.kind, data));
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

export type DeliveryError =
  BlockReason | 'timeout' | 'failed' | 'status' | 'refused' | 'signed_out';

function errorName(error: unknown): DeliveryError {
  if (error instanceof BlockedAddress) return error.reason;
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))
    return 'timeout';
  return 'failed';
}

type Claimed = {
  id: string;
  webhookId: string;
  payload: unknown;
  attempts: number;
  url: string;
  secret: string;
  kind: string;
  config: unknown;
};
type Tried = { httpStatus: number | null; error: DeliveryError | null; detail: string | null };

async function sendToZanoo(row: Claimed): Promise<Tried> {
  const { leads, alert } = row.config as ZanooInput;
  const message = row.payload as Message;
  const test = message.type === 'test';
  try {
    // The alert first: Zanoo knows one it has sent, so trying again can't repeat it.
    if (alert) await callZanoo(row.webhookId, 'send_template', zanooAlert(alert, row.id, message));
    // A test must not leave a made-up lead behind, so it only tries the connection.
    if (test) await callZanoo(row.webhookId, 'get_workspace_overview');
    const lead = leads && !test ? zanooLead(message) : null;
    if (lead) await callZanoo(row.webhookId, 'create_lead', lead);
    return { httpStatus: 200, error: null, detail: null };
  } catch (reason) {
    if (reason instanceof ZanooError)
      return { httpStatus: reason.httpStatus, error: reason.code, detail: reason.detail };
    return { httpStatus: null, error: errorName(reason), detail: null };
  }
}

async function sendToTool(
  row: Claimed,
  kind: Exclude<ConnectionKind, 'webhook' | 'zanoo'>,
): Promise<Tried> {
  const allowPrivate = getEnv().ALLOW_PRIVATE_NETWORK;
  try {
    const secret = unseal('webhook-secret', row.secret);
    const { url, ...rest } = requestFor(
      kind,
      { url: row.url, secret, config: row.config },
      row.id,
      row.payload as Message,
    );
    let answer = await guardedRequest(url, { ...rest, allowPrivate });
    const next = kind === 'sheets' ? scriptAnswerAt(answer.status, answer.location) : null;
    if (next)
      answer = await guardedRequest(next, {
        method: 'GET',
        body: '',
        headers: { 'User-Agent': 'demo-webhooks/1' },
        allowPrivate,
        timeoutMs: 20_000,
      });
    return { httpStatus: answer.status, ...outcome(kind, answer.status, answer.text) };
  } catch (reason) {
    return { httpStatus: null, error: errorName(reason), detail: null };
  }
}

async function sendSigned(row: Claimed): Promise<Tried> {
  const body = JSON.stringify(row.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  let httpStatus: number | null = null;
  let error: DeliveryError | null = null;
  try {
    const answer = await guardedRequest(row.url, {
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
  return { httpStatus, error, detail: null };
}

async function send(row: Claimed): Promise<void> {
  const { httpStatus, error, detail } =
    row.kind === 'webhook'
      ? await sendSigned(row)
      : row.kind === 'zanoo'
        ? await sendToZanoo(row)
        : await sendToTool(row, row.kind as Exclude<ConnectionKind, 'webhook' | 'zanoo'>);
  const wait = RETRY_AFTER[row.attempts - 1];
  // updateMany: the message may have been deleted meanwhile, with the person it is about.
  await db.webhookDelivery.updateMany({
    where: { id: row.id },
    data: !error
      ? { status: 'sent', sentAt: new Date(), httpStatus, error: null, detail: null }
      : wait === undefined
        ? { status: 'failed', httpStatus, error, detail }
        : { httpStatus, error, detail, nextAt: new Date(Date.now() + wait * 1000) },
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
    RETURNING d.id, d."webhookId", d.payload, d.attempts, w.url, w.secret, w.kind, w.config`;
  await Promise.all(rows.map(send));
  return rows.length;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function hookFor(actorId: string, webhookId: string) {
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
    kind: h.kind as ConnectionKind,
    label: labelOf(h),
    zanoo: h.kind === 'zanoo' ? (h.config as ZanooInput) : null,
    events: h.events as WebhookEvent[],
    enabled: h.enabled,
    deliveries: h.deliveries.map((d) => ({
      id: d.id,
      event: d.event,
      status: d.status as 'waiting' | 'sent' | 'failed',
      attempts: d.attempts,
      httpStatus: d.httpStatus,
      error: d.error as DeliveryError | null,
      detail: d.detail,
      createdAt: d.createdAt.toISOString(),
      nextAt: d.status === 'waiting' && d.attempts ? d.nextAt.toISOString() : null,
    })),
  }));
}

/** Tells one connection from another without giving a secret away. */
function labelOf(hook: { kind: string; url: string; config: unknown; secret: string }): string {
  if (hook.kind === 'whatsapp') {
    const { template, to } = hook.config as WhatsappConfig;
    return `${template} → ${to}`;
  }
  if (hook.kind === 'zanoo') {
    const { alert } = hook.config as ZanooInput;
    return alert ? `${alert.template} → ${alert.to}` : new URL(hook.url).host;
  }
  if (hook.kind === 'webhook' || hook.kind === 'sheets') return hook.url;
  return `…${unseal('webhook-secret', hook.secret).slice(-4)}`;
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
  let url: URL;
  try {
    url = checkUrl(input.url, getEnv().ALLOW_PRIVATE_NETWORK);
  } catch (error) {
    if (error instanceof BlockedAddress) throw new RuleError(urlProblems[error.reason]);
    throw error;
  }
  const secret = `whsec_${randomBytes(24).toString('base64')}`;
  await add(actorId, workspaceId, { kind: 'webhook', url, events: input.events, secret });
  return secret;
}

/** Connects a tool that gets its messages in its own form. */
export async function addConnection(actorId: string, workspaceId: string, input: ConnectionInput) {
  const base = { kind: input.kind, events: input.events };
  switch (input.kind) {
    case 'slack':
      // The whole address is a secret, so only where it leads is stored openly.
      return add(actorId, workspaceId, {
        ...base,
        url: new URL(new URL(input.url).origin),
        secret: input.url,
      });
    case 'sheets':
      return add(actorId, workspaceId, { ...base, url: new URL(input.url), secret: input.key });
    case 'hubspot':
      return add(actorId, workspaceId, { ...base, url: new URL(HUBSPOT), secret: input.token });
    case 'whatsapp': {
      const { phoneId, to, template, language } = input;
      return add(actorId, workspaceId, {
        ...base,
        url: new URL(WHATSAPP),
        secret: input.token,
        config: { phoneId, to, template, language },
      });
    }
  }
}

/** Someone signed in at Zanoo. From then on, people who say who they are become leads there. */
export async function addZanoo(actorId: string, workspaceId: string, secret: string) {
  return add(actorId, workspaceId, {
    kind: 'zanoo',
    url: new URL('https://zanoo.in'),
    events: [...personEvents],
    secret,
    config: { leads: true, alert: null },
  });
}

export async function checkRoom(workspaceId: string) {
  if ((await db.webhook.count({ where: { workspaceId } })) >= MAX_WEBHOOKS)
    throw new RuleError('webhooks.tooMany');
}

async function add(
  actorId: string,
  workspaceId: string,
  input: {
    kind: ConnectionKind;
    url: URL;
    events: WebhookEvent[];
    secret: string;
    config?: Prisma.InputJsonObject;
  },
) {
  await requireAccess(workspaceId, actorId, 'webhooks.manage');
  await checkRoom(workspaceId);
  await db.$transaction(async (tx) => {
    const hook = await tx.webhook.create({
      data: {
        workspaceId,
        kind: input.kind,
        url: input.url.href,
        events: input.events,
        secret: seal('webhook-secret', input.secret),
        config: input.config ?? {},
      },
    });
    await audit(tx, {
      action: 'webhook.create',
      actorId,
      workspaceId,
      targetType: 'webhook',
      targetId: hook.id,
      metadata: { kind: input.kind, host: input.url.host },
    });
  });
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
  if (hook.kind === 'zanoo') await revokeZanoo(unsealKeys(hook.secret));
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
  await send({
    ...row,
    url: hook.url,
    secret: hook.secret,
    kind: hook.kind,
    config: hook.config,
  });
  const after = await db.webhookDelivery.update({ where: { id: row.id }, data: { attempts: 1 } });
  return {
    ok: after.status === 'sent',
    httpStatus: after.httpStatus,
    error: after.error as DeliveryError | null,
  };
}
