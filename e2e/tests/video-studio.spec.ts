import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import { FAKE_SPEECH_KEY, startFakeSpeech } from '@kliki/sample-app/fake-speech';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { adminState, asVisitor, makeScreenshot, openTab } from './helpers';

/** Product videos: the storyboard, the AI director, the voice, and the files that come out. */
test.skip(!!process.env.E2E_BASE_URL, 'Needs a server that may reach the stand-ins.');
const BASE = 'http://127.0.0.1:3101';
test.describe.configure({ mode: 'serial', timeout: 120_000 });

let ai: Awaited<ReturnType<typeof startFakeAi>>;
let speech: Awaited<ReturnType<typeof startFakeSpeech>>;
let workspace = '';
let demoUrl = '';

test.beforeAll(async () => {
  [ai, speech] = await Promise.all([startFakeAi(), startFakeSpeech()]);
});
test.afterAll(() => Promise.all([ai.close(), speech.close()]));

async function admin(browser: Browser) {
  const context = await browser.newContext(
    asVisitor({
      storageState: adminState,
      baseURL: BASE,
      viewport: { width: 1360, height: 860 },
      acceptDownloads: true,
    }),
  );
  return { context, page: await context.newPage() };
}
const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
const scenes = (page: Page) =>
  page.getByRole('list', { name: 'Scenes', exact: true }).getByRole('listitem');
const clock = (page: Page) => page.getByRole('slider', { name: 'Position in the video' });

type Node = string | { k: number; tag: string; [key: string]: unknown };

/** Two saved pages of a small order system, one with a word typed into the search. */
function demoFile(): string {
  const page = (typed: string) => {
    let k = 0;
    const el = (tag: string, attrs: Record<string, string>, ...children: Node[]): Node => ({
      k: ++k,
      tag,
      attrs,
      children,
    });
    const tile = (name: string, value: string) =>
      el('section', { class: 'tile' }, el('p', {}, name), el('strong', {}, value));
    const css =
      'body{margin:0;font:15px sans-serif;color:#0f172a;background:#f1f5f9}header{padding:16px 32px;background:#fff;border-bottom:1px solid #e2e8f0}main{padding:32px}.tiles{display:flex;gap:20px;margin:24px 0}.tile{flex:1;background:#fff;border-radius:12px;padding:20px}.tile p{margin:0 0 8px;color:#64748b}.tile strong{font-size:34px}input{font:16px sans-serif;padding:12px;width:360px;border:1px solid #cbd5e1;border-radius:8px}';
    const search = el('input', { value: typed, placeholder: 'Search orders' });
    const body = el(
      'body',
      {},
      el('header', {}, el('b', {}, 'Northwind orders')),
      el(
        'main',
        {},
        search,
        el(
          'div',
          { class: 'tiles' },
          tile('Orders this month', '1,284'),
          tile('On time', '98%'),
          tile('Late', '3'),
        ),
        el('p', {}, 'Everything is where it should be.'),
      ),
    );
    return {
      saved: {
        v: 1,
        width: 1280,
        height: 800,
        scroll: [0, 0],
        quirks: false,
        root: el('html', {}, el('head', {}, el('style', {}, css)), body),
        problems: [],
      },
      search: (search as { k: number }).k,
    };
  };
  const [HOME, FOUND] = [1, 2].map((n) => `bbbbbbbb-0000-4000-8000-00000000000${n}`) as [
    string,
    string,
  ];
  const [home, found] = [page(''), page('Hamburg')];
  const step = (id: string, assetId: string, caption: string, k: number | null) => ({
    id,
    kind: 'image',
    assetId: null,
    caption,
    hotspot: k === null ? null : { x: 2.5, y: 10, w: 30, h: 6, style: 'pulse', side: 'auto', k },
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
        step('home', HOME, 'Type a city to find its orders', home.search),
        step('found', FOUND, 'All orders of the city are here', null),
        step('last', HOME, 'Clear the search to see all again', null),
      ],
      end: {
        message: 'That is all it takes',
        button: { text: 'Start now', url: 'https://example.com/start' },
      },
      settings: { autoplay: false, autoplaySeconds: 5 },
    },
    theme: { color: '#4f46e5', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
    images: {},
    pages: { [HOME]: home.saved, [FOUND]: found.saved },
    pageFiles: {},
  };
  return `<script type="application/json" id="demo-file">${JSON.stringify(file).replaceAll('<', '\\u003c')}</script>`;
}

