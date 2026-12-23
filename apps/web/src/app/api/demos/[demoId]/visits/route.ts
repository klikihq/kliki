import { withUser } from '@/lib/api';
import { csvResponse } from '@/lib/csv';
import { exportFileName } from '@/lib/export';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError } from '@/lib/request';
import { exportVisits, readFilter } from '@/lib/results';

/** Visits to one demo as a spreadsheet file, with the filters of the results page. */
export const GET = withUser<RouteContext<'/api/demos/[demoId]/visits'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    if (!(await rateLimit(`export:${user.id}`, 30, 600))) return jsonError('rate_limited', 429);
    const { filter } = readFilter(Object.fromEntries(new URL(request.url).searchParams));
    const { title, rows } = await exportVisits(user.id, demoId, filter);
    return csvResponse(exportFileName(title).replace(/\.html$/, '-visits.csv'), rows);
  },
  { changes: false },
);
