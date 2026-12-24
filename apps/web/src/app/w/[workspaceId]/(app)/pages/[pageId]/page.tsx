import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { getEnv } from '@/env';
import { getT } from '@/lib/i18n';
import { getPage } from '@/lib/pages';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { WorkspaceError } from '@/lib/workspaces';
import { PageEditor } from './page-editor';

export const metadata: Metadata = { title: 'Page' };

export default async function EditPagePage(props: PageProps<'/w/[workspaceId]/pages/[pageId]'>) {
  const { workspaceId, pageId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The layout shows the no-access message.
  if (!can(member.role, 'demos.edit')) return <NoAccess />;
  let found;
  try {
    found = await getPage(user.id, pageId);
  } catch (error) {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  }
  if (found.workspaceId !== workspaceId) notFound();
  const t = getT();
  return (
    <div className="flex flex-col gap-6">
      <Link href={`/w/${workspaceId}/pages`} className="self-start text-sm underline">
        {t('pages.back')}
      </Link>
      <PageEditor
        id={found.id}
        initial={found.page}
        live={found.live}
        demos={found.demos}
        address={`${getEnv().APP_URL}/p/${found.publicId}`}
        hubAddress={`${getEnv().APP_URL}/embed/p/${found.publicId}`}
        scriptAddress={`${getEnv().APP_URL}/embed.js`}
        canPublish={can(member.role, 'demos.publish')}
        canDelete={can(member.role, 'demos.delete')}
      />
    </div>
  );
}
