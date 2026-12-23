import { withUser } from '@/lib/api';
import { csvResponse } from '@/lib/csv';
import { exportLeads } from '@/lib/leads';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError } from '@/lib/request';

/** Form answers as a spreadsheet file. */
export const GET = withUser<RouteContext<'/api/w/[workspaceId]/leads'>>(
  async (request, user, context) => {
    const { workspaceId } = await context.params;
    if (!(await rateLimit(`export:${user.id}`, 30, 600))) return jsonError('rate_limited', 429);
    const query = new URL(request.url).searchParams;
    const rows = await exportLeads(user.id, workspaceId, {
      demoId: query.get('demo') || null,
      search: (query.get('q') ?? '').trim().slice(0, 200),
    });
    return csvResponse('leads.csv', rows);
  },
  { changes: false },
);
