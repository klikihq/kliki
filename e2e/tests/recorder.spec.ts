import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { markColour } from '../apps/page';
import { startApps } from '../apps/server';
import { admin, loadStory, signIn } from './helpers';

/**
 * The real extension in a real Chromium, against three different web apps.
 * Only two things differ from what people install: this build starts with
 * access to every site (tests can't press Chrome's permission buttons), and
 * the popup is opened as a tab.
 */

const EXTENSION = fileURLToPath(new URL('../../apps/extension/.output/e2e', import.meta.url));
// Slow on purpose: they pause before each click, as people do.
test.describe.configure({ mode: 'serial', timeout: 90_000 });

let context: BrowserContext;
let worker: Worker;
let profile: string;
let apps: Awaited<ReturnType<typeof startApps>>;
let extensionId: string;
const base = () => test.info().project.use.baseURL!;

async function launch() {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    // A real high-resolution screen. With Playwright's imitation of one, Chromium
    // doesn't pass clicks on to embedded pages from other sites.
    viewport: null,
    deviceScaleFactor: undefined,
    args: [
      '--force-device-scale-factor=2',
      '--window-size=1100,900',
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
    ],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
}

test.beforeAll(async () => {
  apps = await startApps();
  profile = mkdtempSync(join(tmpdir(), 'recorder-'));
  await launch();
});
test.afterAll(async () => {
  await context?.close();
  apps?.stop();
  if (profile) rmSync(profile, { recursive: true, force: true });
});

type Stored = {
  id: string;
  index: number;
  label: string;
  caption: string;
  pageTitle: string;
  uncertain: boolean;
  click: { x: number; y: number } | null;
};

/** Steps saved on this computer so far. */
function storedSteps(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('recorder');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('steps').objectStore('steps').getAll();
          get.onsuccess = () => {
            open.result.close();
            resolve((get.result as Stored[]).sort((a, b) => a.index - b.index));
          };
        };
      }),
  );
}

