import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminState, asVisitor, makeScreenshot, newDemo } from './helpers';

/**
 * AI writing, the check, the API and the assistant through the real pages, with the stand-in
 * AI. Uses the second copy of the app, which may reach this machine.
 */
test.skip(!!process.env.E2E_BASE_URL, 'Needs a server that may reach the stand-in AI.');
const BASE = 'http://127.0.0.1:3101';

test.describe.configure({ mode: 'serial', timeout: 90_000 });

let ai: Awaited<ReturnType<typeof startFakeAi>>;
let workspace = '';
let demoUrl = '';
let key = '';

test.beforeAll(async () => {
  ai = await startFakeAi();
});
test.afterAll(() => ai.close());

async function admin(browser: Browser) {
  const context = await browser.newContext(
    asVisitor({ storageState: adminState, baseURL: BASE, viewport: { width: 1280, height: 1000 } }),
  );
  return { context, page: await context.newPage() };
}
const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
const menu = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name }).click();
};
const steps = (page: Page) =>
  page.getByRole('listbox', { name: 'Steps' }).getByRole('option', { name: /^Step / });
const caption = (page: Page) => page.getByLabel('What should the viewer do or notice?');

test('without AI, the dialog leads to the settings', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto('/workspaces/new');
  await page.getByLabel('Workspace name').fill('Writers');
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
  await expect(steps(page)).toHaveCount(2);
  await saved(page);
  await menu(page, 'Write with AI');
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
  await context.close();
});

