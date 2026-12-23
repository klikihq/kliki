import 'server-only';
import { cache } from 'react';
import { requireUser } from './session';
import { getMembership } from './workspaces';

/** The signed-in user and their membership in this workspace (null if not a member). */
export const loadWorkspace = cache(async (workspaceId: string) => {
  const user = await requireUser(`/w/${workspaceId}`);
  const member = await getMembership(workspaceId, user.id);
  return { user, member };
});
