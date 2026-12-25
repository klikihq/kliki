import { Logo } from '@kliki/brand/react';
import { Button, buttonVariants, Input, RecordIcon, Select } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LocalTime } from '@/components/form-bits';
import { aiSummary } from '@/lib/ai';
import { getT } from '@/lib/i18n';
import { DemoFilter, listDemos, shelves } from '@/lib/organise';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { DemoMenu, FolderTools, TrashedDemo } from './demo-menu';
import { ImportDemoButton, NewDemoButton } from './home-actions';

export async function generateMetadata(props: PageProps<'/w/[workspaceId]'>): Promise<Metadata> {
  const { member } = await loadWorkspace((await props.params).workspaceId);
  return { title: member?.workspace.name ?? 'Workspace' };
}

export default async function WorkspaceHome(props: PageProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  const t = getT();
  const canEdit = can(member.role, 'demos.edit');
  const isAdmin = can(member.role, 'invites.manage');
  const query = await props.searchParams;
  const asked = DemoFilter.parse({
    view: query.view,
    search: query.q,
    folder: query.folder ?? null,
    tag: query.tag,
  });
  // The trash is for those who may delete.
  const filter = asked.view === 'trash' && !canEdit ? { ...asked, view: 'open' as const } : asked;
  const { view } = filter;
  const [demos, shelf] = await Promise.all([
    listDemos(user.id, workspaceId, filter),
    shelves(user.id, workspaceId),
  ]);
  const any = shelf.open + shelf.archived + shelf.trashed > 0;
  const folder = shelf.folders.find((f) => f.id === filter.folder);
  const narrowed = !!(filter.search || filter.folder || filter.tag);
  const base = `/w/${workspaceId}`;
  const tab = (name: typeof view, href: string, count: number) => (
    <Link
      href={href}
      aria-current={view === name ? 'page' : undefined}
      className={`rounded-lg px-3 py-2 ${view === name ? 'bg-surface font-medium' : 'text-muted hover:text-ink'}`}
    >
      {t(`organise.views.${name}`)} ({count})
    </Link>
  );
  // Shown once an admin has set up AI, so nobody meets a page that can't work yet.
  const withAi = canEdit && !!(await aiSummary(workspaceId));

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-semibold tracking-tight">{member.workspace.name}</h1>
        {canEdit && any ? (
          <>
            <Link href="/recorders" className={buttonVariants({ variant: 'ghost' })}>
              <RecordIcon />
              {t('nav.recorder')}
            </Link>
            {withAi ? (
              <Link
                href={`/w/${workspaceId}/record`}
                className={buttonVariants({ variant: 'ghost' })}
              >
                {t('home.recordAi')}
              </Link>
            ) : null}
            <ImportDemoButton workspaceId={workspaceId} variant="secondary" />
            <NewDemoButton workspaceId={workspaceId} />
          </>
        ) : null}
      </div>

      {any ? (
        <div className="mt-6 flex flex-col gap-4">
          <nav aria-label={t('organise.where')} className="flex flex-wrap gap-1 text-sm">
            {tab('open', base, shelf.open)}
            {tab('archive', `${base}?view=archive`, shelf.archived)}
            {canEdit ? tab('trash', `${base}?view=trash`, shelf.trashed) : null}
          </nav>
          <form
            // Starts over with what the address says.
            key={JSON.stringify(filter)}
            action={base}
            role="search"
            className="flex flex-wrap items-center gap-2"
          >
            {view === 'open' ? null : <input type="hidden" name="view" value={view} />}
            <Input
              type="search"
              name="q"
              defaultValue={filter.search}
              placeholder={t('organise.search')}
              aria-label={t('organise.search')}
              className="w-full sm:w-64"
            />
            {shelf.folders.length ? (
              <Select
                name="folder"
                defaultValue={filter.folder ?? ''}
                aria-label={t('organise.folder')}
                className="w-auto max-w-52"
              >
                <option value="">{t('organise.anyFolder')}</option>
                {shelf.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {shelf.tags.length ? (
              <Select
                name="tag"
                defaultValue={filter.tag}
                aria-label={t('organise.tag')}
                className="w-auto max-w-52"
              >
                <option value="">{t('organise.anyTag')}</option>
                {shelf.tags.map((tag) => (
                  <option key={tag}>{tag}</option>
                ))}
              </Select>
            ) : null}
            <Button type="submit" variant="secondary">
              {t('organise.find')}
            </Button>
            {narrowed ? (
              <Link
                href={view === 'open' ? base : `${base}?view=${view}`}
                className={buttonVariants({ variant: 'ghost' })}
              >
                {t('organise.showAll')}
              </Link>
            ) : null}
            {folder && canEdit ? <FolderTools workspaceId={workspaceId} folder={folder} /> : null}
          </form>
          {view === 'open' ? null : (
            <p className="text-sm text-muted">{t(`organise.about.${view}`)}</p>
          )}
        </div>
      ) : null}

      {any && !demos.length ? (
        <p className="mt-10 text-muted">
          {t(narrowed ? 'organise.nothing' : `organise.empty.${view}`)}
        </p>
      ) : view === 'trash' && demos.length ? (
        <ul
          className="mt-6 flex flex-col divide-y divide-line border-y border-line"
          aria-label={t('organise.views.trash')}
        >
          {demos.map((demo) => (
            <li key={demo.id} className="flex flex-wrap items-center gap-3 py-4">
              <div className="mr-auto min-w-0">
                <p className="font-medium break-words">{demo.title || t('editor.untitled')}</p>
                <p className="text-sm text-muted">
                  {t('organise.goneOn')} <LocalTime iso={demo.goneAt!} />
                </p>
              </div>
              <TrashedDemo demo={{ id: demo.id, title: demo.title || t('editor.untitled') }} />
            </li>
          ))}
        </ul>
      ) : demos.length ? (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('home.demos')}>
          {demos.map((demo) => (
            <li key={demo.id} className="relative">
              <Link
                href={`/w/${workspaceId}/demos/${demo.id}`}
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-paper hover:border-ink/30"
              >
                <div className="aspect-[16/10] bg-surface">
                  {demo.cover ? (
                    // Signed, short-lived links: Next's image optimiser can't cache them.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={demo.cover.src}
                      srcSet={demo.cover.srcset}
                      sizes="(min-width: 1024px) 320px, (min-width: 640px) 50vw, 100vw"
                      alt=""
                      className="size-full object-cover object-top"
                    />
                  ) : null}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-4">
                  <span className="font-medium group-hover:underline">
                    {demo.title || t('editor.untitled')}
                  </span>
                  <span className="text-sm text-muted">
                    {t(`home.status.${demo.status}`)} ·{' '}
                    {t(demo.stepCount === 1 ? 'home.stepOne' : 'home.steps', {
                      count: demo.stepCount,
                    })}{' '}
                    · <LocalTime iso={demo.updatedAt} />
                  </span>
                  {demo.folder || demo.tags.length ? (
                    <span className="text-sm break-words text-muted">
                      {[demo.folder?.name, ...demo.tags.map((x) => `#${x}`)]
                        .filter(Boolean)
                        .join(' ')}
                    </span>
                  ) : null}
                  <span aria-hidden="true" className="h-7" />
                </div>
              </Link>
              <Link
                href={`/w/${workspaceId}/demos/${demo.id}/results`}
                className="absolute bottom-2 left-4 rounded py-1 text-sm font-medium underline"
                aria-label={t('results.of', { title: demo.title || t('editor.untitled') })}
              >
                {t('results.title')}
              </Link>
              {canEdit ? (
                <div className="absolute right-2 bottom-2">
                  <DemoMenu
                    // Fresh after a change, also by others.
                    key={`${demo.folder?.id} ${demo.tags.join()}`}
                    demo={{ ...demo, title: demo.title || t('editor.untitled') }}
                    folders={shelf.folders}
                    tags={shelf.tags}
                    archived={view === 'archive'}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <section className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <Logo variant="icon" className="h-16" />
          <h2 className="mt-6 text-xl font-semibold">
            {canEdit ? t('home.emptyTitle') : t('home.emptyViewerTitle')}
          </h2>
          <p className="mt-2 max-w-md text-muted">
            {canEdit ? t('home.emptyEditor') : t('home.emptyMember')}
          </p>
          {canEdit ? (
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <NewDemoButton workspaceId={workspaceId} />
              <ImportDemoButton workspaceId={workspaceId} variant="secondary" />
              <Link href="/recorders" className={buttonVariants({ variant: 'secondary' })}>
                <RecordIcon />
                {t('home.record')}
              </Link>
              {withAi ? (
                <Link
                  href={`/w/${workspaceId}/record`}
                  className={buttonVariants({ variant: 'secondary' })}
                >
                  {t('home.recordAi')}
                </Link>
              ) : null}
            </div>
          ) : null}
          {isAdmin ? (
            <Link
              href={`/w/${workspaceId}/members#invite`}
              className={buttonVariants({ variant: 'ghost', className: 'mt-3' })}
            >
              {t('home.invite')}
            </Link>
          ) : null}
        </section>
      )}
    </>
  );
}