async function popup(tab?: Page): Promise<Page> {
  let query = '';
  if (tab) {
    await tab.bringToFront();
    const id = await worker.evaluate(
      async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id,
    );
    query = `?tab=${id}`;
  }
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html${query}`);
  return page;
}

async function startRecording(app: Page, options: { typed?: boolean; pages?: boolean } = {}) {
  const pop = await popup(app);
  const follow = pop.getByLabel('Keep recording on other sites and in new tabs');
  // Open already when something in it was chosen last time.
  await expect(pop.getByRole('button', { name: 'Start recording' })).toBeVisible();
  if (!(await follow.isVisible())) await pop.getByText('More options').click();
  await follow.check();
  await pop
    .getByLabel('Hide what I type wherever pages repeat it')
    .setChecked(options.typed ?? true);
  await pop.getByLabel('Save the web pages themselves').setChecked(options.pages ?? false);
  await pop.getByRole('button', { name: 'Start recording' }).click();
  await expect.poll(() => count()).toBe(0);
  if (!pop.isClosed()) await pop.close();
  await app.bringToFront();
  await settle(app);
}

const active = () =>
  worker.evaluate(
    async () =>
      (await chrome.storage.session.get('active'))['active'] as
        { count: number; typed: string[] } | undefined,
  );
const count = async () => (await active())?.count;

/** People look at a page before they click; so do these tests. */
const settle = (page: Page) => page.waitForTimeout(900);

const state = (page: Page) => page.locator('#mark').getAttribute('data-n').then(Number);

type Done = { state: number; caption: string; x: number; y: number };

/** Clicks the middle of something, and notes what the step should show. */
function recorder(done: Done[]) {
  return async (page: Page, target: ReturnType<Page['locator']>, caption: string) => {
    await settle(page);
    const box = (await target.boundingBox())!;
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const x = box.x + Math.min(box.width / 2, 40);
    const y = box.y + box.height / 2;
    done.push({
      state: await state(page),
      caption,
      x: (x / size.width) * 100,
      y: (y / size.height) * 100,
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.up();
    await expect.poll(count, { message: `step ${done.length}: ${caption}` }).toBe(done.length);
  };
}

async function finish(): Promise<{ page: Page; url: string }> {
  const opened = context.waitForEvent('page', (p) => p.url().includes('upload.html'));
  const pop = await popup();
  await pop.getByRole('button', { name: 'Finish' }).click();
  const page = await opened;
  const draft = /\/w\/[0-9a-f-]{36}\/demos\/[0-9a-f-]{36}$/;
  // When a picture may be from the wrong moment, the page says so and waits with a
  // link. The tests check every picture afterwards, so they can follow it.
  const check = page.getByText('Some pictures may be from a moment too early or late');
  try {
    await Promise.race([
      page.waitForURL(draft, { timeout: 60_000 }),
      check.waitFor({ timeout: 60_000 }),
    ]);
  } catch (error) {
    const says = await page.locator('body').innerText();
    throw new Error(`The upload page stopped at: ${says}`, { cause: error });
  }
  if (!draft.test(page.url())) {
    console.warn('Recorder:', await check.innerText());
    await page.getByRole('link').click();
    await page.waitForURL(draft);
  }
  if (!pop.isClosed()) await pop.close();
  return { page, url: page.url() };
}

type PlayerData = {
  steps: {
    image: { src: string; width: number; height: number };
    page?: { src: string; width: number; height: number };
    caption: string;
    hotspot: { x: number; y: number; w: number; h: number } | null;
  }[];
};

/** The new draft exactly as the server stored it, with one pixel from each picture. */
async function readDraft(page: Page, url: string) {
  await page.goto(`${url}/preview`);
  const json = await page.locator('#demo-player-data').textContent();
  const data = JSON.parse(json!) as PlayerData;
  // Fetched outside the page: the player's own rules don't let its scripts fetch anything.
  const pictures = await Promise.all(
    data.steps.map(async (s) => {
      const response = await page.request.get(new URL(s.image.src, url).href);
      expect(response.ok()).toBe(true);
      return (await response.body()).toString('base64');
    }),
  );
  const colours = await page.evaluate(
    async (sources) =>
      Promise.all(
        sources.map(async (source) => {
          const bytes = Uint8Array.from(atob(source), (c) => c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes]));
          const canvas = new OffscreenCanvas(image.width, image.height);
          const c = canvas.getContext('2d')!;
          c.drawImage(image, 0, 0);
          const at = (x: number, y: number) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3);
          return {
            mark: at(Math.round(image.width * 0.98), Math.round(image.height * 0.03)),
            // Where our own control sits while recording.
            corner: at(Math.round(image.width * 0.03), Math.round(image.height * 0.94)),
          };
        }),
      ),
    pictures,
  );
  return { json: json!, steps: data.steps.map((s, i) => ({ ...s, ...colours[i]! })) };
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.every((v, i) => Math.abs(v - b[i]!) <= 7);
const stateOf = (colour: number[]) =>
  Array.from({ length: 11 }, (_, n) => n).find((n) => near(colour, markColour(n))) ?? -1;

function checkSteps(
  steps: Awaited<ReturnType<typeof readDraft>>['steps'],
  done: Done[],
  stored: Stored[],
) {
  expect(steps.map((s) => s.caption)).toEqual(done.map((d) => d.caption));
  // Each picture shows the state before its click, and never our control.
  // On a slow computer it may be the picture before that, if the recorder says it's in doubt.
  const doubtful = stored.filter((s) => s.uncertain).length;
  expect(doubtful).toBeLessThanOrEqual(3);
  steps.forEach((s, i) => {
    const expected = [done[i]!.state];
    if (stored[i]!.uncertain && i) expected.push(done[i - 1]!.state);
    expect(expected, `picture of step ${i + 1}`).toContain(stateOf(s.mark));
  });
  for (const s of steps) expect(near(s.corner, [23, 22, 28])).toBe(false);
  steps.forEach((s, i) => {
    const h = s.hotspot!;
    const { x, y } = done[i]!;
    expect(x, `step ${i + 1}`).toBeGreaterThanOrEqual(h.x - 0.3);
    expect(x, `step ${i + 1}`).toBeLessThanOrEqual(h.x + h.w + 0.3);
    expect(y, `step ${i + 1}`).toBeGreaterThanOrEqual(h.y - 0.3);
    expect(y, `step ${i + 1}`).toBeLessThanOrEqual(h.y + h.h + 0.3);
    expect(h.w * h.h).toBeLessThan(2500);
  });
}

/**
 * Plays the draft and looks at the saved pages as a viewer sees them: each is the page
 * from just before the click, with the hotspot on what was clicked. Returns their text.
 */
async function checkPages(
  page: Page,
  url: string,
  steps: Awaited<ReturnType<typeof readDraft>>['steps'],
  done: Done[],
) {
  const texts: string[] = [];
  await page.goto(`${url}/preview`);
  for (const [i, step] of steps.entries()) {
    expect(step.page, `saved page of step ${i + 1}`).toBeTruthy();
    const response = await page.request.get(new URL(step.page!.src, url).href);
    texts.push(await response.text());
    const frame = page.locator('.kp-web--on iframe').contentFrame();
    const text = await frame.locator('body').innerText({ timeout: 10_000 });
    texts.push(text);
    await expect(page.locator('.kp-count')).toHaveText(`${i + 1} / ${steps.length}`);
    // The same colour spot as in the picture, but exactly from this moment.
    const mark = frame.locator('#mark');
    expect(
      await mark.evaluate((el) => getComputedStyle(el).backgroundColor),
      `page of step ${i + 1}`,
    ).toBe(`rgb(${markColour(done[i]!.state).join(', ')})`);
    const spot = await page.evaluate(() => {
      const stage = document.querySelector('.kp-zoom')!.getBoundingClientRect();
      const hot = document.querySelector('.kp-hot')!.getBoundingClientRect();
      const part = (v: number, from: number, size: number) => ((v - from) / size) * 100;
      return {
        left: part(hot.left, stage.left, stage.width),
        right: part(hot.right, stage.left, stage.width),
        top: part(hot.top, stage.top, stage.height),
        bottom: part(hot.bottom, stage.top, stage.height),
      };
    });
    const { x, y } = done[i]!;
    expect(x, `page ${i + 1}`).toBeGreaterThanOrEqual(spot.left - 0.5);
    expect(x, `page ${i + 1}`).toBeLessThanOrEqual(spot.right + 0.5);
    expect(y, `page ${i + 1}`).toBeGreaterThanOrEqual(spot.top - 0.5);
    expect(y, `page ${i + 1}`).toBeLessThanOrEqual(spot.bottom + 0.5);
    // A form from another site is part of the copy, in a frame of its own.
    if (done[i]!.caption.includes('card'))
      await expect(
        frame.frameLocator('iframe').getByRole('button', { name: 'Save card' }),
      ).toBeAttached();
    await page.locator('.kp-hot').click();
  }
  // The frames are closed boxes: only scripts, and no way to the app.
  await page.goto(`${url}/preview`);
  await expect(page.locator('.kp-web--on iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  expect(
    await page.evaluate(() => document.querySelector('iframe')!.contentDocument === null),
  ).toBe(true);
  return texts;
}

/** Every value in the test database that isn't a picture. Not possible against a remote server. */
async function wholeDatabase(): Promise<string | null> {
  if (process.env.E2E_BASE_URL || !process.env.E2E_DATABASE_URL) return null;
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string }>(
      `SELECT format('%I.%I', table_schema, table_name) AS name FROM information_schema.tables
       WHERE table_type = 'BASE TABLE' AND table_schema IN ('public', 'jobs')`,
    );
    let out = '';
    for (const { name } of rows) {
      const { rows: found } = await client.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM ${name} t`,
      );
      out += found.map((r) => r.row).join('\n');
      // Binary columns are printed as hex above; read the editor documents as text too.
      if (name === 'public."CollabDocument"') {
        const docs = await client.query<{ state: Buffer }>('SELECT state FROM "CollabDocument"');
        out += docs.rows.map((r) => r.state.toString('latin1')).join('\n');
      }
    }
    return out;
  } finally {
    await client.end();
  }
}