/** What is in a video file, as a browser plays it. */
async function watch(page: Page, file: Buffer, times: number[]) {
  return page.evaluate(
    async ({ data, times }) => {
      const film = document.createElement('video');
      film.muted = true;
      film.src = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'video/mp4' }),
      );
      await new Promise((resolve, reject) => {
        film.onloadeddata = resolve;
        film.onerror = () => reject(new Error('unreadable'));
      });
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [32, 18];
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const light: number[] = [];
      for (const time of times) {
        film.currentTime = Math.min(time, film.duration - 0.05);
        await new Promise((resolve) => (film.onseeked = resolve));
        ctx.drawImage(film, 0, 0, 32, 18);
        const { data } = ctx.getImageData(0, 0, 32, 18);
        light.push(data.reduce((n, v, i) => (i % 4 < 3 ? n + v : n), 0) / (32 * 18 * 3));
      }
      const sound = await new OfflineAudioContext(1, 1, 48_000)
        .decodeAudioData(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer)
        .then(
          (s) => s.getChannelData(0).reduce((n, v) => Math.max(n, Math.abs(v)), 0),
          () => null,
        );
      return { size: [film.videoWidth, film.videoHeight], seconds: film.duration, light, sound };
    },
    { data: file.toString('base64'), times },
  );
}

async function download(page: Page, button: string) {
  const waiting = page.waitForEvent('download', { timeout: 110_000 });
  await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click();
  const file = await waiting;
  if (process.env.SHOT) await file.saveAs(`${process.env.SHOT}/${file.suggestedFilename()}`);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

test('a demo has a video at once, and its scenes can be changed', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto('/workspaces/new');
  await page.getByLabel('Workspace name').fill('Filmmakers');
  await page.getByRole('button', { name: /create/i }).click();
  await page.waitForURL(/\/w\/[^/]+$/);
  workspace = new URL(page.url()).pathname;
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import file' }).click();
  await (
    await chooser
  ).setFiles({ name: 'orders.html', mimeType: 'text/html', buffer: Buffer.from(demoFile()) });
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = page.url();

  await page
    .getByRole('button', { name: 'Share' })
    .or(page.getByRole('button', { name: 'Publish' }))
    .click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await openTab(page, 'Download');
  await share.getByLabel('Format').selectOption({ label: 'Product video (MP4)' });
  await share.getByRole('button', { name: 'Open the video studio' }).click();
  await expect(page).toHaveURL(/\/video$/);

  // Title, three screens, end.
  await expect(scenes(page)).toHaveCount(5);
  await expect(page.locator('canvas')).toBeVisible();
  await scenes(page).nth(1).getByRole('button').first().click();
  await expect(clock(page)).not.toHaveValue('0');
  const words = page.getByLabel('Words');
  await expect(words).toHaveValue('Type a city to find its orders');
  await words.fill('Find *any* order');
  await saved(page);
  // A word was typed there. Another one can be typed in the video.
  await expect(page.getByLabel('How it is shown')).toHaveValue('type');
  await page.getByLabel('What is typed').fill('Rotterdam');
  await saved(page);
  await page.screenshot({ path: 'test-results/video-scenes.png' });

  // The three tiles were found on the page. Two of them are enough here.
  await scenes(page).nth(2).getByRole('button').first().click();
  await expect(page.getByLabel('How it is shown')).toHaveValue('cards');
  await expect(page.getByText('Steps out: Orders this month, On time, Late.')).toBeVisible();
  await page.getByRole('button', { name: 'Choose on the screen' }).click();
  const pick = page.getByRole('dialog', { name: 'Which parts should step out?' });
  await expect(pick.getByRole('listitem')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/video-pick.png' });
  const inDialog = await new AxeBuilder({ page }).analyze();
  expect(inDialog.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  await pick.getByRole('button', { name: 'Remove Late' }).click();
  // The first tile, on the picture itself.
  const picture = (await pick.getByRole('img').boundingBox())!;
  const tile = { x: picture.width * 0.15, y: picture.height * 0.27 };
  await pick.getByRole('img').click({ position: tile });
  await expect(pick.getByRole('listitem')).toHaveCount(1);
  await pick.getByRole('img').click({ position: tile });
  await expect(pick.getByRole('listitem')).toHaveCount(2);
  await pick.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Steps out: On time, Orders this month.')).toBeVisible();
  await page.getByRole('button', { name: 'Use the names as words' }).click();
  await expect(page.getByLabel('Words')).toHaveValue('On time. Orders this month.');
  await saved(page);

  // Another shape, and back again with undo.
  await openTab(page, 'Look');
  await page
    .getByLabel('Shape')
    .selectOption({ label: 'Upright (9:16), for Reels, Shorts and stories' });
  await expect
    .poll(async () => {
      const box = (await page.locator('canvas').boundingBox())!;
      return box.height > box.width;
    })
    .toBe(true);
  await page.screenshot({ path: 'test-results/video-tall.png' });
  await page.getByRole('button', { name: 'Undo' }).click();
  await saved(page);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);

  // Everything fits on a small phone.
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: 'test-results/video-phone.png', fullPage: true });
  await page.setViewportSize({ width: 1360, height: 860 });

  // It was kept.
  await page.reload();
  await expect(scenes(page).nth(1)).toContainText('Find any order');
  await expect(scenes(page).nth(1)).toContainText('Typing and sending');
  await openTab(page, 'Look');
  await expect(page.getByLabel('Shape')).toHaveValue('wide');
  await context.close();
});

