import { PageHeader } from '@kliki/ui';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { SettingsNav } from './settings-nav';

/** Every settings page checks the role itself too: a layout isn't asked again on each visit. */
export default async function SettingsLayout(props: LayoutProps<'/w/[workspaceId]/settings'>) {
  const { workspaceId } = await props.params;
  const { member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  if (!can(member.role, 'workspace.rename')) return <NoAccess />;
  const t = getT();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('settings.title')} />
      <div className="flex flex-col gap-6 md:flex-row md:gap-8">
        <SettingsNav base={`/w/${workspaceId}/settings`} />
        <div className="flex min-w-0 flex-1 flex-col gap-6">{props.children}</div>
      </div>
    </div>
  );
}
