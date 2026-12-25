'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { toActionError, type ActionState } from '@/lib/action-state';
import {
  archiveDemo,
  deleteFolder,
  deleteForGood,
  FolderName,
  Place,
  placeDemo,
  renameFolder,
  restoreDemo,
  trashDemo,
} from '@/lib/organise';
import { requireUser } from '@/lib/session';

async function change(work: (userId: string) => Promise<unknown>): Promise<ActionState> {
  const user = await requireUser();
  try {
    await work(user.id);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true };
}

export async function placeDemoAction(demoId: string, place: Place): Promise<ActionState> {
  const parsed = Place.safeParse(place);
  if (!parsed.success) return { error: 'organise.badPlace' };
  return change((user) => placeDemo(user, demoId, parsed.data));
}

export async function archiveDemoAction(demoId: string, archived: boolean): Promise<ActionState> {
  return change((user) => archiveDemo(user, demoId, archived));
}

export async function trashDemoAction(demoId: string): Promise<ActionState> {
  return change((user) => trashDemo(user, demoId));
}

export async function restoreDemoAction(demoId: string): Promise<ActionState> {
  return change((user) => restoreDemo(user, demoId));
}

export async function deleteForGoodAction(demoId: string): Promise<ActionState> {
  return change((user) => deleteForGood(user, demoId));
}

export async function renameFolderAction(folderId: string, name: string): Promise<ActionState> {
  const parsed = FolderName.safeParse(name);
  if (!parsed.success) return { error: 'organise.badPlace' };
  return change((user) => renameFolder(user, folderId, parsed.data));
}

export async function deleteFolderAction(
  workspaceId: string,
  folderId: string,
): Promise<ActionState> {
  const state = await change((user) => deleteFolder(user, folderId));
  if (state.error) return state;
  redirect(`/w/${workspaceId}`);
}
