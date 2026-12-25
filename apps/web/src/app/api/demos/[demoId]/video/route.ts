import { DEMO_LIMITS } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { createVideoAsset } from '@/lib/assets';
import { demoFor } from '@/lib/demos';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';

/** Uploads a clip (an MP4 file as the body, made by the editor). */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/video'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const { demo } = await demoFor(user.id, demoId, 'demos.edit');
    if (!(await rateLimit(`upload-video:${user.id}`, 120, 600)))
      return jsonError('rate_limited', 429);
    const video = await createVideoAsset(
      user.id,
      demo.workspaceId,
      await readBody(request, DEMO_LIMITS.videoBytes),
    );
    return NextResponse.json(video, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