test('AI writes captions; only what is ticked is used, and undo takes it back', async ({
  browser,
}) => {
  const { context, page } = await admin(browser);
  await page.goto(demoUrl);
  await menu(page, 'Write with AI');
  const dialog = page.getByRole('dialog', { name: 'Write with AI' });
  await expect(dialog.getByText(/pictures of these steps are sent to 127\.0\.0\.1/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Get suggestions' }).click();
  await expect(dialog.getByText('Nothing has changed yet.')).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await dialog.screenshot({ path: 'test-results/writing-review.png' });
  await dialog.getByRole('checkbox', { name: 'Step 2' }).uncheck();
  await dialog.getByRole('button', { name: 'Use these changes (1)' }).click();
  await expect(page.getByText('Changes made: 1.')).toBeVisible();
  await steps(page).first().click();
  await expect(caption(page)).toHaveValue('What step 1 shows');
  await steps(page).nth(1).click();
  await expect(caption(page)).toHaveValue('');
  await page.getByRole('button', { name: 'Undo' }).click();
  await steps(page).first().click();
  await expect(caption(page)).toHaveValue('');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(caption(page)).toHaveValue('What step 1 shows');

  // In your own words.
  await menu(page, 'Write with AI');
  await dialog.getByLabel('What should it do?').selectOption('Something else, in your words');
  await dialog.getByLabel('What should change?').fill('write "Board" instead of "Orders"');
  await dialog.getByRole('button', { name: 'Get suggestions' }).click();
  await dialog.getByRole('button', { name: 'Use these changes (1)' }).click();
  await expect(page.getByLabel('Demo title')).toHaveValue('Board');
  await saved(page);
  await context.close();
});

test('translations can be made by AI', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(demoUrl);
  await menu(page, 'Translations');
  const texts = page.getByRole('dialog', { name: 'Translations' });
  await texts.getByLabel('Add a language').selectOption({ value: 'de' });
  await texts.getByRole('button', { name: 'Add', exact: true }).click();
  await texts.getByRole('button', { name: 'Translate with AI' }).click();
  const dialog = page.getByRole('dialog', { name: 'Write with AI' });
  await expect(dialog.getByLabel('Translate into')).toHaveValue('de');
  await dialog.getByRole('button', { name: 'Get suggestions' }).click();
  await dialog.getByRole('button', { name: /^Use these changes/ }).click();
  await menu(page, 'Translations');
  await expect(texts.getByRole('textbox', { name: 'Deutsch: Title, Demo' })).toHaveValue(
    'de: Board',
  );
  await expect(texts.getByRole('button', { name: 'Translate with AI' })).toHaveCount(0);
  await context.close();
});

test('the check finds what is left to look at and leads there', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(demoUrl);
  await steps(page).first().click();
  await caption(page).fill('Write to eva@northwind.com');
  await menu(page, 'Check the demo');
  const dialog = page.getByRole('dialog', { name: 'Check the demo' });
  await expect(
    dialog.getByText('An email address can be read here: eva@northwind.com'),
  ).toBeVisible();
  await expect(dialog.getByText('This step has no caption.')).toBeVisible();
  await dialog.screenshot({ path: 'test-results/check.png' });
  await dialog
    .getByRole('listitem')
    .filter({ hasText: 'This step has no caption.' })
    .getByRole('button', { name: 'Step 2' })
    .click();
  await expect(steps(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await saved(page);
  await context.close();
});

test('a key works for the API until it is removed, and open editors see its changes', async ({
  browser,
  request,
}) => {
  const { context, page } = await admin(browser);
  await page.goto(workspace);
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await page.getByRole('button', { name: 'Make a key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make a key' });
  await dialog.getByLabel('Name', { exact: true }).fill('Build');
  await dialog.getByLabel('Create and change demos').check();
  await dialog.getByRole('button', { name: 'Make a key' }).click();
  key = await page.getByLabel('Your new key').inputValue();
  expect(key).toMatch(/^kliki_/);
  await page.screenshot({ path: 'test-results/api.png', fullPage: true });
  await page.keyboard.press('Escape');

  const headers = { Authorization: `Bearer ${key}` };
  const list = (await (await request.get(`${BASE}/api/v1/demos`, { headers })).json()) as {
    demos: { id: string; title: string }[];
  };
  expect(list.demos.map((d) => d.title)).toEqual(['Board']);
  const editor = await context.newPage();
  await editor.goto(demoUrl);
  await expect(editor.getByLabel('Demo title')).toHaveValue('Board');
  // Live editing has to be connected before a change can arrive.
  await editor.waitForTimeout(2000);
  const changed = await request.patch(`${BASE}/api/v1/demos/${list.demos[0]!.id}`, {
    headers,
    data: { title: 'From a program' },
  });
  expect(changed.status()).toBe(200);
  await expect(editor.getByLabel('Demo title')).toHaveValue('From a program');
  expect(
    (await request.post(`${BASE}/api/v1/demos/${list.demos[0]!.id}/publish`, { headers })).status(),
  ).toBe(403);

  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, remove Build' }).click();
  await expect(page.getByText('It stopped working at once.')).toBeVisible();
  expect((await request.get(`${BASE}/api/v1/demos`, { headers })).status()).toBe(401);
  await context.close();
});

test('the assistant answers visitors, admits what it does not know and passes them on', async ({
  browser,
}) => {
  const { context, page } = await admin(browser);
  await page.goto(`${workspace}/assistant`);
  await page.getByLabel('Visitors can use the assistant').check();
  await page.getByRole('button', { name: 'Add a fact' }).click();
  await page.getByLabel('Question', { exact: true }).fill('When is support open?');
  await page.getByLabel('Answer', { exact: true }).fill('Support is open from 9 to 17');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const address = await page.getByRole('link', { name: 'Open' }).getAttribute('href');

  const visitor = await browser.newContext(asVisitor());
  const chat = await visitor.newPage();
  await chat.goto(address!);
  await chat.getByLabel('Your question').fill('When is support open?');
  await chat.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(chat.getByRole('log')).toContainText('Support is open from 9 to 17');
  await chat.getByLabel('Your question').fill('Do you ship to Mars?');
  await chat.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(chat.getByRole('log')).toContainText("I don't know that.");
  await expect(chat.getByRole('log').getByRole('listitem')).toHaveCount(2);
  await chat.screenshot({ path: 'test-results/assistant.png', fullPage: true });
  await chat.getByLabel('Your email address').fill('ada@example.com');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByText('Your question was passed on.')).toBeVisible();
  await visitor.close();

  await page.reload();
  const first = page.getByRole('listitem').filter({ hasText: 'Do you ship to Mars?' });
  await expect(first).toContainText('ada@example.com');
  await first.getByRole('button', { name: 'Mark as answered' }).click();
  await expect(first).toContainText('Answered');
  await page.screenshot({ path: 'test-results/assistant-admin.png', fullPage: true });
  await context.close();
});
