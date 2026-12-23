import { playerCss, playerHash, playerJs } from '@kliki/player/bundle';

/** The player script and styles. The address contains their hash, so they are cached forever. */
export async function GET(_request: Request, context: RouteContext<'/player/[file]'>) {
  const { file } = await context.params;
  const match = /^player\.([0-9a-f]{12})\.(js|css)$/.exec(file);
  if (!match || match[1] !== playerHash) return new Response('Not found', { status: 404 });
  const js = match[2] === 'js';
  return new Response(js ? playerJs : playerCss, {
    headers: {
      'Content-Type': js ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
