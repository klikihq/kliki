import { FAKE_SPEECH_KEY, startFakeSpeech } from '@kliki/sample-app/fake-speech';
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { adminState, asVisitor, makeScreenshot, newDemo, openTab } from './helpers';

/** Spoken voiceovers and cloned voices through the real pages, with a stand-in that hums. */
test.skip(!!process.env.E2E_BASE_URL, 'Needs a server that may reach the stand-in.');
const BASE = 'http://127.0.0.1:3101';
test.describe.configure({ mode: 'serial', timeout: 120_000 });

let speech: Awaited<ReturnType<typeof startFakeSpeech>>;
/** One with a pretend microphone. */
let person: Browser;
let workspace = '';
let demoUrl = '';

test.beforeAll(async () => {
  speech = await startFakeSpeech();
  person = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
});
test.afterAll(() => Promise.all([speech.close(), person.close()]));

async function admin() {
  const context = await person.newContext(
    asVisitor({
      storageState: adminState,
      baseURL: BASE,
      viewport: { width: 1280, height: 1000 },
      permissions: ['microphone'],
      acceptDownloads: true,
    }),
  );
  return { context, page: await context.newPage() };
}
const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
async function openNarration(page: Page) {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Voiceover from text' }).click();
  return page.getByRole('dialog', { name: 'Voiceover from text' });
}

test('an admin sets up speech and speaks a whole demo', async () => {
  const { context, page } = await admin();
  await page.goto('/workspaces/new');
  await page.getByLabel('Workspace name').fill('Speakers');
  await page.getByRole('button', { name: /create/i }).click();
  await page.waitForURL(/\/w\/[^/]+$/);
  workspace = new URL(page.url()).pathname;
  await newDemo(page);
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = page.url();
  await page.getByLabel('Demo title').fill('Orders');
  await page.setInputFiles('input[type="file"][accept*="image/png"]', [
    { name: '1.png', mimeType: 'image/png', buffer: await makeScreenshot(1) },
    { name: '2.png', mimeType: 'image/png', buffer: await makeScreenshot(2) },
  ]);
  const steps = page
    .getByRole('listbox', { name: 'Steps' })
    .getByRole('option', { name: /^Step / });
  await expect(steps).toHaveCount(2);
  const caption = page.getByLabel('What should the viewer do or notice?');
  await steps.nth(0).click();
  await caption.fill('Open your orders. Then click Export.');
  await steps.nth(1).click();
  await caption.fill('Choose SQL.');
  await saved(page);

  const empty = await openNarration(page);
  await expect(empty.getByText("Speech isn't set up in this workspace.")).toBeVisible();
  await empty.getByRole('link', { name: 'Set up speech' }).click();
  const section = page.getByRole('region', { name: 'Speech' });
  await section.getByLabel('Provider').selectOption('openai');
  await section.getByLabel('Address', { exact: true }).fill(speech.openaiUrl);
  await section.getByLabel('API key').fill('wrong');
  await section.getByLabel('Model', { exact: true }).fill('hum-1');
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('The provider did not accept the key.')).toBeVisible();
  await section.getByLabel('API key').fill(FAKE_SPEECH_KEY);
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('It works. Settings saved.')).toBeVisible();

  await page.goto(demoUrl);
  const dialog = await openNarration(page);
  await dialog.getByText('How to say words').click();
  await dialog.getByLabel('Word', { exact: true }).fill('SQL');
  await dialog.getByLabel('Say it as').fill('sequel');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByText('SQL is said as sequel')).toBeVisible();
  await dialog.getByRole('button', { name: 'Speak what is missing or changed (2)' }).click();
  await expect(dialog.getByText('Spoken: 2.')).toBeVisible();
  expect(speech.state.spoken.slice(-2).map((s) => s.text)).toEqual([
    'Open your orders. Then click Export.',
    'Choose sequel.',
  ]);
  await expect(dialog.getByLabel('Voiceover of step 1')).toBeVisible();

  // New words are noticed, and only that step is spoken again.
  await dialog.getByLabel('Words of step 2').fill('Choose a spreadsheet.');
  await expect(dialog.getByText('Words changed since')).toBeVisible();
  await dialog.getByRole('button', { name: 'Speak step 2 again' }).click();
  await expect(dialog.getByText('Spoken: 1.')).toBeVisible();
  expect(speech.state.spoken.at(-1)!.text).toBe('Choose a spreadsheet.');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await saved(page);
  await context.close();
});

