import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startSampleApp } from '@kliki/sample-app';
import { admin, loadStory, signIn } from '../tests/helpers';

/** The product shown in the pictures is Harbour, the made-up one in apps/sample-app. */

const image = (name: string) =>
  fileURLToPath(new URL(`../../docs/images/${name}`, import.meta.url));

const steps = [
  { path: '/inbox', caption: 'Open Campaigns.' },
  { path: '/campaigns', caption: 'Start a new one.' },
  { path: '/campaigns/new', caption: 'Name it and pick who gets it.' },
  { path: '/reports', caption: 'See how it went.' },
];

async function picture(page: Page, url: string) {
  await page.goto(url);
  return page.screenshot();
}

test('the editor, for the README', async ({ page, browser }) => {
  const sample = await startSampleApp(0);
  const product = await browser.newPage({ viewport: { width: 1200, height: 750 } });
  const files = [];
  for (const [i, step] of steps.entries())
    files.push({
      name: `step-${i + 1}.png`,
      mimeType: 'image/png',
      buffer: await picture(product, `${sample.url}${step.path}`),
    });
  // Where the link to the next page is, in parts of the picture.
  await product.goto(`${sample.url}/inbox`);
  const link = (await product.getByRole('link', { name: 'Campaigns' }).first().boundingBox())!;
  await product.close();
  await sample.close();

  await signIn(page, admin.email, admin.password);
  await page.waitForURL(/\/w\//);
  await page.goto(`/w/${loadStory().workspaceId}`);
  await page.getByRole('button', { name: 'New demo' }).click();
  await page.getByLabel('Demo title').fill('Send your first campaign');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (await chooser).setFiles(files);
  const list = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(list).toHaveCount(steps.length + 1);
  for (const [i, step] of steps.entries()) {
    await list.nth(i).click();
    await page.getByLabel('What should the viewer do or notice?').fill(step.caption);
  }
  await list.nth(0).click();
  const canvas = page.getByRole('group', { name: /Screenshot of step 1/ });
  const box = (await canvas.boundingBox())!;
  const at = (x: number, y: number) =>
    [box.x + (x / 1200) * box.width, box.y + (y / 750) * box.height] as const;
  await page.mouse.move(...at(link.x - 4, link.y - 4));
  await page.mouse.down();
  await page.mouse.move(...at(link.x + link.width + 4, link.y + link.height + 4), { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Hotspot\./ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.screenshot({ path: image('editor.png') });
});