/** Fails if anything typed is in the draft, the saved steps, the database or the extension's storage. */
async function expectNowhere(typed: string[], places: (string | null)[]) {
  const local = await worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get()));
  for (const place of [...places, local, await wholeDatabase()])
    for (const value of typed)
      expect(place?.toLowerCase() ?? '').not.toContain(value.toLowerCase());
}

test('connects through the approval page', async () => {
  const pop = await popup();
  await pop.getByLabel('Server address').fill('http://example.com');
  await pop.getByRole('button', { name: 'Connect' }).click();
  await expect(pop.getByRole('alert')).toContainText('starts with https://');

  const approval = context.waitForEvent('page', (p) => !p.url().startsWith('chrome-extension'));
  await pop.getByLabel('Server address').fill(base());
  await pop.getByRole('button', { name: 'Connect' }).click();
  const page = await approval;
  // Signed out: sign in first, then approve.
  await page.getByLabel('Email').fill(admin.email);
  await page.getByLabel('Password').fill(admin.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Connect the recorder?' })).toBeVisible();
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(pop.getByLabel('Workspace')).toBeVisible();
  await expect(pop.getByRole('button', { name: 'Start recording' })).toBeVisible();
  await pop.close();
});

test('ten steps in an app made of separate pages', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['desk']!);
  await startRecording(page, { pages: true });
  const done: Done[] = [];
  const click = recorder(done);
  const typed = ['ada.agent@desk.example', 'hunter2-Swordfish', 'Unplug it and stand well back'];

  await click(page, page.getByRole('link', { name: 'Sign in' }), 'Click Sign in.');
  await click(page, page.getByLabel('Work email'), 'Click the Work email field.');
  await page.keyboard.type(typed[0]!);
  await click(page, page.getByLabel('Password'), 'Click the Password field.');
  await page.keyboard.type(typed[1]!);
  await click(page, page.getByRole('button', { name: 'Continue' }), 'Click Continue.');
  await click(page, page.getByRole('link', { name: 'Printer' }), 'Click Printer is on fire.');
  await click(page, page.getByLabel('Your reply'), 'Click the Your reply field.');
  await page.keyboard.type(typed[2]!);
  await click(page, page.getByRole('checkbox'), 'Select Close the ticket.');
  await click(page, page.getByRole('button', { name: 'Send reply' }), 'Click Send reply.');
  // This link's text is what was typed, so its name must be hidden.
  await click(page, page.locator('p a'), 'Click •••.');
  await click(page, page.getByRole('link', { name: 'Reports' }), 'Click Reports.');
  expect(done).toHaveLength(10);

  const stored = await storedStepsFromExtension();
  const saved = JSON.stringify(stored);
  const { page: editor, url } = await finish();
  const draft = await readDraft(editor, url);
  checkSteps(draft.steps, done, stored);
  const pages = await checkPages(editor, url, draft.steps, done);
  await expectNowhere(typed, [saved, draft.json, ...pages]);
  await page.close();
  await editor.close();
});

