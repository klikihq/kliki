import { embedJs } from '@kliki/player/bundle';

/** Script for other sites: turns marked elements into inline, pop-up or button embeds. */
export async function GET() {
  return new Response(embedJs, {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
