import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminState, asVisitor, loadStory, newDemo } from './helpers';

/** Changing words inside a screenshot, in one step and in the others that have the same ones. */

const OLD = 'Monthly report for Northwind';
const NEW = 'Quarterly report for Acme';

/** Real letters, drawn by the browser itself. */
async function screenshots(browser: Browser): Promise<Buffer[]> {
  const context = await browser.newContext({ viewport: { width: 1000, height: 620 } });
  const page = await context.newPage();
  const shots: Buffer[] = [];
  for (const [top, note] of [
    [40, 'Sales went up in March'],
    [90, 'Nobody has opened this yet'],
    [40, 'All customers are listed here'],
  ] as const) {
    await page.setContent(`<body style="margin:0;background:#f4f1ea;font:18px Arial,sans-serif">
      <h1 style="position:absolute;left:60px;top:${top}px;margin:0;font-size:30px;color:#17161c">${
        note.startsWith('All') ? 'Customers of the month' : OLD
      }</h1>
      <p style="position:absolute;left:60px;top:200px;color:#444">${note}</p>
      <div style="position:absolute;left:60px;top:300px;padding:14px 26px;background:#0a6b3d;color:#fff;border-radius:8px;font-size:20px">Download everything</div>`);
    shots.push(await page.screenshot());
  }
  await context.close();
  return shots;
}
const text = (page: Page, words: string) => page.getByRole('button', { name: `Change “${words}”` });
const reads = (page: Page) =>
  expect(page.getByText(/^Texts found: \d+/)).toBeVisible({ timeout: 60_000 });

test('words in a picture are changed, also in other steps, without asking anyone else', async ({
  browser,
}, info) => {
  test.setTimeout(240_000);
  const { workspaceId } = loadStory();
  const context = await browser.newContext(
    asVisitor({ storageState: adminState, viewport: { width: 1400, height: 900 } }),
  );
  // In a tab that isn't being drawn, this answers after many seconds. Nothing here may depend on it.
  await context.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = () => {};
  });
  const page = await context.newPage();
  await page.goto(`/w/${workspaceId}`);
  const elsewhere: string[] = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(page.url()).origin)
      elsewhere.push(r.url());
  });
  await newDemo(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (
    await chooser
  ).setFiles(
    (await screenshots(browser)).map((buffer, i) => ({
      name: `${i}.png`,
      mimeType: 'image/png',
      buffer,
    })),
  );
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(steps).toHaveCount(4);
  await steps.nth(0).click();
  const panel = page.getByRole('complementary');
  const canvas = page.getByRole('group', { name: /Screenshot of step 1/ });
  const picture = canvas.getByRole('img');
  const before = await picture.getAttribute('src');

  await page.getByRole('toolbar').getByRole('button', { name: 'Edit text' }).click();
  await reads(page);
  await expect(text(page, 'Download everything')).toBeVisible();
  await text(page, OLD).click();
  const field = page.getByLabel('New text');
  await expect(field).toHaveValue(OLD);
  await expect(field).toBeFocused();
  // It looks like the old one did.
  await expect(panel.getByLabel('Bold')).toBeChecked();
  await expect(panel.getByLabel('Colour')).toHaveValue('#17161c');
  const size = Number(await panel.getByLabel('Size').inputValue());
  expect(size).toBeGreaterThan(26);
  expect(size).toBeLessThan(34);
  await field.fill(NEW);
  await page.screenshot({ path: info.outputPath('typing.png') });
  const problems = async () =>
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations
      // Explained in accessibility.spec.ts.
      .filter((v) => v.id !== 'label-content-name-mismatch')
      .map((v) => `${v.id}: ${v.nodes[0]?.html}`);
  expect(await problems()).toEqual([]);
  await field.press('Enter');
  await expect(text(page, NEW)).toBeVisible();
  await expect(picture).not.toHaveAttribute('src', before!);

  // The second step has the same words in another place; the third doesn't have them.
  await panel.getByRole('button', { name: 'Do the same in other steps' }).click();
  const dialog = page.getByRole('dialog', { name: 'Do the same in other steps' });
  await expect(dialog.getByText('Found in other steps: 1.')).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByRole('checkbox', { name: /Step 2/ })).toBeChecked();
  await page.screenshot({ path: info.outputPath('elsewhere.png') });
  expect(await problems()).toEqual([]);
  await dialog.getByRole('button', { name: 'Change 1' }).click();
  await expect(page.getByText('Changed in other steps: 1.')).toBeVisible();

  // White words on a button, read again from what was stored.
  await expect(page.getByRole('status').first()).toHaveText(/Saved/);
  await page.reload();
  await steps.nth(1).click();
  await panel.getByRole('button', { name: 'Edit text' }).click();
  await reads(page);
  await expect(text(page, NEW)).toBeVisible();
  await expect(text(page, OLD)).toHaveCount(0);
  await text(page, 'Download everything').click();
  await expect(panel.getByLabel('Colour')).toHaveValue('#ffffff');
  await page.getByLabel('New text').fill('Get the file');
  // Going on to another step keeps what was typed.
  await steps.nth(0).click();
  await steps.nth(1).click();
  const second = page.getByRole('group', { name: /Screenshot of step 2/ });
  await expect(second.getByRole('img')).toBeVisible();

  // A double click goes straight to the text, and leaves the hotspot where it was.
  await steps.nth(2).click();
  const third = page.getByRole('group', { name: /Screenshot of step 3/ });
  await expect(third.getByRole('img')).toBeVisible();
  const box = (await third.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width * 0.15, box.y + box.height * 0.09);
  await expect(page.getByLabel('New text')).toHaveValue('Customers of the month', {
    timeout: 60_000,
  });
  await page.getByLabel('New text').press('Escape');
  // One that isn't marked: a box around it does the same.
  await page.mouse.move(box.x + box.width * 0.04, box.y + box.height * 0.32);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.41, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByLabel('New text')).toHaveValue('All customers are listed here', {
    timeout: 30_000,
  });
  await page.getByLabel('New text').press('Escape');
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(third.getByRole('button', { name: /Hotspot/ })).toHaveCount(0);

  await steps.nth(1).click();
  await panel.getByRole('button', { name: 'Edit text' }).click();
  await reads(page);
  await expect(text(page, 'Get the file')).toBeVisible();
  await page.screenshot({ path: info.outputPath('second.png') });
  expect(elsewhere).toEqual([]);

  // On a narrow screen everything is still within reach.
  await page.setViewportSize({ width: 320, height: 700 });
  await text(page, 'Get the file').click();
  await expect(page.getByLabel('New text')).toBeInViewport();
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('narrow.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await context.close();
});
