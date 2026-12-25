import { db } from '@kliki/db';
import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { demoFor } from '@/lib/demos';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readJson } from '@/lib/request';
import { SpeakInput, speakStep, speechOptions } from '@/lib/speech';

type Context = RouteContext<'/api/demos/[demoId]/speech'>;
const headers = { 'Cache-Control': 'no-store' };

/** The voices this person may use, and what was taken out of the demo with a voice. */
export const GET = withUser<Context>(
  async (_request, user, context) => {
    const { demo } = await demoFor(user.id, (await context.params).demoId, 'demos.edit');
    const [options, silenced] = await Promise.all([
      speechOptions(user.id, demo.workspaceId),
      db.asset.findMany({
        where: {
          workspaceId: demo.workspaceId,
          id: { in: demo.draftAssetIds },
          silencedAt: { not: null },
        },
        select: { id: true },
      }),
    ]);
    return NextResponse.json({ options, silenced: silenced.map((a) => a.id) }, { headers });
  },
  { changes: false },
);

/** Says one text. The editor puts the result into the demo. */
export const POST = withUser<Context>(
  async (request, user, context) => {
    if (!(await rateLimit(`speech:${user.id}`, 200, 600))) return jsonError('rate_limited', 429);
    const input = SpeakInput.parse(await readJson(request));
    const sound = await speakStep(user.id, (await context.params).demoId, input);
    return NextResponse.json(sound, { status: 201, headers });
  },
  { changes: true },
);
