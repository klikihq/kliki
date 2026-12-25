import { AppShell } from '@/components/app-shell';
import { shellProps } from '@/lib/shell';
import { loadWorkspace } from '@/lib/workspace-context';

export default async function AppLayout(props: LayoutProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The workspace layout shows the no-access message.
  return <AppShell {...await shellProps(user, member)}>{props.children}</AppShell>;
}
