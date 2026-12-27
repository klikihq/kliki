import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addStep,
  adminState,
  asPerson,
  asVisitor,
  loadStory,
  makeScreenshot,
  newDemo,
  newVisitor,
  openTab,
} from './helpers';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
// A pretend camera and microphone, and a browser that shares a tab without asking.
test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--auto-select-tab-capture-source-by-title=Kliki',
      asPerson,
    ],
  },
});

/** Two seconds with a tone: one red, one blue. */
const CLIP = join(import.meta.dirname, '../../apps/web/test/clip.mp4');

/** Reads a ZIP file by its list at the end. */
function unzip(zip: Buffer): Record<string, string> {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const files: Record<string, string> = {};
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const [size, nameSize] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28)];
    const name = zip.toString('utf8', at + 46, at + 46 + nameSize);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    files[name] = (zip.readUInt16LE(at + 10) ? inflateRawSync(data) : data).toString('utf8');
    at += 46 + nameSize + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
const steps = (page: Page) => page.getByRole('listbox', { name: 'Steps' }).getByRole('option');

async function adminPage(browser: Browser) {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  return { context, page: await context.newPage() };
}

let demoUrl = '';
let publicId = '';

test('a video file is cut into a clip and a picture', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  await page.goto(`/w/${workspaceId}`);
  await newDemo(page);
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = page.url();
  await page.getByLabel('Demo title').fill('A film');

  await page.getByRole('main').getByRole('button', { name: 'Add video' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a video' });

  // Something that is no video says so.
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'not.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('nothing to see'),
  });
  await expect(dialog.getByRole('alert')).toContainText("can't read that video");

  await dialog.locator('input[type=file]').setInputFiles(CLIP);
  const video = dialog.getByLabel('Your video');
  await expect(video).toBeVisible({ timeout: 30_000 });
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 1;
  });
  await dialog.getByRole('button', { name: 'Cut here' }).click();
  await expect(dialog.getByText('Part 2: 0:01.0 to 0:02.')).toBeVisible();
  // Twice at one place is refused.
  await dialog.getByRole('button', { name: 'Cut here' }).click();
  await expect(dialog.getByRole('alert')).toContainText('too close');
  await dialog
    .getByLabel('What becomes of part 2')
    .selectOption({ label: 'Picture of its last moment' });
  await dialog.getByRole('button', { name: 'Make steps: 2' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(steps(page)).toHaveCount(3);

  // The first step is the clip, and the other only a picture.
  await steps(page).nth(1).click();
  await openTab(page, 'Sound');
  await expect(page.getByRole('button', { name: 'Add a clip' })).toBeVisible();
  await steps(page).nth(0).click();
  await expect(page.getByLabel('Clip of this step')).toBeVisible();
  const seconds = await page
    .getByLabel('Clip of this step')
    .evaluate(async (v: HTMLVideoElement) => {
      while (!v.duration) await new Promise((r) => setTimeout(r, 50));
      return v.duration;
    });
  expect(seconds).toBeGreaterThan(0.9);
  expect(seconds).toBeLessThan(1.15);
  await openTab(page, 'Step');
  await expect(page.getByText("A clip can't be blurred.")).toBeVisible();
  await page.getByLabel('What should the viewer do or notice?').fill('Watch this');
  await page.getByRole('button', { name: 'Add hotspot' }).click();
  await saved(page);

  // The words of a clip with sound are needed.
  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Write down what is said')).toBeVisible();
  await page.keyboard.press('Escape');
  await openTab(page, 'Sound');
  await page.getByLabel('What is said in the clip').fill('One long tone.');
  await saved(page);
  await context.close();
});

