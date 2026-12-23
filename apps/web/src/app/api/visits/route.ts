import { TrackInput } from '@kliki/schema';
import { rateLimit } from '@/lib/rate-limit';
import { clientAddress, errorResponse, isSameOrigin, jsonError, readJson } from '@/lib/request';
import { isBot } from '@/lib/visitor';
import { recordEvents } from '@/lib/visits';

/** Events from the player on published demos. No sign-in: the page's token says what may be sent. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('cross_site', 403);
  const userAgent = request.headers.get('user-agent');
  if (isBot(userAgent)) return jsonError('not_counted', 403);
  try {
    if (!(await rateLimit(`visits:${clientAddress(request)}`, 600, 60)))
      return jsonError('rate_limited', 429);
    const input = TrackInput.parse(await readJson(request, 32 * 1024));
    return (await recordEvents(input, userAgent))
      ? new Response(null, { status: 204 })
      : jsonError('gone', 410);
  } catch (error) {
    return errorResponse(error);
  }
}
