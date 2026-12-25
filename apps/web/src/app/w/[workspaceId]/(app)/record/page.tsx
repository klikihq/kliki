import { Badge, buttonVariants, PageHeader, Section } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Back } from '@/components/back';
import { LocalTime } from '@/components/form-bits';
import { NoAccess } from '@/components/no-access';
import { aiSummary } from '@/lib/ai';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { listOpenRuns, listSessions } from '@/lib/prompt-recording';
import { loadWorkspace } from '@/lib/workspace-context';
import { NewRecordingForm, SavedSessions } from './new-recording';

export const metadata: Metadata = { title: 'Record with AI' };

export default async function RecordPage(props: PageProps<'/w/[workspaceId]/record'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  if (!can(member.role, 'demos.edit')) return <NoAccess />;
  const t = getT();
  const ai = await aiSummary(workspaceId);
  const runs = await listOpenRuns(user.id, workspaceId);
  const sessions = await listSessions(user.id, workspaceId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('recordings.title')}
        intro={t('recordings.intro')}
        badge={<Badge>{t('recordings.experimental')}</Badge>}
        back={<Back href={`/w/${workspaceId}`}>{t('nav.home')}</Back>}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="min-w-0 rounded-xl border border-line bg-paper p-5 shadow-xs sm:p-6">
          {ai ? (
            <NewRecordingForm workspaceId={workspaceId} recipient={ai.recipient} />
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p>{t('recordings.notSetUp')}</p>
              {can(member.role, 'ai.manage') ? (
                <Link href={`/w/${workspaceId}/settings/ai`} className={buttonVariants()}>
                  {t('recordings.setUp')}
                </Link>
              ) : (
                <p className="text-muted">{t('recordings.askAdmin')}</p>
              )}
            </div>
          )}
        </section>
        <div className="flex min-w-0 flex-col gap-6">
          {runs.length ? (
            <Section title={t('recordings.open')} intro={t('recordings.openHint')} flush>
              <ul className="divide-y divide-line">
                {runs.map((run) => (
                  <li key={run.id} className="px-5 py-3 sm:px-6">
                    <Link
                      href={`/w/${workspaceId}/record/${run.id}`}
                      className="text-sm font-medium break-words hover:underline"
                    >
                      {run.title}
                    </Link>
                    <p className="text-[13px] text-muted">
                      {run.again ? `${t('recordings.again')} · ` : ''}
                      {t(`recordings.openStatus.${run.status}`)} · {run.site} ·{' '}
                      <LocalTime iso={run.createdAt} />
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          {sessions.length ? (
            <Section title={t('recordings.sessions')} intro={t('recordings.sessionsHint')} flush>
              <SavedSessions sessions={sessions} />
            </Section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
