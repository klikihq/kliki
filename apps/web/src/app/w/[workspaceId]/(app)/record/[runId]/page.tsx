import type { Metadata } from 'next';
import { PageHeader } from '@kliki/ui';
import { notFound } from 'next/navigation';
import { Back } from '@/components/back';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { compareRun, getRun, runState, SESSION_DAYS } from '@/lib/prompt-recording';
import { loadWorkspace } from '@/lib/workspace-context';
import { WorkspaceError } from '@/lib/workspaces';
import { Compare } from './compare';
import { LiveView } from './live-view';
import { PlanEditor } from './plan-editor';
import { Questions } from './questions';
import { RunEnded } from './run-ended';

export const metadata: Metadata = { title: 'Record with AI' };

export default async function RunPage(props: PageProps<'/w/[workspaceId]/record/[runId]'>) {
  const { workspaceId, runId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  if (!can(member.role, 'demos.edit')) return <NoAccess />;
  const t = getT();
  let state, run;
  try {
    // First the state: it also notices a recording whose server has stopped.
    state = await runState(user.id, runId);
    run = await getRun(user.id, runId);
  } catch (error) {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  }
  if (run.workspaceId !== workspaceId) notFound();
  const titles = {
    exploring: 'recordings.exploreTitle',
    questions: 'recordings.questionsTitle',
    review: 'recordings.planTitle',
    active: 'recordings.liveTitle',
    ended: state.endReason === 'finished' ? 'recordings.endTitleDone' : 'recordings.endTitle',
  } as const;

  return (
    <>
      <PageHeader
        back={<Back href={`/w/${workspaceId}`}>{t('results.back')}</Back>}
        title={t(titles[run.status])}
      />
      {run.status === 'questions' ? (
        <Questions workspaceId={workspaceId} runId={run.id} questions={run.questions} />
      ) : null}
      {run.status === 'review' && run.plan ? (
        <PlanEditor
          workspaceId={workspaceId}
          runId={run.id}
          plan={run.plan}
          ai={run.ai}
          sessionFor={run.hasSession ? run.site : null}
          signedInAt={run.staysSignedIn ? run.site : null}
          seen={run.seen}
        />
      ) : null}
      {run.status === 'exploring' || (run.status === 'active' && run.plan) ? (
        <LiveView
          runId={run.id}
          first={state}
          // Looking around becomes recording on the same page.
          key={run.status}
          steps={run.status === 'active' ? (run.plan?.steps.map((s) => s.text) ?? []) : null}
          site={run.site}
          screen={run.request.screen}
          sessionDays={SESSION_DAYS}
        />
      ) : null}
      {run.status === 'ended' ? (
        <>
          <RunEnded
            workspaceId={workspaceId}
            runId={run.id}
            state={state}
            update={!!run.updatesDemoId}
            planned={!!run.plan}
          />
          {run.updatesDemoId && state.recorded ? (
            <Compare
              workspaceId={workspaceId}
              runId={run.id}
              {...await compareRun(user.id, run.id)}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
