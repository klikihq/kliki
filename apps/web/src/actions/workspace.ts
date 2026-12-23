'use server';

import { CreateWorkspaceInput, fieldErrors, RenameWorkspaceInput } from '@kliki/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { requireUser } from '@/lib/session';
import { createWorkspace, deleteWorkspace, renameWorkspace } from '@/lib/workspaces';

export async function createWorkspaceAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const values = { name: text(form, 'name') };
  const parsed = CreateWorkspaceInput.safeParse(values);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const workspace = await createWorkspace(user.id, parsed.data.name);
  redirect(`/w/${workspace.id}`);
}

export async function renameWorkspaceAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const values = { workspaceId: text(form, 'workspaceId'), name: text(form, 'name') };
  const parsed = RenameWorkspaceInput.safeParse(values);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  try {
    await renameWorkspace(user.id, parsed.data.workspaceId, parsed.data.name);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true, success: 'settings.renamed' };
}

export async function deleteWorkspaceAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  try {
    await deleteWorkspace(user.id, text(form, 'workspaceId'), text(form, 'confirm'));
  } catch (error) {
    return toActionError(error);
  }
  redirect('/');
}
