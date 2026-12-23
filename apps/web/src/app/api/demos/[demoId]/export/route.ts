import { withUser } from '@/lib/api';
import { exportDemo, exportFileName } from '@/lib/export';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError } from '@/lib/request';

/** Downloads the draft as one HTML file that plays offline. */
export const GET = withUser<RouteContext<'/api/demos/[demoId]/export'>>(
  async (_request, user, context) => {
    const { demoId } = await context.params;
    if (!(await rateLimit(`export:${user.id}`, 30, 600))) return jsonError('rate_limited', 429);
    const { html, title } = await exportDemo(user.id, demoId);
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exportFileName(title)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
  { changes: false },
);
