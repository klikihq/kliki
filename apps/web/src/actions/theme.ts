'use server';

import { fieldErrors, Theme } from '@kliki/schema';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { requireUser } from '@/lib/session';
import { addEmbedDomain, removeEmbedDomain, updateTheme } from '@/lib/theme';

export async function updateThemeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const values = {
    color: text(form, 'color'),
    font: text(form, 'font'),
    radius: text(form, 'radius'),
    hotspotStyle: text(form, 'hotspotStyle'),
  };
  const parsed = Theme.safeParse({ ...values, radius: Number(values.radius) });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  try {
    await updateTheme(user.id, text(form, 'workspaceId'), parsed.data);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true, success: 'theme.saved', values };
}

export async function addEmbedDomainAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const domain = text(form, 'domain');
  try {
    await addEmbedDomain(user.id, text(form, 'workspaceId'), domain);
  } catch (error) {
    if (error instanceof z.ZodError)
      return {
        fields: { domain: fieldErrors(error)['_'] ?? 'embed.badDomain' },
        values: { domain },
      };
    return toActionError(error);
  }
  refresh();
  return { ok: true, success: 'embed.added' };
}

export async function removeEmbedDomainAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  try {
    await removeEmbedDomain(user.id, text(form, 'workspaceId'), text(form, 'domain'));
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true };
}
