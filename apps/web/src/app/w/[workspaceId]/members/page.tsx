import { INVITE_DAYS, roles, type Role } from '@kliki/schema';
import type { Metadata } from 'next';
import { features } from '@/env';
import { getT } from '@/lib/i18n';
import { can, canChangeRole, canRemove, invitableRoles } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { listInvites, listMembers } from '@/lib/workspaces';
import { InvitePanel, PendingInvites } from './invites';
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
    <div className="flex flex-col gap-12">
      <section aria-labelledby="members-title">
        <h1 id="members-title" className="text-3xl font-semibold tracking-tight">
          {t('members.title')}
        </h1>
        <p className="mt-2 text-muted">{t('members.intro')}</p>
        <ul className="mt-6 divide-y divide-line rounded-2xl border border-line">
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
      </section>

      {manageInvites ? (
        <section id="invite" aria-labelledby="invite-title" className="scroll-mt-8">
          <h2 id="invite-title" className="text-xl font-semibold">
            {t('invites.title')}
          </h2>
          <p className="mt-2 text-muted">{t('invites.intro', { days: INVITE_DAYS })}</p>
          <InvitePanel
            workspaceId={workspaceId}
            roles={invitableRoles(me.role)}
            email={features.email()}
          />
          <PendingInvites
            workspaceId={workspaceId}
            invites={invites.map((i) => ({
              id: i.id,
              role: i.role,
              email: i.email,
              expiresAt: i.expiresAt.toISOString(),
            }))}
          />
        </section>
      ) : null}
    </div>
  );
}
