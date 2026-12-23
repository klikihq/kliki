import { StartRecordingInput } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { startRecording } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';
import { readJson } from '@/lib/request';

export const OPTIONS = recorderOptions;

/** Starts an upload, or says which steps of it have already arrived. */
export const POST = withRecorder(async (request, device) => {
  const input = StartRecordingInput.parse(await readJson(request));
  return NextResponse.json(
    await startRecording({ userId: device.userId, deviceId: device.id }, input),
  );
});
