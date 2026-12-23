'use server';

import { brand } from '@kliki/brand';
import { CreateInviteInput, fieldErrors } from '@kliki/schema';
import { refresh } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getEnv, features } from '@/env';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { getT } from '@/lib/i18n';
import { sendMail } from '@/lib/mail';
import { INVITE_COOKIE } from '@/lib/registration';
import { requireUser } from '@/lib/session';
import { acceptInvite, createInvite, findInvite, revokeInvite } from '@/lib/workspaces';

export async function createInviteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const email = text(form, 'email').trim();
  const sendByEmail = email.length > 0;
  if (sendByEmail && !features.email()) return { error: 'common.errorGeneric' };

  const values = { role: text(form, 'role'), email };
  const parsed = CreateInviteInput.safeParse({
    workspaceId: text(form, 'workspaceId'),
    role: values.role,
    ...(sendByEmail ? { email } : {}),
  });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  let created;
  try {
    created = await createInvite(
      user.id,
      parsed.data.workspaceId,
      parsed.data.role,
      parsed.data.email,
    );
  } catch (error) {
    return toActionError(error);
  }
  const url = `${getEnv().APP_URL}/invite/${created.token}`;

  if (parsed.data.email) {
    const t = getT();
    const workspace = (await findInvite(created.token))?.workspace.name ?? '';
    const vars = {
      inviter: user.name,
      workspace,
      role: t(`roles.${parsed.data.role}`),
      url,
      date: created.invite.expiresAt.toUTCString(),
      brand: brand.name,
    };
    try {
      await sendMail(
        parsed.data.email,
        t('inviteEmail.subject', vars),
        t('inviteEmail.body', vars),
      );
    } catch (error) {
      console.error(
        'Invite email could not be sent:',
        error instanceof Error ? error.message : error,
      );
      refresh();
      return { error: 'invites.emailFailed', data: { url }, values: { role: values.role } };
    }
    refresh();
    return {
      ok: true,
      success: 'invites.emailSent',
      successVars: { email: parsed.data.email },
      values: { role: values.role },
    };
  }

  refresh();
  return { ok: true, success: 'invites.created', data: { url }, values: { role: values.role } };
}

export async function revokeInviteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await revokeInvite(user.id, text(form, 'workspaceId'), text(form, 'inviteId'));
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true, success: 'invites.revoked' };
}

export async function acceptInviteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const token = text(form, 'token');
  const user = await requireUser(`/invite/${token}`);
  let workspaceId: string;
  try {
    workspaceId = await acceptInvite(user.id, user.email, token);
  } catch (error) {
    const result = toActionError(error);
    if (result.error === 'invite.wrongEmail') {
      const invite = await findInvite(token);
      return { ...result, errorVars: { email: invite?.email ?? '' } };
    }
    return result;
  }
  (await cookies()).delete(INVITE_COOKIE);
  redirect(`/w/${workspaceId}`);
}
