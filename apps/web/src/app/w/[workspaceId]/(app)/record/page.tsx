import { buttonVariants } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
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
    <div className="flex flex-col gap-10">
      <section>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{t('recordings.title')}</h1>
          <span className="rounded-full border border-line px-2.5 py-0.5 text-sm text-muted">
            {t('recordings.experimental')}
          </span>
        </div>
        <p className="mt-2 max-w-2xl text-muted">{t('recordings.intro')}</p>
        {ai ? (
          <NewRecordingForm workspaceId={workspaceId} recipient={ai.recipient} />
        ) : (
          <div className="mt-6 flex flex-col items-start gap-3">
            <p>{t('recordings.notSetUp')}</p>
            {can(member.role, 'ai.manage') ? (
              <Link href={`/w/${workspaceId}/settings#ai`} className={buttonVariants()}>
                {t('recordings.setUp')}
              </Link>
            ) : (
              <p className="text-muted">{t('recordings.askAdmin')}</p>
            )}
          </div>
        )}
      </section>
      {runs.length ? (
        <section aria-labelledby="open-title">
          <h2 id="open-title" className="text-xl font-semibold">
            {t('recordings.open')}
          </h2>
          <p className="mt-1 text-sm text-muted">{t('recordings.openHint')}</p>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
            {runs.map((run) => (
              <li key={run.id} className="px-4 py-3">
                <Link
                  href={`/w/${workspaceId}/record/${run.id}`}
                  className="font-medium break-words hover:underline"
                >
                  {run.title}
                </Link>
                <p className="text-sm text-muted">
                  {run.again ? `${t('recordings.again')} · ` : ''}
                  {t(`recordings.openStatus.${run.status}`)} · {run.site} ·{' '}
                  <LocalTime iso={run.createdAt} />
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {sessions.length ? (
        <section aria-labelledby="sessions-title">
          <h2 id="sessions-title" className="text-xl font-semibold">
            {t('recordings.sessions')}
          </h2>
          <p className="mt-1 text-sm text-muted">{t('recordings.sessionsHint')}</p>
          <SavedSessions sessions={sessions} />
        </section>
      ) : null}
    </div>
  );
}
