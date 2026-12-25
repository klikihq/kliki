'use server';

import { fieldErrors } from '@kliki/schema';
import { refresh } from 'next/cache';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { ApiKeyInput, createApiKey, revokeApiKey } from '@/lib/api-keys';
import { requireUser } from '@/lib/session';

export async function createApiKeyAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const values = { name: text(form, 'name'), days: text(form, 'days') };
  const parsed = ApiKeyInput.safeParse({ ...values, scopes: form.getAll('scopes') });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  try {
    const key = await createApiKey(user.id, text(form, 'workspaceId'), parsed.data);
    refresh();
    return { ok: true, data: { key } };
  } catch (error) {
    return { ...toActionError(error), values };
  }
}

export async function revokeApiKeyAction(keyId: string): Promise<ActionState> {
  const user = await requireUser();
  try {
    await revokeApiKey(user.id, keyId);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { success: 'api.removed' };
}
