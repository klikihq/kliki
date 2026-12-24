import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { EDITOR_LINK_SECONDS, signAudio } from '@/lib/assets';
import { requireAccess } from '@/lib/workspaces';

/** A fresh link to one recording, to listen to it in the editor. */
export const GET = withUser<RouteContext<'/api/w/[workspaceId]/audio'>>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    await requireAccess(workspaceId, user.id, 'demos.view');
    const id = new URL(request.url).searchParams.get('id') ?? '';
    const [audio] = await signAudio(workspaceId, [id], EDITOR_LINK_SECONDS);
    return NextResponse.json(
      { audio: audio ?? null },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  },
  { changes: false },
);
