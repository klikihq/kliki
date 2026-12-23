import type { RecordedStep } from '@kliki/schema';
import { ApiError, call } from './api';
import type { StoredRecording, StoredStep } from './types';

export type UploadProgress = { sent: number; total: number; waiting: boolean };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Worth trying again: no connection, the server is restarting, or it asked to slow down. */
const temporary = (error: unknown) =>
  !(error instanceof ApiError) || error.status >= 500 || error.status === 429;

/**
 * Sends a recording and returns the address of the new demo. Keeps trying
 * while the server can't be reached; safe to run again from the start,
 * because the server stores each step once.
 */
export async function uploadRecording(
  recording: StoredRecording,
  steps: StoredStep[],
  token: string,
  onProgress: (progress: UploadProgress) => void,
  wait: (ms: number) => Promise<unknown> = sleep,
): Promise<string> {
  const total = steps.length;
  let sent = 0;
  const persist = async <T>(work: () => Promise<T>): Promise<T> => {
    for (let failures = 0; ; failures++) {
      try {
        const value = await work();
        onProgress({ sent, total, waiting: false });
        return value;
      } catch (error) {
        if (!temporary(error)) throw error;
        onProgress({ sent, total, waiting: true });
        await wait(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)));
      }
    }
  };
  const api = <T>(path: string, init: RequestInit) => call<T>(recording.server, token, path, init);

  const { received } = await persist(() =>
    api<{ received: string[] }>('/recordings', {
      method: 'POST',
      body: JSON.stringify({
        id: recording.id,
        workspaceId: recording.workspaceId,
        title: (steps[0]?.pageTitle ?? '').slice(0, 120),
      }),
    }),
  );
  const have = new Set(received);
  for (const step of steps) {
    if (!have.has(step.id))
      await persist(async () =>
        api(`/recordings/${recording.id}/steps`, { method: 'POST', body: await encodeStep(step) }),
      );
    sent += 1;
    onProgress({ sent, total, waiting: false });
  }
  const { url } = await persist(() =>
    api<{ url: string }>(`/recordings/${recording.id}/finish`, {
      method: 'POST',
      body: JSON.stringify({ steps: total }),
    }),
  );
  return url;
}

/** 4-byte length, the details as JSON, then the picture. */
export async function encodeStep({ image, recordingId: _, ...step }: StoredStep): Promise<Blob> {
  const details = new TextEncoder().encode(JSON.stringify(step satisfies RecordedStep));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, details.byteLength);
  return new Blob([length, details, image]);
}