test('ten steps in a single-page app with shadow DOM, a dialog and a menu', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['board']!);
  await startRecording(page, { pages: true });
  const done: Done[] = [];
  const click = recorder(done);
  const typed = ['Moonbase rollout', 'Order the good biscuits'];

  await click(page, page.getByRole('button', { name: 'New board' }), 'Click New board.');
  await click(page, page.getByLabel('Board name'), 'Click the Board name field.');
  await page.keyboard.type(typed[0]!);
  await click(page, page.getByRole('button', { name: 'Create board' }), 'Click Create board.');
  await click(page, page.getByRole('button', { name: 'Add a task' }), 'Click Add a task.');
  await click(page, page.getByLabel('Task name'), 'Click the Task name field.');
  await page.keyboard.type(typed[1]!);
  await click(page, page.getByRole('tab', { name: 'People' }), 'Open the People tab.');
  await click(page, page.getByRole('checkbox'), 'Select Notify everyone.');
  // The menu opens as the button goes down; the picture must still show it closed.
  await click(page, page.getByRole('button', { name: 'More' }), 'Click More.');
  await click(page, page.getByRole('menuitem'), 'Click Archive done tasks.');
  await click(page, page.getByRole('tab', { name: 'Tasks' }), 'Open the Tasks tab.');
  expect(done).toHaveLength(10);

  const stored = await storedStepsFromExtension();
  const saved = JSON.stringify(stored);
  const { page: editor, url } = await finish();
  const draft = await readDraft(editor, url);
  checkSteps(draft.steps, done, stored);
  const pages = await checkPages(editor, url, draft.steps, done);
  await expectNowhere(typed, [saved, draft.json, ...pages]);
  await page.close();
  await editor.close();
});

