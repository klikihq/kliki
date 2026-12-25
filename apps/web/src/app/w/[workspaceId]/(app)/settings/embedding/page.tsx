import { Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { listEmbedDomains } from '@/lib/theme';
import { loadWorkspace } from '@/lib/workspace-context';
import { EmbedDomainsForm } from '../theme-forms';

export const metadata: Metadata = { title: 'Embedding' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings/embedding'>) {
  const { workspaceId } = await props.params;
  const { member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'embed.manage')) return null; // The layout says why.
  const t = getT();
  return (
    <Section title={t('embed.settingsTitle')} intro={t('embed.settingsIntro')}>
      <EmbedDomainsForm workspaceId={workspaceId} domains={await listEmbedDomains(workspaceId)} />
    </Section>
  );
}