test('two people cannot overwrite each other', async ({ browser }) => {
  const [a, b] = [await admin(browser), await admin(browser)];
  for (const { page } of [a, b]) {
    await page.goto(`${demoUrl}/video`);
    await scenes(page).first().getByRole('button').first().click();
  }
  await a.page.getByLabel('Words').fill('From one');
  await saved(a.page);
  await b.page.getByLabel('Words').fill('From another');
  await expect(b.page.getByText(/Somebody else has changed this video/)).toBeVisible();
  await Promise.all([
    b.page
      .waitForEvent('dialog')
      .then((d) => d.accept())
      .catch(() => undefined),
    b.page.getByRole('button', { name: 'Load the latest version' }).click(),
  ]);
  await expect(scenes(b.page).first()).toContainText('From one');
  await Promise.all([a.context.close(), b.context.close()]);
});

test('AI proposes a short video, without numbers it made up', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(`${demoUrl}/video`);
  const choose = async () => {
    await page.getByRole('button', { name: 'New storyboard' }).click();
    await page.getByRole('menuitem', { name: 'Video with AI' }).click();
  };
  await choose();
  await page.getByRole('link', { name: 'Set up AI' }).click();
  const section = page.getByRole('region', { name: 'AI', exact: true });
  await section.getByLabel('Provider').selectOption('custom');
  await section.getByLabel('Address').fill(ai.url);
  await section.getByLabel('Model').fill('stand-in');
  await section.getByLabel('Price per million input tokens').fill('1');
  await section.getByLabel('Price per million output tokens').fill('5');
  await section.getByLabel('API key').fill(FAKE_KEY);
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('It works. Settings saved.')).toBeVisible();

  await page.goto(`${demoUrl}/video`);
  await choose();
  const dialog = page.getByRole('dialog', { name: 'Video with AI' });
  await expect(dialog.getByText(/are sent to 127\.0\.0\.1/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Write the storyboard' }).click();
  await expect(page.getByText('Here is a first version. Change what you like.')).toBeVisible();
  await expect(scenes(page).first()).toContainText('Orders without the paperwork');
  // A number that stands on the page may be used. 98,765 and 73 are nowhere.
  await expect(scenes(page).nth(1)).toContainText('1,284');
  await expect(scenes(page).nth(2)).not.toContainText('98,765');
  await expect(scenes(page).nth(2)).not.toContainText('73');
  await saved(page);
  await page.screenshot({ path: 'test-results/video-launch.png' });

  // Another way to begin.
  await page.getByRole('button', { name: 'Still typing orders?' }).click();
  await expect(scenes(page).first()).toContainText('Still typing orders?');

  // Only what was asked for changes, and undo brings the old one back.
  const count = await scenes(page).count();
  await page.getByLabel('Tell AI what to change', { exact: true }).fill('Remove the second scene');
  await page.getByRole('button', { name: 'Change it' }).click();
  await expect(scenes(page)).toHaveCount(count - 1);
  await expect(scenes(page).first()).toContainText('Still typing orders?');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(scenes(page)).toHaveCount(count);

  // One scene: parts that are on the screen come out, and the others are named.
  await scenes(page).nth(1).getByRole('button').first().click();
  await page
    .getByLabel('Tell AI what to change in this scene')
    .fill('Bring out Late, On time and Pipeline');
  await scenes(page).nth(1).getByRole('button', { name: 'Change it' }).click();
  await expect(page.getByText('Steps out: Late, On time.')).toBeVisible();
  await expect(page.getByText(/Not found on any screen: Pipeline\./)).toBeVisible();
  await expect(scenes(page).first()).toContainText('Still typing orders?');

  // Invented data, only in this video and only after a look at it.
  await page.getByRole('button', { name: 'Fill with sample data' }).click();
  const fill = page.getByRole('dialog', { name: 'Fill an empty screen' });
  await fill.getByRole('button', { name: 'Suggest data' }).click();
  await expect(fill.getByRole('img', { name: 'The screen with sample data' })).toBeVisible();
  await page.screenshot({ path: 'test-results/video-samples.png' });
  await fill.getByRole('button', { name: 'Use it in the video' }).click();
  await expect(page.getByRole('button', { name: 'Change the sample data' })).toBeVisible();
  await saved(page);
  await context.close();
});

