import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { importDemo, MAX_IMPORT_BYTES } from '@/lib/export';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';
import { requireAccess } from '@/lib/workspaces';

/** Creates a demo from an exported HTML file (the file as the body). */
export const POST = withUser<RouteContext<'/api/w/[workspaceId]/import'>>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    await requireAccess(workspaceId, user.id, 'demos.edit');
    if (!(await rateLimit(`import:${user.id}`, 20, 600))) return jsonError('rate_limited', 429);
    const bytes = await readBody(request, MAX_IMPORT_BYTES);
    const demo = await importDemo(user.id, workspaceId, new TextDecoder().decode(bytes));
    return NextResponse.json({ id: demo.id }, { status: 201 });
  },
  { changes: true },
);
