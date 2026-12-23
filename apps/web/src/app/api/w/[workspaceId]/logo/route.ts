import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { createLogoAsset } from '@/lib/assets';
import { IMAGE_LIMITS } from '@/lib/images';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';
import { setThemeLogo } from '@/lib/theme';

type Context = RouteContext<'/api/w/[workspaceId]/logo'>;

/** Sets the logo shown on demos' end screens (the image file as the body). */
export const POST = withUser<Context>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    if (!(await rateLimit(`logo:${user.id}`, 30, 600))) return jsonError('rate_limited', 429);
    const bytes = await readBody(request, IMAGE_LIMITS.bytes);
    const asset = await createLogoAsset(user.id, workspaceId, bytes);
    await setThemeLogo(user.id, workspaceId, asset.id);
    return NextResponse.json({ ok: true }, { status: 201 });
  },
  { changes: true },
);

export const DELETE = withUser<Context>(
  async (_request, user, context) => {
    const { workspaceId } = await context.params;
    await setThemeLogo(user.id, workspaceId, null);
    return NextResponse.json({ ok: true });
  },
  { changes: true },
);
