'use server';

import { ChangeRoleInput } from '@kliki/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { requireUser } from '@/lib/session';
import { changeRole, removeMember } from '@/lib/workspaces';

export async function changeRoleAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = ChangeRoleInput.safeParse({
    workspaceId: text(form, 'workspaceId'),
    memberId: text(form, 'memberId'),
    role: text(form, 'role'),
  });
  if (!parsed.success) return { error: 'common.errorGeneric' };
  try {
    await changeRole(user.id, parsed.data.workspaceId, parsed.data.memberId, parsed.data.role);
  } catch (error) {
    refresh();
    return toActionError(error);
  }
  refresh();
  return { ok: true };
}

export async function removeMemberAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const workspaceId = text(form, 'workspaceId');
  const leaving = text(form, 'leaving') === 'true';
  try {
    await removeMember(user.id, workspaceId, text(form, 'memberId'));
  } catch (error) {
    return toActionError(error);
  }
  if (leaving) redirect('/');
  refresh();
  return { ok: true };
}
