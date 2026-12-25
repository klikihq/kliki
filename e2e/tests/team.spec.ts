import { expect, test, type Browser } from '@playwright/test';
import {
  adminState,
  asVisitor,
  createInviteLink,
  joinWithNewAccount,
  loadStory,
  newVisitor,
} from './helpers';

async function adminPage(browser: Browser) {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  return { context, page: await context.newPage() };
}

test('an invited editor joins, and the invite link stops working', async ({ browser }) => {
  const { workspaceId, workspaceName } = loadStory();
  const owner = await adminPage(browser);
  const url = await createInviteLink(owner.page, workspaceId, 'editor');

  const editor = await joinWithNewAccount(browser, url, {
    name: 'Eddie Editor',
    email: 'eddie@example.com',
  });
  await expect(editor.page.getByRole('heading', { level: 1, name: 'Demos' })).toBeVisible();
  await expect(editor.page.getByText(workspaceName).first()).toBeVisible();

  // The owner sees the new member with the invited role.
  await owner.page.goto(`/w/${workspaceId}/members`);
  const row = owner.page.getByRole('listitem').filter({ hasText: 'eddie@example.com' });
  await expect(row.getByLabel('Role for Eddie Editor')).toHaveValue('editor');
  await expect(owner.page.getByText('No pending invites.')).toBeVisible();

  // The same link cannot be used a second time.
  const stranger = await newVisitor(browser);
  await stranger.page.goto(url);
  await expect(
    stranger.page.getByText('This invite link is invalid or has expired.', { exact: false }),
  ).toBeVisible();

  await Promise.all([owner.context.close(), editor.context.close(), stranger.context.close()]);
});

test('if the invite email cannot be sent, the link is shown instead', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const owner = await adminPage(browser);
  await owner.page.goto(`/w/${workspaceId}/members`);
  await owner.page.getByRole('button', { name: 'Invite people' }).click();
  const email = owner.page.getByLabel('Or send the invite by email');
  test.skip((await email.count()) === 0, 'Email is not configured on this server.');
  await email.fill('nobody@example.com');
  await owner.page.getByRole('button', { name: 'Create invite link' }).click();
  await expect(owner.page.getByText("the email couldn't be sent", { exact: false })).toBeVisible({
    timeout: 15_000,
  });
  await expect(owner.page.getByRole('textbox', { name: 'Invite people' })).toHaveValue(
    /\/invite\//,
  );
  await expect(owner.page.getByText('nobody@example.com')).toBeVisible();
  await owner.context.close();
});

test('a viewer cannot reach settings or manage members', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const owner = await adminPage(browser);
  const url = await createInviteLink(owner.page, workspaceId, 'viewer');
  const viewer = await joinWithNewAccount(browser, url, {
    name: 'Vera Viewer',
    email: 'vera@example.com',
  });

  await expect(viewer.page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await viewer.page.goto(`/w/${workspaceId}/settings`);
  await expect(viewer.page.getByRole('heading', { name: 'No access' })).toBeVisible();

  await viewer.page.goto(`/w/${workspaceId}/members`);
  await expect(viewer.page.getByRole('button', { name: 'Invite people' })).toHaveCount(0);
  await expect(viewer.page.getByRole('combobox')).toHaveCount(0);

  await Promise.all([owner.context.close(), viewer.context.close()]);
});

test('members of one workspace cannot open another', async ({ browser }) => {
  const owner = await adminPage(browser);
  await owner.page.goto('/workspaces/new');
  await owner.page.getByLabel('Workspace name').fill('Secret Labs');
  await owner.page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(owner.page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  const secretId = new URL(owner.page.url()).pathname.split('/')[2]!;

  const { workspaceId } = loadStory();
  const url = await createInviteLink(owner.page, workspaceId, 'editor');
  const outsider = await joinWithNewAccount(browser, url, {
    name: 'Otto Outsider',
    email: 'otto@example.com',
  });

  for (const path of ['', '/members', '/settings']) {
    await outsider.page.goto(`/w/${secretId}${path}`);
    await expect(outsider.page.getByRole('heading', { name: 'No access' })).toBeVisible();
    await expect(outsider.page.getByText('Secret Labs')).toHaveCount(0);
  }

  await Promise.all([owner.context.close(), outsider.context.close()]);
});