test('screen, camera and microphone are recorded together', async ({ browser }) => {
  const { page, context } = await adminPage(browser);
  await page.goto(demoUrl);
  await steps(page).nth(1).click();
  await addStep(page, 'Add chapter');
  await page.getByLabel('Title', { exact: true }).fill('The team');
  await openTab(page, 'Sound');
  await page.getByRole('button', { name: 'Add a clip' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a clip' });
  await dialog.getByLabel('Camera').check();
  await dialog.getByLabel('Microphone').check();
  await dialog.getByRole('button', { name: 'Start recording' }).click();
  await expect(dialog.getByText('0:02')).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(dialog.getByLabel('Your video')).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: process.env.SHOT ? `${process.env.SHOT}/rec.png` : undefined });
  await dialog.getByRole('button', { name: 'Use this video' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByLabel('Clip of this step')).toBeVisible();
  await page.getByLabel('What is said in the clip').fill('Hello from the team.');
  await saved(page);

  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Published.')).toBeVisible();
  const link = await share.getByRole('textbox', { name: 'Link', exact: true }).inputValue();
  publicId = link.split('/').pop()!;
  await context.close();
});

test('a viewer sees the clip first, then its picture with the hotspot', async ({ browser }) => {
  const { page, context } = await newVisitor(browser);
  await page.goto(`/d/${publicId}`);
  const root = page.locator('.kp');
  const next = page.getByRole('button', { name: 'Next' }).first();
  await expect(root).toHaveClass(/kp--clip/);
  await expect(page.locator('.kp-hot')).toBeHidden();
  await expect(page.locator('.kp-words')).toHaveText('One long tone.');
  // At its end the picture and the hotspot are there.
  await expect(root).not.toHaveClass(/kp--clip/);
  await expect(page.locator('.kp-hot')).toBeVisible();
  await page.getByRole('button', { name: 'Play the clip again' }).click();
  await expect(root).toHaveClass(/kp--clip/);
  // Going on doesn't have to wait for the clip.
  await next.click();
  await expect(page.getByRole('button', { name: /clip/ })).toBeHidden();
  await next.click();
  await expect(page.getByRole('heading', { name: 'The team' })).toBeVisible();
  await expect(root).toHaveClass(/kp--clip/);
  await context.close();
});

test('nothing plays by itself for viewers who asked for less motion', async ({ browser }) => {
  const { page, context } = await newVisitor(browser, { reducedMotion: 'reduce' });
  await page.goto(`/d/${publicId}`);
  const root = page.locator('.kp');
  await expect(page.getByRole('button', { name: 'Play the clip again' })).toBeVisible();
  await expect(page.locator('.kp-hot')).toBeVisible();
  await expect(root).not.toHaveClass(/kp--clip/);
  await context.close();
});

test('upright pictures sit in a phone', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  await page.goto(`/w/${workspaceId}`);
  await newDemo(page);
  await page.getByLabel('Demo title').fill('An app');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (
    await chooser
  ).setFiles([
    { name: '1.png', mimeType: 'image/png', buffer: await makeScreenshot(0, 390, 844) },
    { name: '2.png', mimeType: 'image/png', buffer: await makeScreenshot(1, 960, 600) },
  ]);
  await expect(steps(page)).toHaveCount(3);
  await steps(page).nth(0).click();
  await page.getByLabel('What should the viewer do or notice?').fill('Tap the button to begin.');
  await page.getByRole('button', { name: 'Add hotspot' }).click();
  await steps(page).nth(2).click();
  await page.getByLabel('Around upright pictures').selectOption({ label: 'Phone' });
  await saved(page);
  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Published.')).toBeVisible();
  const link = await share.getByRole('textbox', { name: 'Link', exact: true }).inputValue();
  if (process.env.SHOT) await download(page, 'Document (PDF)');
  await context.close();

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const visitor = await newVisitor(browser, { viewport });
    await visitor.page.goto(link);
    const root = visitor.page.locator('.kp');
    await expect(root).toHaveClass(/kp--phone/);
    const image = (await visitor.page.locator('.kp-img').first().boundingBox())!;
    const bubble = (await visitor.page.locator('.kp-bubble').boundingBox())!;
    if (process.env.SHOT)
      await visitor.page.screenshot({ path: `${process.env.SHOT}/phone-${viewport.width}.png` });
    expect(image.height / image.width).toBeCloseTo(844 / 390, 1);
    // The words are beside or under the phone, never on it.
    if (viewport.width > 560) expect(bubble.x).toBeGreaterThan(image.x + image.width);
    else expect(bubble.y).toBeGreaterThan(image.y + image.height);
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(viewport.width);
    // A wide picture in the same demo has no phone around it.
    await visitor.page.locator('.kp-hot').click();
    await expect(root).not.toHaveClass(/kp--phone/);
    await visitor.context.close();
  }
});

/** Downloads a demo in one of its formats. */
async function download(page: Page, format: string) {
  const share = page.getByRole('dialog', { name: 'Share' });
  await openTab(page, 'Download');
  await share.getByLabel('Format').selectOption({ label: format });
  const waiting = page.waitForEvent('download', { timeout: 80_000 });
  // What this browser makes has a button, what the server makes a link.
  const panel = share.getByRole('tabpanel');
  await panel
    .getByRole('button', { name: 'Download', exact: true })
    .or(panel.getByRole('link', { name: 'Download', exact: true }))
    .click();
  const file = await waiting;
  const path = await file.path();
  if (process.env.SHOT) await file.saveAs(`${process.env.SHOT}/${file.suggestedFilename()}`);
  return { name: file.suggestedFilename(), bytes: readFileSync(path) };
}

