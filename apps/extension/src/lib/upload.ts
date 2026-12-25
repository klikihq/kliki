import { uploadRecording as upload, type UploadProgress } from '@kliki/capture/send';
import { readyPage } from './store';
import type { StoredRecording, StoredStep } from './types';

export type { UploadProgress };

/** Sends the recording as it is stored in this browser. */
export const uploadRecording = (
  recording: StoredRecording,
  steps: StoredStep[],
  token: string,
  onProgress: (progress: UploadProgress) => void,
  wait?: (ms: number) => Promise<unknown>,
  onPageLost?: (stepId: string) => void,
) =>
  upload(
    recording,
    steps.map(({ image, recordingId: _, ...details }) => ({
      details,
      image: () => image,
      ...(recording.pages ? { page: () => readyPage(details.id) } : {}),
    })),
    token,
    onProgress,
    wait,
    onPageLost,
  );
