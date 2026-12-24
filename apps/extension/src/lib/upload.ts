import { uploadRecording as upload, type UploadProgress } from '@kliki/capture/send';
import type { StoredRecording, StoredStep } from './types';

export type { UploadProgress };

/** Sends the recording as it is stored in this browser. */
export const uploadRecording = (
  recording: StoredRecording,
  steps: StoredStep[],
  token: string,
  onProgress: (progress: UploadProgress) => void,
  wait?: (ms: number) => Promise<unknown>,
) =>
  upload(
    recording,
    steps.map(({ image, recordingId: _, ...details }) => ({ details, image: () => image })),
    token,
    onProgress,
    wait,
  );
