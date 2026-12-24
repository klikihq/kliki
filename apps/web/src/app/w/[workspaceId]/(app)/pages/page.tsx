import { buttonVariants } from '@kliki/ui';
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
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-3xl font-semibold tracking-tight">{t('pages.title')}</h1>
          <p className="mt-1 text-muted">{t('pages.intro')}</p>
        </div>
        {edit && pages.length ? <NewPage workspaceId={workspaceId} /> : null}
      </div>
      {pages.length ? (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {pages.map((page) => (
            <li key={page.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
              <div className="min-w-0 flex-1">
                {edit ? (
                  <Link
                    href={`/w/${workspaceId}/pages/${page.id}`}
                    className="font-medium break-words underline"
                  >
                    {page.title}
                  </Link>
                ) : (
                  <span className="font-medium break-words">{page.title}</span>
                )}
                <p className="text-sm text-muted">
                  {t(`pages.kinds.${page.kind}`)} · {t(page.live ? 'pages.live' : 'pages.off')} ·{' '}
                  <LocalTime iso={page.updatedAt} />
                </p>
              </div>
              {page.live ? (
                <a
                  href={`/p/${page.publicId}`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                >
                  {t('pages.open')}
                  <span className="sr-only">: {page.title}</span>
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <section className="rounded-2xl border border-dashed border-line px-6 py-12 text-center">
          <h2 className="text-xl font-semibold">{t('pages.none')}</h2>
          <p className="mx-auto mt-2 mb-6 max-w-lg text-muted">
            {t(edit ? 'pages.noneBody' : 'pages.noneViewer')}
          </p>
          {edit ? <NewPage workspaceId={workspaceId} /> : null}
        </section>
      )}
    </div>
  );
}
