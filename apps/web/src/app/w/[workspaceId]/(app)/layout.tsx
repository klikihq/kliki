import { AppHeader } from '@/components/app-header';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { listWorkspaces } from '@/lib/workspaces';

export default async function AppLayout(props: LayoutProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The workspace layout shows the no-access message.
  const workspaces = await listWorkspaces(user.id);
  return (
    <>
      <AppHeader
        current={{ id: member.workspace.id, name: member.workspace.name }}
        workspaces={workspaces}
        user={{ name: user.name, email: user.email }}
        showLeads={can(member.role, 'leads.view')}
        showSettings={can(member.role, 'workspace.rename')}
        showApi={can(member.role, 'api.use')}
      />
      <main id="main" className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        {props.children}
      </main>
    </>
  );
}
