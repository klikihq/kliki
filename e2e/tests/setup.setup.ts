import { expect, test } from '@playwright/test';
import { admin, adminState, brand, saveStory } from './helpers';

test('a fresh server walks the first person through setup', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole('heading', { name: `Set up ${brand.name}` })).toBeVisible();

  // Too-short password is caught before anything is created.
  await page.getByLabel('Your name').fill(admin.name);
  await page.getByLabel('Email').fill(admin.email);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page.getByText('Use at least 12 characters.')).toBeVisible();

  await page.getByLabel('Password').fill(admin.password);
  await page.getByRole('button', { name: 'Create administrator' }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel('Workspace name').fill('Acme Product');
  await page.getByRole('button', { name: 'Create workspace' }).click();

  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Your workspace is ready' })).toBeVisible();
  const workspaceId = new URL(page.url()).pathname.split('/')[2]!;

  await page.context().storageState({ path: adminState });
  saveStory({ workspaceId, workspaceName: 'Acme Product' });
});
