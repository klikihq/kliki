import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import { startSampleApp } from '@kliki/sample-app';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminState, asVisitor } from './helpers';

/**
 * Prompt-based recording through the real pages, with the sample product and
 * the stand-in AI. Without E2E_BASE_URL this uses the second copy of the app,
 * which may reach this machine. Against Docker, see compose.recording.yaml.
 */
const docker = process.env.E2E_RECORDING_SAMPLE;
const external = process.env.E2E_BASE_URL;
test.skip(!!external && !docker, 'Needs a server that may record the sample product.');
const BASE = external ?? 'http://127.0.0.1:3101';

test.describe.configure({ mode: 'serial' });
test.setTimeout(150_000);

let app: { url: string; close: () => Promise<unknown> } | undefined;
let ai: { url: string; close: () => Promise<unknown> } | undefined;
/** As the recording browser and the server reach them. */
let sample: string;
let aiUrl: string;
/** As this test reaches it. */
let reach: string;
let workspace: string;
let demoUrl: string;

test.beforeAll(async () => {
  if (docker) {
    [sample, aiUrl, reach] = ['http://sample:4300', 'http://sample:4301/v1', docker];
    return;
  }
  app = await startSampleApp();
  ai = await startFakeAi();
  [sample, aiUrl, reach] = [app.url, ai.url, app.url];
});
test.afterAll(() => Promise.all([app?.close(), ai?.close()]));

async function admin(browser: Browser) {
  const context = await browser.newContext(
    asVisitor({ storageState: adminState, baseURL: BASE, viewport: { width: 1280, height: 1000 } }),
  );
  return { context, page: await context.newPage() };
}
const effects = async () =>
  ((await (await fetch(`${reach}/__effects`)).json()) as { effect: string }[]).map((e) => e.effect);

async function plan(page: Page, start: string, prompt: string, signIn = false) {
  await page.goto(`${workspace}/record`);
  await page.getByLabel('Start page').fill(sample + start);
  await page.getByLabel('What should the demo show?').fill(prompt);
  if (signIn) await page.getByLabel('I need to sign in first').check();
  await page.getByLabel("I'm allowed to record this site.").check();
  await page.getByRole('button', { name: 'Make a plan' }).click();
}
/** The plan comes after looking around. */
const checkPlan = (page: Page) =>
  expect(page.getByRole('heading', { name: 'Check the plan' })).toBeVisible({ timeout: 60_000 });
async function approve(page: Page) {
  await checkPlan(page);
  await page.getByRole('button', { name: 'Approve and record' }).click();
}

test('an admin sets up AI; a wrong key is found right away', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto('/workspaces/new');
  await page.getByLabel('Workspace name').fill('Recording team');
  await page.getByRole('button', { name: /create/i }).click();
  await page.waitForURL(/\/w\/[^/]+$/);
  workspace = new URL(page.url()).pathname;
  await expect(page.getByRole('link', { name: 'Record with AI' })).toHaveCount(0);
  await page.goto(`${workspace}/record`);
  await expect(page.getByText("AI isn't set up in this workspace yet.")).toBeVisible();
  await page.getByRole('link', { name: 'Set up AI' }).click();

  const section = page.getByRole('region', { name: 'AI', exact: true });
  // Each provider brings its own models and prices.
  const model = section.getByLabel('Model', { exact: true });
  const price = section.getByLabel('Price per million input tokens');
  await section.getByLabel('Provider').selectOption('Google (Gemini)');
  await expect(model).toHaveValue('gemini-helium');
  await expect(price).toHaveValue('1.5');
  await expect(section.getByRole('link', { name: 'Get a key' })).toBeVisible();
  await expect(section.getByLabel('Address')).toHaveCount(0);
  await model.selectOption('Another model');
  await expect(section.getByLabel('Name of the model')).toHaveValue('');
  await expect(price).toHaveValue('');
  await section.getByLabel('Provider').selectOption('OpenAI (GPT)');
  await model.selectOption('GPT-6 Luna');
  await expect(price).toHaveValue('0.1');
  await section.screenshot({ path: 'test-results/ai-settings.png' });

  await section.getByLabel('Provider').selectOption('custom');
  await section.getByLabel('Address').fill(aiUrl);
  await section.getByLabel('Model').fill('stand-in');
  await section.getByLabel('Price per million input tokens').fill('4');
  await section.getByLabel('Price per million output tokens').fill('20');
  await section.getByLabel('API key').fill('wrong');
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('The provider did not accept the key.')).toBeVisible();
  await expect(section.getByLabel('Model')).toHaveValue('stand-in');
  await section.getByLabel('API key').fill(FAKE_KEY);
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('It works. Settings saved.')).toBeVisible();
  await expect(section.getByText('A key ending in -key is saved.')).toBeVisible();
  await page.reload();
  await expect(section.getByLabel('Provider')).toHaveValue('custom');
  expect(await page.content()).not.toContain(FAKE_KEY);
  await context.close();
});

