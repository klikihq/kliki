import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { EDITOR_LINK_SECONDS, signAssets } from '@/lib/assets';
import { requireAccess } from '@/lib/workspaces';

/** Fresh links for a workspace's images, such as steps pasted from another demo. */
export const GET = withUser<RouteContext<'/api/w/[workspaceId]/assets'>>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    await requireAccess(workspaceId, user.id, 'demos.view');
    const ids = (new URL(request.url).searchParams.get('ids') ?? '')
      .split(',')
      .filter(Boolean)
      .slice(0, 500);
    const images = await signAssets(workspaceId, ids, EDITOR_LINK_SECONDS);
    return NextResponse.json({ images }, { headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: false },
);
