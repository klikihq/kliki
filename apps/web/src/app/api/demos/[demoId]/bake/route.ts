import { editKey } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withUser } from '@/lib/api';
import { demoFor, getDraft } from '@/lib/demos';
import { bakePages } from '@/lib/page-assets';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readJson } from '@/lib/request';

const Input = z.object({ step: z.string().max(100) });

/**
 * Makes the changes to a step's saved page part of the page. The editor then uses the new
 * copy; the old one and the step's picture are deleted once nothing refers to them.
 */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/bake'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    if (!(await rateLimit(`bake:${user.id}`, 60, 600))) return jsonError('rate_limited', 429);
    const { step: id } = Input.parse(await readJson(request));
    const { demo } = await demoFor(user.id, demoId, 'demos.edit');
    const { content } = await getDraft(user.id, demoId);
    const step = content.steps.find((s) => s.id === id);
    if (!step?.page) return jsonError('not_found', 404);
    const baked = await bakePages(user.id, demo.workspaceId, { ...content, steps: [step] });
    return NextResponse.json(
      { assetId: baked.steps[0]!.page!.assetId, keys: step.page.edits.map(editKey) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  },
  { changes: true },
);