test('ten steps in a shop with scrolling, a new tab and a card form from another site', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['shop']!);
  await startRecording(page, { pages: true });
  const done: Done[] = [];
  const click = recorder(done);
  const typed = ['4242 4242 4242 4242', 'SPRINGTIME'];

  await click(page, page.getByLabel('Sort by'), 'Open the Sort by list.');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Show more lamps' }).scrollIntoViewIfNeeded();
  await click(page, page.getByRole('button', { name: 'Show more' }), 'Click Show more lamps.');
  const opened = context.waitForEvent('page');
  await click(page, page.getByRole('link', { name: 'Desk lamp' }), 'Click Desk lamp.');
  const lamp = await opened;
  await lamp.waitForLoadState();
  await click(lamp, lamp.getByRole('radio'), 'Select Yellow.');
  await click(lamp, lamp.getByRole('button', { name: 'Add' }), 'Click Add to basket.');
  await click(lamp, lamp.getByRole('link', { name: 'Checkout' }), 'Click Checkout.');
  const card = lamp.frameLocator('iframe');
  await click(lamp, card.getByLabel('Card number'), 'Click the Card number field.');
  await lamp.keyboard.type(typed[0]!);
  await click(lamp, card.getByRole('button', { name: 'Save card' }), 'Click Save card.');
  await click(lamp, lamp.getByLabel('Voucher'), 'Click the Voucher field.');
  await lamp.keyboard.type(typed[1]!);
  await click(lamp, lamp.getByRole('button', { name: 'Review' }), 'Click Review order.');
  expect(done).toHaveLength(10);

  const stored = await storedStepsFromExtension();
  const saved = JSON.stringify(stored);
  const { page: editor, url } = await finish();
  const draft = await readDraft(editor, url);
  checkSteps(draft.steps, done, stored);
  const pages = await checkPages(editor, url, draft.steps, done);
  await expectNowhere([...typed, '4242424242424242'], [saved, draft.json, ...pages]);
  await page.close();
  await lamp.close();
  await editor.close();
});

