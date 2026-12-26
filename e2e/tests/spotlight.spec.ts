import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import {
  adminState,
  asVisitor,
  loadStory,
  makeScreenshot,
  newDemo,
  newVisitor,
  openTab,
} from './helpers';

/** A spotlight shows a part of the screen; the Next button leads on. */
test('a spotlight is added by hand and seen by viewers', async ({ browser }) => {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(`/w/${loadStory().workspaceId}`);
  await newDemo(page);
  await expect(page.getByRole('heading', { name: 'Add your screenshots' })).toBeVisible();
  await page.getByLabel('Demo title').fill('Spotlight');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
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
  await steps.nth(0).click();
  await page.getByLabel('What should the viewer do or notice?').fill('Hot leads stand out.');
  await page.getByRole('button', { name: 'Add spotlight' }).click();
  await expect(page.getByLabel('Style')).toHaveValue('spotlight');
  await expect(page.getByText(/they go on with the Next button/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Hotspot\./ })).toBeVisible();
  await page.screenshot({ path: 'test-results/spotlight-editor.png' });
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  const link = await share.getByRole('textbox', { name: 'Link', exact: true }).inputValue();

  // A document shows it the same way: bright inside, dimmed beside it.
  await openTab(page, 'Download');
  await share.getByLabel('Format').selectOption({ label: 'Document (PDF)' });
  const waiting = page.waitForEvent('download');
  await share.getByRole('tabpanel').getByRole('button', { name: 'Download', exact: true }).click();
  const pdf = readFileSync(await (await waiting).path());
  const jpeg = pdf.subarray(pdf.indexOf(Buffer.from([0xff, 0xd8, 0xff])));
  const { data, info } = await sharp(jpeg, { failOn: 'none' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  writeFileSync('test-results/spotlight-page.jpg', jpeg);
  const at = (x: number, y: number) =>
    data[Math.round(y * info.height) * info.width + Math.round(x * info.width)]!;
  expect(at(0.4, 0.5)).toBeGreaterThan(200);
  expect(at(0.12, 0.5)).toBeLessThan(150);
  await context.close();

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 360, height: 740 },
  ]) {
    const { context: visitor, page: demo } = await newVisitor(browser, { viewport });
    await demo.goto(link);
    const light = demo.locator('.kp-spot');
    await expect(light).toBeVisible();
    await expect(demo.locator('.kp-hot')).toBeHidden();
    const [spot, stage, bubble] = await Promise.all(
      [light, demo.locator('.kp-stage'), demo.locator('.kp-bubble')].map(
        async (l) => (await l.boundingBox())!,
      ),
    );
    // In sight, and not under its own caption.
    expect(spot!.x).toBeGreaterThanOrEqual(stage!.x);
    expect(spot!.x + spot!.width).toBeLessThanOrEqual(stage!.x + stage!.width);
    expect(bubble!.y).toBeGreaterThanOrEqual(spot!.y + spot!.height);
    await demo.screenshot({ path: `test-results/spotlight-${viewport.width}.png` });
    // A click on it isn't a way on; Next is.
    await demo.mouse.click(spot!.x + spot!.width / 2, spot!.y + spot!.height / 2);
    await expect(demo.locator('.kp-count')).toHaveText('1 / 2');
    await demo.getByRole('button', { name: 'Next' }).click();
    await expect(demo.locator('.kp-count')).toHaveText('2 / 2');
    await expect(light).toBeHidden();
    await visitor.close();
  }
});
