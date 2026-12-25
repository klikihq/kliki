import {
  buttonVariants,
  DownloadIcon,
  EmptyState,
  PageHeader,
  ResultsIcon,
  Section,
} from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Back } from '@/components/back';
import { LocalTime } from '@/components/form-bits';
import {
  Bar,
  cell,
  duration,
  Metric,
  numberCell,
  pageNumber,
  Pages,
  percent,
  Table,
} from '@/components/results-bits';
import { demoFor } from '@/lib/demos';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { getResults, linkResults, listVisits, readFilter, VISITS_PER_PAGE } from '@/lib/results';
import { loadWorkspace } from '@/lib/workspace-context';
import { WorkspaceError } from '@/lib/workspaces';
import { Filters } from './filters';

export const metadata: Metadata = { title: 'Results' };

export default async function ResultsPage(
  props: PageProps<'/w/[workspaceId]/demos/[demoId]/results'>,
) {
  const { workspaceId, demoId } = await props.params;
  const query = await props.searchParams;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  const t = getT();
  let demo;
  try {
    ({ demo } = await demoFor(user.id, demoId, 'results.view'));
  } catch (error) {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  }
  if (demo.workspaceId !== workspaceId) notFound();

  const { filter, period, from, to } = readFilter(query);
  const page = pageNumber(query['page']);
  const people = can(member.role, 'leads.view');
  const [results, links, visits] = await Promise.all([
    getResults(user.id, demoId, filter),
    people ? linkResults(user.id, demoId, filter) : [],
    people ? listVisits(user.id, demoId, filter, page) : null,
  ]);
  const base = `/w/${workspaceId}/demos/${demoId}`;
  const address = (changes: Record<string, string>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (typeof value === 'string') params.set(key, value);
    for (const [key, value] of Object.entries(changes)) params.set(key, value);
    return params.toString();
  };
  const share = (n: number) => (results.views ? n / results.views : 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('results.of', { title: demo.title || t('editor.untitled') })}
        back={<Back href={`/w/${workspaceId}`}>{t('nav.home')}</Back>}
      >
        {people && results.views ? (
          <a
            href={`/api/demos/${demoId}/visits?${address({})}`}
            download
            className={buttonVariants({ variant: 'secondary' })}
          >
            <DownloadIcon />
            {t('results.export')}
          </a>
        ) : null}
        <Link href={base} className={buttonVariants()}>
          {t('results.back')}
        </Link>
      </PageHeader>
      <Filters period={period} from={from} to={to} linkId={filter.linkId} links={links} />

      {results.views === 0 && results.formsSent === 0 ? (
        <EmptyState icon={<ResultsIcon />} title={t('results.none')}>
          {t(demo.publishedVersionId ? 'results.noneBody' : 'results.notPublished')}
        </EmptyState>
      ) : (
        <>
          <div>
            <dl className="grid gap-px overflow-hidden rounded-xl border border-line bg-line shadow-xs sm:grid-cols-2 lg:grid-cols-3">
              <Metric
                label={t('results.views')}
                value={String(results.views)}
                help={t('results.viewsHelp')}
              />
              <Metric
                label={t('results.visitors')}
                value={String(results.visitors)}
                help={t('results.visitorsHelp')}
              />
              <Metric
                label={t('results.completion')}
                value={results.completionRate === null ? null : percent(results.completionRate)}
                help={t('results.completionHelp')}
              />
              <Metric
                label={t('results.time')}
                value={results.averageSeconds === null ? null : duration(results.averageSeconds)}
                help={t('results.timeHelp')}
              />
              <Metric
                label={t('results.clicks')}
                value={String(results.buttonClicks)}
                help={t('results.clicksHelp')}
              />
              <Metric
                label={t('results.forms')}
                value={String(results.formsSent)}
                help={t('results.formsHelp')}
              />
            </dl>
            <p className="mt-2 text-[13px] text-muted">{t('results.counting')}</p>
          </div>

          <Section title={t('results.steps')} intro={t('results.stepsHelp')}>
            <Table label={t('results.steps')}>
              <thead>
                <tr>
                  <th className={cell}>{t('results.step')}</th>
                  <th className={`${cell} w-1/3`}>
                    <span className="sr-only">{t('results.share')}</span>
                  </th>
                  <th className={numberCell}>{t('results.reached')}</th>
                  <th className={numberCell}>{t('results.ended')}</th>
                </tr>
              </thead>
              <tbody>
                {results.steps.map((step) => (
                  <tr key={step.id}>
                    <th scope="row" className={`${cell} font-normal`}>
                      <span className="line-clamp-2 break-words">
                        {step.number ? `${step.number}. ` : `${t('results.removedStep')}: `}
                        {step.caption || t('results.noCaption')}
                      </span>
                    </th>
                    <td className={`${cell} !align-middle`}>
                      <Bar part={share(step.seen)} />
                    </td>
                    <td className={numberCell}>
                      {step.seen}
                      {results.views ? ` (${percent(share(step.seen))})` : ''}
                    </td>
                    <td className={numberCell}>{step.left}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Section>

          {results.choices.length ? (
            <Section title={t('results.choices')} intro={t('results.choicesHelp')}>
              {results.choices.map((step) => {
                const total = step.options.reduce((sum, o) => sum + o.count, 0);
                const name = `${step.number ? `${step.number}. ` : ''}${step.caption || t('results.noCaption')}`;
                return (
                  <div key={step.stepId} className="mt-5">
                    <h3 className="font-medium break-words">{name}</h3>
                    <Table label={name}>
                      <thead className="sr-only">
                        <tr>
                          <th>{t('results.choice')}</th>
                          <th>{t('results.share')}</th>
                          <th>{t('results.chosen')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {step.options.map((o, i) => (
                          <tr key={i}>
                            <th scope="row" className={`${cell} font-normal break-words`}>
                              {o.text ?? t('results.removedChoice')}
                            </th>
                            <td className={`${cell} w-2/5 !align-middle`}>
                              <Bar part={total ? o.count / total : 0} />
                            </td>
                            <td className={numberCell}>
                              {o.count}
                              {total ? ` (${percent(o.count / total)})` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                );
              })}
            </Section>
          ) : null}

          <div className="grid items-start gap-6 md:grid-cols-2">
            <Breakdown
              title={t('results.devices')}
              help={t('results.devicesHelp')}
              total={results.views}
              rows={results.devices.map((d) => ({
                name: t(`results.device.${d.device}`),
                views: d.views,
              }))}
            />
            <Breakdown
              title={t('results.sites')}
              help={t('results.sitesHelp')}
              total={results.views}
              rows={results.sites.map((s) => ({
                name: s.site ?? t('results.direct'),
                views: s.views,
              }))}
            />
          </div>

          {links.length ? (
            <Section title={t('results.links')} intro={t('results.linksHelp')}>
              <Table label={t('results.links')}>
                <thead>
                  <tr>
                    <th className={cell}>{t('links.name')}</th>
                    <th className={numberCell}>{t('results.views')}</th>
                    <th className={numberCell}>{t('results.completion')}</th>
                    <th className={cell}>{t('results.lastView')}</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.id}>
                      <th scope="row" className={`${cell} font-normal break-words`}>
                        {l.name}
                      </th>
                      <td className={numberCell}>{l.views}</td>
                      <td className={numberCell}>{l.finished}</td>
                      <td className={cell}>
                        {l.lastViewAt ? <LocalTime iso={l.lastViewAt} /> : t('results.never')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Section>
          ) : null}

          {visits?.total ? (
            <Section id="visits" title={t('results.visits')} intro={t('results.visitsHelp')}>
              <Table label={t('results.visits')}>
                <thead>
                  <tr>
                    <th className={cell}>{t('results.visitor')}</th>
                    <th className={cell}>{t('results.when')}</th>
                    <th className={cell}>{t('results.progress')}</th>
                    <th className={numberCell}>{t('results.timeOne')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visits.visits.map((v) => (
                    <tr key={v.id}>
                      <th scope="row" className={`${cell} font-normal break-words`}>
                        <Link href={`${base}/results/${v.id}`} className="font-medium underline">
                          {v.name ?? v.email ?? v.link ?? t('results.anonymous')}
                        </Link>
                      </th>
                      <td className={cell}>
                        <LocalTime iso={v.startedAt} />
                      </td>
                      <td className={cell}>
                        {t('results.progressOf', { seen: v.stepsSeen, total: v.stepsTotal })}
                        {v.finished ? ` · ${t('results.finishedYes')}` : ''}
                      </td>
                      <td className={numberCell}>{duration(v.activeSeconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pages
                page={page}
                total={Math.ceil(visits.total / VISITS_PER_PAGE)}
                href={(n) => `${base}/results?${address({ page: String(n) })}#visits`}
              />
            </Section>
          ) : null}
        </>
      )}
    </div>
  );
}

function Breakdown(props: {
  title: string;
  help: string;
  total: number;
  rows: { name: string; views: number }[];
}) {
  const t = getT();
  if (!props.rows.length) return null;
  return (
    <Section title={props.title} intro={props.help}>
      <Table label={props.title}>
        <thead className="sr-only">
          <tr>
            <th>{props.title}</th>
            <th>{t('results.share')}</th>
            <th>{t('results.views')}</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={row.name}>
              <th scope="row" className={`${cell} font-normal break-all`}>
                {row.name}
              </th>
              <td className={`${cell} w-2/5 !align-middle`}>
                <Bar part={row.views / props.total} />
              </td>
              <td className={numberCell}>
                {row.views} ({percent(row.views / props.total)})
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Section>
  );
}