/** Reads the saved steps through one of the extension's own pages. */
async function storedStepsFromExtension() {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/upload.html`);
  const steps = await storedSteps(page);
  await page.close();
  return steps;
}

test('private details look the same whatever they say', async () => {
  const page = await context.newPage();
  await page.goto(`${apps.hosts['masks']}/?v=a`);
  await startRecording(page);
  // Pick a part to hide, as a person would.
  await page.mouse.move(400, 300);
  const pop = await popup();
  await pop.evaluate(() => chrome.runtime.sendMessage({ t: 'control', action: 'pick' }));
  await pop.close();
  await page.bringToFront();
  await page.locator('#picked p').click();
  await page.keyboard.press('Escape');
  await settle(page);
  const areas = [
    'text',
    'password',
    'number',
    'date',
    'area',
    'editable',
    'email',
    'phone',
    'shadow',
    'svg',
    'picked',
    'visible',
  ];
  const shot = async () => {
    await worker.evaluate(() =>
      (globalThis as unknown as { captureNow(): Promise<void> }).captureNow(),
    );
    const boxes = await Promise.all(
      areas.map(async (id) => (await page.locator(`#${id}`).boundingBox())!),
    );
    const reader = await context.newPage();
    await reader.goto(`chrome-extension://${extensionId}/upload.html`);
    const sums = await reader.evaluate(
      async ({ boxes, width }) => {
        const steps = await new Promise<{ index: number; image: Blob }[]>((resolve) => {
          const open = indexedDB.open('recorder');
          open.onsuccess = () => {
            const get = open.result.transaction('steps').objectStore('steps').getAll();
            get.onsuccess = () => {
              open.result.close();
              resolve(get.result);
            };
          };
        });
        const image = await createImageBitmap(steps.sort((a, b) => b.index - a.index)[0]!.image);
        const canvas = new OffscreenCanvas(image.width, image.height);
        const c = canvas.getContext('2d')!;
        c.drawImage(image, 0, 0);
        const scale = image.width / width;
        return Promise.all(
          boxes.map(async (b) => {
            const data = c.getImageData(
              b.x * scale,
              b.y * scale,
              b.width * scale,
              b.height * scale,
            ).data;
            const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
            return [...hash.slice(0, 8)].join('-');
          }),
        );
      },
      { boxes, width: await page.evaluate(() => innerWidth) },
    );
    await reader.close();
    await page.bringToFront();
    return Object.fromEntries(areas.map((id, i) => [id, sums[i]!]));
  };
  const a = await shot();
  await page.goto(`${apps.hosts['masks']}/?v=b`);
  await settle(page);
  const b = await shot();
  for (const id of areas.filter((x) => x !== 'visible')) expect(b[id], id).toBe(a[id]);
  // The comparison does notice text that isn't hidden.
  expect(b['visible']).not.toBe(a['visible']);
  await cancel();
  await page.close();
});

