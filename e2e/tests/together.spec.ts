import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addStep,
  adminState,
  asVisitor,
  createInviteLink,
  joinWithNewAccount,
  loadStory,
  makeScreenshot,
  newDemo,
  openTab,
} from './helpers';

test.describe.configure({ mode: 'serial' });

type Person = { context: Awaited<ReturnType<Browser['newContext']>>; page: Page };
let ada: Person;
let cleo: Person;
let dev: Person;
let vic: Person;
let demoUrl = '';

const steps = (p: Person) => p.page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
const caption = (p: Person) => p.page.getByLabel('What should the viewer do or notice?');
const online = (p: Person) => expect(p.page.locator('[data-live=online]')).toBeVisible();
const saved = (p: Person) =>
  expect(p.page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({
    timeout: 15_000,
  });
/** Playwright's `setOffline` leaves open WebSockets alone, so those are cut by hand. */
let cut = async (_offline: boolean) => {};
async function breakable(p: Person) {
  let off = false;
  const open = new Set<() => Promise<void>>();
  await p.page.routeWebSocket(/\/live$/, (ws) => {
    if (off) return void ws.close();
    const server = ws.connectToServer();
    open.add(async () => {
      await Promise.all([ws.close(), server.close()]);
    });
  });
  return async (offline: boolean) => {
    off = offline;
    await p.context.setOffline(offline);
    if (offline) await Promise.all([...open].map((close) => close()));
    open.clear();
  };
}
/** What each step in the list says, without who is on it. */
const list = (p: Person) =>
  steps(p).evaluateAll((all) => all.map((o) => o.querySelector('.line-clamp-2')?.textContent));

test.beforeAll(async ({ browser }) => {
  const { workspaceId } = loadStory();
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  ada = { context, page: await context.newPage() };
  const join = async (name: string, role: 'editor' | 'viewer') =>
    joinWithNewAccount(browser, await createInviteLink(ada.page, workspaceId, role), {
      name,
      email: `${name.split(' ')[0]!.toLowerCase()}@example.com`,
    });
  cleo = await join('Cleo Editor', 'editor');
  dev = await join('Dev Editor', 'editor');
  vic = await join('Vic Viewer', 'viewer');

  await ada.page.goto(`/w/${workspaceId}`);
  await newDemo(ada.page);
  await expect(ada.page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = ada.page.url();
  const chooser = ada.page.waitForEvent('filechooser');
  await ada.page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (
    await chooser
  ).setFiles(
    await Promise.all(
      [0, 1, 2].map(async (i) => ({
        name: `${i}.png`,
        mimeType: 'image/png',
        buffer: await makeScreenshot(i),
      })),
    ),
  );
  await expect(steps(ada)).toHaveCount(4);
  await saved(ada);
});

test.afterAll(() => Promise.all([ada, cleo, dev, vic].map((p) => p?.context.close())));

test('three people see each other and each other’s changes at once', async () => {
  cut = await breakable(dev);
  for (const p of [cleo, dev]) await p.page.goto(demoUrl);
  await Promise.all([ada, cleo, dev].map(online));
  for (const name of ['Cleo Editor', 'Dev Editor'])
    await expect(ada.page.getByRole('button', { name: `Follow ${name}` })).toBeVisible();

  await steps(cleo).nth(1).click();
  await expect(steps(ada).nth(1)).toHaveAccessibleName(/Here now: Cleo Editor/);
  await caption(cleo).fill('Written by Cleo');
  for (const p of [ada, dev]) await expect(steps(p).nth(1)).toContainText('Written by Cleo');

  // Her mouse pointer, for someone on the same step only.
  await steps(dev).nth(0).click();
  await steps(ada).nth(1).click();
  await cleo.page.getByRole('group', { name: 'Screenshot of step 2 of 3' }).hover();
  await expect(ada.page.locator('[data-cursor="Cleo Editor"]')).toBeVisible();
  await expect(dev.page.locator('[data-cursor]')).toHaveCount(0);

  // Following goes where the other goes, until you choose a step yourself.
  await ada.page.getByRole('button', { name: 'Follow Cleo Editor' }).click();
  await steps(cleo).nth(2).click();
  await expect(steps(ada).nth(2)).toHaveAttribute('aria-selected', 'true');
  await steps(ada).nth(0).click();
  await steps(cleo).nth(1).click();
  await expect(steps(dev).nth(1)).toHaveAccessibleName(/Here now: Cleo Editor/);
  await expect(steps(ada).nth(0)).toHaveAttribute('aria-selected', 'true');
});

test('two people type in one text without losing their place, and undo only their own', async () => {
  await steps(ada).nth(0).click();
  await caption(ada).fill('Click the button');
  await steps(cleo).nth(0).click();
  await expect(caption(cleo)).toHaveValue('Click the button');
  await caption(cleo).press('End');
  await caption(ada).press('Home');
  await caption(ada).pressSequentially('First: ');
  await expect(caption(cleo)).toHaveValue('First: Click the button');
  await caption(cleo).pressSequentially(' below');
  await expect(caption(ada)).toHaveValue('First: Click the button below');
  await caption(ada).pressSequentially('now ');
  await expect(caption(cleo)).toHaveValue('First: now Click the button below');

  await cleo.page.getByRole('button', { name: 'Undo' }).click();
  await expect(caption(ada)).toHaveValue('First: now Click the button');
});

test('someone who loses the connection goes on working, and all end up the same', async () => {
  await cut(true);
  await expect(dev.page.locator('[data-live=offline]')).toBeVisible();
  await steps(dev).nth(2).click();
  await caption(dev).fill('Written without a connection');
  await addStep(dev.page, 'Add chapter');
  await steps(ada).nth(1).click();
  await caption(ada).fill('Changed meanwhile');
  await steps(cleo).nth(0).click();
  await cleo.page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(steps(ada)).toHaveCount(5);
  await expect(steps(dev)).toHaveCount(5);
  expect(await list(dev)).not.toEqual(await list(ada));

  await cut(false);
  await online(dev);
  for (const p of [ada, cleo, dev]) await expect(steps(p)).toHaveCount(6);
  await expect.poll(() => list(ada)).toContain('Written without a connection');
  await expect.poll(() => list(dev)).toContain('Changed meanwhile');
  await expect.poll(async () => (await list(dev)).join('|')).toBe((await list(ada)).join('|'));
  expect(await list(cleo)).toEqual(await list(ada));
  await Promise.all([ada, cleo, dev].map(saved));

  // And what is stored is the same as well.
  const before = await list(ada);
  await ada.page.reload();
  await expect(steps(ada)).toHaveCount(6);
  expect(await list(ada)).toEqual(before);
});

test('a deleted step can be brought back by who was working on it', async () => {
  const n = (await list(cleo)).indexOf('Written without a connection');
  await steps(cleo).nth(n).click();
  await steps(ada).nth(n).click();
  await steps(ada).nth(n).press('Delete');
  await expect(cleo.page.getByText('Someone else deleted the step you were on.')).toBeVisible();
  await expect(steps(cleo)).toHaveCount(5);
  await cleo.page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(steps(ada)).toHaveCount(6);
  expect((await list(ada)).indexOf('Written without a connection')).toBe(n);
});

test('comments appear for the others at once', async () => {
  await steps(ada).nth(0).click();
  await steps(cleo).nth(0).click();
  await openTab(ada.page, 'Notes');
  await openTab(cleo.page, 'Notes');
  await ada.page.getByLabel('Add a comment').fill('Shorter, please');
  await ada.page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(cleo.page.getByText('Shorter, please')).toBeVisible();
});

test('a viewer watches, and the server refuses what they send', async () => {
  await vic.page.goto(demoUrl);
  await online(vic);
  await expect(vic.page.getByText("You're watching.", { exact: false })).toBeVisible();
  await expect(ada.page.getByRole('button', { name: /^Follow Vic Viewer/ })).toBeVisible();
  await expect(vic.page.getByLabel('What should the viewer do or notice?')).toHaveCount(0);
  await steps(ada).nth(0).click();
  await openTab(ada.page, 'Step');
  await caption(ada).fill('Vic can read this');
  await expect(vic.page.getByRole('navigation', { name: 'Steps' })).toContainText(
    'Vic can read this',
  );
  const demoId = demoUrl.split('/').pop()!;
  const answer = await vic.page.request.post(`/api/demos/${demoId}/doc`, {
    data: Buffer.from([0, 0, 0, 2, 0, 0]),
    headers: { 'content-type': 'application/octet-stream', origin: new URL(demoUrl).origin },
  });
  expect(answer.status()).toBe(403);
});

test('a new role and a removal count at once', async () => {
  const members = await ada.context.newPage();
  const { workspaceId } = loadStory();
  await members.goto(`/w/${workspaceId}/members`);
  // With a change that isn't saved yet, and never can be.
  let refused = 0;
  await cleo.page.route('**/doc', (route) => route.abort());
  await steps(cleo).nth(0).click();
  await openTab(cleo.page, 'Step');
  await caption(cleo).fill('Too late');
  await expect(cleo.page.getByRole('status').filter({ hasText: /offline/i })).toBeVisible();
  await cleo.page.unroute('**/doc');
  cleo.page.on('response', (r) => {
    if (r.url().endsWith('/doc') && r.status() === 403) refused += 1;
  });
  await members.getByLabel('Role for Cleo Editor').selectOption('viewer');
  await expect(cleo.page.getByText("You're watching.", { exact: false })).toBeVisible();
  expect(refused).toBeLessThan(3);
  await members.getByLabel('Role for Vic Viewer').selectOption('editor');
  await expect(steps(vic)).toHaveCount(6);

  const row = members.getByRole('listitem').filter({ hasText: 'dev@example.com' });
  await row.getByRole('button', { name: /Remove/ }).click();
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(dev.page.getByRole('heading', { name: /not found|No access/i })).toBeVisible();
  await expect(ada.page.getByRole('button', { name: 'Follow Dev Editor' })).toHaveCount(0);
});

test('editing goes on when live editing is down', async () => {
  await ada.page.routeWebSocket(/\/live$/, (ws) => ws.close());
  await ada.page.reload();
  await expect(ada.page.locator('[data-live=reconnecting]')).toBeVisible();
  await steps(ada).nth(1).click();
  await caption(ada).fill('Saved without it');
  await saved(ada);
  // Others with a connection still get it, through the database.
  await expect(vic.page.getByText('Saved without it')).toBeVisible();
});
