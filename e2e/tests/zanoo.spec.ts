import { expect, test, type Locator } from '@playwright/test';
import { startZanooStandIn, type ZanooStandIn } from '../zanoo-stand-in.mjs';
import { adminState, asVisitor } from './helpers';

/** Connecting WhatsApp through Zanoo. Its part is played by a stand-in on this machine. */
test.skip(!!process.env.E2E_BASE_URL, 'The server under test would reach the real Zanoo.');
const BASE = 'http://127.0.0.1:3101';
let zanoo: ZanooStandIn;
/** Again if need be: a choice made before the page has started up is lost. */
const choose = (section: Locator) =>
  expect(async () => {
    await section.getByLabel('Tool').selectOption('WhatsApp with Zanoo (recommended)');
    await expect(section.getByRole('button', { name: 'Connect with Zanoo' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
test.beforeAll(async () => {
  zanoo = await startZanooStandIn(4330);
});
test.afterAll(() => zanoo.close());

test('Zanoo is connected by signing in, and alerts are set up', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ storageState: adminState, baseURL: BASE }));
  const page = await context.newPage();
  let answer: { error?: string } = { error: 'access_denied' };
  await context.route('https://api.zanoo.in/**', (route) =>
    route.fulfill({
      status: 302,
      headers: { location: zanoo.agree(route.request().url(), answer) },
    }),
  );
  await page.goto('/workspaces/new');
  await page.getByLabel('Workspace name').fill('Chats');
  await page.getByRole('button', { name: /create/i }).click();
  await page.waitForURL(/\/w\/[^/]+$/);
  await page.goto(`${page.url()}/settings/tools`);
  const section = page.getByRole('region', { name: 'Webhooks and other tools' });
  const connect = async () => {
    await choose(section);
    if (process.env.SHOT) await section.screenshot({ path: `${process.env.SHOT}/zanoo-1.png` });
    await section.getByRole('button', { name: 'Connect with Zanoo' }).click();
  };
  await connect();
  await expect(section.getByText("Zanoo wasn't connected")).toBeVisible();
  answer = {};
  await connect();
  await expect(section.getByText('Zanoo is connected.')).toBeVisible();
  await section.getByRole('button', { name: 'Send test' }).click();
  await expect(section.getByText('The test worked.')).toBeVisible();

  await section.getByText('Leads and WhatsApp alert').click();
  await section.getByLabel(/Send a WhatsApp message/).check();
  await expect(section.getByLabel('Send from')).toContainText('+1 650 555 0100');
  await expect(section.getByLabel('Template').getByRole('option')).toHaveCount(1);
  await section.getByLabel('Send to').fill('650 555 0111');
  await section.getByRole('button', { name: 'Save' }).click();
  await expect(section.getByText('Enter a number with + and the country code.')).toBeVisible();
  await section.getByLabel('Send to').fill('+1 650 555 0111');
  await section.getByRole('button', { name: 'Save' }).click();
  await expect(section.getByText('Saved.')).toBeVisible();
  await expect(section.getByText('new_lead → +16505550111')).toBeVisible();
  if (process.env.SHOT) await section.screenshot({ path: `${process.env.SHOT}/zanoo-2.png` });
  await section.getByRole('button', { name: 'Send test' }).click();
  await expect(section.getByText('The test worked.')).toBeVisible();
  expect(zanoo.state.calls.filter((c) => c.name === 'send_template')).toHaveLength(1);
  expect(zanoo.state.calls.some((c) => c.name === 'create_lead')).toBe(false);

  await section.getByRole('button', { name: 'Remove', exact: true }).click();
  await section.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(section.getByText('Nothing connected yet.')).toBeVisible();
  await expect(section.getByText('Zanoo is connected.')).toHaveCount(0);
  expect(zanoo.state.revoked).toHaveLength(1);
  await context.close();
});

test('without an https address it says what is needed', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto('/');
  await page.waitForURL(/\/w\/[^/]+$/);
  await page.goto(`${page.url()}/settings/tools`);
  const section = page.getByRole('region', { name: 'Webhooks and other tools' });
  await choose(section);
  await section.getByRole('button', { name: 'Connect with Zanoo' }).click();
  await expect(section.getByText(/ZANOO_CLIENT_ID/)).toBeVisible();
  await context.close();
});
