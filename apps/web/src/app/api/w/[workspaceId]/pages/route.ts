import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { EDITOR_LINK_SECONDS } from '@/lib/assets';
import { signPages } from '@/lib/page-assets';
import { requireAccess } from '@/lib/workspaces';

/** Links to saved web pages and everything they show, for the editor. */
export const GET = withUser<RouteContext<'/api/w/[workspaceId]/pages'>>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    await requireAccess(workspaceId, user.id, 'demos.view');
    const ids = (new URL(request.url).searchParams.get('ids') ?? '')
      .split(',')
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
      .slice(0, 500);
    const { pages, files } = await signPages(workspaceId, ids, EDITOR_LINK_SECONDS);
    return NextResponse.json(
      { pages: Object.fromEntries(pages), files },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  },
  { changes: false },
);
