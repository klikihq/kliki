import { Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { DeleteWorkspaceForm, RenameForm } from './forms';

export const metadata: Metadata = { title: 'Settings' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings'>) {
  const { workspaceId } = await props.params;
  const { member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'workspace.rename')) return null; // The layout says why.
  const t = getT();
  return (
    <>
      <Section title={t('settings.general')} intro={t('settings.nameIntro')}>
        <RenameForm workspaceId={workspaceId} name={member.workspace.name} />
      </Section>
      {can(member.role, 'workspace.delete') ? (
        <Section title={t('settings.dangerTitle')} intro={t('settings.dangerBody')} danger>
          <DeleteWorkspaceForm workspaceId={workspaceId} name={member.workspace.name} />
        </Section>
      ) : null}
    </>
  );
}
