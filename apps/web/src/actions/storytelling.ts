'use server';

import { CommentInput, PageInput, pageKinds, type PageKind } from '@kliki/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import {
  addComment,
  deleteComment,
  listComments,
  resolveComment,
  type CommentView,
} from '@/lib/comments';
import { createPage, deletePage, savePage, setPageLive } from '@/lib/pages';
import { requireUser } from '@/lib/session';
import type { Result } from './demos';

const failed = (error: unknown) => ({
  ok: false as const,
  error: toActionError(error).error ?? ('common.errorGeneric' as const),
});

/** Each change to comments answers with the demo's comments as they are now. */
async function comments(work: (userId: string) => Promise<string>): Promise<Result<CommentView[]>> {
  const user = await requireUser();
  try {
    return { ok: true, value: await listComments(user.id, await work(user.id)) };
  } catch (error) {
    return failed(error);
  }
}

export async function listCommentsAction(demoId: string) {
  return comments(async () => demoId);
}

export async function addCommentAction(input: CommentInput): Promise<Result<CommentView[]>> {
  const parsed = CommentInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'comments.invalid' };
  return comments(async (userId) => {
    await addComment(userId, parsed.data);
    return parsed.data.demoId;
  });
}

export async function resolveCommentAction(id: string, resolved: boolean) {
  return comments((userId) => resolveComment(userId, String(id), resolved === true));
}

export async function deleteCommentAction(id: string) {
  return comments((userId) => deleteComment(userId, String(id)));
}

export async function createPageAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const workspaceId = text(form, 'workspaceId');
  const title = text(form, 'title').trim();
  const kind = pageKinds.find((k) => k === text(form, 'kind')) as PageKind | undefined;
  if (!title || title.length > 120 || !kind)
    return { fields: { title: 'validation.required' }, values: { title } };
  let id: string;
  try {
    id = await createPage(user.id, workspaceId, kind, title);
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${workspaceId}/pages/${id}`);
}

export async function savePageAction(id: string, input: PageInput): Promise<Result> {
  const user = await requireUser();
  const parsed = PageInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'pages.invalid' };
  try {
    await savePage(user.id, String(id), parsed.data);
  } catch (error) {
    return failed(error);
  }
  return { ok: true, value: undefined };
}

export async function setPageLiveAction(id: string, live: boolean): Promise<Result> {
  const user = await requireUser();
  try {
    await setPageLive(user.id, String(id), live === true);
  } catch (error) {
    return failed(error);
  }
  refresh();
  return { ok: true, value: undefined };
}

export async function deletePageAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  let workspaceId: string;
  try {
    workspaceId = await deletePage(user.id, text(form, 'pageId'));
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${workspaceId}/pages`);
}
