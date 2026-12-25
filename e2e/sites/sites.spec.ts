import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type Page } from '@playwright/test';
import { admin } from '../tests/helpers';
import { sites } from './sites';

const EXTENSION = fileURLToPath(new URL('../../apps/extension/.output/e2e', import.meta.url));
const OUT = fileURLToPath(new URL('../test-results-sites/pictures/', import.meta.url));

/** How many pixels of two pictures differ clearly, in percent; and both side by side. */
async function compare(page: Page, a: string, b: string) {
  return page.evaluate(
    async ([a, b]) => {
      const load = async (data: string) =>
        createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const [x, y] = [await load(a!), await load(b!)];
      const canvas = new OffscreenCanvas(x.width * 2 + 10, x.height);
      const c = canvas.getContext('2d')!;
      c.drawImage(x, 0, 0);
      c.drawImage(y, x.width + 10, 0, x.width, x.height);
      const p = c.getImageData(0, 0, x.width, x.height).data;
      const q = c.getImageData(x.width + 10, 0, x.width, x.height).data;
      let off = 0;
      let all = 0;
      for (let i = 0; i < p.length; i += 4) {
        // The recorder's own control, bottom left, isn't in the copy.
        const at = i / 4;
        if (at % x.width < 580 && at / x.width > x.height - 90) continue;
        all += 1;
        const gap = [0, 1, 2].reduce((sum, c) => sum + Math.abs(p[i + c]! - q[i + c]!), 0);
        if (gap > 60) off += 1;
      }
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = '';
      for (const byte of bytes) text += String.fromCharCode(byte);
      return { off: (off / all) * 100, picture: btoa(text) };
    },
    [a, b],
  );
}

test('copies real websites', async ({ baseURL }) => {
  test.setTimeout(15 * 60_000);
  mkdirSync(OUT, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), 'sites-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    viewport: null,
    // The extra header of the other tests goes to every site, and some refuse it.
    extraHTTPHeaders: {},
    args: [
      '--window-size=1280,900',
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
    ],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const popup = `chrome-extension://${new URL(worker.url()).host}/popup.html`;
    const pop = await context.newPage();
    await pop.goto(popup);
    const approval = context.waitForEvent('page', (p) => !p.url().startsWith('chrome-extension'));
    await pop.getByLabel('Server address').fill(baseURL!);
    await pop.getByRole('button', { name: 'Connect' }).click();
    const approve = await approval;
    await approve.getByLabel('Email').fill(admin.email);
    await approve.getByLabel('Password').fill(admin.password);
    await approve.getByRole('button', { name: 'Sign in' }).click();
    await approve.getByRole('button', { name: 'Connect' }).click();
    await expect(pop.getByLabel('Workspace')).toBeVisible();
    await pop.close();

    const tab = await context.newPage();
    await tab.goto(`${baseURL}/api/health`);
    const id = await worker.evaluate(
      async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id,
    );
    const start = await context.newPage();
    await start.goto(`${popup}?tab=${id}`);
    await start.getByLabel('Keep recording on other sites and in new tabs').check();
    await start.getByLabel('Save the web pages themselves').check();
    // Covered text looks different in a picture and in a page.
    await start.getByLabel('Hide emails and phone numbers').uncheck();
    await start.getByLabel('Hide what I type wherever pages repeat it').uncheck();
    await start.getByRole('button', { name: 'Start recording' }).click();
    await tab.waitForTimeout(1500);
    if (!start.isClosed()) await start.close();

    const count = () =>
      worker.evaluate(
        async () =>
          ((await chrome.storage.session.get('active'))['active'] as { count: number }).count,
      );
    const shots: { name: string; picture: string }[] = [];
    for (const [name, url] of sites) {
      await tab.bringToFront();
      await tab.goto(url, { waitUntil: 'load', timeout: 45_000 }).catch(() => undefined);
      await tab.waitForTimeout(4000);
      const before = await count();
      const picture = (await tab.screenshot({ animations: 'disabled' })).toString('base64');
      await worker.evaluate(() =>
        (globalThis as unknown as { captureNow(): Promise<void> }).captureNow(),
      );
      const ok = await expect
        .poll(count, { timeout: 40_000 })
        .toBe(before + 1)
        .then(
          () => true,
          () => false,
        );
      if (ok) shots.push({ name, picture });
      else console.log(`${name}: no step was made`);
    }

    const opened = context.waitForEvent('page', (p) => p.url().includes('upload.html'));
    const end = await context.newPage();
    await end.goto(popup);
    await end.getByRole('button', { name: 'Finish' }).click();
    const upload = await opened;
    const draft = /\/demos\/[0-9a-f-]{36}$/;
    const note = upload.getByRole('link', { name: 'Open the demo' });
    await Promise.race([
      upload.waitForURL(draft, { timeout: 5 * 60_000 }),
      note.waitFor({ timeout: 5 * 60_000 }),
    ]);
    if (!draft.test(upload.url())) {
      console.log(await upload.getByRole('status').innerText());
      await note.click();
      await upload.waitForURL(draft);
    }
    await upload.goto(`${upload.url()}/preview`);
    const blank = await context.newPage();
    const rows: string[] = [];
    for (const { name, picture } of shots) {
      const frame = upload.locator('.kp-web--on iframe');
      const shown = await frame.waitFor({ timeout: 30_000 }).then(
        () => true,
        () => false,
      );
      if (shown) {
        await upload.waitForTimeout(1500);
        const data = JSON.parse((await upload.locator('#demo-player-data').textContent())!) as {
          steps: { page?: { src: string } }[];
        };
        const { src } = data.steps[shots.findIndex((s) => s.name === name)]!.page!;
        const saved = (await (await upload.request.get(src)).json()) as { problems: string[] };
        // At its own size, over everything else.
        await frame.evaluate((el: HTMLIFrameElement) => {
          for (let up = el.parentElement; up; up = up.parentElement)
            up.style.setProperty('transform', 'none');
          el.dataset['was'] = el.style.transform;
          el.style.transform = 'none';
          el.style.position = 'fixed';
          el.style.inset = '0';
          el.style.zIndex = '99999';
          document.querySelector<HTMLElement>('.kp-stage')!.style.overflow = 'visible';
          document.querySelector<HTMLElement>('.kp-web--on')!.style.overflow = 'visible';
        });
        for (const other of ['.kp-hot', '.kp-bubble', '.kp-bar'])
          await upload.locator(other).evaluate((el: HTMLElement) => (el.style.opacity = '0'));
        const copy = (await upload.screenshot({ animations: 'disabled' })).toString('base64');
        const { off, picture: both } = await compare(blank, picture, copy);
        writeFileSync(join(OUT, `${name.replace(/\W+/g, '-')}.jpg`), Buffer.from(both, 'base64'));
        rows.push(`| ${name} | ${off.toFixed(1)}% | ${saved.problems.join(', ') || '–'} |`);
        for (const other of ['.kp-bubble', '.kp-bar'])
          await upload.locator(other).evaluate((el: HTMLElement) => (el.style.opacity = ''));
      } else rows.push(`| ${name} | no page, shows its picture | |`);
      await frame
        .evaluate((el: HTMLIFrameElement) => {
          el.style.position = '';
          el.style.zIndex = '';
        })
        .catch(() => undefined);
      await upload.locator('.kp-icon[aria-label="Next"]').click();
    }
    console.log(`| Site | Pixels that differ | Marked |\n| --- | --- | --- |\n${rows.join('\n')}`);
    expect(rows.length).toBeGreaterThanOrEqual(10);
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
});