test('the demo is downloaded as a video, a moving picture and a document', async ({ browser }) => {
  const { page, context } = await adminPage(browser);
  await page.goto(demoUrl);
  await page.getByRole('button', { name: 'Share' }).click();

  const video = await download(page, 'Plain video (MP4)');
  expect(video.name).toBe('A film.mp4');
  const seen = await page.evaluate(async (data) => {
    const v = document.createElement('video');
    v.muted = true;
    v.src = `data:video/mp4;base64,${data}`;
    await new Promise((resolve, reject) => {
      v.onloadeddata = resolve;
      v.onerror = reject;
    });
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [v.videoWidth, v.videoHeight];
    const ctx = canvas.getContext('2d')!;
    const at = async (time: number) => {
      v.currentTime = time;
      await new Promise((resolve) => (v.onseeked = resolve));
      ctx.drawImage(v, 0, 0);
      return [...ctx.getImageData(20, 20, 1, 1).data];
    };
    const sound = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer,
    );
    const tone = sound.getChannelData(0).slice(4800, 24_000);
    return {
      size: [v.videoWidth, v.videoHeight],
      seconds: v.duration,
      first: await at(0.5),
      // After the first step: the picture of the second.
      second: await at(4),
      loud: Math.max(...tone),
    };
  }, video.bytes.toString('base64'));
  expect(seen.size).toEqual([1600, 1000]);
  // One second of film and 1.5 to read; the picture, the chapter and the end: 2.5 or more each.
  expect(seen.seconds).toBeGreaterThan(9);
  expect(seen.seconds).toBeLessThan(13);
  expect(seen.first[0]).toBeGreaterThan(150);
  expect(seen.first[2]).toBeLessThan(90);
  expect(seen.second[2]).toBeGreaterThan(150);
  expect(seen.loud).toBeGreaterThan(0.1);

  const gif = await download(page, 'Moving picture (GIF)');
  expect(gif.bytes.subarray(0, 6).toString()).toBe('GIF89a');
  expect(gif.bytes.readUInt16LE(6)).toBe(800);

  const pdf = await download(page, 'Document (PDF)');
  expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  // Three steps and the end.
  expect(pdf.bytes.toString('latin1')).toContain('/Count 4');
  await context.close();
});

for (const [format, api] of [
  ['Course package (SCORM 1.2)', 'API'],
  ['Course package (SCORM 2004)', 'API_1484_11'],
] as const)
  test(`a learning system hears how far somebody got: ${format}`, async ({ browser }) => {
    const { page, context } = await adminPage(browser);
    await page.goto(demoUrl);
    await page.getByRole('button', { name: 'Share' }).click();
    const { bytes } = await download(page, format);
    await context.close();
    const files = unzip(bytes);
    expect(Object.keys(files)).toEqual(['imsmanifest.xml', 'index.html']);

    // A learning system in small: a page with the object, and the course in a frame.
    const visitor = await newVisitor(browser);
    const lms = visitor.page;
    await lms.route('https://lms.test/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: route.request().url().endsWith('/course')
          ? files['index.html']!
          : `<script>
              const data = JSON.parse(sessionStorage.data ?? '{}');
              const log = [];
              const old = ${api === 'API'} ? 'LMS' : '';
              const add = (name, act) => ((window.${api} ??= {})[old + name] = act);
              add('Initialize', () => (log.push('open'), 'true'));
              add('GetValue', (k) => data[k] ?? '');
              add('SetValue', (k, v) => {
                data[k] = v;
                sessionStorage.data = JSON.stringify(data);
                return 'true';
              });
              add('Commit', () => 'true');
              add(old ? 'Finish' : 'Terminate', () => (log.push('close'), 'true'));
            </script><iframe src="/course" width="1100" height="700"></iframe>`,
      }),
    );
    const told = () => lms.evaluate(() => JSON.parse(sessionStorage.data ?? '{}'));
    const [status, place, time] =
      api === 'API'
        ? ['cmi.core.lesson_status', 'cmi.core.lesson_location', 'cmi.core.session_time']
        : ['cmi.completion_status', 'cmi.location', 'cmi.session_time'];
    await lms.goto('https://lms.test/');
    const course = lms.frameLocator('iframe');
    const next = course.getByRole('button', { name: 'Next' }).first();
    await expect(course.locator('.kp-hot')).toBeVisible();
    await next.click();
    await expect.poll(told).toMatchObject({ [status!]: 'incomplete', [place!]: '1' });

    // Coming back continues where it was left.
    await lms.reload();
    await expect(course.getByText('Step 2 of 3')).toBeAttached();
    expect((await told())[time!]).toMatch(api === 'API' ? /^\d{4}:\d\d:\d\d$/ : /^PT\d+H\d+M\d+S$/);
    await next.click();
    await expect(course.getByRole('heading', { name: 'The team' })).toBeVisible();
    await next.click();
    await expect.poll(told).toMatchObject({ [status!]: 'completed', [place!]: '' });
    await visitor.context.close();
  });
