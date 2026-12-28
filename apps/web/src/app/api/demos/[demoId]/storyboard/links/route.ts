import { DEMO_LIMITS } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { demoFor } from '@/lib/demos';
import { IMAGE_LIMITS } from '@/lib/images';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';
import { deleteVideoLink, listVideoLinks, shareVideo } from '@/lib/video-links';

type Context = RouteContext<'/api/demos/[demoId]/storyboard/links'>;
const headers = { 'Cache-Control': 'no-store' };

export const GET = withUser<Context>(
  async (_request, user, context) => {
    const links = await listVideoLinks(user.id, (await context.params).demoId);
    return NextResponse.json({ links }, { headers });
  },
  { changes: false },
);

/** Puts a finished video on a page of its own. A form with `film`, `poster` and `about`. */
export const POST = withUser<Context>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    // Before anything large is read.
    await demoFor(user.id, demoId, 'demos.publish');
    if (!(await rateLimit(`upload-video:${user.id}`, 120, 600)))
      return jsonError('rate_limited', 429);
    const body = await readBody(request, DEMO_LIMITS.videoBytes + IMAGE_LIMITS.bytes);
    const form = await new Response(body as Uint8Array<ArrayBuffer>, {
      headers: { 'Content-Type': request.headers.get('content-type') ?? '' },
    })
      .formData()
      .catch(() => null);
    const [film, poster, about] = ['film', 'poster', 'about'].map((name) => form?.get(name));
    if (!(film instanceof Blob) || !(poster instanceof Blob) || typeof about !== 'string')
      return jsonError('invalid', 400);
    let raw: unknown;
    try {
      raw = JSON.parse(about);
    } catch {
      return jsonError('invalid', 400);
    }
    const [f, p] = await Promise.all([film.bytes(), poster.bytes()]);
    return NextResponse.json(await shareVideo(user.id, demoId, raw, f, p), {
      status: 201,
      headers,
    });
  },
  { changes: true },
);

/** ?id= */
export const DELETE = withUser<Context>(
  async (request, user, context) => {
    const id = new URL(request.url).searchParams.get('id') ?? '';
    await deleteVideoLink(user.id, (await context.params).demoId, id);
    return new Response(null, { status: 204 });
  },
  { changes: true },
);
