/** Talks to the server a recorder is connected to. Used by every recorder that uploads. */
import type { RecordedStep } from '@kliki/schema';

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code);
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
let send: Fetch = (url, init) => fetch(url, init);
/** For recorders that reach the network in a way of their own. */
export function sendWith(other: Fetch) {
  send = other;
}

export async function call<T>(
  server: string,
  token: string | null,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await send(`${server}/api/recorder${path}`, {
    ...init,
    credentials: 'omit',
    redirect: 'error',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? 'failed', response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** The server address as typed, tidied; null if it isn't one we may send a token to. */
export function serverAddress(input: string): string | null {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password) return null;
  return url.origin;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const random = (size: number) => base64url(crypto.getRandomValues(new Uint8Array(size)));

/**
 * Asks the person to approve this recorder on their server and returns its token.
 * `open` shows the approval page and gives back the address it ends at.
 */
export async function connectTo(
  server: string,
  options: { name: string; redirect: string; open: (url: string) => Promise<string | undefined> },
): Promise<string> {
  // The code that comes back is worth nothing without this, and it never leaves the recorder.
  const verifier = random(32);
  const state = random(24);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL('/connect/recorder', server);
  url.search = new URLSearchParams({
    redirect: options.redirect,
    challenge: base64url(new Uint8Array(digest)),
    state,
    name: options.name,
  }).toString();
  const params = new URL((await options.open(url.href)) ?? 'about:blank').searchParams;
  const code = params.get('code');
  if (!code || params.get('state') !== state) throw new ApiError('bad_code', 400);
  const { token } = await call<{ token: string }>(server, null, '/token', {
    method: 'POST',
    body: JSON.stringify({ code, verifier }),
  });
  return token;
}

export type UploadProgress = { sent: number; total: number; waiting: boolean };
export type Upload = { id: string; server: string; workspaceId: string };
export type UploadStep = {
  details: RecordedStep;
  image: () => Promise<Blob> | Blob;
  /** The saved web page: compressed JSON, and the files it shows by their SHA-256. */
  page?: () => Promise<{ body: Blob; files: { hash: string; blob: Blob }[] } | null>;
};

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
  recording: Upload,
  steps: UploadStep[],
  token: string,
  onProgress: (progress: UploadProgress) => void,
  wait: (ms: number) => Promise<unknown> = sleep,
  /** This step's web page couldn't be stored, so it shows its picture. */
  onPageLost: (stepId: string) => void = () => {},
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

  const { received, pages } = await persist(() =>
    api<{ received: string[]; pages?: string[] }>('/recordings', {
      method: 'POST',
      body: JSON.stringify({
        id: recording.id,
        workspaceId: recording.workspaceId,
        title: (steps[0]?.details.pageTitle ?? '').slice(0, 120),
      }),
    }),
  );
  const have = new Set(received);
  /** Files first, so the page can name them. A page the server refuses costs no step. */
  async function sendPage(stepId: string, page: NonNullable<UploadStep['page']>) {
    const found = await page().catch(() => null);
    // Servers from before saved pages don't list them.
    if (!found || !pages) return false;
    const path = `/recordings/${recording.id}`;
    try {
      const { missing } = await persist(() =>
        api<{ missing: string[] }>(`${path}/files/check`, {
          method: 'POST',
          body: JSON.stringify({ hashes: found.files.map((f) => f.hash) }),
        }),
      );
      const wanted = new Set(missing);
      for (const { hash, blob } of found.files)
        if (wanted.has(hash))
          await persist(() => api(`${path}/files`, { method: 'POST', body: blob }));
      await persist(() =>
        api(`${path}/steps/${stepId}/page`, { method: 'POST', body: found.body }),
      );
      return true;
    } catch (error) {
      if (error instanceof ApiError && [404, 413, 422].includes(error.status)) return false;
      throw error;
    }
  }
  for (const { details, image, page } of steps) {
    if (!have.has(details.id)) {
      // Read outside `persist`: a picture that can't be read won't be readable later either.
      const body = await encodeStep(details, await image());
      await persist(() => api(`/recordings/${recording.id}/steps`, { method: 'POST', body }));
    }
    if (page && !pages?.includes(details.id) && !(await sendPage(details.id, page)))
      onPageLost(details.id);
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
export async function encodeStep(step: RecordedStep, image: Blob): Promise<Blob> {
  const details = new TextEncoder().encode(JSON.stringify(step));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, details.byteLength);
  return new Blob([length, details, image]);
}
