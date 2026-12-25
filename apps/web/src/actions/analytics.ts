'use server';

import {
  fieldErrors,
  PrivacyInput,
  ShareLinkInput,
  ConnectionInput,
  WebhookInput,
  ZanooInput,
  type WebhookEvent,
} from '@kliki/schema';
import { refresh } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { createShareLink, deleteShareLink, listShareLinks } from '@/lib/links';
import { deletePerson, updatePrivacy } from '@/lib/people';
import { requireUser, safeNext } from '@/lib/session';
import {
  addConnection,
  addWebhook,
  removeWebhook,
  setWebhookEnabled,
  testWebhook,
} from '@/lib/webhooks';
import {
  saveZanoo,
  startZanoo,
  ZANOO_COOKIE,
  ZANOO_MINUTES,
  zanooOptions,
  type ZanooOptions,
} from '@/lib/zanoo-connection';
import { getEnv } from '@/env';
import type { Result } from './demos';

/** Runs a change and reports a broken rule as a message. */
async function change(work: (userId: string) => Promise<ActionState | void>): Promise<ActionState> {
  const user = await requireUser();
  let state: ActionState | void;
  try {
    state = await work(user.id);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return state ?? { ok: true };
}

export async function listLinksAction(
  demoId: string,
): Promise<Result<Awaited<ReturnType<typeof listShareLinks>>>> {
  const user = await requireUser();
  try {
    return { ok: true, value: await listShareLinks(user.id, demoId) };
  } catch (error) {
    return { ok: false, error: toActionError(error).error ?? 'common.errorGeneric' };
  }
}

export async function createLinkAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const values: Record<string, string> = {};
  for (const [key, value] of form)
    if (key.startsWith('value:') && typeof value === 'string') values[key.slice(6)] = value;
  const parsed = ShareLinkInput.safeParse({
    demoId: text(form, 'demoId'),
    name: text(form, 'name'),
    values,
  });
  if (!parsed.success)
    return { fields: fieldErrors(parsed.error), values: { ...values, name: text(form, 'name') } };
  return change(async (userId) => {
    const { code } = await createShareLink(userId, parsed.data);
    return { ok: true, success: 'links.created', data: { code } };
  });
}

export async function deleteLinkAction(linkId: string, withVisits: boolean): Promise<ActionState> {
  return change((userId) => deleteShareLink(userId, linkId, withVisits));
}

export async function deletePersonAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const visitId = text(form, 'visitId');
  const state = await change(async (userId) => {
    const deleted = await deletePerson(
      userId,
      text(form, 'workspaceId'),
      visitId ? { visitId } : { responseId: text(form, 'responseId') },
    );
    return {
      ok: true,
      success: 'people.deleted',
      successVars: { visits: deleted.visits, answers: deleted.answers },
    };
  });
  // A visit's own page is gone with it.
  const next = safeNext(text(form, 'next'));
  if (state.ok && next) redirect(next);
  return state;
}

export async function updatePrivacyAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const days = (name: string) => (text(form, name) ? Number(text(form, name)) : null);
  const parsed = PrivacyInput.safeParse({
    askFirst: text(form, 'askFirst') === 'on',
    keepVisitsDays: days('keepVisitsDays'),
    keepLeadsDays: days('keepLeadsDays'),
  });
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  return change(async (userId) => {
    await updatePrivacy(userId, text(form, 'workspaceId'), parsed.data);
    return { ok: true, success: 'privacy.saved' };
  });
}

export async function addWebhookAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const names = ['url', 'key', 'token', 'phoneId', 'to', 'template', 'language'] as const;
  const sent = Object.fromEntries(names.map((n) => [n, text(form, n)])) as Record<
    (typeof names)[number],
    string
  >;
  const kind = text(form, 'kind');
  if (kind !== 'webhook') {
    // Secrets are not sent back to the page.
    const { token: _token, key: _key, ...values } = sent;
    const parsed = ConnectionInput.safeParse({ kind, events: form.getAll('events'), ...sent });
    if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
    const state = await change(async (userId) => {
      await addConnection(userId, text(form, 'workspaceId'), parsed.data);
      return { ok: true, success: 'webhooks.added' };
    });
    return state.error ? { ...state, values } : state;
  }
  const values = { url: sent.url };
  const parsed = WebhookInput.safeParse({ url: values.url, events: form.getAll('events') });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const state = await change(async (userId) => {
    const secret = await addWebhook(userId, text(form, 'workspaceId'), {
      url: parsed.data.url,
      events: parsed.data.events as WebhookEvent[],
    });
    return { ok: true, success: 'webhooks.added', data: { secret } };
  });
  return state.error ? { fields: { url: state.error }, values } : state;
}

export async function setWebhookEnabledAction(id: string, enabled: boolean): Promise<ActionState> {
  return change((userId) => setWebhookEnabled(userId, id, enabled));
}

export async function removeWebhookAction(id: string): Promise<ActionState> {
  return change((userId) => removeWebhook(userId, id));
}

export async function testWebhookAction(id: string): Promise<ActionState> {
  return change(async (userId) => {
    const result = await testWebhook(userId, id);
    return result.ok ? { ok: true, success: 'webhooks.testOk' } : { error: 'webhooks.testFailed' };
  });
}

/** Goes to Zanoo's own page to sign in. The browser comes back to /api/connect/zanoo/callback. */
export async function connectZanooAction(
  workspaceId: string,
  webhookId: string | null,
): Promise<ActionState> {
  const user = await requireUser();
  let started: Awaited<ReturnType<typeof startZanoo>>;
  try {
    started = await startZanoo(user.id, workspaceId, webhookId);
  } catch (error) {
    return toActionError(error);
  }
  (await cookies()).set(ZANOO_COOKIE, started.cookie, {
    httpOnly: true,
    sameSite: 'lax',
    secure: getEnv().APP_URL.startsWith('https://'),
    path: '/api/connect/zanoo',
    maxAge: ZANOO_MINUTES * 60,
  });
  redirect(started.url);
}

export async function zanooOptionsAction(id: string): Promise<Result<ZanooOptions>> {
  const user = await requireUser();
  try {
    return { ok: true, value: await zanooOptions(user.id, id) };
  } catch (error) {
    return { ok: false, error: toActionError(error).error ?? 'common.errorGeneric' };
  }
}

export async function saveZanooAction(id: string, input: ZanooInput): Promise<ActionState> {
  const parsed = ZanooInput.safeParse(input);
  if (!parsed.success)
    return {
      fields: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])),
    };
  return change(async (userId) => {
    await saveZanoo(userId, id, parsed.data);
    return { ok: true, success: 'zanoo.saved' };
  });
}
