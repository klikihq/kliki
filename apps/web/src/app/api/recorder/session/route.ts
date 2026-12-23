import { revokeRecorder } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';

export const OPTIONS = recorderOptions;

/** The recorder disconnects itself. */
export const DELETE = withRecorder(async (_request, device) => {
  await revokeRecorder(device.userId, device.id);
  return new Response(null, { status: 204 });
});
