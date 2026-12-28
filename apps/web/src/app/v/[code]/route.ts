import { serveVideoPage } from '@/lib/video-links';

export async function GET(_request: Request, context: RouteContext<'/v/[code]'>) {
  return serveVideoPage((await context.params).code);
}
