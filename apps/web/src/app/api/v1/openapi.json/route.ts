import { getEnv } from '@/env';
import { openApi } from '@/lib/api-server';

export const dynamic = 'force-dynamic';

/** What the API can do, for tools that read OpenAPI. The same on every server, so it's public. */
export function GET() {
  return Response.json(openApi(getEnv().APP_URL.replace(/\/$/, '')), {
    headers: { 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' },
  });
}
