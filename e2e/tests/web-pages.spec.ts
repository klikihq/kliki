import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { devices, expect, test, type FrameLocator, type Page } from '@playwright/test';
import { adminState, asVisitor, authDir, loadStory, makeScreenshot, openTab } from './helpers';

/** Demos made of saved web pages: changing them, linking them, publishing and downloading. */

const HOME = 'aaaaaaaa-0000-4000-8000-000000000001';
const REPORT = 'aaaaaaaa-0000-4000-8000-000000000002';

type Node = string | { k: number; tag: string; [key: string]: unknown };

async function demoFile(): Promise<string> {
  const logo = await makeScreenshot(1, 120, 60);
  const hash = createHash('sha256').update(logo).digest('hex');
  let k = 0;
  const el = (tag: string, attrs: Record<string, string>, ...children: Node[]): Node => ({
    k: ++k,
    tag,
    attrs,
    children,
  });
  const page = (body: Node[]) => {
    const css =
      'body{margin:0;font:16px sans-serif}header{display:flex;gap:16px;padding:12px;background:#eef}main{padding:24px;background:#fde68a;animation:come 2s both}.far{margin-top:1500px}' +
      // As real pages do: the content fades in, and the logo comes and goes forever.
      'header img{animation:blink 5s infinite}@keyframes come{from{opacity:0;transform:translateY(80px)}}@keyframes blink{0%,to{opacity:0}20%,80%{opacity:1}}';
    return {
      v: 1,
      width: 1000,
      height: 640,
      scroll: [0, 0],
      quirks: false,
      root: el('html', {}, el('head', {}, el('style', {}, css)), el('body', {}, ...body)),
      problems: ['media'],
    };
  };
  // Numbers are given from the inside out, so they are looked up by text in the test.
  const home = page([
    el(
      'header',
      {},
      el('img', { src: `file:${hash}`, alt: 'Northwind logo', width: '120', height: '60' }),
      el('a', {}, 'Reports'),
    ),
    el(
      'main',
      {},
      el('h1', {}, 'Welcome back, Dana Kowalski'),
      el('p', {}, 'Northwind has 12 open orders.'),
      el('p', { id: 'secret' }, 'Card ending 9911'),
      el('p', { class: 'far' }, 'Northwind terms, far below'),
      // None of this may survive the import.
      el('img', { src: 'x', onerror: 'window.top.hacked = 1' }),
      el('script', {}, 'window.top.hacked = 1'),
    ),
  ]);
  const report = page([
    el('main', {}, el('h1', {}, 'Northwind report'), el('p', {}, 'Sales went up.')),
  ]);
  const step = (id: string, assetId: string, caption: string) => ({
    id,
    kind: 'image',
    assetId: null,
    caption,
    hotspot: null,
    buttonText: null,
    page: { assetId },
  });
  const file = {
    kind: 'interactive-demo',
    version: 4,
    exportedAt: '2026-01-01T00:00:00.000Z',
    demo: {
      title: 'Orders tour',
      steps: [
        step('home', HOME, 'The Northwind start page'),
        step('report', REPORT, 'A report'),
        step('last', REPORT, 'The end of it'),
      ],
      end: { message: '', button: null },
      settings: { autoplay: false, autoplaySeconds: 5 },
    },
    theme: { color: '#1d4ed8', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
    images: {},
    pages: { [HOME]: home, [REPORT]: report },
    pageFiles: { [hash]: { type: 'image/png', data: logo.toString('base64') } },
  };
  return `<script type="application/json" id="demo-file">${JSON.stringify(file).replaceAll('<', '\\u003c')}</script>`;
}

const inFrame = (page: Page): FrameLocator => page.getByRole('group').frameLocator('iframe');
/** Clicks a place on the page as shown, as a person does; the frame itself takes no clicks. */
async function pick(page: Page, text: string) {
  const box = (await inFrame(page).getByText(text).boundingBox())!;
  await page.mouse.click(box.x + Math.min(20, box.width / 2), box.y + box.height / 2);
}

test.describe.configure({ mode: 'serial' });
let demoUrl = '';
let link = '';

test('changes a saved web page and links it', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(`/w/${workspaceId}`);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import file' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'orders.html',
    mimeType: 'text/html',
    buffer: Buffer.from(await demoFile()),
  });
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = page.url();
  const frame = inFrame(page);
  await expect(frame.getByRole('heading')).toHaveText('Welcome back, Dana Kowalski');
  // The picture came along, and what could run did not.
  await expect(frame.getByAltText('Northwind logo')).toHaveJSProperty('naturalWidth', 120);
  expect(await page.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined();
  await expect(frame.locator('script, [onerror]')).toHaveCount(0);

  const panel = page.getByRole('complementary');
  // Words.
  await pick(page, 'Welcome back');
  await panel.getByLabel('Text', { exact: true }).fill('Welcome back, Sam Sample');
  await expect(frame.getByRole('heading')).toHaveText('Welcome back, Sam Sample');
  // Something that nobody should see.
  await pick(page, 'Card ending');
  await panel.getByRole('button', { name: 'Hide' }).click();
  await expect(frame.getByText('Card ending')).toHaveCount(0);
  // It can be found again although it is gone from the page.
  await expect(panel.getByRole('button', { name: 'Show again' })).toBeVisible();
  // A picture.
  await panel.getByLabel('Find on this page').fill('logo');
  await panel.getByRole('button', { name: 'Northwind logo' }).click();
  await panel.getByLabel('Replace the picture').setInputFiles({
    name: 'new.png',
    mimeType: 'image/png',
    buffer: await makeScreenshot(2, 300, 150),
  });
  await expect(frame.getByAltText('Northwind logo')).toHaveJSProperty('naturalWidth', 300);
  // Text further down, found without scrolling.
  await panel.getByLabel('Find on this page').fill('far below');
  await expect(panel.getByRole('button', { name: 'Northwind terms, far below' })).toBeVisible();

  // A double click changes a text right where it stands, and Escape puts it back.
  const orders = (await frame.getByText('Northwind has 12 open orders.').boundingBox())!;
  await page.mouse.dblclick(orders.x + 20, orders.y + orders.height / 2);
  const field = page.getByLabel('New text');
  await expect(field).toHaveValue('Northwind has 12 open orders.');
  await field.fill('Northwind has 3 open orders.');
  await expect(frame.getByText('Northwind has 3 open orders.')).toBeVisible();
  await page.screenshot({ path: 'test-results/page-double-click.png' });
  await field.press('Escape');
  await expect(frame.getByText('Northwind has 12 open orders.')).toBeVisible();
  await expect(field).toHaveCount(0);

  // The hotspot sits on an element.
  await pick(page, 'Welcome back');
  await panel.getByRole('button', { name: 'Point here' }).click();
  await expect(panel.getByText('The hotspot is here')).toBeVisible();
  // A link inside the page to another step.
  await pick(page, 'Reports');
  await panel.getByRole('button', { name: 'Make it a link' }).click();
  await panel.getByLabel('A click on it leads to').selectOption('step');
  await panel
    .getByRole('combobox', { name: 'Step', exact: true })
    .selectOption({ label: '3. The end of it' });

  // One word in every step at once, in captions too, and back again with one undo.
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Find and replace' }).click();
  const dialog = page.getByRole('dialog', { name: 'Find and replace' });
  await dialog.getByLabel('Find').fill('northwind');
  await dialog.getByLabel('Replace with').fill('Acme $1');
  // Logo text, orders, terms and caption on step 1; the title on steps 2 and 3.
  await expect(dialog.getByRole('status')).toHaveText('Found: 6. Steps: 3.');
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  await expect(frame.getByText('Acme $1 has 12 open orders.')).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'What should the viewer do or notice?' }),
  ).toHaveValue('The Acme $1 start page');
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(frame.getByText('Northwind has 12 open orders.')).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'What should the viewer do or notice?' }),
  ).toHaveValue('The Northwind start page');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(frame.getByText('Acme $1 has 12 open orders.')).toBeVisible();

  await expect(page.getByRole('status').first()).toHaveText(/Saved/);
  await page.reload();
  await expect(frame.getByRole('heading')).toHaveText('Welcome back, Sam Sample');

  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Published.')).toBeVisible();
  link = await share.getByRole('textbox', { name: 'Link', exact: true }).inputValue();
  await openTab(page, 'Download');
  const download = page.waitForEvent('download');
  await share.getByRole('link', { name: 'Download', exact: true }).click();
  await (await download).saveAs(join(authDir, 'pages-export.html'));

  // In a document the pages are drawn, with the changes in them.
  await share.getByLabel('Format').selectOption({ label: 'Document (PDF)' });
  const drawn = page.waitForEvent('download');
  await share.getByRole('button', { name: 'Download', exact: true }).click();
  const pdf = readFileSync(await (await drawn).path());
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}/pages.pdf`, pdf);
  const jpeg = pdf.subarray(pdf.indexOf(Buffer.from([0xff, 0xd8, 0xff])));
  const colors = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(picture, 0, 0);
    // The header of the page, and the picture that was put into it.
    // And its main part, which fades in when the page opens.
    return [
      ctx.getImageData(1500, 20, 1, 1).data,
      ctx.getImageData(30, 30, 1, 1).data,
      ctx.getImageData(1500, 900, 1, 1).data,
    ].map((c) => [c[0]!, c[1]!, c[2]!]);
  }, jpeg.toString('base64'));
  const near = (is: number[], want: number[]) =>
    is.forEach((c, i) => expect(Math.abs(c - want[i]!)).toBeLessThan(8));
  near(colors[0]!, [238, 238, 255]);
  near(colors[1]!, [230, 247, 236]);
  near(colors[2]!, [253, 230, 138]);
  await context.close();
});

/** What people see at a place, whatever is on top there. */
async function colorAt(page: Page, x: number, y: number): Promise<number[]> {
  const shot = await page.screenshot({ clip: { x: x - 3, y: y - 3, width: 6, height: 6 } });
  return page.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const ctx = new OffscreenCanvas(6, 6).getContext('2d')!;
    ctx.drawImage(picture, 0, 0, 6, 6);
    return [...ctx.getImageData(3, 3, 1, 1).data].slice(0, 3);
  }, shot.toString('base64'));
}

/** Plays the demo and checks that hotspot and link are where their elements are. */
async function play(page: Page) {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  const frame = page.locator('.kp-web--on iframe').contentFrame();
  const heading = frame.getByRole('heading');
  await expect(heading).toHaveText('Welcome back, Sam Sample');
  await expect(frame.getByAltText('Acme $1 logo')).toHaveJSProperty('naturalWidth', 300);
  const hot = page.locator('.kp-hot');
  const [a, b] = [(await heading.boundingBox())!, (await hot.boundingBox())!];
  expect(Math.abs(a.x - b.x)).toBeLessThan(3);
  expect(Math.abs(a.y - b.y)).toBeLessThan(3);
  // It can be seen too: the page doesn't cover it.
  // The color of the workspace.
  expect(await colorAt(page, b.x + b.width / 2, b.y + b.height / 2)).toEqual([255, 90, 31]);
  // The page's own link leads past step 2.
  await page.getByRole('button', { name: 'Reports' }).click();
  await expect(page.locator('.kp-caption')).toHaveText('The end of it');
  await expect(frame.getByRole('heading')).toHaveText('Acme $1 report');
  await page.getByRole('button', { name: 'Back' }).first().click();
  await expect(page.locator('.kp-caption')).toHaveText('The Acme $1 start page');
  await hot.click();
  await expect(page.locator('.kp-caption')).toHaveText('A report');
  expect(violations).toEqual([]);
}

const ORIGINALS = ['Dana', 'Kowalski', 'ending 9911', 'Northwind'];

test('a change is made in the other steps too, once the person agrees', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(demoUrl);
  const frame = inFrame(page);
  const panel = page.getByRole('complementary');
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await steps.nth(1).click();
  const now = (await frame.getByText('Sales went up.').boundingBox())!;
  await page.mouse.dblclick(now.x + 10, now.y + now.height / 2);
  await page.getByLabel('New text').fill('Sales doubled.');
  await page.getByLabel('New text').press('Enter');
  await panel.getByRole('button', { name: 'Do the same in other steps' }).click();
  const dialog = page.getByRole('dialog', { name: 'Do the same in other steps' });
  // The start page doesn't have it.
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await expect(dialog.getByText('“Sales went up.” becomes “Sales doubled.”')).toBeVisible();
  await page.screenshot({ path: 'test-results/page-elsewhere.png' });
  await dialog.getByRole('button', { name: 'Change 1' }).click();
  await expect(page.getByText('Changed in other steps: 1.')).toBeVisible();
  await steps.nth(2).click();
  await expect(frame.getByText('Sales doubled.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(frame.getByText('Sales went up.')).toBeVisible();
  await steps.nth(1).click();
  await expect(frame.getByText('Sales doubled.')).toBeVisible();
  // Nothing left to do there once it is done: the next test expects the demo as it was.
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(frame.getByText('Sales went up.')).toBeVisible();
  await expect(page.getByRole('status').first()).toHaveText(/Saved/);
  await context.close();
});

test('viewers get the page without what was changed or hidden', async ({ browser }) => {
  const context = await browser.newContext(asVisitor());
  const page = await context.newPage();
  const bodies: Promise<string>[] = [];
  page.on('response', (r) => {
    if (/json|html/.test(r.headers()['content-type'] ?? '')) bodies.push(r.text().catch(() => ''));
  });
  await page.goto(link);
  await play(page);
  const all = (await Promise.all(bodies)).join('\n');
  expect(all).toContain('Sam Sample');
  for (const word of ORIGINALS) expect(all).not.toContain(word);
  await context.close();
});

test('a phone shows the page whole, and touch works', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ ...devices['Pixel 7'] }));
  const page = await context.newPage();
  await page.goto(link);
  const web = (await page.locator('.kp-web--on iframe').boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(web.x).toBeGreaterThanOrEqual(-1);
  expect(web.x + web.width).toBeLessThanOrEqual(width + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  await page.locator('.kp-hot').tap();
  await expect(page.locator('.kp-caption')).toHaveText('A report');
  await context.close();
});

test('the downloaded file has the pages in it and needs no network', async ({ browser }) => {
  const path = join(authDir, 'pages-export.html');
  const html = readFileSync(path, 'utf8');
  for (const word of ORIGINALS) expect(html).not.toContain(word);
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data):/.test(r.url())) requests.push(r.url());
  });
  await page.goto(`file://${path}`);
  await play(page);
  expect(requests).toEqual([]);
  await context.close();
});

