import { expect, test, type Page } from '@playwright/test';
import { admin, loadDemo, loadStory, newVisitor, signIn } from './helpers';

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('sign in and the workspace fit a phone screen', async ({ browser }) => {
  const { workspaceName } = loadStory();
  const { page, context } = await newVisitor(browser, phone);
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Demos' })).toBeVisible();
  await expect(page.getByRole('banner').getByText(workspaceName)).toBeVisible();
  await noSidewaysScroll(page);
  // The bar at the bottom leads to the rest of the workspace.
  await page.getByRole('button', { name: 'More' }).tap();
  await page.getByRole('menuitem', { name: 'Members' }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'Members' })).toBeVisible();
  await noSidewaysScroll(page);
  await context.close();
});

test('a published demo plays well on a phone', async ({ browser }) => {
  const { publicId } = loadDemo();
  const { page, context } = await newVisitor(browser, phone);
  await page.goto(`/d/${publicId}`);
  const player = page.getByRole('region', { name: /Interactive demo/ });
  await expect(player.locator('.kp-caption')).toHaveText('Open the Projects page.');
  await noSidewaysScroll(page);

  // The caption sits below the screenshot, fully on screen, and buttons are big enough to tap.
  const caption = player.locator('.kp-bubble');
  const box = (await caption.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  const hot = player.getByRole('button', { name: 'Next: Open the Projects page.' });
  // The hotspot's tap area is at least 44 px square, even when the marked area is smaller.
  const hits = await hot.evaluate((button) => {
    const r = button.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return [
      [-21, -21],
      [21, -21],
      [-21, 21],
      [21, 21],
    ].map(([dx, dy]) => button.contains(document.elementFromPoint(cx + dx!, cy + dy!)));
  });
  expect(hits).toEqual([true, true, true, true]);

  await hot.tap();
  await expect(player.locator('.kp-caption')).toHaveText('Click New project to start.');
  const next = caption.getByRole('button', { name: 'Next' });
  for (const text of ['Name your project.', 'Invite your team.', 'You are ready to go.']) {
    await next.tap();
    await expect(player.locator('.kp-caption')).toHaveText(text);
    await noSidewaysScroll(page);
  }
  await next.tap();
  await expect(player.getByRole('heading', { name: "That's the tour" })).toBeVisible();
  await context.close();
});
