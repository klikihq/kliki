/* eslint-disable no-console */
/* global window, document */
// Makes the prototype film. node render.mjs <folder with the fonts> <out> stills|film [times]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const { build } = createRequire(join(root, 'packages/autopilot/x.js'))('esbuild');
const { chromium } = createRequire(join(root, 'e2e/x.js'))('@playwright/test');
const [fontsAt, to, what, times = ''] = process.argv.slice(2);
mkdirSync(to, { recursive: true });

const face = (name, file) =>
  `@font-face{font-family:'${name}';font-weight:300 800;src:url(data:font/woff2;base64,${readFileSync(join(fontsAt, file)).toString('base64')}) format('woff2')}`;
const { outputFiles } = await build({
  entryPoints: [join(here, 'main.ts')],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  write: false,
  nodePaths: [join(root, 'apps/web/node_modules')],
  define: {
    FONTS: JSON.stringify(
      face('Bricolage Grotesque', 'BricolageGrotesque.woff2') + face('Manrope', 'Manrope.woff2'),
    ),
  },
});
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
async function open() {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('console', (m) => m.type() === 'error' && console.log('page:', m.text().slice(0, 300)));
  // A real address, so the page may look into the frames it makes. Nothing is fetched.
  await page.route('http://studio.localhost/', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body style="margin:0;background:#000">',
    }),
  );
  await page.goto('http://studio.localhost/');
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.waitForFunction(() => window.studio || window.failed, null, { timeout: 60_000 });
  const failed = await page.evaluate(() => window.failed);
  if (failed) throw new Error(failed);
  return page;
}
if (what === 'stills') {
  const page = await open();
  console.log('ready in', await page.evaluate(() => Math.round(window.studio.ready)), 'ms');
  for (const t of times.split(',')) {
    const data = await page.evaluate((t) => {
      const start = performance.now();
      window.studio.still(t, 30, 1);
      const c = document.querySelector('canvas');
      const small = document.createElement('canvas');
      [small.width, small.height] = [960, 540];
      small.getContext('2d').drawImage(c, 0, 0, 960, 540);
      return [performance.now() - start, small.toDataURL('image/jpeg', 0.9)];
    }, Number(t));
    writeFileSync(
      join(to, `${t.padStart(5, '0')}.jpg`),
      Buffer.from(data[1].split(',')[1], 'base64'),
    );
    process.stdout.write(`${t}:${Math.round(data[0])}ms `);
  }
} else {
  const [fps, moments, from, end] = times.split(',').map(Number);
  const page = await open();
  const start = Date.now();
  const got = page.waitForEvent('download', { timeout: 0 });
  await page.evaluate(
    async ([fps, moments, from, end]) => {
      const blob = await window.studio.film(fps, moments, from, end || undefined);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'film.mp4';
      a.click();
    },
    [fps, moments, from ?? 0, end ?? 0],
  );
  await (await got).saveAs(join(to, 'film.mp4'));
  console.log('film in', Math.round((Date.now() - start) / 1000), 's');
}
await browser.close();
