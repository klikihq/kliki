import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { ControlInput, controlRun, runState } from '@/lib/prompt-recording';
import { readJson } from '@/lib/request';

type Context = RouteContext<'/api/recordings/[runId]'>;
const NO_STORE = { 'Cache-Control': 'no-store' };

/** How the recording is going. The page asks about once a second. */
export const GET = withUser<Context>(
  async (_request, user, context) => {
    const { runId } = await context.params;
    return NextResponse.json(await runState(user.id, runId), { headers: NO_STORE });
  },
  { changes: false },
);

/** Pause, stop, an answer, or the person's own mouse and keyboard. */
export const POST = withUser<Context>(
  async (request, user, context) => {
    const { runId } = await context.params;
    await controlRun(user.id, runId, ControlInput.parse(await readJson(request)));
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  },
  { changes: true },
);
