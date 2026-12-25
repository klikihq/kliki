import { NextResponse } from 'next/server';
import { withUser } from '@/lib/api';
import { AUDIO_MAX_BYTES } from '@/lib/audio';
import { jsonError, readBody } from '@/lib/request';
import { createVoice, NewVoice } from '@/lib/voices';

/** Makes a voice from sentences just read aloud: "about" as JSON, "recording" as a WAV file. */
export const POST = withUser<RouteContext<'/api/w/[workspaceId]/voices'>>(
  async (request, user, context) => {
    const body = await readBody(request, AUDIO_MAX_BYTES + 16 * 1024);
    const form = await new Response(body as BodyInit, {
      headers: { 'Content-Type': request.headers.get('content-type') ?? '' },
    })
      .formData()
      .catch(() => null);
    const recording = form?.get('recording');
    const about = form?.get('about');
    if (!(recording instanceof Blob) || typeof about !== 'string')
      return jsonError('audio_not_audio', 422);
    const voice = await createVoice(
      user.id,
      (await context.params).workspaceId,
      NewVoice.parse(JSON.parse(about)),
      new Uint8Array(await recording.arrayBuffer()),
    );
    return NextResponse.json(voice, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  },
  { changes: true },
);
