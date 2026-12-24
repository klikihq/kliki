import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { createAudioAsset } from '@/lib/assets';
import { AUDIO_MAX_BYTES } from '@/lib/audio';
import { demoFor } from '@/lib/demos';
import { rateLimit } from '@/lib/rate-limit';
import { jsonError, readBody } from '@/lib/request';

/** Uploads the voiceover of one step (a WAV file as the body). */
export const POST = withUser<RouteContext<'/api/demos/[demoId]/audio'>>(
  async (request, user, context) => {
    const { demoId } = await context.params;
    const { demo } = await demoFor(user.id, demoId, 'demos.edit');
    if (!(await rateLimit(`upload:${user.id}`, 300, 600))) return jsonError('rate_limited', 429);
    const audio = await createAudioAsset(
      user.id,
      demo.workspaceId,
      await readBody(request, AUDIO_MAX_BYTES),
    );
    return NextResponse.json(audio, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
