import { videoSubtitles } from '@/lib/video-links';

export async function GET(_request: Request, context: RouteContext<'/v/[code]/subtitles'>) {
  const text = await videoSubtitles((await context.params).code);
  if (!text) return new Response('Not found', { status: 404 });
  return new Response(text, {
    headers: {
      'Content-Type': 'text/vtt; charset=utf-8',
      'Cache-Control': 'private, max-age=600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
