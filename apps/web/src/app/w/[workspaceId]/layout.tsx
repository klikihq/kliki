import { AppHeader } from '@/components/app-header';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { listWorkspaces } from '@/lib/workspaces';

export default async function WorkspaceLayout(props: LayoutProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  const t = getT();

  if (!member) {
    return (
      <main id="main" className="px-4">
        <NoAccess />
      </main>
    );
  }

  const workspaces = await listWorkspaces(user.id);
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-ink px-4 py-2 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('nav.skipToContent')}
      </a>
      <AppHeader
        current={{ id: member.workspace.id, name: member.workspace.name }}
        workspaces={workspaces}
        user={{ name: user.name, email: user.email }}
        showSettings={can(member.role, 'workspace.rename')}
      />
      <main id="main" className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        {props.children}
      </main>
    </>
  );
}
