import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { readJson } from '@/lib/request';
import { deleteTemplate, listTemplates, saveTemplate } from '@/lib/video-templates';

type Context = RouteContext<'/api/w/[workspaceId]/video-templates'>;
const headers = { 'Cache-Control': 'no-store' };

export const GET = withUser<Context>(
  async (_request, user, context) => {
    const templates = await listTemplates(user.id, (await context.params).workspaceId);
    return NextResponse.json({ templates }, { headers });
  },
  { changes: false },
);
export const POST = withUser<Context>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    const saved = await saveTemplate(user.id, workspaceId, await readJson(request, 1024 * 1024));
    return NextResponse.json(saved, { status: 201, headers });
  },
  { changes: true },
);
/** ?id= */
export const DELETE = withUser<Context>(
  async (request, user, context) => {
    const id = new URL(request.url).searchParams.get('id') ?? '';
    await deleteTemplate(user.id, (await context.params).workspaceId, id);
    return new Response(null, { status: 204 });
  },
  { changes: true },
);
