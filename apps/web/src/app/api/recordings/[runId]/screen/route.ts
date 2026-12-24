import { withUser } from '@/lib/api';
import { runScreen } from '@/lib/prompt-recording';

type Context = RouteContext<'/api/recordings/[runId]/screen'>;

/** The browser's screen, as soon as it is newer than picture `?after=`. Never stored, and only for the person who started it. */
export const GET = withUser<Context>(
  async (request, user, context) => {
    const { runId } = await context.params;
    const after = Number(new URL(request.url).searchParams.get('after') ?? 0);
    const frame = await runScreen(user.id, runId, after, request.signal);
    const headers = { 'Cache-Control': 'no-store' };
    return frame
      ? new Response(new Uint8Array(frame.jpeg), {
          headers: {
            ...headers,
            'Content-Type': 'image/jpeg',
            'X-Picture': String(frame.version),
          },
        })
      : new Response(null, { status: 204, headers });
  },
  { changes: false },
);
