import {
  Badge,
  Button,
  buttonVariants,
  cn,
  DemosIcon,
  EmptyState,
  Input,
  PageHeader,
  RecordIcon,
  ResultsIcon,
  SearchIcon,
  Select,
  SparkIcon,
} from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LocalTime } from '@/components/form-bits';
import { aiSummary } from '@/lib/ai';
import { getT } from '@/lib/i18n';
import { DemoFilter, listDemos, shelves } from '@/lib/organise';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { DemoMenu, FolderTools, TrashedDemo } from './demo-menu';
import { ImportDemoButton, NewDemoMenu, UploadDemoButton } from './home-actions';

const badges = { draft: 'plain', published: 'live', changed: 'warning' } as const;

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
      className={cn(
        'flex h-8 items-center rounded-md px-3 text-[13px] font-medium pointer-coarse:h-10',
        view === name ? 'bg-paper text-ink shadow-xs' : 'text-muted hover:text-ink',
      )}
    >
      {t(`organise.views.${name}`)} ({count})
    </Link>
  );
  // Shown once an admin has set up AI, so nobody meets a page that can't work yet.
  const withAi = canEdit && !!(await aiSummary(workspaceId));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('home.demos')} intro={t('home.intro')}>
        {canEdit ? (
          <>
            {any ? <ImportDemoButton workspaceId={workspaceId} variant="secondary" /> : null}
            <NewDemoMenu workspaceId={workspaceId} withAi={withAi} />
          </>
        ) : null}
      </PageHeader>

      {any ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label={t('organise.where')}
            className="flex flex-wrap gap-0.5 rounded-lg bg-ink/7 p-0.5"
          >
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
            <span className="relative w-full sm:w-64">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <Input
                type="search"
                name="q"
                defaultValue={filter.search}
                placeholder={t('organise.search')}
                aria-label={t('organise.search')}
                className="pl-9"
              />
            </span>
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
            <p className="w-full text-sm text-muted">{t(`organise.about.${view}`)}</p>
          )}
        </div>
      ) : null}

      {any && !demos.length ? (
        <p className="rounded-xl border border-dashed border-ink/25 px-6 py-14 text-center text-muted">
          {t(narrowed ? 'organise.nothing' : `organise.empty.${view}`)}
        </p>
      ) : view === 'trash' && demos.length ? (
        <ul
          className="flex flex-col divide-y divide-line rounded-xl border border-line bg-paper shadow-xs"
          aria-label={t('organise.views.trash')}
        >
          {demos.map((demo) => (
            <li key={demo.id} className="flex flex-wrap items-center gap-3 p-4">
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
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('home.demos')}>
          {demos.map((demo) => (
            <li key={demo.id} className="relative">
              <Link
                href={`/w/${workspaceId}/demos/${demo.id}`}
                className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-paper shadow-xs hover:border-ink/30"
              >
                <div className="aspect-[16/10] border-b border-line bg-surface">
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
                  <span className="text-[15px] font-semibold break-words group-hover:underline">
                    {demo.title || t('editor.untitled')}
                  </span>
                  <span className="text-[13px] text-muted">
                    {t(demo.stepCount === 1 ? 'home.stepOne' : 'home.steps', {
                      count: demo.stepCount,
                    })}{' '}
                    · <LocalTime iso={demo.updatedAt} />
                  </span>
                  {demo.folder || demo.tags.length ? (
                    <span className="text-[13px] break-words text-muted">
                      {[demo.folder?.name, ...demo.tags.map((x) => `#${x}`)]
                        .filter(Boolean)
                        .join(' ')}
                    </span>
                  ) : null}
                  <span className="mt-auto flex h-10 items-end">
                    <Badge tone={badges[demo.status]}>{t(`home.status.${demo.status}`)}</Badge>
                  </span>
                </div>
              </Link>
              <Link
                href={`/w/${workspaceId}/demos/${demo.id}/results`}
                className="absolute right-13 bottom-3 flex size-9 items-center justify-center rounded-lg hover:bg-ink/5 pointer-coarse:right-15 pointer-coarse:size-11"
                aria-label={t('results.of', { title: demo.title || t('editor.untitled') })}
                title={t('results.title')}
              >
                <ResultsIcon />
              </Link>
              {canEdit ? (
                <div className="absolute right-3 bottom-3">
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
        <EmptyState
          icon={<DemosIcon />}
          title={canEdit ? t('home.emptyTitle') : t('home.emptyViewerTitle')}
          actions={
            canEdit ? (
              <>
                <Link href="/recorders" className={buttonVariants()}>
                  <RecordIcon />
                  {t('home.record')}
                </Link>
                <UploadDemoButton workspaceId={workspaceId} />
                {withAi ? (
                  <Link
                    href={`${base}/record`}
                    className={buttonVariants({ variant: 'secondary' })}
                  >
                    <SparkIcon />
                    {t('home.recordAi')}
                  </Link>
                ) : null}
                <ImportDemoButton workspaceId={workspaceId} variant="secondary" />
                {isAdmin ? (
                  <Link
                    href={`${base}/members#invite`}
                    className={buttonVariants({ variant: 'ghost' })}
                  >
                    {t('home.invite')}
                  </Link>
                ) : null}
              </>
            ) : null
          }
        >
          {canEdit ? t('home.emptyEditor') : t('home.emptyMember')}
        </EmptyState>
      )}
    </div>
  );
}