test('style, new scenes, a template and the timeline', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(`${demoUrl}/video`);
  await expect(scenes(page).first()).toBeVisible();
  const before = await scenes(page).count();
  const add = async (kind: string) => {
    await page.getByRole('button', { name: 'Add a scene' }).click();
    await page.getByRole('menuitem', { name: kind, exact: true }).click();
  };
  await add('Before and after');
  await expect(page.getByLabel('Name of the first screen')).toHaveValue('Before');
  await page.getByLabel('Words', { exact: true }).fill('From this to that');
  await page.screenshot({ path: 'test-results/video-compare.png' });
  await add('Logos of customers');
  await page.getByLabel('Add logos').setInputFiles({
    name: 'acme.png',
    mimeType: 'image/png',
    buffer: await makeScreenshot(3, 200, 80),
  });
  await expect(page.getByRole('img', { name: 'Picture 1' })).toBeVisible();
  await add('Features');
  await page.getByLabel('Feature 1', { exact: true }).fill('Fast');
  await page.getByLabel('A line about feature 1').fill('Found in a second');
  await page.getByRole('button', { name: 'Remove feature 3' }).click();
  await add('Customer quote');
  await page.getByLabel('What they said').fill('It just works');
  await expect(scenes(page)).toHaveCount(before + 4);

  await page.getByRole('button', { name: 'Show the timeline' }).click();
  const length = page.getByRole('slider', { name: 'Length of scene 1' });
  const was = Number(await length.getAttribute('aria-valuenow'));
  await length.focus();
  for (let n = 0; n < 4; n++) await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => Number(await length.getAttribute('aria-valuenow')))
    .toBeGreaterThan(was + 1);
  await page.screenshot({ path: 'test-results/video-timeline.png' });

  await openTab(page, 'Look');
  await page.getByLabel('Style').selectOption('playful');
  await page.getByLabel('Name for a new template').fill('House style');
  await page.getByRole('button', { name: 'Save this video as a template' }).click();
  await expect(page.getByText(/Saved\. It is there for every demo/)).toBeVisible();
  await page.getByLabel('Style').selectOption('minimal');
  await page.getByRole('button', { name: 'Use it' }).click();
  await expect(page.getByLabel('Style')).toHaveValue('playful');
  await page.screenshot({ path: 'test-results/video-look.png' });
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1360, height: 860 });

  // A new storyboard for the tests after this one.
  await page.getByRole('button', { name: 'New storyboard' }).click();
  await page.getByRole('menuitem', { name: 'Video with AI' }).click();
  await page.getByRole('button', { name: 'Write the storyboard' }).click();
  await expect(page.getByText('Here is a first version. Change what you like.')).toBeVisible();
  await openTab(page, 'Scenes');
  await expect(scenes(page)).toHaveCount(5);
  await openTab(page, 'Look');
  await page.getByLabel('Style').selectOption('cinematic');
  await saved(page);
  await context.close();
});

