import 'server-only';
import type { ShellProps } from '@/components/app-shell';
import { can } from './permissions';
import type { loadWorkspace } from './workspace-context';
import { listWorkspaces } from './workspaces';

type Loaded = Awaited<ReturnType<typeof loadWorkspace>>;

/** What the side menu needs to know: where you are, where you can go, and who you are. */
export async function shellProps(
  user: Loaded['user'],
  member: NonNullable<Loaded['member']>,
): Promise<ShellProps> {
  const workspaces = await listWorkspaces(user.id);
  return {
    current: { id: member.workspace.id, name: member.workspace.name },
    workspaces: workspaces.map(({ id, name }) => ({ id, name })),
    user: { name: user.name, email: user.email },
    showLeads: can(member.role, 'leads.view'),
    showSettings: can(member.role, 'workspace.rename'),
    showApi: can(member.role, 'api.use'),
  };
}
