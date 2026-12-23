import { expect, test } from '@playwright/test';
import { admin, newVisitor, signIn } from './helpers';

test.describe('signed out', () => {
  test('setup cannot run twice', async ({ browser }) => {
    const { page, context } = await newVisitor(browser);
    await page.goto('/setup');
    await expect(page.getByText('This server is already set up.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create administrator' })).toHaveCount(0);
    await context.close();
  });

  test('signed-out visitors are sent to sign in', async ({ browser }) => {
    const { page, context } = await newVisitor(browser);
    await page.goto('/');
    await expect(page).toHaveURL(/\/sign-in/);
    await context.close();
  });

  test('a wrong password is refused with a clear message', async ({ browser }) => {
    const { page, context } = await newVisitor(browser);
    await signIn(page, admin.email, 'not-the-right-password');
    await expect(page.getByText("That email and password don't match.")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
    await context.close();
  });

  test('the administrator can sign in and out', async ({ browser }) => {
    const { page, context } = await newVisitor(browser);
    await signIn(page, admin.email, admin.password);
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/sign-in/);
    await context.close();
  });

  test('a failed sign-in elsewhere (such as Google) comes back with a message', async ({
    browser,
  }) => {
    const { page, context } = await newVisitor(browser);
    await page.goto('/sign-in?error=unable_to_create_user');
    await expect(page.getByText("That sign-in didn't work.", { exact: false })).toBeVisible();
    await context.close();
  });

  test('registration is closed without an invite', async ({ browser }) => {
    const { page, context } = await newVisitor(browser);
    await page.goto('/sign-up');
    await expect(
      page.getByText('Registration is closed on this server.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);

    // Calling the API directly is refused too.
    const response = await page.request.post('/api/auth/sign-up/email', {
      data: { name: 'Mallory', email: 'mallory@example.com', password: 'a-long-enough-password' },
      headers: { origin: new URL(page.url()).origin },
    });
    expect(response.status()).toBe(403);
    await context.close();
  });

  test('repeated wrong passwords are rate limited, even with a made-up address', async ({
    playwright,
    baseURL,
  }) => {
    const api = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.77' },
    });
    const attempt = (spoof?: string) =>
      api.post('/api/auth/sign-in/email', {
        data: { email: admin.email, password: 'wrong-password-again' },
        headers: {
          origin: baseURL!,
          ...(spoof ? { 'x-forwarded-for': `${spoof}, 198.51.100.77` } : {}),
        },
      });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await attempt()).status());
    expect(statuses).toEqual([401, 401, 401, 401, 401]);
    expect((await attempt()).status()).toBe(429);
    // A visitor-supplied entry in front of the proxy's own does not reset the limit.
    expect((await attempt('10.1.2.3')).status()).toBe(429);
    await api.dispose();
  });
});
