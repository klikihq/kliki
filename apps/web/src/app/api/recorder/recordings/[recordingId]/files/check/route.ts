import { NextResponse } from 'next/server';
import { PAGE_LIMITS } from '@kliki/page';
import { z } from 'zod';
import { missingFiles } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';
import { readJson } from '@/lib/request';

export const OPTIONS = recorderOptions;

const Input = z.object({
  hashes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(PAGE_LIMITS.files),
});

/** Says which pictures and fonts of saved web pages still have to be sent. */
export const POST = withRecorder<
  RouteContext<'/api/recorder/recordings/[recordingId]/files/check'>
>(async (request, device, context) => {
  const { recordingId } = await context.params;
  const { hashes } = Input.parse(await readJson(request));
  const actor = { userId: device.userId, deviceId: device.id };
  return NextResponse.json({ missing: await missingFiles(actor, recordingId, hashes) });
});
