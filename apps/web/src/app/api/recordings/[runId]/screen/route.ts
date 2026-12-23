import { withUser } from '@/lib/api';
import { runScreen } from '@/lib/prompt-recording';

type Context = RouteContext<'/api/recordings/[runId]/screen'>;

/** The browser's screen right now. Never stored, and only for the person who started it. */
export const GET = withUser<Context>(
  async (_request, user, context) => {
    const { runId } = await context.params;
    const image = await runScreen(user.id, runId);
    const headers = { 'Cache-Control': 'no-store' };
    return image
      ? new Response(new Uint8Array(image), {
          headers: { ...headers, 'Content-Type': 'image/jpeg' },
        })
      : new Response(null, { status: 204, headers });
  },
  { changes: false },
);
