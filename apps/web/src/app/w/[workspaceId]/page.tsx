import { Logo } from '@kliki/brand/react';
import { buttonVariants } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';

export async function generateMetadata(props: PageProps<'/w/[workspaceId]'>): Promise<Metadata> {
  const { member } = await loadWorkspace((await props.params).workspaceId);
  return { title: member?.workspace.name ?? 'Workspace' };
}

export default async function WorkspaceHome(props: PageProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await props.params;
  const { member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  const t = getT();
  const isAdmin = can(member.role, 'invites.manage');

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{member.workspace.name}</h1>
      <section className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
        <Logo variant="icon" className="h-16" />
        <h2 className="mt-6 text-xl font-semibold">{t('home.emptyTitle')}</h2>
        <p className="mt-2 max-w-md text-muted">
          {isAdmin ? t('home.emptyAdmin') : t('home.emptyMember')}
        </p>
        {isAdmin ? (
          <Link
            href={`/w/${workspaceId}/members#invite`}
            className={buttonVariants({ className: 'mt-6' })}
          >
            {t('home.invite')}
          </Link>
        ) : null}
      </section>
    </>
  );
}
