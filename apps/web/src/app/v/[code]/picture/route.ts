import { videoPoster } from '@/lib/video-links';

export async function GET(_request: Request, context: RouteContext<'/v/[code]/picture'>) {
  const image = await videoPoster((await context.params).code);
  if (!image) return new Response('Not found', { status: 404 });
  return new Response(image as Uint8Array<ArrayBuffer>, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