test('the video is spoken, made and downloaded', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(`${workspace}/settings/speech`);
  const section = page.getByRole('region', { name: 'Speech' });
  await section.getByLabel('Provider').selectOption('openai');
  await section.getByLabel('Address', { exact: true }).fill(speech.openaiUrl);
  await section.getByLabel('API key').fill(FAKE_SPEECH_KEY);
  await section.getByLabel('Model', { exact: true }).fill('hum-1');
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('It works. Settings saved.')).toBeVisible();

  await page.goto(`${demoUrl}/video`);
  // Three scenes are enough for a test: the title, one screen, the end.
  await expect(scenes(page)).toHaveCount(5);
  for (let n = 0; n < 2; n++) {
    await scenes(page).nth(2).getByRole('button').first().click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
  }
  // Short, as computers without a graphics card draw only a few pictures a second.
  for (const n of [0, 1, 2]) {
    await scenes(page).nth(n).getByRole('button').first().click();
    await page.getByLabel('Seconds').fill('1');
  }
  await openTab(page, 'Sound');
  await page.getByRole('button', { name: 'Speak 3 scenes' }).click();
  await expect(page.getByText('Every scene with words is spoken.')).toBeVisible();
  await saved(page);
  // Somebody in the corner, from a file.
  await page.getByLabel('Film', { exact: true }).setInputFiles('../apps/web/test/clip.mp4');
  await expect(page.getByText(/^clip\.mp4, \d+ seconds$/)).toBeVisible();
  await page.screenshot({ path: 'test-results/video-sound.png' });

  const total = Number(await clock(page).getAttribute('max'));
  await clock(page).press('Home');
  await expect(clock(page)).toHaveValue('0');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => Number(await clock(page).inputValue())).toBeGreaterThan(0.5);

  await page.getByRole('button', { name: 'Make video' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make the video' });
  await dialog.getByLabel('Quality').selectOption('small');
  const film = await download(page, 'Make it');
  expect(film.name).toBe('Orders tour.mp4');
  await expect(dialog.getByText('Done. The file is in your downloads.')).toBeVisible();
  // The file says that the voice is AI.
  expect(film.bytes.includes('AI-generated voice')).toBe(true);
  const seen = await watch(page, film.bytes, [0.1, total / 2]);
  expect(seen.size).toEqual([1280, 720]);
  expect(Math.abs(seen.seconds - total)).toBeLessThan(0.2);
  expect(seen.sound).toBeGreaterThan(0.05);
  // The middle shows a light page on a dark background.
  expect(seen.light[1]!).toBeGreaterThan(seen.light[0]! + 10);

  await dialog.getByLabel('What to make').selectOption('picture');
  const picture = await download(page, 'Make it');
  expect(picture.name).toBe('Orders tour.jpg');
  expect(picture.bytes.subarray(0, 2).toString('hex')).toBe('ffd8');
  await context.close();
});

