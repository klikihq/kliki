import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { readJson } from '@/lib/request';
import { proposeWriting } from '@/lib/writing';

/** Asks the workspace's AI for changes to the demo's texts. Changes nothing itself. */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/writing'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const result = await proposeWriting(user.id, demoId, await readJson(request));
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
