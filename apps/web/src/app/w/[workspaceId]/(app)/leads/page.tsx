import { Button, buttonVariants, DownloadIcon, Field, Input, Select } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { DeletePerson } from '@/components/delete-person';
import { LocalTime } from '@/components/form-bits';
import { NoAccess } from '@/components/no-access';
import { pageNumber, Pages } from '@/components/results-bits';
import { getT } from '@/lib/i18n';
import { LEADS_PER_PAGE, listLeads } from '@/lib/leads';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';

export const metadata: Metadata = { title: 'Leads' };

export default async function LeadsPage(props: PageProps<'/w/[workspaceId]/leads'>) {
  const { workspaceId } = await props.params;
  const query = await props.searchParams;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  if (!can(member.role, 'leads.view')) return <NoAccess />;
  const t = getT();
  const one = (name: string) => (typeof query[name] === 'string' ? query[name] : '');
  const demoId = one('demo') || null;
  const search = one('q').trim().slice(0, 200);
  const page = pageNumber(query['page']);
  const { total, leads, demos } = await listLeads(user.id, workspaceId, { demoId, search }, page);
  const address = new URLSearchParams({
    ...(demoId ? { demo: demoId } : {}),
    ...(search ? { q: search } : {}),
  });
  const filtered = !!demoId || !!search;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-semibold tracking-tight">{t('leads.title')}</h1>
        {total ? (
          <a
            href={`/api/w/${workspaceId}/leads?${address}`}
            download
            className={buttonVariants({ variant: 'secondary' })}
          >
            <DownloadIcon />
            {t('leads.export')}
          </a>
        ) : null}
      </div>
      <p className="mt-1 text-muted">{t('leads.intro')}</p>

      {demos.length ? (
        <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
          <Field label={t('leads.search')}>
            {(p) => <Input {...p} type="search" name="q" defaultValue={search} />}
          </Field>
          <Field label={t('leads.demo')} className="w-56">
            {(p) => (
              <Select {...p} name="demo" defaultValue={demoId ?? ''}>
                <option value="">{t('leads.allDemos')}</option>
                {demos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || t('editor.untitled')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button type="submit" variant="secondary">
            {t('leads.apply')}
          </Button>
        </form>
      ) : null}

      {leads.length ? (
        <ul className="mt-6 flex flex-col gap-4">
          {leads.map((lead) => (
            <li key={lead.id} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className="font-semibold break-words">
                  {lead.name ?? lead.email ?? t('results.anonymous')}
                </h2>
                <p className="text-sm text-muted">
                  {lead.demoTitle || t('editor.untitled')} · <LocalTime iso={lead.createdAt} />
                  {lead.link ? ` · ${lead.link}` : ''}
                </p>
              </div>
              <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {lead.answers.map((a) => (
                  <div key={a.id}>
                    <dt className="text-muted">{a.label}</dt>
                    <dd className="break-words">
                      {typeof a.value === 'boolean'
                        ? t(a.value ? 'leads.yes' : 'leads.no')
                        : a.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {lead.visitId ? (
                  <Link
                    href={`/w/${workspaceId}/demos/${lead.demoId}/results/${lead.visitId}`}
                    className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                  >
                    {t('leads.visit')}
                  </Link>
                ) : (
                  <span className="text-sm text-muted">{t('leads.noVisit')}</span>
                )}
                {can(member.role, 'people.delete') ? (
                  <DeletePerson
                    workspaceId={workspaceId}
                    target={{ responseId: lead.id }}
                    next={`/w/${workspaceId}/leads`}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <section className="mt-8 rounded-2xl border border-dashed border-line px-6 py-12 text-center">
          <h2 className="text-xl font-semibold">
            {t(filtered ? 'leads.noneFound' : 'leads.none')}
          </h2>
          {filtered ? null : (
            <p className="mx-auto mt-2 max-w-md text-muted">{t('leads.noneBody')}</p>
          )}
        </section>
      )}
      <Pages
        page={page}
        total={Math.ceil(total / LEADS_PER_PAGE)}
        href={(n) => `/w/${workspaceId}/leads?${address}&page=${n}`}
      />
    </>
  );
}