test('a silent loop, and one video for each person', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(`${demoUrl}/video`);
  await openTab(page, 'Scenes');
  await scenes(page).nth(1).getByRole('button').first().click();
  await page.getByLabel('Seconds').fill('2');
  await page.getByRole('button', { name: 'Make video' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make the video' });
  await dialog.getByLabel('What to make').selectOption('loop');
  await dialog.getByLabel('Quality').selectOption('small');
  const loop = await download(page, 'Make it');
  expect(loop.name).toBe('Orders tour-loop.mp4');
  const seen = await watch(page, loop.bytes, [0, 1000]);
  expect(seen.sound).toBeNull();
  // It ends where it starts.
  expect(Math.abs(seen.light[0]! - seen.light[1]!)).toBeLessThan(6);
  await dialog.getByRole('button', { name: 'Close' }).click();

  await openTab(page, 'People');
  await page.getByRole('button', { name: 'Add a line for them to the title' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Eva');
  await page.getByLabel('Company', { exact: true }).fill('Acme');
  await page.getByLabel('Their logo').setInputFiles({
    name: 'acme.png',
    mimeType: 'image/png',
    buffer: await makeScreenshot(3, 200, 80),
  });
  await expect(page.getByRole('button', { name: 'Remove the logo' })).toBeVisible();
  await page.screenshot({ path: 'test-results/video-people.png' });
  // Only the end is needed to see that there is one file for each.
  await openTab(page, 'Scenes');
  for (let n = 0; n < 2; n++) {
    await scenes(page).first().getByRole('button').first().click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
  }
  await expect(scenes(page)).toHaveCount(1);
  await openTab(page, 'People');
  await page
    .getByRole('textbox', { name: 'People' })
    .fill('name, company\nEva, Acme\n"Li, Jun", Globex');
  await page.getByLabel('Logos', { exact: true }).setInputFiles({
    name: 'acme.png',
    mimeType: 'image/png',
    buffer: await makeScreenshot(3, 200, 80),
  });
  await expect(page.getByText('Logos found: 1 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Make 2 videos' }).click();
  await page.getByRole('dialog').getByLabel('Quality').selectOption('small');
  const zip = await download(page, 'Make it');
  expect(zip.name).toBe('Orders tour - videos.zip');
  expect(zip.bytes.includes('Orders tour - Acme - Eva.mp4')).toBe(true);
  expect(zip.bytes.includes('Orders tour - Globex - Li, Jun.mp4')).toBe(true);
  await context.close();
});

test('everything for social media, and a page with the video', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(`${demoUrl}/video`);
  await page.getByRole('button', { name: 'Make video' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make the video' });
  await dialog.getByLabel('Quality').selectOption('small');
  await dialog.getByLabel('What to make').selectOption('pack');
  const zip = await download(page, 'Make it');
  expect(zip.name).toBe('Orders tour - social media.zip');
  for (const file of ['wide.mp4', 'tall.mp4', 'square.mp4', 'wide.jpg', 'post.txt'])
    expect(zip.bytes.includes(`Orders tour - ${file}`), file).toBe(true);

  await dialog.getByLabel('What to make').selectOption('link');
  await dialog.getByRole('button', { name: 'Make it and get a link' }).click();
  await expect(dialog.getByText('Done. The page is online.')).toBeVisible({ timeout: 110_000 });
  const url = await dialog.getByRole('textbox', { name: 'Orders tour' }).inputValue();
  await page.screenshot({ path: 'test-results/video-link.png' });

  const visitor = await browser.newContext(asVisitor({}));
  const watching = await visitor.newPage();
  await watching.goto(`${BASE}${new URL(url).pathname}`);
  await expect(watching.getByRole('heading', { name: 'Orders tour' })).toBeVisible();
  await expect
    .poll(() => watching.locator('video').evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThan(0);
  await watching.locator('video').evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  const results = await new AxeBuilder({ page: watching }).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  await watching.screenshot({ path: 'test-results/video-page.png' });
  await watching.setViewportSize({ width: 320, height: 640 });
  expect(await watching.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    320,
  );

  const counted = async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Make video' }).click();
    await dialog.getByLabel('What to make').selectOption('link');
    return dialog.getByText(/^Opened/).textContent();
  };
  await expect.poll(counted, { timeout: 30_000 }).toMatch(/^Opened 1, played 1/);

  // A screen that was recorded again since the last video is pointed out. Here the video only
  // remembers another one.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await openTab(page, 'Scenes');
  await page.getByRole('button', { name: 'Add a scene' }).click();
  await page.getByRole('menuitem', { name: 'Screen', exact: true }).click();
  await page.route('**/storyboard', async (route) => {
    const body = route.request().postDataJSON() as {
      board: { scenes: { step: string | null }[]; filmed: Record<string, string> };
    };
    for (const { step } of body.board.scenes) if (step) body.board.filmed[step] = 'another';
    await route.continue({ postData: JSON.stringify(body) });
  });
  await page.getByLabel('Words', { exact: true }).fill('Look at this');
  await saved(page);
  await page.unroute('**/storyboard');
  await page.reload();
  await expect(page.getByText(/^One scene shows a screen that was recorded again/)).toBeVisible();
  await page.getByRole('button', { name: 'Make it again' }).click();
  await dialog.getByLabel('What to make').selectOption('link');
  await dialog.getByRole('button', { name: 'Delete the page of Orders tour' }).click();
  await expect(dialog.getByText(/^Opened/)).toHaveCount(0);
  expect((await watching.reload())!.status()).toBe(404);
  await Promise.all([context.close(), visitor.close()]);
});
