import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  adminState,
  asVisitor,
  createInviteLink,
  joinWithNewAccount,
  loadStory,
  makeScreenshot,
} from './helpers';

/** The two promises about speed. The limits are the ones promised, not what a fast computer reaches. */
const FIRST_STEP_MS = 2500;
const KEY_MS = 100;

// Recording a trace slows every key down.
test.use({ trace: 'off' });

/** What Chrome's own tools call "Fast 4G". */
const FAST_4G = {
  offline: false,
  latency: 165,
  downloadThroughput: 1_012_500,
  uploadThroughput: 168_750,
};

const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 90_000 });

async function newDemo(page: Page, files: Buffer[]) {
  const { workspaceId } = loadStory();
  await page.goto(`/w/${workspaceId}`);
  await page.getByRole('button', { name: 'New demo' }).click();
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (
    await chooser
  ).setFiles(files.map((buffer, i) => ({ name: `${i}.png`, mimeType: 'image/png', buffer })));
  await expect(page.getByRole('listbox', { name: 'Steps' }).getByRole('option')).toHaveCount(
    files.length + 1,
    { timeout: 120_000 },
  );
  await saved(page);
}

async function ada(browser: Browser, scale = 1) {
  const context = await browser.newContext(
    asVisitor({
      storageState: adminState,
      deviceScaleFactor: scale,
      viewport: { width: 1440, height: 900 },
    }),
  );
  return { context, page: await context.newPage() };
}

test('a published demo shows its first step in time on fast 4G', async ({ browser }) => {
  const { context, page } = await ada(browser, 2);
  // Real screens at the size a laptop makes them: 2880 by 1800.
  const shots: Buffer[] = [];
  for (const place of ['settings', 'members', 'assistant']) {
    await page.goto(`/w/${loadStory().workspaceId}/${place}`);
    shots.push(await page.screenshot());
  }
  await newDemo(page, shots);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
  const link = page.getByRole('dialog').getByLabel('Link', { exact: true });
  await expect(link).toHaveValue(/\/d\//);
  const url = await link.inputValue();

  for (const address of [url, url.replace('/d/', '/embed/')]) {
    const times: number[] = [];
    let bytes = 0;
    for (let i = 0; i < 3; i++) {
      const visitor = await browser.newContext(
        asVisitor({ viewport: { width: 1440, height: 900 } }),
      );
      const tab = await visitor.newPage();
      const cdp = await visitor.newCDPSession(tab);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', FAST_4G);
      bytes = 0;
      cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
      await tab.goto(address, { waitUntil: 'commit' });
      times.push(
        await tab.evaluate(
          () =>
            new Promise<number>((done) => {
              const look = () => {
                const shown = [...document.images].some(
                  (i) =>
                    i.complete && i.naturalWidth > 600 && i.getBoundingClientRect().width > 300,
                );
                if (shown) requestAnimationFrame(() => done(performance.now()));
                else requestAnimationFrame(look);
              };
              look();
            }),
        ),
      );
      await visitor.close();
    }
    times.sort((a, b) => a - b);
    console.log(
      `first step ${new URL(address).pathname}: ${times.map(Math.round)} ms, ${bytes} bytes`,
    );
    expect(times[1]).toBeLessThan(FIRST_STEP_MS);
  }
  await context.close();
});

test('the editor keeps up with 100 steps and five people', async ({ browser }) => {
  test.setTimeout(400_000);
  const { context, page } = await ada(browser);
  const { workspaceId } = loadStory();
  await newDemo(page, await Promise.all(Array.from({ length: 99 }, (_, i) => makeScreenshot(i))));
  const others: { context: typeof context; page: Page }[] = [];
  for (const name of ['Ed', 'Flo', 'Gus', 'Hal'])
    others.push(
      await joinWithNewAccount(browser, await createInviteLink(page, workspaceId, 'editor'), {
        name: `${name} Fast`,
        email: `${name.toLowerCase()}.fast@example.com`,
      }),
    );
  await page.goBack();
  const all = [page, ...others.map((o) => o.page)];
  for (const p of all.slice(1)) await p.goto(page.url());
  const text = (p: Page) => p.getByLabel('What should the viewer do or notice?');
  for (const [i, p] of all.entries()) {
    await expect(p.locator('[data-live=online]')).toBeVisible({ timeout: 30_000 });
    await p
      .getByRole('listbox', { name: 'Steps' })
      .getByRole('option')
      .nth(10 + i * 15)
      .click();
    await text(p).click();
  }
  await page.evaluate(() => {
    const w = window as unknown as { keys: number[] };
    w.keys = [];
    document.addEventListener(
      'keydown',
      () => {
        const from = performance.now();
        requestAnimationFrame(() => setTimeout(() => w.keys.push(performance.now() - from)));
      },
      true,
    );
  });
  const words = 'Choose the orders you want to send, then press the button.';
  await Promise.all(all.map((p) => p.keyboard.type(words, { delay: 90 })));
  const keys = await page.evaluate(() => (window as unknown as { keys: number[] }).keys);
  keys.sort((a, b) => a - b);
  const slow = keys[Math.floor(keys.length * 0.95)]!;
  console.log(
    `keys: middle ${keys[keys.length >> 1]!.toFixed(0)} ms, slowest 5% ${slow.toFixed(0)} ms`,
  );
  expect(keys).toHaveLength(words.length);
  // Not the slowest: the five browsers here share one computer, and people don't.
  expect(keys[keys.length >> 1]).toBeLessThan(KEY_MS);
  // Everyone's words arrive at everyone.
  for (const p of all)
    await expect(p.getByText(words)).toHaveCount(all.length + 1, { timeout: 15_000 });
  await context.close();
  for (const o of others) await o.context.close();
});
