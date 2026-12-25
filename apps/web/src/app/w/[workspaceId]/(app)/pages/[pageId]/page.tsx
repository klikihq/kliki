import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Back } from '@/components/back';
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
      back={<Back href={`/w/${workspaceId}/pages`}>{t('pages.back')}</Back>}
    />
  );
}