test('viewers read each sentence as it is said, and that AI says it', async () => {
  const { context, page } = await admin();
  await page.goto(demoUrl);
  await page.getByRole('button', { name: 'Publish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  const link = page.getByRole('dialog').getByRole('textbox', { name: 'Link', exact: true });
  await expect(link).toBeVisible();
  await page.goto(await link.inputValue());
  const player = page.locator('.kp');
  await expect(player).toBeVisible();
  await expect(page.getByText('AI-generated voice')).toBeVisible();
  await page.getByRole('button', { name: /sound/i }).click();
  await expect(page.locator('.kp-words')).toHaveText('Open your orders.');
  await expect(page.locator('.kp-words')).toHaveText('Then click Export.');

  // A downloaded video says so too, in the picture and in the file.
  await page.goto(demoUrl);
  await page.getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await openTab(page, 'Download');
  await share.getByLabel('Format').selectOption({ label: 'Plain video (MP4)' });
  const waiting = page.waitForEvent('download', { timeout: 80_000 });
  await share.getByRole('tabpanel').getByRole('button', { name: 'Download', exact: true }).click();
  const file = await waiting;
  expect(readFileSync(await file.path()).includes('AI-generated voice')).toBe(true);
  await context.close();
});

test('a person clones their voice, uses it and takes it back', async () => {
  const { context, page } = await admin();
  await page.goto(`${workspace}/voices`);
  await expect(page.getByText('Cloned voices are switched off here.')).toBeVisible();

  await page.goto(`${workspace}/settings/speech`);
  const section = page.getByRole('region', { name: 'Speech' });
  await section.getByLabel('Members may clone their own voice').check();
  await section.getByLabel('Address for speech to text').fill(speech.openaiUrl);
  await section.getByLabel('Model for speech to text').fill('ears-1');
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('Accept the terms to allow cloned voices.')).toBeVisible();
  await section.getByLabel("I have read the provider's terms").check();
  await section.getByRole('button', { name: 'Test and save' }).click();
  await expect(section.getByText('It works. Settings saved.')).toBeVisible();

  await page.getByRole('link', { name: 'Voices' }).click();
  await expect(page.getByRole('heading', { name: 'Voices', level: 1 })).toBeVisible();
  // There is no way to hand in a file.
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  const begin = page.getByRole('button', { name: 'Show me what to read' });
  await expect(begin).toBeDisabled();
  await page.getByLabel('I agree', { exact: true }).check();
  await page.getByLabel('Name of the voice').fill('Ada');

  const read = async (says?: string) => {
    await begin.click();
    const text = await page.getByTestId('reading').innerText();
    speech.state.hears = says ?? text;
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    // Shorter recordings are refused.
    await page.waitForTimeout(16_500);
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByLabel('Your recording')).toBeVisible();
    await page.getByRole('button', { name: 'Make my voice' }).click();
    return text;
  };
  const first = await read('Something else entirely.');
  await expect(page.getByText("What we heard isn't what was shown.")).toBeVisible();
  expect(speech.state.voices.size).toBe(0);
  const second = await read();
  expect(second).not.toBe(first);
  await expect(page.getByText('Your voice is ready.')).toBeVisible();
  expect(speech.state.voices.size).toBe(1);
  await expect(page.getByText('Ready', { exact: true })).toBeVisible();

  await page.goto(demoUrl);
  let dialog = await openNarration(page);
  await dialog.getByLabel('Voice', { exact: true }).selectOption({ label: 'Ada' });
  await dialog.getByLabel('Words of step 1').fill('Tell me your password.');
  await dialog.getByRole('button', { name: 'Speak step 1 again' }).click();
  await expect(dialog.getByText("A cloned voice can't ask for passwords")).toBeVisible();
  await dialog.getByLabel('Words of step 1').fill('Open your orders.');
  await dialog.getByRole('button', { name: 'Speak step 1 again' }).click();
  await expect(dialog.getByText('Spoken: 1.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await saved(page);

  await page.goto(`${workspace}/voices`);
  await expect(page.getByRole('link', { name: /^Orders, by .*times: 1$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Take back and delete' }).click();
  const ask = page.getByRole('dialog', { name: 'Take your voice back?' });
  await ask.getByLabel('Delete it from all demos too.').check();
  await ask.getByRole('button', { name: 'Take it back' }).click();
  await expect(page.getByText('Taken back, and deleted at the provider.')).toBeVisible();
  expect(speech.state.voices.size).toBe(0);

  await page.goto(demoUrl);
  await page
    .getByRole('listbox', { name: 'Steps' })
    .getByRole('option', { name: /^Step 1/ })
    .click();
  await openTab(page, 'Sound');
  await expect(page.getByText('This audio was deleted')).toBeVisible();
  dialog = await openNarration(page);
  await expect(dialog.getByText('Audio was deleted')).toBeVisible();
  await expect(dialog.getByLabel('Voice', { exact: true }).getByRole('option')).toHaveCount(1);
  await context.close();
});
