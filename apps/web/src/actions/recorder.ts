'use server';

import { ConnectRequest } from '@kliki/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { approveRecorder, revokeRecorder } from '@/lib/recorder';
import { requireUser } from '@/lib/session';

export async function approveRecorderAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const parsed = ConnectRequest.safeParse({
    redirect: text(form, 'redirect'),
    challenge: text(form, 'challenge'),
    state: text(form, 'state'),
    name: text(form, 'name'),
  });
  if (!parsed.success) return { error: 'recorder.badRequest' };
  const code = await approveRecorder(user.id, parsed.data.name, parsed.data.challenge);
  const target = new URL(parsed.data.redirect);
  target.searchParams.set('code', code);
  target.searchParams.set('state', parsed.data.state);
  redirect(target.href);
}

export async function revokeRecorderAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  try {
    await revokeRecorder(user.id, text(form, 'deviceId'));
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true };
}
