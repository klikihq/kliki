import { PageHeader, Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Back } from '@/components/back';
import { DeletePerson } from '@/components/delete-person';
import { LocalTime } from '@/components/form-bits';
import { NoAccess } from '@/components/no-access';
import { duration } from '@/components/results-bits';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { getVisit } from '@/lib/results';
import { loadWorkspace } from '@/lib/workspace-context';
import { WorkspaceError } from '@/lib/workspaces';

export const metadata: Metadata = { title: 'Visit' };

export default async function VisitPage(
  props: PageProps<'/w/[workspaceId]/demos/[demoId]/results/[visitId]'>,
) {
  const { workspaceId, demoId, visitId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  if (!can(member.role, 'leads.view')) return <NoAccess />;
  let found;
  try {
    found = await getVisit(user.id, demoId, visitId);
  } catch (error) {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  }
  const { demo, visit } = found;
  if (demo.workspaceId !== workspaceId) notFound();
  const t = getT();
  const results = `/w/${workspaceId}/demos/${demoId}/results`;
  const start = new Date(visit.startedAt).getTime();
  const facts: [string, React.ReactNode][] = [
    [t('results.when'), <LocalTime key="when" iso={visit.startedAt} />],
    [t('results.timeOne'), duration(visit.activeSeconds)],
    [
      t('results.progress'),
      `${t('results.progressOf', { seen: visit.stepsSeen, total: visit.stepsTotal })} · ${t(
        visit.finished ? 'results.finishedYes' : 'results.finishedNo',
      )}`,
    ],
    [t('results.deviceOne'), t(`results.device.${visit.device}`)],
    [
      t('results.siteOne'),
      `${visit.site ?? t('results.direct')}${visit.embedded ? ` · ${t('results.embedded')}` : ''}`,
    ],
    ...(visit.link ? [[t('results.via'), visit.link] as [string, string]] : []),
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={visit.name ?? visit.email ?? visit.link ?? t('results.anonymous')}
        intro={`${visit.name && visit.email ? `${visit.email} · ` : ''}${
          visit.otherVisits
            ? t('results.otherVisits', { count: visit.otherVisits })
            : t('results.noOtherVisits')
        }`}
        back={
          <Back href={results}>
            {t('results.of', { title: demo.title || t('editor.untitled') })}
          </Back>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Section title={t('results.path')}>
          <ol className="flex flex-col gap-3 border-l border-line pl-4">
            {visit.events.map((event) => (
              <li key={event.id} className="flex gap-3 text-sm">
                <span className="w-20 shrink-0 text-muted tabular-nums">
                  {duration((new Date(event.at).getTime() - start) / 1000)}
                </span>
                <span className="min-w-0 break-words">
                  {event.type === 'step_seen'
                    ? event.step
                      ? t('results.events.step_seen', {
                          n: event.step.number,
                          caption: event.step.caption || t('results.noCaption'),
                        })
                      : t('results.events.step_gone')
                    : event.type === 'choice_made'
                      ? event.choice
                        ? t('results.events.choice_made', { choice: event.choice })
                        : t('results.events.choice_gone')
                      : t(`results.events.${event.type}`)}
                </span>
              </li>
            ))}
          </ol>
        </Section>
        <div className="flex min-w-0 flex-col gap-6">
          <Section title={t('results.visitTitle')}>
            <dl className="flex flex-col gap-3 text-sm">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[13px] text-muted">{label}</dt>
                  <dd className="font-medium break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </Section>
          {visit.answers.map((response) => (
            <Section key={response.id} title={t('results.answers')}>
              <dl className="flex flex-col gap-3 text-sm">
                {response.answers.map((a, i) => (
                  <div key={i}>
                    <dt className="text-[13px] text-muted">{a.label}</dt>
                    <dd className="break-words">
                      {typeof a.value === 'boolean'
                        ? t(a.value ? 'leads.yes' : 'leads.no')
                        : a.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>
          ))}
          {can(member.role, 'people.delete') ? (
            <div>
              <DeletePerson
                workspaceId={workspaceId}
                target={{ visitId: visit.id }}
                next={results}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
