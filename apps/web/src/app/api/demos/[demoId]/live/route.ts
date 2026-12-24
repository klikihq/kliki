import { signLivePass } from '@kliki/doc/server';
import { NextResponse } from 'next/server';
import { getEnv } from '@/env';
import { withUser } from '@/lib/api';
import { demoFor } from '@/lib/demos';

/** A pass for the live editing server, for this person, sign-in and demo. Valid for a minute. */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/live'>>(
  async (_request, user, context) => {
    const { demoId } = await context.params;
    await demoFor(user.id, demoId, 'demos.view');
    const pass = signLivePass(getEnv().AUTH_SECRET, {
      user: user.id,
      session: user.sessionId,
      demo: demoId,
      until: Date.now() + 60_000,
    });
    return NextResponse.json({ pass }, { headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
