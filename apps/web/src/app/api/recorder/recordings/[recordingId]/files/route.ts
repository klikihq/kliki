import { NextResponse } from 'next/server';
import { PAGE_LIMITS } from '@kliki/page';
import { addPageFile } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';
import { readBody } from '@/lib/request';

export const OPTIONS = recorderOptions;

/** One picture or font that saved web pages show. */
export const POST = withRecorder<RouteContext<'/api/recorder/recordings/[recordingId]/files'>>(
  async (request, device, context) => {
    const { recordingId } = await context.params;
    const actor = { userId: device.userId, deviceId: device.id };
    const stored = await addPageFile(
      actor,
      recordingId,
      await readBody(request, PAGE_LIMITS.fileBytes),
    );
    return NextResponse.json({ stored });
  },
);
