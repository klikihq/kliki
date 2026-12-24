import { expect, test } from '@playwright/test';
import { LiveScreen, openBrowser } from '@kliki/autopilot';
import { planOf, record, start, type World } from './harness';

let world: World;
test.beforeEach(async () => {
  world = await start();
});
test.afterEach(() => world.close());

test('the live view follows the page quickly and rests when nothing happens', async () => {
  const times: number[] = [];
  let quiet: unknown;
  let gone: unknown;
  const result = await record(world, {
    start: '/campaigns',
    steps: planOf([['click', 'Press Export to spreadsheet']]),
    onAsk: async (_ask, recording) => {
      recording.takeOver();
      let seen = (await recording.live.next(0, 5000))!.version;
      // Let the first pictures pass.
      for (;;) {
        const frame = await recording.live.next(seen, 700);
        if (!frame) break;
        seen = frame.version;
      }
      quiet = await recording.live.next(seen, 300);
      for (let i = 0; i < 5; i++) {
        const from = Date.now();
        const next = recording.live.next(seen, 5000);
        await recording.input({ type: 'key', key: 'Tab' });
        const frame = await next;
        expect(frame?.jpeg.subarray(0, 2).toString('hex')).toBe('ffd8');
        times.push(Date.now() - from);
        seen = frame!.version;
      }
      setTimeout(() => {
        void recording.live.next(0, 100).then((frame) => (gone = frame));
      }, 0);
      return { do: 'skip' };
    },
  });
  expect(result.end).toBe('finished');
  expect(quiet).toBeNull();
  expect(gone).toBeTruthy();
  times.sort((a, b) => a - b);
  console.log('live view, ms:', times.join(' '));
  expect(times[2]).toBeLessThan(500);
});

test('someone who watches before the first page opens sees it as soon as it does', async () => {
  const browser = await openBrowser({ sandbox: process.env.BROWSER_SANDBOX === 'on' });
  try {
    const live = new LiveScreen({ width: 640, height: 400 });
    const first = live.next(0, 5000);
    const page = await browser.newPage();
    live.follow(page);
    await page.setContent('<h1>Hello</h1>');
    expect(await first).not.toBeNull();
    // A new tab takes over the view.
    const next = await browser.newPage();
    await next.setContent('<body style="background:teal">');
    const seen = (await live.next(0, 5000))!.version;
    live.follow(next);
    expect((await live.next(seen, 5000))?.version).toBeGreaterThan(seen);
    live.stop();
  } finally {
    await browser.close();
  }
});

test('the same question asked twice counts as two', async () => {
  const ids: number[] = [];
  const result = await record(world, {
    start: '/campaigns',
    steps: planOf([['click', 'Press Export to spreadsheet']]),
    onAsk: (_ask, recording) => {
      ids.push(recording.askId);
      return ids.length < 2 ? { do: 'retry', text: 'Press Export to spreadsheet' } : { do: 'skip' };
    },
  });
  expect(result.end).toBe('finished');
  expect(result.asks[0]).toEqual(result.asks[1]);
  expect(ids).toEqual([1, 2]);
});
