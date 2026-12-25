import { Badge, buttonVariants, EmptyState, LinkIcon, PageHeader, PagesIcon } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LocalTime } from '@/components/form-bits';
import { getT } from '@/lib/i18n';
import { listPages } from '@/lib/pages';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { NewPage } from './new-page';

export const metadata: Metadata = { title: 'Pages' };

export default async function PagesPage(props: PageProps<'/w/[workspaceId]/pages'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  const t = getT();
  const pages = await listPages(user.id, workspaceId);
  const edit = can(member.role, 'demos.edit');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('pages.title')} intro={t('pages.intro')}>
        {edit && pages.length ? <NewPage workspaceId={workspaceId} /> : null}
      </PageHeader>
      {pages.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line bg-paper shadow-xs">
          {pages.map((page) => (
            <li key={page.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
              <div className="min-w-0 flex-1">
                {edit ? (
                  <Link
                    href={`/w/${workspaceId}/pages/${page.id}`}
                    className="text-sm font-semibold break-words hover:underline"
                  >
                    {page.title}
                  </Link>
                ) : (
                  <span className="text-sm font-semibold break-words">{page.title}</span>
                )}
                <p className="text-[13px] text-muted">
                  {t(`pages.kinds.${page.kind}`)} · <LocalTime iso={page.updatedAt} />
                </p>
              </div>
              <Badge tone={page.live ? 'live' : 'plain'}>
                {t(page.live ? 'pages.live' : 'pages.off')}
              </Badge>
              {page.live ? (
                <a
                  href={`/p/${page.publicId}`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                >
                  <LinkIcon />
                  {t('pages.open')}
                  <span className="sr-only">: {page.title}</span>
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<PagesIcon />}
          title={t('pages.none')}
          actions={edit ? <NewPage workspaceId={workspaceId} /> : null}
        >
          {t(edit ? 'pages.noneBody' : 'pages.noneViewer')}
        </EmptyState>
      )}
    </div>
  );
}
