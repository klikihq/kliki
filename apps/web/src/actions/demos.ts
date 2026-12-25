'use server';

import type { MessageKey } from '@kliki/i18n';
import { fieldErrors, SharingInput, type DemoContent } from '@kliki/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import {
  createDemo,
  getVersionContent,
  listVersions,
  makeVersionLive,
  publishDemo,
  unpublishDemo,
  updateSharing,
} from '@/lib/demos';
import { trashDemo } from '@/lib/organise';
import { requireUser } from '@/lib/session';

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: MessageKey };

async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    const state = toActionError(error);
    return { ok: false, error: state.error ?? 'common.errorGeneric' };
  }
}

export async function createDemoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const workspaceId = text(form, 'workspaceId');
  let id: string;
  try {
    id = (await createDemo(user.id, workspaceId)).id;
  } catch (error) {
    return toActionError(error);
  }
  const video = text(form, 'start') === 'video';
  redirect(`/w/${workspaceId}/demos/${id}${video ? '?add=video' : ''}`);
}

export async function publishDemoAction(demoId: string): Promise<Result<{ number: number }>> {
  const user = await requireUser();
  return attempt(async () => {
    const { number } = await publishDemo(user.id, demoId);
    return { number };
  });
}

export async function unpublishDemoAction(demoId: string): Promise<Result> {
  const user = await requireUser();
  return attempt(async () => {
    await unpublishDemo(user.id, demoId);
    return undefined;
  });
}

export async function updateSharingAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const values = {
    visibility: text(form, 'visibility'),
    expiresAt: text(form, 'expiresAt'),
    allowedEmails: text(form, 'allowedEmails'),
  };
  const parsed = SharingInput.safeParse({
    demoId: text(form, 'demoId'),
    visibility: values.visibility,
    password: text(form, 'password'),
    removePassword: text(form, 'removePassword') === 'on',
    expiresAt: values.expiresAt,
    ...(form.has('allowedEmails')
      ? { allowedEmails: values.allowedEmails.split(/[\s,;]+/).filter(Boolean) }
      : {}),
  });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  try {
    await updateSharing(user.id, parsed.data);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true, success: 'share.saved', values };
}

export async function deleteDemoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  let workspaceId: string;
  try {
    workspaceId = await trashDemo(user.id, text(form, 'demoId'));
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${workspaceId}`);
}

export async function listVersionsAction(demoId: string) {
  const user = await requireUser();
  return attempt(() => listVersions(user.id, demoId));
}

export async function versionContentAction(
  demoId: string,
  versionId: string,
): Promise<Result<DemoContent>> {
  const user = await requireUser();
  return attempt(() => getVersionContent(user.id, demoId, versionId));
}

export async function makeVersionLiveAction(demoId: string, versionId: string): Promise<Result> {
  const user = await requireUser();
  const result = await attempt(async () => {
    await makeVersionLive(user.id, demoId, versionId);
    return undefined;
  });
  if (result.ok) refresh();
  return result;
}
