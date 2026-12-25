import { PageHeader } from '@kliki/ui';
import { INVITE_DAYS, roles, type Role } from '@kliki/schema';
import type { Metadata } from 'next';
import { features } from '@/env';
import { getT } from '@/lib/i18n';
import { can, canChangeRole, canRemove, invitableRoles } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { listInvites, listMembers } from '@/lib/workspaces';
import { InvitePeople, PendingInvites } from './invites';
import { MemberRow } from './member-row';

export const metadata: Metadata = { title: 'Members' };

export default async function MembersPage(props: PageProps<'/w/[workspaceId]/members'>) {
  const { workspaceId } = await props.params;
  const { user, member: me } = await loadWorkspace(workspaceId);
  if (!me) return null;
  const t = getT();
  const members = await listMembers(user.id, workspaceId);
  const manageInvites = can(me.role, 'invites.manage');
  const invites = manageInvites ? await listInvites(user.id, workspaceId) : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('members.title')} intro={t('members.intro')}>
        {manageInvites ? (
          <InvitePeople
            workspaceId={workspaceId}
            roles={invitableRoles(me.role)}
            email={features.email()}
            days={INVITE_DAYS}
          />
        ) : null}
      </PageHeader>
      <ul className="divide-y divide-line rounded-xl border border-line bg-paper shadow-xs">
        {members.map((m) => {
          const isMe = m.userId === user.id;
          const assignable = roles.filter(
            (r: Role) => r === m.role || canChangeRole(me.role, m.role, r),
          );
          return (
            <MemberRow
              key={m.id}
              workspaceId={workspaceId}
              workspaceName={me.workspace.name}
              member={{ id: m.id, role: m.role, name: m.user.name, email: m.user.email }}
              isMe={isMe}
              roleOptions={!isMe && assignable.length > 1 ? assignable : []}
              canRemove={!isMe && canRemove(me.role, m.role)}
            />
          );
        })}
      </ul>

      {manageInvites ? (
        <PendingInvites
          workspaceId={workspaceId}
          invites={invites.map((i) => ({
            id: i.id,
            role: i.role,
            email: i.email,
            expiresAt: i.expiresAt.toISOString(),
          }))}
        />
      ) : null}
    </div>
  );
}
