import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverAddress } from './api';
import { deleteRecording, getRecording, saveRecording, saveStep, stepsOf } from './store';
import type { StoredRecording, StoredStep } from './types';
import { encodeStep } from '@kliki/capture/send';
import { uploadRecording, type UploadProgress } from './upload';

const recording: StoredRecording = {
  id: 'r1',
  server: 'https://demos.example.com',
  workspaceId: 'w1',
  createdAt: 0,
  finished: true,
};
const step = (id: string, index: number): StoredStep => ({
  id,
  index,
  recordingId: 'r1',
  action: 'click',
  click: { x: 1, y: 2 },
  box: null,
  label: 'Save',
  role: 'button',
  pageTitle: 'Page',
  viewport: { width: 100, height: 100, scale: 1 },
  caption: 'Click Save.',
  uncertain: false,
  image: new Blob(['picture']),
});
const steps = [step('a', 0), step('b', 1), step('c', 2)];
const json = (body: unknown, status = 200) => Response.json(body, { status });
const noWait = () => Promise.resolve();

/** A pretend server: answers from `script` first, then normally. */
function server(script: (Response | Error)[] = [], received: string[] = []) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    // Nothing that only matters in this browser is sent.
    if (init.body instanceof Blob) expect(await init.body.text()).not.toContain('recordingId');
    calls.push(`${init.method} ${new URL(url).pathname.replace('/api/recorder', '')}`);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer token');
    const next = script.shift();
    if (next instanceof Error) return Promise.reject(next);
    if (next) return Promise.resolve(next);
    if (url.endsWith('/recordings')) return Promise.resolve(json({ received }));
    if (url.endsWith('/finish')) return Promise.resolve(json({ url: 'https://x/demo' }));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('uploadRecording', () => {
  it('sends every step, then finishes', async () => {
    const calls = server();
    const seen: UploadProgress[] = [];
    const url = await uploadRecording(recording, steps, 'token', (p) => seen.push(p), noWait);
    expect(url).toBe('https://x/demo');
    expect(calls).toEqual([
      'POST /recordings',
      'POST /recordings/r1/steps',
      'POST /recordings/r1/steps',
      'POST /recordings/r1/steps',
      'POST /recordings/r1/finish',
    ]);
    expect(seen.at(-1)).toEqual({ sent: 3, total: 3, waiting: false });
  });

  it('skips steps the server already has', async () => {
    const calls = server([], ['a', 'b']);
    await uploadRecording(recording, steps, 'token', () => {}, noWait);
    expect(calls.filter((c) => c.endsWith('/steps'))).toHaveLength(1);
  });

  it('keeps trying through lost connections, restarts and rate limits', async () => {
    server([new TypeError('Failed to fetch'), json({}, 502), json({ error: 'rate_limited' }, 429)]);
    const waits: number[] = [];
    const url = await uploadRecording(
      recording,
      steps,
      'token',
      () => {},
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(url).toBe('https://x/demo');
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it('stops when trying again cannot help', async () => {
    const calls = server([json({ error: 'signed_out' }, 401)]);
    await expect(uploadRecording(recording, steps, 'token', () => {}, noWait)).rejects.toThrow(
      'signed_out',
    );
    expect(calls).toHaveLength(1);
  });
});

it('packs a step as length, details, picture', async () => {
  const { image, recordingId: _, ...sent } = steps[0]!;
  const bytes = new Uint8Array(await (await encodeStep(sent, image)).arrayBuffer());
  const length = new DataView(bytes.buffer).getUint32(0);
  const details = JSON.parse(new TextDecoder().decode(bytes.slice(4, 4 + length))) as object;
  expect(details).toMatchObject({ id: 'a', label: 'Save' });
  expect(new TextDecoder().decode(bytes.slice(4 + length))).toBe('picture');
});

describe('serverAddress', () => {
  it('accepts https, and http only on this computer', () => {
    expect(serverAddress('demos.example.com')).toBe('https://demos.example.com');
    expect(serverAddress(' https://demos.example.com/w/1?x ')).toBe('https://demos.example.com');
    expect(serverAddress('http://localhost:3000')).toBe('http://localhost:3000');
    expect(serverAddress('http://127.0.0.1:3000/')).toBe('http://127.0.0.1:3000');
  });
  it('refuses addresses a token must not go to', () => {
    for (const bad of [
      'http://demos.example.com',
      'http://localhost.example.com',
      'https://user:pass@example.com',
      'javascript:alert(1)',
      'ftp://example.com',
      '',
    ])
      expect(serverAddress(bad), bad).toBeNull();
  });
});

it('keeps steps in order and removes everything with the recording', async () => {
  await saveRecording(recording);
  for (const s of [steps[2]!, steps[0]!, steps[1]!]) await saveStep(s);
  expect((await stepsOf('r1')).map((s) => s.id)).toEqual(['a', 'b', 'c']);
  await deleteRecording('r1');
  expect(await stepsOf('r1')).toEqual([]);
  expect(await getRecording('r1')).toBeUndefined();
});
