import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { aiSummary } from '@/lib/ai';
import { demoFor } from '@/lib/demos';
import { can } from '@/lib/permissions';
import { savedVideos } from '@/lib/storyboard';
import { loadWorkspace } from '@/lib/workspace-context';
import { WorkspaceError } from '@/lib/workspaces';
import { VideoStudio } from './studio';

export const metadata: Metadata = { title: 'Video studio' };

export default async function VideoPage(props: PageProps<'/w/[workspaceId]/demos/[demoId]/video'>) {
  const { workspaceId, demoId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The workspace layout shows the no-access message.
  if (!can(member.role, 'demos.edit')) notFound();
  let demo;
  try {
    ({ demo } = await demoFor(user.id, demoId, 'demos.edit'));
  } catch (error) {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  }
  if (demo.workspaceId !== workspaceId) notFound();
  const { videos, sounds } = await savedVideos(user.id, demoId);
  const ai = await aiSummary(workspaceId);
  return (
    <VideoStudio
      workspaceId={workspaceId}
      demoId={demoId}
      title={demo.title}
      saved={videos}
      sounds={sounds}
      aiRecipient={ai?.recipient ?? null}
      canManageAi={can(member.role, 'ai.manage')}
      canPublish={can(member.role, 'demos.publish')}
      canManageSpeech={can(member.role, 'speech.manage')}
    />
  );
}
