import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminState, asVisitor, makeScreenshot } from './helpers';

/** Folders, tags, search, archive and trash, in a workspace of their own. */
test.describe.configure({ mode: 'serial' });
let home = '';

async function admin(browser: Browser) {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  return { context, page: await context.newPage() };
}
const list = (page: Page) => page.getByRole('list', { name: 'Demos', exact: true });
const act = async (page: Page, title: string, item: string) => {
  await page.getByRole('button', { name: `Actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('demos are sorted into folders and found again', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto('/workspaces/new');
  await page.getByLabel('Workspace name').fill('Tidy');
  await page.getByRole('button', { name: /create/i }).click();
  await page.waitForURL(/\/w\/[^/]+$/);
  home = page.url();
  for (const title of ['Export orders', 'Refunds']) {
    await page.goto(home);
    await page.getByRole('button', { name: 'New demo' }).click();
    await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
    await page.getByLabel('Demo title').fill(title);
    await page.setInputFiles('input[type="file"][accept*="image/png"]', {
      name: '1.png',
      mimeType: 'image/png',
      buffer: await makeScreenshot(1),
    });
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  }
  await page.goto(home);
  await act(page, 'Refunds', 'Folder and tags');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder…' });
  await dialog.getByLabel('Name of the folder').fill('Support');
  await dialog.getByLabel('Tags').fill('money, new');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(list(page).getByText('Support #money #new')).toBeVisible();

  await page.getByRole('searchbox').fill('support');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  await expect(page).toHaveURL(/q=support/);
  await page.getByRole('link', { name: 'Show all' }).click();
  await expect(page).toHaveURL(home);
  await page.getByRole('combobox', { name: 'Tag' }).selectOption('money');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('searchbox').fill('orders');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByText('No demo fits.')).toBeVisible();

  await page.getByRole('link', { name: 'Show all' }).click();
  await expect(page).toHaveURL(home);
  await page.getByRole('combobox', { name: 'Folder' }).selectOption({ label: 'Support' });
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: 'Delete folder' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete folder' }).click();
  await expect(page).toHaveURL(home);
  await expect(list(page).getByRole('listitem')).toHaveCount(2);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/home.png` });
  await context.close();
});

test('a demo goes to the archive, to the trash and comes back', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(home);
  await act(page, 'Refunds', 'Archive');
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('link', { name: 'Archive (1)' }).click();
  await act(page, 'Refunds', 'Take out of the archive');
  await expect(page.getByText('The archive is empty.')).toBeVisible();

  await page.getByRole('link', { name: 'Demos (2)' }).click();
  const link = page.getByRole('link', { name: /^Refunds/ }).first();
  const demo = (await link.getAttribute('href'))!;
  await act(page, 'Refunds', 'Move to trash');
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  expect((await page.goto(demo))!.status()).toBe(404);

  await page.goto(`${home}?view=trash`);
  await expect(page.getByText('Deleted for good on')).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/trash.png` });
  await page.getByRole('button', { name: 'Restore Refunds' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
  await page.goto(demo);
  await expect(page.getByLabel('Demo title')).toHaveValue('Refunds');
  await context.close();
});

test('other tools are connected without showing their secrets again', async ({ browser }) => {
  const { context, page } = await admin(browser);
  await page.goto(`${home}/settings`);
  const section = page.getByRole('region', { name: 'Webhooks and other tools' });
  const add = section.getByRole('button', { name: 'Add', exact: true });
  await section.getByLabel('Tool').selectOption('Slack');
  await section.getByLabel('Webhook address').fill('https://hooks.slack.com/triggers/x');
  await add.click();
  await expect(section.getByText('Enter an address that starts with')).toBeVisible();
  await section.getByLabel('Webhook address').fill('https://hooks.slack.com/services/T/B/secret99');
  await add.click();
  await expect(section.getByText('Slack · …et99')).toBeVisible();
  await expect(section.getByLabel('Webhook address')).toHaveValue('');

  await section.getByLabel('Tool').selectOption('HubSpot');
  await expect(section.getByLabel('A demo is opened')).toHaveCount(0);
  await section.getByLabel('Tool').selectOption('WhatsApp directly with Meta');
  await section.getByLabel('Access token').fill('token');
  await section.getByLabel('Phone number ID').fill('12345');
  await section.getByLabel('Send to').fill('650 555 1234');
  await section.getByLabel('Name of the template').fill('new_lead');
  await section.getByLabel('Language code').fill('en');
  await add.click();
  await expect(section.getByText('Enter a number with + and the country code.')).toBeVisible();
  await expect(section.getByLabel('Phone number ID')).toHaveValue('12345');
  await expect(section.getByLabel('Access token')).toHaveValue('');
  if (process.env.SHOT) await section.screenshot({ path: `${process.env.SHOT}/whatsapp.png` });

  await section.getByLabel('Tool').selectOption('Google Sheets');
  await section.getByRole('button', { name: 'Show the script' }).click();
  const script = await section.getByLabel('Script for your sheet').inputValue();
  expect(script).toMatch(/const KEY = '[\w-]{32}';/);
  if (process.env.SHOT) await section.screenshot({ path: `${process.env.SHOT}/sheets.png` });
  await section.getByLabel('Web app address').fill('https://script.google.com/macros/s/x/dev');
  await add.click();
  await expect(section.getByText('Enter the address of the web app.')).toBeVisible();
  // The script is already in the sheet, so its key must stay.
  await expect(section.getByLabel('Script for your sheet')).toHaveValue(script);
  await section.getByLabel('Web app address').fill('https://script.google.com/macros/s/x/exec');
  await add.click();
  await expect(section.getByText(/Google Sheets · https/)).toBeVisible();
  await context.close();
});
