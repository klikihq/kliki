import { db } from '@kliki/db';
import { docAssetIds, docFromUpdate } from '@kliki/doc';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { features, getEnv } from '@/env';
import { EDITOR_LINK_SECONDS, signAssets } from '@/lib/assets';
import { aiSummary } from '@/lib/ai';
import { demoFor, demosToLinkTo, readDocState } from '@/lib/demos';
import { can } from '@/lib/permissions';
import { canRecordAgain } from '@/lib/prompt-recording';
import { pageScriptPath } from '@/lib/player-page';
import { listEmbedDomains, themeFor } from '@/lib/theme';
import { loadWorkspace } from '@/lib/workspace-context';
import { WorkspaceError } from '@/lib/workspaces';
import { Editor } from './editor';
import { Watch } from './watch';

export const metadata: Metadata = { title: 'Editor' };

export default async function EditorPage(props: PageProps<'/w/[workspaceId]/demos/[demoId]'>) {
  const { workspaceId, demoId } = await props.params;
  const { add } = await props.searchParams;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null; // The workspace layout shows the no-access message.

  let demo;
  try {
    ({ demo } = await demoFor(user.id, demoId, 'demos.view'));
  } catch (error) {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  }
  if (demo.workspaceId !== workspaceId) notFound();

  const state = await readDocState(user.id, demoId);
  const images = await signAssets(
    workspaceId,
    docAssetIds(docFromUpdate(state)),
    EDITOR_LINK_SECONDS,
  );
  const theme = await themeFor(workspaceId);
  // Viewers can watch the draft but not change it.
  if (!can(member.role, 'demos.edit'))
    return (
      <Watch
        pageScript={pageScriptPath}
        workspaceId={workspaceId}
        demoId={demo.id}
        initialState={Buffer.from(state).toString('base64')}
        initialImages={images}
        themeColor={theme.color}
      />
    );

  const live = demo.publishedVersionId
    ? await db.demoVersion.findUnique({
        where: { id: demo.publishedVersionId },
        select: { number: true, contentHash: true },
      })
    : null;

  const ai = await aiSummary(workspaceId);
  return (
    <Editor
      startWithVideo={add === 'video'}
      pageScript={pageScriptPath}
      workspaceId={workspaceId}
      demoId={demo.id}
      publicId={demo.publicId}
      appUrl={getEnv().APP_URL}
      initialState={Buffer.from(state).toString('base64')}
      initialImages={images}
      theme={{ color: theme.color, hotspotStyle: theme.hotspotStyle }}
      sharing={{
        published: !!live,
        liveVersion: live?.number ?? null,
        changed: !!live && live.contentHash !== demo.draftHash,
        visibility: demo.visibility,
        hasPassword: !!demo.passwordHash,
        expiresAt: demo.expiresAt?.toISOString() ?? null,
        allowedEmails: demo.allowedEmails,
        canEmail: features.email(),
      }}
      canPublish={can(member.role, 'demos.publish')}
      canDeletePeople={can(member.role, 'people.delete')}
      canDelete={can(member.role, 'demos.delete')}
      canRecordAgain={await canRecordAgain(demo.id)}
      canManageEmbed={can(member.role, 'embed.manage')}
      linkable={await demosToLinkTo(user.id, workspaceId, demo.id)}
      ai={
        ai && {
          recipient: ai.recipient,
          spent: ai.spent,
          monthlyLimit: ai.monthlyLimit,
          priced: ai.inputPrice + ai.outputPrice > 0,
        }
      }
      canManageAi={can(member.role, 'ai.manage')}
      canManageSpeech={can(member.role, 'speech.manage')}
      embedDomains={await listEmbedDomains(workspaceId)}
    />
  );
}
