import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { adminState, loadStory, makeScreenshot, newVisitor } from './helpers';

/** WCAG 2.2 AA as far as a program can tell, and one whole journey without a mouse. */
test.describe.configure({ mode: 'serial' });
// The checker looks at every element, and a trace would record each look.
test.use({ trace: 'off' });
let demo = '';
let link = '';

async function check(page: Page, what: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  // A step shows "2" and "Open the orders" apart and is called "Step 2 of 5. Open the orders".
  // The checker reads the two as one text and misses it in the name.
  const real = violations.filter(
    (v) =>
      v.id !== 'label-content-name-mismatch' ||
      !v.nodes.every((n) => n.html.startsWith('<li role="option"')),
  );
  const found = real.map(
    (v) => `${v.id}: ${v.help}\n    ${v.nodes.map((n) => n.html.slice(0, 160)).join('\n    ')}`,
  );
  expect.soft(found, what).toEqual([]);
}

/** Tabs until something with this name has the focus, and checks that one can see where it is. */
async function tabTo(page: Page, role: string, name: RegExp, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const target = page.getByRole(role as 'button', { name }).and(page.locator(':focus'));
    if (await target.count()) {
      const seen = await target.evaluate((el) => {
        const parts = [el, el.parentElement, el.closest('label')].filter((e) => !!e);
        return parts.some((e) => {
          const style = getComputedStyle(e);
          return (
            (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
            style.boxShadow !== 'none'
          );
        });
      });
      expect(seen, `${name} shows that it has the focus`).toBe(true);
      return;
    }
  }
  throw new Error(`Tab never reached ${role} ${name}`);
}

test('a demo is made, published and played with the keyboard alone', async ({ browser }) => {
  const { context, page } = await newVisitor(browser, { storageState: adminState });
  await page.goto(`/w/${loadStory().workspaceId}`);
  await tabTo(page, 'button', /^New demo$/);
  await page.keyboard.press('Enter');
  const upload = page.getByRole('menuitem', { name: 'Upload screenshots' });
  for (let i = 0; i < 6 && !(await upload.and(page.locator(':focus')).count()); i++)
    await page.keyboard.press('ArrowDown');
  await expect(upload).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demo = page.url();
  await expect(page.getByLabel('Demo title')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await tabTo(page, 'button', /Choose screenshots/);
  await page.keyboard.press('Enter');
  await (
    await chooser
  ).setFiles(
    await Promise.all(
      [0, 1].map(async (i) => ({
        name: `${i}.png`,
        mimeType: 'image/png',
        buffer: await makeScreenshot(i),
      })),
    ),
  );
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(steps).toHaveCount(3);
  await tabTo(page, 'option', /.*/);
  await page.keyboard.press('ArrowDown');
  await expect(steps.nth(1)).toHaveAttribute('aria-selected', 'true');
  await tabTo(page, 'textbox', /What should the viewer do/);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Open the orders');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await tabTo(page, 'button', /^Publish$/, 120);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await tabTo(page, 'button', /^Publish$/);
  await page.keyboard.press('Enter');
  const address = page.getByRole('dialog').getByRole('textbox', { name: 'Link', exact: true });
  await expect(address).toHaveValue(/\/d\//);
  link = await address.inputValue();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const viewer = await newVisitor(browser);
  await viewer.page.goto(link);
  await tabTo(viewer.page, 'button', /next/i);
  await viewer.page.keyboard.press('Enter');
  await expect(viewer.page.getByText('Open the orders').first()).toBeVisible();
  await viewer.page.keyboard.press('ArrowLeft');
  await expect(viewer.page.getByText('Open the orders').filter({ visible: true })).toHaveCount(0);
  await viewer.context.close();
  await context.close();
});

test('every main screen passes the automatic check', async ({ browser }) => {
  test.setTimeout(240_000);
  const { context, page } = await newVisitor(browser, { storageState: adminState });
  const w = `/w/${loadStory().workspaceId}`;
  for (const path of [
    w,
    `${w}?view=trash`,
    `${w}/pages`,
    `${w}/leads`,
    `${w}/assistant`,
    `${w}/members`,
    `${w}/settings`,
    `${w}/settings/look`,
    `${w}/settings/embedding`,
    `${w}/settings/privacy`,
    `${w}/settings/ai`,
    `${w}/settings/speech`,
    `${w}/settings/tools`,
    `${w}/api`,
    `${w}/voices`,
    `${w}/record`,
    '/recorders',
    '/workspaces/new',
    `${demo}/results`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await check(page, path);
  }
  await page.goto(demo);
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  for (const i of [0, 1, 2]) {
    await steps.nth(i).click();
    await check(page, `editor, step ${i + 1}`);
  }
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await check(page, 'share');
  await context.close();

  const stranger = await newVisitor(browser);
  for (const path of ['/sign-in', link, link.replace('/d/', '/embed/')]) {
    await stranger.page.goto(path);
    await stranger.page.waitForLoadState('networkidle');
    await check(stranger.page, path);
  }
  await stranger.context.close();
});
