import { expect, test, type Page } from '@playwright/test';
import { LiveScreen, openBrowser, type Recording } from '@kliki/autopilot';
import { planOf, record, start, type World } from './harness';

let world: World;
test.beforeEach(async () => {
  world = await start();
});
test.afterEach(() => world.close());

/** For a failure seen only on GitHub's machines: did the page change without the live view noticing? */
async function explain(recording: Recording, press: number, seen: number) {
  const { page, mode } = recording as unknown as { page: Page; mode: string };
  const focus = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200));
  const last = (await recording.live.next(-1, 0))?.jpeg;
  if (last) await test.info().attach('live-view.jpg', { body: last, contentType: 'image/jpeg' });
  await test.info().attach('page.png', { body: await page.screenshot(), contentType: 'image/png' });
  // Taking a picture makes the browser draw again.
  const late = !!(await recording.live.next(seen, 1000));
  console.log('no picture:', JSON.stringify({ press, mode, focus, seen, late }));
}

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
        if (!frame) await explain(recording, i, seen);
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

test('after several quick changes the view shows how the page looks now', async () => {
  const browser = await openBrowser({ sandbox: process.env.BROWSER_SANDBOX === 'on' });
  try {
    const page = await browser.newPage();
    await page.setContent('<h1>0</h1>');
    const live = new LiveScreen({ width: 640, height: 400 });
    live.follow(page);
    await live.next(0, 5000);
    const old: number[] = [];
    for (let round = 1; round <= 10; round++) {
      // Faster than Chrome may send pictures, then nothing more.
      await page.evaluate(async (round) => {
        for (let i = 1; i <= 6; i++) {
          await new Promise(requestAnimationFrame);
          document.querySelector('h1')!.textContent = `${round}.${i}`;
        }
      }, round);
      await page.waitForTimeout(600);
      const shown = (await live.next(-1, 0))!.jpeg;
      const now = new LiveScreen({ width: 640, height: 400 });
      now.follow(page);
      if (!shown.equals((await now.next(0, 5000))!.jpeg)) old.push(round);
      now.stop();
    }
    live.stop();
    expect(old).toEqual([]);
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
