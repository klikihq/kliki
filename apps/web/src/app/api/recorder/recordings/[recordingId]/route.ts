import { discardRecording } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';

export const OPTIONS = recorderOptions;

export const DELETE = withRecorder<RouteContext<'/api/recorder/recordings/[recordingId]'>>(
  async (_request, device, context) => {
    const { recordingId } = await context.params;
    await discardRecording({ userId: device.userId, deviceId: device.id }, recordingId);
    return new Response(null, { status: 204 });
  },
);
