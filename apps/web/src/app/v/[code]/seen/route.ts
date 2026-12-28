import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { clientAddress, errorResponse, isSameOrigin, jsonError, readJson } from '@/lib/request';
import { countVideo, VideoEvent } from '@/lib/video-links';
import { isBot } from '@/lib/visitor';

/** Counts that a shared video was opened, started or seen to its end. */
export async function POST(request: Request, context: RouteContext<'/v/[code]/seen'>) {
  if (!isSameOrigin(request)) return jsonError('cross_site', 403);
  if (isBot(request.headers.get('user-agent'))) return jsonError('not_counted', 403);
  try {
    if (!(await rateLimit(`visits:${clientAddress(request)}`, 600, 60)))
      return jsonError('rate_limited', 429);
    const { event } = z.object({ event: VideoEvent }).parse(await readJson(request, 1024));
    await countVideo((await context.params).code, event);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