test('nothing blinks while someone clicks, and ordinary text stays', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['calm']!);
  await startRecording(page);
  const control = page.locator('html > [popover="manual"]');
  // It says where it is once, after the first picture.
  await expect(control).toBeVisible();
  const more = page.getByRole('button', { name: 'Load more' });
  await more.click();
  await expect(control).toBeHidden();

  // Looks at every frame that is drawn, as an eye would.
  await page.evaluate(() => {
    const watch = window as unknown as { blinks: string[] };
    watch.blinks = [];
    const bar = document.querySelector('html > [popover="manual"]')!;
    const frame = document.querySelector('#closed')!;
    const look = () => {
      if (getComputedStyle(bar).visibility !== 'hidden') watch.blinks.push('bar');
      if (getComputedStyle(frame).opacity !== '1') watch.blinks.push('frame');
      requestAnimationFrame(look);
    };
    look();
  });
  for (let i = 0; i < 4; i++) {
    await settle(page);
    await more.click();
  }
  await settle(page);
  await expect.poll(count).toBe(5);

  // A search for a word the page shows anyway doesn't hide it. What is new is hidden.
  await page.getByLabel('Search').click();
  await page.keyboard.type('Marketing');
  await settle(page);
  await page.getByRole('button', { name: 'Marketing plan' }).click();
  await settle(page);
  await page.getByLabel('Search').fill('Zorilla');
  await settle(page);
  await page.getByRole('button', { name: 'About' }).click();
  await expect.poll(count).toBe(8);
  expect(await page.evaluate(() => (window as unknown as { blinks: string[] }).blinks)).toEqual([]);
  const steps = await storedStepsFromExtension();
  expect(steps.slice(-3).map((s) => s.caption)).toEqual([
    'Click the Search field.',
    'Click Marketing plan.',
    'Click About •••.',
  ]);
  expect(steps.filter((s) => s.uncertain).length).toBeLessThanOrEqual(1);

  // The embedded page nobody could mask is painted over in the picture.
  await page.bringToFront();
  const box = (await page.locator('#closed').boundingBox())!;
  const reader = await context.newPage();
  await reader.goto(`chrome-extension://${extensionId}/upload.html`);
  const colour = await reader.evaluate(
    async ({ x, y, w, h }) => {
      const steps = await new Promise<{ index: number; image: Blob }[]>((resolve) => {
        const open = indexedDB.open('recorder');
        open.onsuccess = () => {
          const get = open.result.transaction('steps').objectStore('steps').getAll();
          get.onsuccess = () => {
            open.result.close();
            resolve(get.result);
          };
        };
      });
      const image = await createImageBitmap(steps.at(-1)!.image);
      const canvas = new OffscreenCanvas(image.width, image.height);
      const c = canvas.getContext('2d')!;
      c.drawImage(image, 0, 0);
      return [
        [x + 2, y + 2],
        [x + w / 2, y + h / 2],
        [x + w - 3, y + h - 3],
      ].map(([a, b]) => [...c.getImageData(a! * 2, b! * 2, 1, 1).data].slice(0, 3).join());
    },
    { x: box.x, y: box.y, w: box.width, h: box.height },
  );
  expect(colour).toEqual(Array(3).fill('201,201,210'));
  await reader.close();

  // A part that was hidden doesn't stay hidden when the app shows another page in its place.
  const pop = await popup();
  await pop.evaluate(() => chrome.runtime.sendMessage({ t: 'control', action: 'pick' }));
  await pop.close();
  await page.bringToFront();
  await expect(control).toBeVisible();
  await page.locator('.part').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.part')).toHaveCSS('opacity', '0');
  await page.getByRole('button', { name: 'Other page' }).click();
  await expect(page.locator('.part')).toHaveText('Opening hours');
  await expect(page.locator('.part')).toHaveCSS('opacity', '1');

  // The control comes when the mouse rests in its corner, and goes when it leaves.
  await expect(control).toBeHidden();
  const height = await page.evaluate(() => innerHeight);
  await page.mouse.move(60, height - 40);
  await expect(control).toBeVisible();
  await page.mouse.move(500, 200);
  await expect(control).toBeHidden();
  await cancel();
  await page.close();
});

async function cancel() {
  const pop = await popup();
  await pop.getByRole('button', { name: 'Delete recording' }).click();
  await expect(pop.getByRole('button', { name: 'Start recording' })).toBeVisible();
  await pop.close();
  expect(await storedStepsFromExtension()).toEqual([]);
}

test('pause, undo, quick clicks and hover menus', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['shop']!);
  await startRecording(page);
  const control = async (name: string) => {
    const pop = await popup();
    await pop.getByRole('button', { name }).click();
    await expect(pop.getByRole('status')).toBeVisible();
    await pop.close();
    await page.bringToFront();
  };
  // A hover menu, saved without a click.
  await page.locator('#nav').hover();
  await expect(page.locator('#sub')).toBeVisible();
  await worker.evaluate(() =>
    (globalThis as unknown as { captureNow(): Promise<void> }).captureNow(),
  );
  await expect.poll(count).toBe(1);
  await expect(page.locator('#sub')).toBeVisible();

  await control('Pause');
  await page.getByText('Scroll down').click();
  await page.waitForTimeout(500);
  expect(await count()).toBe(1);
  await control('Resume');

  // Faster than the browser can take pictures: every click is kept, doubtful ones are marked.
  await page.getByRole('button', { name: 'Show more lamps' }).scrollIntoViewIfNeeded();
  const more = page.getByRole('button', { name: 'Show more lamps' });
  for (let i = 0; i < 4; i++) {
    await more.click();
    await page.evaluate((n) => (document.title = `Shop ${n}`), i);
    await page.evaluate(
      (n) => document.querySelector('#more')!.setAttribute('data-x', String(n)),
      i,
    );
  }
  await expect.poll(count).toBe(5);
  await expect
    .poll(async () => (await storedStepsFromExtension()).some((s) => s.uncertain))
    .toBe(true);
  await page.bringToFront();

  await control('Undo step');
  await expect.poll(count).toBe(4);
  await cancel();
  await page.close();
});

