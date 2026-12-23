import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminState, asVisitor, loadStory, makeScreenshot } from './helpers';

test.describe.configure({ mode: 'serial' });

/** Looks like a person's browser: Playwright's own says it is automated, and isn't counted. */
async function person(browser: Browser, options: { userAgent?: string; robot?: boolean } = {}) {
  const context = await browser.newContext(
    asVisitor({
      userAgent:
        options.userAgent ??
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36',
    }),
  );
  if (!options.robot)
    await context.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }),
    );
  return { context, page: await context.newPage() };
}

async function admin(browser: Browser) {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  return { context, page: await context.newPage() };
}

const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
const next = (page: Page) => page.locator('.kp-bubble .kp-actions .kp-btn').last().click();
/** Leaves only after what happened so far has been stored. */
async function leave(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.context().close();
}

let demoUrl: string;
let shareUrl: string;
let personalUrl: string;

test('an editor adds a form, a variable and a tracked link', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await admin(browser);
  await page.goto(`/w/${workspaceId}`);
  await page.getByRole('button', { name: 'New demo' }).click();
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = page.url();
  await page.getByLabel('Demo title').fill('Lead demo');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (
    await chooser
  ).setFiles(
    await Promise.all(
      [1, 2, 3].map(async (n) => ({
        name: `${n}.png`,
        mimeType: 'image/png',
        buffer: await makeScreenshot(n),
      })),
    ),
  );
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(steps).toHaveCount(4);

  await steps.nth(0).click();
  await page.getByLabel('What should the viewer do or notice?').fill('Hello {{first_name}}');
  await steps.nth(1).click();
  await page.getByLabel('What should the viewer do or notice?').fill('Tell us who you are');
  await page.getByRole('button', { name: 'Add a form' }).click();
  await page.getByRole('button', { name: 'Add a question' }).click();
  const second = page.getByRole('group', { name: 'Question 2' });
  await second.getByLabel('Text', { exact: true }).fill('First name');
  await second.getByLabel('Use the answer as').fill('first_name');
  await page.getByLabel('Viewers must send it to go on').check();
  await steps.nth(2).click();
  await page.getByLabel('What should the viewer do or notice?').fill('Thanks, {{first_name}}');
  await steps.nth(3).click();
  await page.getByLabel('Button text').fill('Book a call');
  await page.getByLabel('Button link').fill('https://example.com/book');
  await saved(page);

  // Publishing needs a fallback first.
  await page.getByRole('button', { name: 'Publish' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('button', { name: 'Publish' }).click();
  await expect(dialog.getByRole('alert')).toContainText('fallback');
  await page.keyboard.press('Escape');
  await page.getByLabel('Fallback for {{first_name}}').fill('there');
  await saved(page);
  await page.getByRole('button', { name: 'Publish' }).click();
  await dialog.getByRole('button', { name: 'Publish' }).click();
  shareUrl = await dialog.getByRole('textbox', { name: 'Link', exact: true }).inputValue();

  await dialog.getByLabel('Name', { exact: true }).fill('Maya at Acme');
  await dialog.getByLabel('Value for {{first_name}}').fill('Maya');
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const copy = dialog.getByRole('button', { name: 'Copy link for Maya at Acme' });
  personalUrl = (await copy.getAttribute('data-link'))!;
  expect(personalUrl).not.toContain('Maya');
  await page.screenshot({ path: 'test-results/share.png' });
  await page.keyboard.press('Escape');
  await steps.nth(1).click();
  await page.getByRole('heading', { name: 'Form', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/editor.png' });
  await context.close();
});

test('a scripted set of visits gives exactly the expected numbers', async ({ browser }) => {
  // 1. Maya comes by a personal link, sends the form, finishes and clicks the button.
  const maya = await person(browser);
  await maya.page.goto(personalUrl);
  await expect(maya.page.locator('.kp-caption')).toHaveText('Hello Maya');
  await next(maya.page);
  // Required: there is no way past it, by button or by key.
  await expect(maya.page.locator('.kp-bubble .kp-actions .kp-btn').last()).toBeHidden();
  await maya.page.keyboard.press('ArrowRight');
  await maya.page.getByRole('button', { name: 'Send' }).click();
  await expect(maya.page.getByText('Please fill this in.').first()).toBeVisible();
  await maya.page.getByLabel('Work email').fill('not an email');
  await maya.page.getByLabel('First name').fill('<b>May</b>');
  await maya.page.getByRole('button', { name: 'Send' }).click();
  await expect(maya.page.getByText('Enter an email address')).toBeVisible();
  await maya.page.getByLabel('Work email').fill('maya@acme.example');
  await maya.page.getByRole('button', { name: 'Send' }).click();
  await expect(maya.page.locator('.kp-caption')).toHaveText('Thanks, <b>May</b>');
  await next(maya.page);
  await maya.page.route('https://example.com/**', (route) => route.fulfill({ body: 'booked' }));
  await maya.page.getByRole('link', { name: 'Book a call' }).click();
  await expect(maya.page.getByText('booked')).toBeVisible();
  await maya.context.close();

  // 2 and 3. One phone, twice: leaves at step 1, then at step 2.
  const phone = await person(browser, {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1',
  });
  await phone.page.goto(shareUrl);
  await expect(phone.page.locator('.kp-caption')).toHaveText('Hello there');
  await phone.page.waitForLoadState('networkidle');
  await phone.page.goto(shareUrl);
  await next(phone.page);
  await expect(phone.page.locator('.kp-caption')).toHaveText('Tell us who you are');
  await leave(phone.page);

  // Not counted: an automated browser, a crawler, and a member who is signed in.
  for (const options of [
    { robot: true },
    { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
  ]) {
    const bot = await person(browser, options);
    await bot.page.goto(shareUrl);
    await next(bot.page);
    await leave(bot.page);
  }
  const { page, context } = await admin(browser);
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }),
  );
  await page.goto(shareUrl);
  await next(page);
  await page.waitForLoadState('networkidle');

  await page.goto(`${demoUrl}/results`);
  const metric = (name: string) =>
    page
      .locator('dl > div', { has: page.getByText(name, { exact: true }) })
      .locator('dd > span')
      .first();
  await expect(metric('Views')).toHaveText('3');
  await expect(metric('Visitors')).toHaveText('2');
  await expect(metric('Finished')).toHaveText('33%');
  await expect(metric('Button clicks')).toHaveText('1');
  await expect(metric('Forms sent')).toHaveText('1');
  const rows = async (name: string) =>
    (await page.getByRole('region', { name }).locator('tbody tr').allInnerTexts()).map((r) =>
      r.replace(/\s+/g, ' ').trim(),
    );
  expect(await rows('Where people stop')).toEqual([
    '1. Hello {{first_name}} 3 (100%) 1',
    '2. Tell us who you are 2 (67%) 1',
    '3. Thanks, {{first_name}} 1 (33%) 0',
  ]);
  expect(await rows('Devices')).toEqual(['Phone 2 (67%)', 'Computer 1 (33%)']);
  expect((await rows('Tracked links'))[0]).toMatch(/^Maya at Acme 1 1 /);

  await page.getByLabel('Tracked link', { exact: true }).selectOption({ label: 'Maya at Acme' });
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(metric('Views')).toHaveText('1');
  await expect(metric('Finished')).toHaveText('100%');
  await page.screenshot({ path: 'test-results/results.png', fullPage: true });
  await context.close();
});

test('leads can be read, downloaded and deleted', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await admin(browser);
  await page.goto(`/w/${workspaceId}/leads`);
  await expect(page.getByRole('heading', { name: '<b>May</b>' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download (CSV)' }).click();
  const csv = readFileSync(await (await download).path(), 'utf8');
  expect(csv).toContain('maya@acme.example');

  await page.getByRole('link', { name: 'See the visit' }).click();
  await expect(page.getByText('Reached the end screen')).toBeVisible();
  await page.screenshot({ path: 'test-results/visit.png', fullPage: true });
  await page.getByRole('button', { name: "Delete this person's data" }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL(/\/results$/);
  await expect(page.getByRole('rowheader', { name: 'Maya at Acme' })).toBeVisible(); // The link stays.
  await expect(page.getByRole('link', { name: '<b>May</b>' })).toHaveCount(0);
  await page.goto(`/w/${workspaceId}/leads`);
  await expect(page.getByRole('heading', { name: 'No answers yet' })).toBeVisible();
  await context.close();
});

test('viewers are asked first when the workspace wants that', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await admin(browser);
  await page.goto(`/w/${workspaceId}/settings`);
  await page.getByLabel('Ask viewers before storing').check();
  const keep = page.getByLabel('Keep visits for');
  await keep.selectOption('');
  await page.getByRole('button', { name: 'Save privacy settings' }).click();
  await expect(page.getByText('Privacy settings saved.')).toBeVisible();
  await expect(keep).toHaveValue(''); // The list doesn't jump back after saving.

  const shy = await person(browser);
  const sent: string[] = [];
  shy.page.on('request', (r) => {
    if (r.url().includes('/api/visits')) sent.push(r.url());
  });
  await shy.page.goto(shareUrl);
  await next(shy.page);
  await expect(shy.page.locator('.kp-caption')).toHaveText('Tell us who you are');
  await shy.page.screenshot({ path: 'test-results/form.png' });
  expect(sent).toEqual([]);
  expect(await shy.page.evaluate(() => localStorage.length)).toBe(0);
  await shy.page.getByRole('button', { name: "Don't allow" }).click();
  // Watching and answering still work after a no.
  await shy.page.getByLabel('Work email').fill('shy@example.com');
  await shy.page.getByLabel('First name').fill('Shy');
  await shy.page.getByRole('button', { name: 'Send' }).click();
  await expect(shy.page.locator('.kp-caption')).toHaveText('Thanks, Shy');
  expect(sent.map((u) => new URL(u).pathname)).toEqual(['/api/visits/form']);
  await shy.context.close();
  await page.goto(`/w/${workspaceId}/leads`);
  await expect(page.getByText('Visit not stored')).toBeVisible();

  await page.goto(`/w/${workspaceId}/settings`);
  await page.getByLabel('Ask viewers before storing').uncheck();
  await page.getByRole('button', { name: 'Save privacy settings' }).click();
  await expect(page.getByText('Privacy settings saved.')).toBeVisible();
  await context.close();
});

test('webhooks refuse private addresses and log what went wrong', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await admin(browser);
  await page.goto(`/w/${workspaceId}/settings`);
  const section = page.getByRole('region', { name: 'Webhooks' });
  await section.getByLabel('Address').fill('https://169.254.169.254/latest');
  await section.getByRole('button', { name: 'Add webhook' }).click();
  await expect(section.getByText('inside a private network')).toBeVisible();
  await section.getByLabel('Address').fill('https://hooks.invalid/x');
  await section.getByRole('button', { name: 'Add webhook' }).click();
  await expect(section.getByLabel('Signing secret')).toHaveValue(/^whsec_/);
  await section.getByRole('button', { name: 'Send test' }).click();
  await expect(section.getByText("The address doesn't exist.")).toBeVisible({ timeout: 15_000 });
  await section.getByRole('button', { name: 'Remove', exact: true }).click();
  await section.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(section.getByText('No webhooks yet.')).toBeVisible();
  await context.close();
});

test('a downloaded file has no form and contacts nobody', async ({ browser }) => {
  const { page, context } = await admin(browser);
  const response = await page.request.get(`/api/demos/${demoUrl.split('/').at(-1)}/export`);
  const visitor = await person(browser);
  const requests: string[] = [];
  visitor.page.on('request', (r) => requests.push(r.url()));
  await visitor.page.route('http://file.test/', async (route) =>
    route.fulfill({ body: await response.body(), contentType: 'text/html' }),
  );
  await visitor.page.goto('http://file.test/');
  await expect(visitor.page.locator('.kp-caption')).toHaveText('Hello there');
  await next(visitor.page);
  await expect(visitor.page.getByLabel('Work email')).toHaveCount(0);
  await next(visitor.page);
  await expect(visitor.page.locator('.kp-caption')).toHaveText('Thanks, there');
  expect(requests.filter((u) => !u.startsWith('data:'))).toEqual(['http://file.test/']);
  await visitor.context.close();
  await context.close();
});
