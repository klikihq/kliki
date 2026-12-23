import { Logo } from '@kliki/brand/react';
import { buttonVariants, RecordIcon } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LocalTime } from '@/components/form-bits';
import { aiSummary } from '@/lib/ai';
import { listDemos } from '@/lib/demos';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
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
  const demos = await listDemos(user.id, workspaceId);
  // Shown once an admin has set up AI, so nobody meets a page that can't work yet.
  const withAi = canEdit && !!(await aiSummary(workspaceId));

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-semibold tracking-tight">{member.workspace.name}</h1>
        {canEdit && demos.length ? (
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

      {demos.length ? (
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
                  <span aria-hidden="true" className="h-7" />
                </div>
              </Link>
              <Link
                href={`/w/${workspaceId}/demos/${demo.id}/results`}
                className="absolute bottom-3 left-4 rounded text-sm font-medium underline"
                aria-label={t('results.of', { title: demo.title || t('editor.untitled') })}
              >
                {t('results.title')}
              </Link>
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
