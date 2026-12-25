import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { fileFetcher, openBrowser } from '@kliki/autopilot';
import { cleanPage, filesOf, recleanPage, textsOf, type SavedPage } from '@kliki/page';
import sharp from 'sharp';
import { planOf, record, start, type Result, type World } from './harness';

/** The page itself is saved beside its picture, and the hotspot fits both. */

let world: World;
let site: Server;
let inner: Server;
let at = '';
const pixel = await sharp({
  create: { width: 40, height: 20, channels: 3, background: '#00f' },
})
  .png()
  .toBuffer();

const listen = (answer: (path: string) => [type: string, body: string | Buffer]) =>
  new Promise<Server>((resolve) => {
    const server = createServer((request, response) => {
      const [type, body] = answer(request.url ?? '/');
      response.writeHead(200, { 'Content-Type': type }).end(body);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
const addressOf = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test.beforeAll(async () => {
  world = await start();
  inner = await listen(() => ['text/html', '<p>Chat with Omar Reyes, omar@work.example</p>']);
  site = await listen((path) =>
    path.endsWith('.png')
      ? ['image/png', pixel]
      : [
          'text/html',
          `<!doctype html><title>Electricians</title>
<style>body{margin:0;font:16px sans-serif}
#top{height:0}
button{background:#f00;color:#f00;border:0;width:160px;height:40px;display:block;margin:20px}</style>
<div id="top"></div>
<script>
// Something above loads late: right after a picture was taken, before anything else happens.
if (location.search === '?moves') {
  let pushed = 0;
  const uncover = CSS.highlights.delete;
  CSS.highlights.delete = function (name) {
    if (pushed < 2) document.getElementById('top').style.height = ++pushed * 90 + 'px';
    return uncover.call(this, name);
  };
}
</script>
<button onclick="this.textContent='All';document.querySelector('p').textContent='The filters are open.'">Filters</button>
<p>Asked by Dana Kowalski, dana@work.example</p>
<input aria-label="City" value="Secret Town"><img src="/logo.png" alt="Logo">
<iframe src="${addressOf(inner)}" width="300" height="80"></iframe>`,
        ],
  );
  at = addressOf(site);
});
test.afterAll(async () => {
  await world.close();
  site.close();
  inner.close();
});

const saved = (result: Result, index: number) => {
  const page = result.pages.get(result.shots[index]!.step.id)!;
  const { page: captured, files, ...rest } = JSON.parse(page.json);
  const made = cleanPage(captured, {
    ...rest,
    file: (url) => (files[url] ? `file:${files[url]}` : null),
  });
  return { ...made, text: JSON.stringify(made.page), files: page.files };
};
const words = (page: SavedPage) => textsOf(page).map((t) => t.text.trim());

test('pages are saved with their pictures, without private details', async () => {
  const result = await record(world, {
    start: at,
    steps: planOf([['click', 'Press Filters']]),
    request: { hideWords: ['Kowalski'] },
  });
  expect(result.end).toBe('finished');
  expect(result.shots).toHaveLength(2);

  const first = saved(result, 0);
  expect(words(first.page)).toContain('Filters');
  expect(textsOf(first.page).find((t) => t.text === 'Filters')!.k).toBe(first.clicked);
  // What an embedded page of another site shows is there too.
  expect(first.text).toContain('Chat with Omar Reyes');
  expect(first.text).toContain('Asked by Dana •');
  for (const secret of ['Kowalski', 'dana@', 'omar@', 'Secret Town'])
    expect(first.text).not.toContain(secret);
  expect(filesOf(first.page)).toHaveLength(1);
  expect([...first.files.values()][0]!.byteLength).toBe(pixel.byteLength);

  // The last picture has the page after the click, and words to go with it.
  const last = saved(result, 1);
  expect(words(last.page)).toContain('The filters are open.');
  expect(last.clicked).toBeNull();
  expect(result.shots[1]!.step.caption).not.toBe('');
});

test('the hotspot fits the picture although the page was still moving', async () => {
  const result = await record(world, {
    start: `${at}/?moves`,
    steps: planOf([['click', 'Press Filters']]),
  });
  const { image, step } = result.shots[0]!;
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let [top, bottom] = [info.height, 0];
  for (let y = 0; y < info.height; y++) {
    const i = (y * info.width + Math.round(info.width * 0.05)) * 3;
    if (data[i]! > 240 && data[i + 1]! < 20 && data[i + 2]! < 20) {
      top = Math.min(top, y);
      bottom = y;
    }
  }
  expect(bottom).toBeGreaterThan(top);
  expect(step.box!.y).toBeCloseTo((top / info.height) * 100, 0);
  expect(step.box!.h).toBeCloseTo(((bottom - top) / info.height) * 100, 0);
});

test('a field shows what the plan typed, and nothing else', async () => {
  const result = await record(world, {
    start: at,
    steps: planOf([['type', 'Type Mumbai into the City field', 'Mumbai']]),
  });
  expect(result.end).toBe('finished');
  expect(saved(result, 0).text).not.toContain('Secret Town');
  const last = saved(result, 1);
  expect(textsOf(last.page).find((t) => t.type === 'label' && t.name === 'value')?.text).toBe(
    'Mumbai',
  );
  // An imported or changed copy keeps it.
  expect(JSON.stringify(recleanPage(last.page, (id) => id))).toContain('Mumbai');
});

test('what is shown in a picture-only step gets a caption from the plan', async () => {
  const result = await record(world, {
    start: at,
    steps: planOf([['show', 'See who works near you']]),
  });
  expect(result.shots.map((s) => s.step.caption)).toEqual(['See who works near you']);
});

test('files are only fetched through the guarded way out', async () => {
  const browser = await openBrowser({ sandbox: process.env.BROWSER_SANDBOX === 'on' });
  try {
    const closed = await browser.newContext({ proxy: { server: 'http://127.0.0.1:1' } });
    expect(await fileFetcher(closed)(`${at}/logo.png`)).toBeNull();
    const open = await browser.newContext();
    expect((await fileFetcher(open)(`${at}/logo.png`))?.byteLength).toBe(pixel.byteLength);
  } finally {
    await browser.close();
  }
});
