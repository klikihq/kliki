import { servePublicPage } from '@/lib/public-page';

export async function GET(request: Request, context: RouteContext<'/p/[publicId]'>) {
  return servePublicPage(request, (await context.params).publicId, 'page');
}
