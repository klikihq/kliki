import { Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { getSpeechSettings } from '@/lib/speech';
import { loadWorkspace } from '@/lib/workspace-context';
import { SpeechForm } from '../speech-form';

export const metadata: Metadata = { title: 'Speech' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings/speech'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'speech.manage')) return null; // The layout says why.
  const t = getT();
  return (
    <Section title={t('speech.title')} intro={t('speech.intro')}>
      <SpeechForm workspaceId={workspaceId} {...await getSpeechSettings(user.id, workspaceId)} />
    </Section>
  );
}
