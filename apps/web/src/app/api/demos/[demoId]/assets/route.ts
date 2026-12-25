import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { createImageAsset } from '@/lib/assets';
import { demoFor } from '@/lib/demos';
import { IMAGE_LIMITS } from '@/lib/images';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';

/**
 * Uploads one screenshot (the raw file as the body). `?from=` names the picture it is a changed
 * copy of.
 */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/assets'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const { demo } = await demoFor(user.id, demoId, 'demos.edit');
    if (!(await rateLimit(`upload:${user.id}`, 300, 600))) return jsonError('rate_limited', 429);
    const bytes = await readBody(request, IMAGE_LIMITS.bytes);
    if (!bytes.byteLength) return jsonError('image_not_image', 422);
    const image = await createImageAsset(
      user.id,
      demo.workspaceId,
      bytes,
      new URL(request.url).searchParams.get('from'),
    );
    return NextResponse.json(image, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
