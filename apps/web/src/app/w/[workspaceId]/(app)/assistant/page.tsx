import { PageHeader, Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { getEnv } from '@/env';
import { getAssistant, listQuestions } from '@/lib/assistant';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { AssistantForm } from './assistant-form';
import { Questions } from './questions';

export const metadata: Metadata = { title: 'Assistant' };

export default async function AssistantPage(props: PageProps<'/w/[workspaceId]/assistant'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  if (!can(member.role, 'leads.view')) return <NoAccess />;
  const t = getT();
  const settings = can(member.role, 'assistant.manage')
    ? await getAssistant(user.id, workspaceId)
    : null;
  const { questions, canDelete } = await listQuestions(user.id, workspaceId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('assistant.title')} intro={t('assistant.intro')} />
      {settings ? (
        <AssistantForm
          workspaceId={workspaceId}
          appUrl={getEnv().APP_URL.replace(/\/$/, '')}
          {...settings}
        />
      ) : null}
      <Section title={t('assistant.questions')} flush>
        <Questions questions={questions} canDelete={canDelete} />
      </Section>
    </div>
  );
}
