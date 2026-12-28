import { expect, test } from '@playwright/test';
import { adminState, asVisitor, loadStory, makeScreenshot } from './helpers';

test('a step goes to its picture and back to the web page', async ({ browser }) => {
  const image = '00000000-0000-4000-8000-0000000000d1';
  const id = '00000000-0000-4000-8000-0000000000d2';
  let k = 0;
  const el = (tag: string, ...children: unknown[]) => ({ k: ++k, tag, attrs: {}, children });
  const heading = el('h1', 'Hello Dana');
  const file = {
    kind: 'interactive-demo',
    version: 4,
    exportedAt: '2026-01-01T00:00:00.000Z',
    demo: {
      title: 'There and back',
      steps: [
        {
          id: 'one',
          kind: 'image',
          assetId: image,
          caption: 'Look',
          hotspot: { x: 1, y: 3, w: 30, h: 8, style: null, side: 'auto', k: heading.k },
          buttonText: null,
          page: {
            assetId: id,
            edits: [{ type: 'text', k: heading.k, n: 0, text: 'Hello Sam' }],
          },
        },
      ],
      end: { message: '', button: null },
      settings: { autoplay: false, autoplaySeconds: 5 },
    },
    theme: { color: '#1d4ed8', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
    images: {
      [image]: {
        type: 'image/png',
        width: 1000,
        height: 640,
        data: (await makeScreenshot(1, 1000, 640)).toString('base64'),
      },
    },
    pages: {
      [id]: {
        v: 1,
        width: 1000,
        height: 640,
        scroll: [0, 0],
        quirks: false,
        root: el('html', el('head'), el('body', heading)),
        problems: [],
      },
    },
    pageFiles: {},
  };
  const html = `<script type="application/json" id="demo-file">${JSON.stringify(file).replaceAll('<', '\\u003c')}</script>`;

  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(`/w/${loadStory().workspaceId}`);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import file' }).click();
  await (
    await chooser
  ).setFiles({ name: 'a.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  const panel = page.getByRole('complementary');
  const shown = page.locator('main iframe').first().contentFrame().getByRole('heading');
  await expect(shown).toHaveText('Hello Sam');

  await panel.getByRole('button', { name: 'Use the picture instead' }).click();
  const back = panel.getByRole('button', { name: 'Go back to the web page' });
  await expect(back).toBeVisible();
  await expect(shown).toHaveCount(0);
  await expect(page.getByRole('status').first()).toHaveText(/Saved/);
  // Long after undo is gone.
  await page.reload();
  await expect(back).toBeVisible();
  await page.screenshot({ path: 'test-results/page-again.png' });
  await back.click();
  await expect(shown).toHaveText('Hello Sam');
  await expect(back).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Remove hotspot' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Use the picture instead' })).toBeVisible();
  await context.close();
});
