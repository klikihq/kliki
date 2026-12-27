import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { adminState, asVisitor, loadStory } from './helpers';

/** A page that was scrolled when it was saved: green rows far down, under a red header that stays. */
function demoFile(): string {
  let k = 0;
  const el = (tag: string, attrs: Record<string, string>, ...children: unknown[]) => ({
    k: ++k,
    tag,
    attrs,
    children,
  });
  const css =
    'html,body{margin:0;overflow-x:hidden}header{position:sticky;top:0;height:200px;background:#f00}.first{height:1500px;background:#fff}.far{height:1500px;background:#0c0}';
  const id = 'cccccccc-0000-4000-8000-000000000001';
  const body = el(
    'body',
    {},
    el('header', {}, 'Header'),
    el('div', { class: 'first' }, 'First'),
    el('div', { class: 'far' }, 'Far down'),
  );
  const saved = {
    v: 1,
    width: 1280,
    height: 800,
    scroll: [0, 1700],
    quirks: false,
    // Browsers note it at the html element too.
    root: { ...el('html', {}, el('head', {}, el('style', {}, css)), body), scroll: [0, 1700] },
    problems: [],
  };
  const step = {
    id: 'far',
    kind: 'image',
    assetId: null,
    caption: 'Far down',
    hotspot: null,
    buttonText: null,
    page: { assetId: id },
  };
  const file = {
    kind: 'interactive-demo',
    version: 4,
    exportedAt: '2026-01-01T00:00:00.000Z',
    demo: {
      title: 'Scrolled',
      steps: [step],
      end: { message: '', button: null },
      settings: { autoplay: false, autoplaySeconds: 5 },
    },
    theme: { color: '#1d4ed8', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
    images: {},
    pages: { [id]: saved },
    pageFiles: {},
  };
  return `<script type="application/json" id="demo-file">${JSON.stringify(file).replaceAll('<', '\\u003c')}</script>`;
}

test('a page that was scrolled is in the video as it was seen', async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  const page = await context.newPage();
  await page.goto(`/w/${loadStory().workspaceId}`);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import file' }).click();
  await (
    await chooser
  ).setFiles({ name: 'a.html', mimeType: 'text/html', buffer: Buffer.from(demoFile()) });
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/video`);
  const scenes = page.getByRole('list', { name: 'Scenes' }).getByRole('listitem');
  await scenes.nth(1).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Make video' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make the video' });
  await dialog.getByLabel('What to make').selectOption('picture');
  const waiting = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Make it' }).click();
  const picture = readFileSync(await (await waiting).path()).toString('base64');
  const share = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [192, 108];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0, 192, 108);
    const { data: p } = ctx.getImageData(0, 0, 192, 108);
    const found = { green: 0, red: 0 };
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 1]! > 150 && p[i]! < 90 && p[i + 2]! < 90) found.green += 1;
      if (p[i]! > 190 && p[i + 1]! < 70 && p[i + 2]! < 70) found.red += 1;
    }
    return { green: found.green / (192 * 108), red: found.red / (192 * 108) };
  }, picture);
  expect(share.green).toBeGreaterThan(0.15);
  // The header stayed at the top of the window.
  expect(share.red).toBeGreaterThan(0.05);
  await context.close();
});
