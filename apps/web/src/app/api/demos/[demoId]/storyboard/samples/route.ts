import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { readJson } from '@/lib/request';
import { proposeSamples } from '@/lib/video-samples';

/** Asks the workspace's AI for sample data for an empty screen. Saves nothing. */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/storyboard/samples'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const samples = await proposeSamples(user.id, demoId, await readJson(request));
    return NextResponse.json({ samples }, { headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
