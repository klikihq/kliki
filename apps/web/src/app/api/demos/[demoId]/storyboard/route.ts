import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { readJson } from '@/lib/request';
import { changeVideo, directVideo, saveVideo, videoSound } from '@/lib/storyboard';

type Context = RouteContext<'/api/demos/[demoId]/storyboard'>;
const headers = { 'Cache-Control': 'no-store' };

/** A voice recording of a video: ?sound=<id>. */
export const GET = withUser<Context>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const id = new URL(request.url).searchParams.get('sound') ?? '';
    const bytes = await videoSound(user.id, demoId, id);
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, 'Content-Type': 'audio/wav', 'X-Content-Type-Options': 'nosniff' },
    });
  },
  { changes: false },
);

/** Saves the storyboard of one language. */
export const PUT = withUser<Context>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const saved = await saveVideo(user.id, demoId, await readJson(request, 1024 * 1024));
    return NextResponse.json(saved, { headers });
  },
  { changes: true },
);

/** Asks the workspace's AI for a storyboard, or for a change of one (?change). Saves nothing. */
export const POST = withUser<Context>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const direct = new URL(request.url).searchParams.has('change') ? changeVideo : directVideo;
    const made = await direct(user.id, demoId, await readJson(request, 1024 * 1024));
    return NextResponse.json(made, { headers });
  },
  { changes: true },
);
