import { playerCss, playerHash, playerJs } from '@kliki/player/bundle';
import { pageCss } from '@/lib/page-styles';
import { pageStylesPath } from '@/lib/public-page';

/** Scripts and styles of public pages. Each address contains a hash, so they are cached forever. */
export async function GET(_request: Request, context: RouteContext<'/player/[file]'>) {
  const { file } = await context.params;
  const files: Record<string, string> = {
    [`player.${playerHash}.js`]: playerJs,
    [`player.${playerHash}.css`]: playerCss,
    [pageStylesPath.slice('/player/'.length)]: pageCss,
  };
  const body = Object.hasOwn(files, file) ? files[file]! : null;
  if (body === null) return new Response('Not found', { status: 404 });
  return new Response(body, {
    headers: {
      'Content-Type': `text/${file.endsWith('.js') ? 'javascript' : 'css'}; charset=utf-8`,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
