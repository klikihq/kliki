import { servePublicPage } from '@/lib/public-page';

export async function GET(request: Request, context: RouteContext<'/embed/p/[publicId]'>) {
  return servePublicPage(request, (await context.params).publicId, 'embed');
}