test('exploring freely, and removing the originals for good', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(demoUrl);
  const panel = page.getByRole('complementary');
  await panel.getByLabel('Point out where to click').uncheck();
  await panel.getByRole('button', { name: 'Remove the originals for good' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remove the originals for good' }).click();
  await expect(page.getByText('The changes are part of the page now.')).toBeVisible();
  await expect(inFrame(page).getByRole('heading')).toHaveText('Welcome back, Sam Sample');
  await panel.getByLabel('Find on this page').fill('Dana');
  await expect(panel.getByText('Nothing found.')).toBeVisible();
  await expect(page.getByRole('status').first()).toHaveText(/Saved/);

  await page.goto(`${demoUrl}/preview`);
  const frame = page.locator('.kp-web--on iframe').contentFrame();
  await expect(frame.getByRole('heading')).toBeVisible();
  await expect(page.locator('.kp-hot')).toBeHidden();
  // The page scrolls like the real one, and its link moves along.
  const button = page.getByRole('button', { name: 'Reports' });
  const before = (await button.boundingBox())!;
  const box = (await page.locator('.kp-stage').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.wheel(0, 30);
  await expect.poll(async () => (await button.boundingBox())!.y).toBeLessThan(before.y - 5);
  await button.click();
  await expect(page.locator('.kp-caption')).toHaveText('The end of it');
  await context.close();
});

test('a part of a saved page is lit up', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(demoUrl);
  const panel = page.getByRole('complementary');
  await page.getByRole('listbox', { name: 'Steps' }).getByRole('option').nth(2).click();
  const at = (await inFrame(page).getByRole('heading').boundingBox())!;
  await page.mouse.click(at.x + 10, at.y + at.height / 2);
  await panel.getByRole('button', { name: 'Spotlight this' }).click();
  await expect(panel.getByRole('button', { name: 'The spotlight is here' })).toBeDisabled();
  await expect(page.getByRole('status').first()).toHaveText(/Saved/);

  await page.goto(`${demoUrl}/preview`);
  await page.getByRole('button', { name: 'Reports' }).click();
  await expect(page.locator('.kp-caption')).toHaveText('The end of it');
  const light = page.locator('.kp-spot');
  await expect(light).toBeVisible();
  const heading = page.locator('.kp-web--on iframe').contentFrame().getByRole('heading');
  await expect
    .poll(async () => {
      const [a, b] = [(await heading.boundingBox())!, (await light.boundingBox())!];
      return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    })
    .toBeLessThan(3);
  // The page around it is dimmed (its yellow has a red of 253), so the light isn't behind the page.
  const web = (await page.locator('.kp-web--on').boundingBox())!;
  await expect
    .poll(async () => (await colorAt(page, web.x + web.width - 40, web.y + 100))[0])
    .toBeLessThan(140);
  await page.screenshot({ path: 'test-results/page-spotlight.png' });
  await context.close();
});
