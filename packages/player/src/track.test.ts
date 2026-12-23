import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { track, wantsPrivacy } from './track';
import type { PlayerLabels } from './types';

const labels = { ask: 'May we?', askYes: 'Yes', askNo: 'No' } as PlayerLabels;
const settings = { url: '/api/t', formUrl: '/api/f', token: 'tok', ask: false };
type Body = { events: { n: number; t: string; step?: string }[]; active: number; visitor: string };
let sent: Body[];
let answer: () => Promise<Response>;
let host: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  // The test browser says it is automated, which would switch tracking off.
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
  localStorage.clear();
  sent = [];
  answer = async () => new Response(null, { status: 204 });
  vi.stubGlobal('fetch', (_: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body) as Body);
    return answer();
  });
  document.body.innerHTML = '<div id="host"></div>';
  host = document.getElementById('host')!;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sends numbered events, and repeats them until the server has them', async () => {
  answer = async () => Promise.reject(new TypeError('offline'));
  const hooks = track(settings, labels, false, host);
  hooks.event!('step_seen', 's1');
  await vi.advanceTimersByTimeAsync(100);
  answer = async () => new Response(null, { status: 204 });
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent.at(-1)!.events).toMatchObject([
    { n: 1, t: 'view' },
    { n: 2, t: 'step_seen', step: 's1' },
  ]);
  hooks.event!('finished');
  await vi.advanceTimersByTimeAsync(10);
  expect(sent.at(-1)!.events).toMatchObject([{ n: 3, t: 'finished' }]);
  expect(new Set(sent.map((s) => s.visitor)).size).toBe(1);
});

it('stops the clock after a minute without any action', async () => {
  track(settings, labels, false, host);
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(sent.at(-1)!.active).toBeGreaterThan(55_000);
  expect(sent.at(-1)!.active).toBeLessThan(65_000);
});

it('sends and stores nothing before a yes, and nothing at all after a no', async () => {
  const hooks = track({ ...settings, ask: true }, labels, false, host);
  hooks.event!('step_seen', 's1');
  await vi.advanceTimersByTimeAsync(20_000);
  expect(sent).toEqual([]);
  expect(localStorage.length).toBe(0);
  const [no] = document.querySelectorAll('button');
  no!.click();
  hooks.event!('finished');
  await vi.advanceTimersByTimeAsync(20_000);
  expect(sent).toEqual([]);
  expect(localStorage.getItem('demo-visitor')).toBeNull();

  // Asked once: the answer is remembered.
  localStorage.clear();
  track({ ...settings, ask: true }, labels, false, host);
  [...document.querySelectorAll('button')].at(-1)!.click();
  await vi.advanceTimersByTimeAsync(10);
  expect(sent).toHaveLength(1);
  document.querySelector('.kp-ask')?.remove();
  track({ ...settings, ask: true }, labels, false, host);
  expect(document.querySelector('.kp-ask')).toBeNull();
});

it('respects Do Not Track and Global Privacy Control, and skips automated browsers', () => {
  const nav = (more: object) => ({ doNotTrack: null, webdriver: false, ...more }) as Navigator;
  expect(wantsPrivacy(nav({}))).toBe(false);
  expect(wantsPrivacy(nav({ doNotTrack: '1' }))).toBe(true);
  expect(wantsPrivacy(nav({ globalPrivacyControl: true }))).toBe(true);
  expect(wantsPrivacy(nav({ webdriver: true }))).toBe(true);
});
