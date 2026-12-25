import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { db } from '@kliki/db';
import { personEvents, type ZanooInput } from '@kliki/schema';
import { z } from 'zod';
import { audit } from './audit';
import { RuleError } from './rule-error';
import { seal, unseal } from './secrets';
import { addZanoo, checkRoom, hookFor } from './webhooks';
import { requireAccess, WorkspaceError } from './workspaces';
import {
  callZanoo,
  isZanoo,
  revokeZanoo,
  sealKeys,
  ZanooError,
  zanooClientId,
  zanooKeys,
  zanooSignIn,
} from './zanoo';

/** Connecting a workspace to Zanoo, and choosing what goes there. */

export const ZANOO_COOKIE = 'zanoo-sign-in';
export const ZANOO_MINUTES = 15;

/** What the browser keeps, sealed, while its user is at Zanoo. */
const Pending = z.object({
  state: z.string(),
  verifier: z.string(),
  userId: z.string(),
  workspaceId: z.string(),
  webhookId: z.string().nullable(),
  until: z.number(),
});

/** Where to send the browser, and the cookie it needs when it comes back. */
export async function startZanoo(userId: string, workspaceId: string, webhookId: string | null) {
  await requireAccess(workspaceId, userId, 'webhooks.manage');
  if (webhookId) await zanooHook(userId, webhookId, workspaceId);
  else await checkRoom(workspaceId);
  const clientId = zanooClientId();
  if (!clientId) throw new RuleError('zanoo.needsHttps');
  const { url, state, verifier } = zanooSignIn(clientId);
  const until = Date.now() + ZANOO_MINUTES * 60_000;
  const pending: z.infer<typeof Pending> = {
    state,
    verifier,
    userId,
    workspaceId,
    webhookId,
    until,
  };
  return { url, cookie: seal('zanoo-sign-in', JSON.stringify(pending)) };
}

async function zanooHook(userId: string, webhookId: string, workspaceId?: string) {
  const hook = await hookFor(userId, webhookId);
  if (hook.kind !== 'zanoo' || (workspaceId && hook.workspaceId !== workspaceId))
    throw new WorkspaceError('not_found');
  return hook;
}

function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

export const zanooResults = ['connected', 'denied', 'failed', 'expired', 'rights'] as const;
export type ZanooResult = (typeof zanooResults)[number];

/** The browser is back from Zanoo. Says what came of it, and in which workspace if that is known. */
export async function finishZanoo(
  userId: string,
  cookie: string | undefined,
  query: URLSearchParams,
): Promise<{ workspaceId: string | null; result: ZanooResult }> {
  let pending: z.infer<typeof Pending>;
  try {
    pending = Pending.parse(JSON.parse(unseal('zanoo-sign-in', cookie ?? '')));
  } catch {
    return { workspaceId: null, result: 'expired' };
  }
  const { workspaceId, webhookId } = pending;
  // The same browser and the same person that began it, not long ago.
  if (
    pending.userId !== userId ||
    pending.until < Date.now() ||
    !same(pending.state, query.get('state') ?? '')
  )
    return { workspaceId: pending.userId === userId ? workspaceId : null, result: 'expired' };
  if (!isZanoo(query.get('iss'))) return { workspaceId, result: 'failed' };
  if (query.get('error') === 'access_denied') return { workspaceId, result: 'denied' };
  const code = query.get('code');
  if (!code) {
    console.warn('Zanoo sent back an error:', (query.get('error') ?? '').slice(0, 100));
    return { workspaceId, result: 'failed' };
  }
  await requireAccess(workspaceId, userId, 'webhooks.manage');
  let got: Awaited<ReturnType<typeof zanooKeys>>;
  try {
    got = await zanooKeys(code, pending.verifier);
  } catch (error) {
    console.warn('Signing in to Zanoo failed.', String(error));
    return { workspaceId, result: 'failed' };
  }
  if (!got.enough) {
    await revokeZanoo(got.keys);
    return { workspaceId, result: 'rights' };
  }
  try {
    if (webhookId) await replaceKeys(userId, workspaceId, webhookId, sealKeys(got.keys));
    else await addZanoo(userId, workspaceId, JSON.stringify(got.keys));
  } catch (error) {
    // Such as a workspace that is full, or a connection removed meanwhile.
    await revokeZanoo(got.keys);
    throw error;
  }
  return { workspaceId, result: 'connected' };
}

async function replaceKeys(userId: string, workspaceId: string, webhookId: string, secret: string) {
  const hook = await zanooHook(userId, webhookId, workspaceId);
  await db.$transaction(async (tx) => {
    await tx.webhook.update({ where: { id: hook.id }, data: { secret } });
    await audit(tx, {
      action: 'webhook.update',
      actorId: userId,
      workspaceId,
      targetType: 'webhook',
      targetId: hook.id,
      metadata: { reconnected: true },
    });
  });
  // The old keys are left to end by themselves: ending them could end the new ones as well.
}

const Numbers = z.object({
  whatsapp: z.array(z.object({ phoneNumberId: z.string(), number: z.string() })).default([]),
});
const Templates = z.object({
  templates: z.array(
    z.object({ name: z.string(), language: z.string(), bodyPreview: z.string().nullish() }),
  ),
});

/** Only these can be filled: the person in one gap and the demo in the other. */
const fits = (body: string) =>
  [...new Set([...body.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map((m) => m[1]))].sort().join() ===
  '1,2';

/** The numbers and templates in Zanoo that an alert can use. */
export async function zanooOptions(userId: string, webhookId: string) {
  const hook = await zanooHook(userId, webhookId);
  try {
    const numbers = Numbers.parse(await callZanoo(hook.id, 'get_workspace_overview'));
    const { templates } = Templates.parse(
      await callZanoo(hook.id, 'list_templates', { status: 'APPROVED', limit: 50 }),
    );
    return {
      numbers: numbers.whatsapp.map((n) => ({ id: n.phoneNumberId, number: n.number })),
      templates: templates
        .filter((t) => fits(t.bodyPreview ?? ''))
        .map((t) => ({ name: t.name, language: t.language, text: t.bodyPreview ?? '' })),
    };
  } catch (error) {
    if (error instanceof ZanooError && error.code === 'signed_out')
      throw new RuleError('zanoo.signedOut');
    console.warn('Zanoo could not be asked for numbers and templates.', String(error));
    throw new RuleError('zanoo.unreachable');
  }
}
export type ZanooOptions = Awaited<ReturnType<typeof zanooOptions>>;

export async function saveZanoo(userId: string, webhookId: string, input: ZanooInput) {
  const hook = await zanooHook(userId, webhookId);
  await db.$transaction(async (tx) => {
    await tx.webhook.update({
      where: { id: hook.id },
      data: { config: input, events: [...personEvents] },
    });
    await audit(tx, {
      action: 'webhook.update',
      actorId: userId,
      workspaceId: hook.workspaceId,
      targetType: 'webhook',
      targetId: hook.id,
      metadata: { leads: input.leads, alert: !!input.alert },
    });
  });
}
