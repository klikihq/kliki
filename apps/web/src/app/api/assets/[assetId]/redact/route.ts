import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withUser } from '@/lib/api';
import { redactAsset } from '@/lib/assets';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';

const Area = z
  .object({
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    w: z.number().min(0.2).max(100),
    h: z.number().min(0.2).max(100),
  })
  .refine((a) => a.x + a.w <= 100.01 && a.y + a.h <= 100.01);
const Body = z.object({ areas: z.array(Area).min(1).max(50), mode: z.enum(['blur', 'redact']) });

/** Blurs or covers areas of an image for good. The original is deleted. */
export const POST = withUser<RouteContext<'/api/assets/[assetId]/redact'>>(
  async (request, user, context) => {
    const { assetId } = await context.params;
    if (!(await rateLimit(`redact:${user.id}`, 60, 600))) return jsonError('rate_limited', 429);
    const body = Body.parse(
      JSON.parse(new TextDecoder().decode(await readBody(request, 64 * 1024)) || 'null'),
    );
    const image = await redactAsset(user.id, assetId, body.areas, body.mode);
    return NextResponse.json(image, { headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
