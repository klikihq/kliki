import { Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { getPrivacy } from '@/lib/people';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { PrivacyForm } from '../analytics-forms';

export const metadata: Metadata = { title: 'Viewer privacy' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings/privacy'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'privacy.manage')) return null; // The layout says why.
  const t = getT();
  return (
    <Section title={t('privacy.title')} intro={t('privacy.intro')}>
      <PrivacyForm workspaceId={workspaceId} privacy={await getPrivacy(user.id, workspaceId)} />
    </Section>
  );
}
