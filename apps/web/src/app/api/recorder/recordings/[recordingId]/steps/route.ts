import { RecordedStep } from '@kliki/schema';
import { IMAGE_LIMITS } from '@/lib/images';
import { addRecordedStep } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';
import { jsonError, readBody } from '@/lib/request';

export const OPTIONS = recorderOptions;

const MAX_DETAILS = 16 * 1024;

/** One step. Body: 4-byte big-endian length of the JSON details, the JSON, then the picture. */
export const POST = withRecorder<RouteContext<'/api/recorder/recordings/[recordingId]/steps'>>(
  async (request, device, context) => {
    const { recordingId } = await context.params;
    const body = await readBody(request, IMAGE_LIMITS.bytes + MAX_DETAILS + 4);
    if (body.byteLength < 4) return jsonError('invalid', 400);
    const length = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0);
    if (length > MAX_DETAILS || length > body.byteLength - 4) return jsonError('invalid', 400);
    let details: unknown;
    try {
      details = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + length)));
    } catch {
      return jsonError('invalid', 400);
    }
    await addRecordedStep(
      { userId: device.userId, deviceId: device.id },
      recordingId,
      RecordedStep.parse(details),
      body.subarray(4 + length),
    );
    return new Response(null, { status: 204 });
  },
);