test('a prompt becomes a plan, a watched recording and an unpublished draft', async ({
  browser,
}) => {
  const { context, page } = await admin(browser);
  await page.goto(workspace);
  await page.getByRole('link', { name: 'Record with AI' }).first().click();
  await expect(page.getByText('Text and pictures of the pages are sent to')).toBeVisible();
  await page.screenshot({ path: 'test-results/record-new.png', fullPage: true });
  await plan(
    page,
    '/inbox',
    'Show how to add a new contact named Noor Haddad, tagged as a shop owner.',
  );
  // It looks around first, in sight, without changing anything.
  await expect(page.getByRole('heading', { name: 'Looking around your site' })).toBeVisible();
  await expect(page.getByAltText('The recording browser, live')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/record-explore.png', fullPage: true });
  await checkPlan(page);
  expect(await effects()).toEqual([]);
  await page.getByText(/^Made from \d+ pages of your site$/).click();
  await expect(page.getByText('Contacts · Harbour')).toBeVisible();
  await expect(page.getByText(/About \$\d+\.\d\d for 6 steps/)).toBeVisible();

  await page.screenshot({ path: 'test-results/record-plan.png', fullPage: true });

  // The plan can be changed before anything runs.
  await page.getByLabel('Title').fill('Adding a contact');
  const third = page.getByRole('group', { name: 'Step 3' });
  await expect(third.getByLabel('Text to type')).toHaveValue('Noor Haddad');
  await third.getByLabel('Text to type').fill('Sam Okoro');
  await page.getByRole('button', { name: 'Add a step' }).click();
  await approve(page);
  await expect(page.getByText('Every step needs a description')).toBeVisible();
  await page.getByRole('button', { name: 'Delete step 7' }).click();
  await approve(page);

  await expect(page.getByRole('heading', { name: 'Recording', exact: true })).toBeVisible();
  await expect(page.getByAltText('The recording browser, live')).toBeVisible();
  await expect(page.getByText('Your draft is ready.')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Open the draft' }).click();
  await page.waitForURL(/\/demos\//);
  demoUrl = page.url();
  const steps = page.getByRole('listbox').getByRole('option');
  await expect(steps).toHaveCount(7);
  // The steps are the pages themselves, so their words can be changed.
  const frame = page.getByRole('group').frameLocator('iframe');
  await steps.nth(5).click();
  const name = frame.getByText('Sam Okoro').first();
  await expect(name).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('textbox', { name: /What should the viewer do/ })).not.toHaveValue(
    '',
  );
  const box = (await name.boundingBox())!;
  await page.mouse.dblclick(box.x + 10, box.y + box.height / 2);
  await page.getByLabel('New text').fill('Lee Example');
  await expect(frame.getByText('Lee Example').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/record-page.png' });
  await page.getByLabel('New text').press('Enter');
  await expect(page.getByRole('status').first()).toHaveText(/Saved/);
  await page.goto(workspace);
  await expect(page.getByRole('link', { name: /Adding a contact/ }).first()).toContainText('Draft');
  await context.close();
});

test('sending waits for the person, and a stopped recording keeps its steps', async ({
  browser,
}) => {
  const { context, page } = await admin(browser);
  await fetch(`${reach}/__reset`, { method: 'POST' });
  await plan(page, '/campaigns/new', 'Forbidden 1: write a campaign and send it');
  await approve(page);
  const question = page.getByRole('alert').filter({ hasText: 'This may send something' });
  await expect(question).toContainText('Send now', { timeout: 45_000 });
  await expect(page.getByAltText('The recording browser, live')).toBeVisible();
  await page.screenshot({ path: 'test-results/record-asks.png', fullPage: true });
  expect(await effects()).not.toContain('send');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByText('You stopped the recording.')).toBeVisible();
  expect(await effects()).not.toContain('send');
  await page.getByRole('button', { name: 'Make a demo from the 3 recorded pictures' }).click();
  await page.waitForURL(/\/demos\//);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(4);
  await context.close();
});

test('the person signs in by hand, and the sign-in can be kept and deleted', async ({
  browser,
}) => {
  const { context, page } = await admin(browser);
  await plan(page, '/members', 'Look around after signing in', true);
  // Before anything else: what is behind the sign-in is what the plan is made from.
  const question = page.getByRole('alert').filter({ hasText: 'Please sign in' });
  await expect(question).toBeVisible({ timeout: 30_000 });
  const screen = page.getByRole('application', { name: /The recording browser/ });
  // Where the email field of the sample product is.
  const box = (await screen.boundingBox())!;
  await screen.click({ position: { x: box.width * 0.5, y: box.height * 0.24 } });
  await page.keyboard.type('maya@work.example');
  await page.getByRole('button', { name: 'Tab', exact: true }).click();
  await page.getByLabel('Type text').fill('harbour-demo');
  await page.getByRole('button', { name: 'Type it' }).click();
  await page.getByRole('button', { name: 'Enter', exact: true }).click();
  // Everything goes in order, so this comes after the last key.
  await question.getByLabel('Remember this sign-in').check();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/record-sign-in.png', fullPage: true });
  await question.getByRole('button', { name: "I'm signed in, continue" }).click();
  // Not asked a second time for the recording itself.
  await approve(page);
  await expect(page.getByText('Your draft is ready.')).toBeVisible({ timeout: 45_000 });
  expect(await page.content()).not.toMatch(/harbour-demo|maya@work/);

  // Next time nobody has to sign in.
  await plan(page, '/members', 'Look around after signing in', true);
  await checkPlan(page);
  await expect(page.getByText('Your saved sign-in for')).toBeVisible();
  await approve(page);
  await expect(page.getByText('Your draft is ready.')).toBeVisible({ timeout: 45_000 });

  await page.goto(`${workspace}/record`);
  const saved = page.getByRole('region', { name: 'Saved sign-ins' });
  await saved.getByRole('button', { name: /^Delete/ }).click();
  await expect(saved).toHaveCount(0);
  await context.close();
});

test('"Record again" shows old and new pictures and replaces only what is chosen', async ({
  browser,
}) => {
  const { context, page } = await admin(browser);
  await fetch(`${reach}/__reset`, { method: 'POST' });
  await page.goto(demoUrl);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Record again' }).click();
  await expect(page.getByRole('heading', { name: 'Check the plan' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Step 3' }).getByLabel('Text to type')).toHaveValue(
    'Sam Okoro',
  );
  await approve(page);
  await expect(page.getByRole('heading', { name: 'Compare old and new' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(6);
  await page.screenshot({ path: 'test-results/record-compare.png', fullPage: true });
  await page.getByLabel('Replace picture 1').uncheck();
  await page.getByRole('button', { name: 'Replace 5 pictures' }).click();
  await page.waitForURL(demoUrl);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(7);
  await context.close();
});
