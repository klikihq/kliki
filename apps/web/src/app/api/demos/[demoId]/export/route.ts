import { z } from 'zod';
import { withUser } from '@/lib/api';
import { exportDemo, exportFileName } from '@/lib/export';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError } from '@/lib/request';
import { scormPackage, scormScript, type ScormVersion } from '@/lib/scorm';

const Format = z.enum(['html', 'scorm12', 'scorm2004']).catch('html');
const scorm: Record<string, ScormVersion> = { scorm12: '1.2', scorm2004: '2004' };

/** Downloads the draft as one HTML file that plays offline, or as a package for a learning system. */
export const GET = withUser<RouteContext<'/api/demos/[demoId]/export'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    if (!(await rateLimit(`export:${user.id}`, 30, 600))) return jsonError('rate_limited', 429);
    const format = Format.parse(new URL(request.url).searchParams.get('format') ?? 'html');
    const version = scorm[format];
    const { html, title } = await exportDemo(user.id, demoId, version ? scormScript : '');
    const body = version ? scormPackage(version, { id: demoId, title, html }) : html;
    const name = exportFileName(title, version ? `${format}.zip` : 'html');
    return new Response(body, {
      headers: {
        'Content-Type': version ? 'application/zip' : 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
  { changes: false },
);
