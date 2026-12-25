import { roleRank, type Role } from '@kliki/schema';

/** What a workspace role allows. The server checks these on every action. */
export type Action =
  | 'workspace.view'
  | 'demos.view'
  | 'demos.edit'
  | 'demos.publish'
  | 'demos.delete'
  | 'results.view'
  | 'leads.view'
  | 'links.manage'
  | 'people.delete'
  | 'privacy.manage'
  | 'webhooks.manage'
  | 'ai.manage'
  | 'api.use'
  | 'assistant.manage'
  | 'speech.manage'
  | 'theme.manage'
  | 'embed.manage'
  | 'members.manage'
  | 'invites.manage'
  | 'workspace.rename'
  | 'workspace.delete';

const minimumRole: Record<Action, Role> = {
  'workspace.view': 'viewer',
  'demos.view': 'viewer',
  'demos.edit': 'editor',
  'demos.publish': 'editor',
  'demos.delete': 'editor',
  // Totals only. Single visits and answers can name people, so they need an editor.
  'results.view': 'viewer',
  'leads.view': 'editor',
  'links.manage': 'editor',
  'people.delete': 'admin',
  'privacy.manage': 'admin',
  'webhooks.manage': 'admin',
  'ai.manage': 'admin',
  // A key never does more than the person who made it may do.
  'api.use': 'editor',
  'assistant.manage': 'admin',
  'speech.manage': 'admin',
  'theme.manage': 'admin',
  'embed.manage': 'admin',
  'members.manage': 'admin',
  'invites.manage': 'admin',
  'workspace.rename': 'admin',
  'workspace.delete': 'owner',
};

export function can(role: Role, action: Action): boolean {
  return roleRank[role] >= roleRank[minimumRole[action]];
}

/** Only owners touch owners: an admin can't promote to, demote from or remove an owner. */
export function canChangeRole(actor: Role, current: Role, next: Role): boolean {
  if (!can(actor, 'members.manage')) return false;
  if (actor !== 'owner' && (current === 'owner' || next === 'owner')) return false;
  return true;
}

export function canRemove(actor: Role, target: Role): boolean {
  if (!can(actor, 'members.manage')) return false;
  return target !== 'owner' || actor === 'owner';
}

/** Roles an actor may hand out in an invite. Owners are made by promotion only. */
export function invitableRoles(actor: Role): Role[] {
  return can(actor, 'invites.manage') ? ['admin', 'editor', 'viewer'] : [];
}