test('taking your time over a list is still one step', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['shop']!);
  await startRecording(page);
  const list = page.getByLabel('Sort by');
  await list.click();
  await expect.poll(count).toBe(1);
  await page.waitForTimeout(1500);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(list).toHaveValue('Price');
  await page.waitForTimeout(500);
  expect(await count()).toBe(1);
  await cancel();
  await page.close();
});

test('a page that is slow to draw never shows our control', async () => {
  const page = await context.newPage();
  await page.goto(apps.hosts['shop']!);
  await startRecording(page);
  // Drawing takes long here, while scripts and timers go on as usual.
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) {
      const layer = document.createElement('div');
      layer.style.cssText = `position:fixed;inset:0;pointer-events:none;backdrop-filter:blur(${20 + i}px)`;
      document.body.append(layer);
      layer.animate([{ opacity: 0.01 }, { opacity: 0.02 }], {
        duration: 300,
        iterations: Infinity,
      });
    }
  });
  for (let i = 1; i <= 3; i++) {
    await worker.evaluate(() =>
      (globalThis as unknown as { captureNow(): Promise<void> }).captureNow(),
    );
    await expect.poll(count, { timeout: 20_000 }).toBe(i);
  }
  const { page: editor, url } = await finish();
  const draft = await readDraft(editor, url);
  expect(draft.steps).toHaveLength(3);
  for (const s of draft.steps) expect(near(s.corner, [23, 22, 28])).toBe(false);
  await page.close();
  await editor.close();
});

test('a crash loses nothing, and the upload waits for the connection', async () => {
  let page = await context.newPage();
  await page.goto(apps.hosts['desk']!);
  await startRecording(page);
  const click = recorder([]);
  await click(page, page.getByRole('link', { name: 'Sign in' }), '');
  // The browser goes away without warning.
  await context.close();
  await launch();
  const pop = await popup();
  await expect(pop.getByText('Unfinished recording: 1 steps')).toBeVisible();

  // The server can't be reached at first.
  let failures = 0;
  await context.route('**/api/recorder/recordings', (route) =>
    failures++ < 2 ? route.abort('connectionrefused') : route.continue(),
  );
  const opened = context.waitForEvent('page');
  await pop.getByRole('button', { name: 'Upload' }).click();
  page = await opened;
  await expect(page.getByText("Can't reach the server.", { exact: false })).toBeVisible();
  await page.waitForURL(/\/demos\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  expect(failures).toBeGreaterThan(2);
  await expect(page.getByRole('listbox', { name: 'Steps' }).getByRole('option')).toHaveCount(2);
  await pop.reload();
  await expect(pop.getByText('Unfinished recording')).toHaveCount(0);
  await pop.close();
});

test('disconnecting from the website stops the recorder', async () => {
  const page = await context.newPage();
  await page.goto(`${base()}/recorders`);
  if (page.url().includes('/sign-in')) {
    await signIn(page, admin.email, admin.password);
    await page.goto(`${base()}/recorders`);
  }
  // The recorder people download is the one built with this server.
  await expect(page.getByRole('link', { name: 'Download the recorder' })).toBeVisible();
  const file = await page.request.get(`${base()}/recorders/download`);
  expect((await file.body()).subarray(0, 2).toString()).toBe('PK');
  await page.getByRole('button', { name: /^Disconnect Chrome on/ }).click();
  await expect(page.getByText('No recorder is connected to your account.')).toBeVisible();
  const pop = await popup();
  await expect(pop.getByRole('alert')).toContainText('disconnected from your account');
  await pop.close();

  // The API refuses calls without a token, even from someone signed in.
  const { workspaceId } = loadStory();
  const response = await page.request.post(`${base()}/api/recorder/recordings`, {
    data: { id: crypto.randomUUID(), workspaceId, title: '' },
  });
  expect(response.status()).toBe(401);
  await page.close();
});
