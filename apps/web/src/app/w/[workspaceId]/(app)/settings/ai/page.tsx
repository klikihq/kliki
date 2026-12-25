import { Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getAiSettings } from '@/lib/ai';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { AiForm } from '../ai-form';

export const metadata: Metadata = { title: 'AI' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings/ai'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'ai.manage')) return null; // The layout says why.
  const t = getT();
  return (
    <Section title={t('ai.title')} intro={t('ai.intro')}>
      <AiForm workspaceId={workspaceId} {...await getAiSettings(user.id, workspaceId)} />
    </Section>
  );
}
