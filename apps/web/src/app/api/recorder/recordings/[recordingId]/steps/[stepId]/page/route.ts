import { PAGE_LIMITS, PageError } from '@kliki/page';
import { readPageUpload } from '@/lib/page-assets';
import { addRecordedPage } from '@/lib/recorder';
import { recorderOptions, withRecorder } from '@/lib/recorder-api';
import { jsonError, readBody } from '@/lib/request';

export const OPTIONS = recorderOptions;

/** The saved web page of a step: JSON, compressed with gzip. The step itself comes first. */
export const POST = withRecorder<
  RouteContext<'/api/recorder/recordings/[recordingId]/steps/[stepId]/page'>
>(async (request, device, context) => {
  const { recordingId, stepId } = await context.params;
  try {
    const upload = await readPageUpload(await readBody(request, PAGE_LIMITS.bytes));
    const actor = { userId: device.userId, deviceId: device.id };
    await addRecordedPage(actor, recordingId, stepId, upload);
  } catch (error) {
    if (error instanceof PageError)
      return jsonError(error.code, error.code === 'too_large' ? 413 : 422);
    throw error;
  }
  return new Response(null, { status: 204 });
});
