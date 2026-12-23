import { FinishRecordingInput } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { getEnv } from '@/env';
import { finishRecording } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';
import { readJson } from '@/lib/request';

export const OPTIONS = recorderOptions;

/** All steps have arrived: make the draft and say where to edit it. */
export const POST = withRecorder<RouteContext<'/api/recorder/recordings/[recordingId]/finish'>>(
  async (request, device, context) => {
    const { recordingId } = await context.params;
    const { steps } = FinishRecordingInput.parse(await readJson(request));
    const { demoId, workspaceId } = await finishRecording(
      { userId: device.userId, deviceId: device.id },
      recordingId,
      steps,
    );
    return NextResponse.json({ url: `${getEnv().APP_URL}/w/${workspaceId}/demos/${demoId}` });
  },
);
