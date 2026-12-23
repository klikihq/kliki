import { servePublicDemo } from '@/lib/public-demo';

type Context = RouteContext<'/embed/[publicId]'>;

export async function GET(request: Request, context: Context) {
  return servePublicDemo(request, (await context.params).publicId, 'embed');
}

/** The password form posts here. */
export async function POST(request: Request, context: Context) {
  return servePublicDemo(request, (await context.params).publicId, 'embed');
}
