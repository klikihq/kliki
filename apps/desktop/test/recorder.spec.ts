/**
 * The real program, on a real screen with real mouse presses. It moves the
 * mouse, so don't run it on a computer you are working on; on Linux
 * `scripts/test-app.sh` gives it a screen of its own.
 */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { startServer } from './tools/server';

const root = join(import.meta.dirname, '..');
const electron = createRequire(import.meta.url)('electron') as unknown as string;
const { platform } = process;
const flags = platform === 'linux' ? ['--no-sandbox'] : [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let folder = '';
let server: Awaited<ReturnType<typeof startServer>>;
let samples: ChildProcess[] = [];
let app: ElectronApplication;
let home: Page;
/** Where samples are, in Electron's coordinates, and how those become the mouse's. */
let scale = 1;

function click(x: number, y: number, button: 'left' | 'right' = 'left', count = 1) {
  const at = [x, y].map((n) => String(Math.round(n * (platform === 'darwin' ? 1 : scale))));
  if (platform === 'linux')
    execFileSync('xdotool', [
      ...['mousemove', ...at, 'sleep', '0.2'],
      ...['click', '--repeat', String(count), '--delay', '80', button === 'left' ? '1' : '3'],
    ]);
  else
    execFileSync(join(root, 'dist', platform === 'win32' ? 'click.exe' : 'click'), [
      ...at,
      button,
      String(count),
    ]);
}

async function sample(title: string, x: number, y: number, w: number, h: number) {
  const child = spawn(
    electron,
    [...flags, join(root, 'test/tools/sample.cjs'), title, ...[x, y, w, h].map(String)],
    { env: { ...process.env, SAMPLE_FOLDER: folder }, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  samples.push(child);
  const titles: string[] = [];
  child.stdout.on('data', (d: Buffer) => titles.push(...d.toString().trim().split('\n')));
  await expect.poll(() => titles.length, { timeout: 30_000 }).toBeGreaterThan(0);
  await sleep(1000);
  return titles;
}

async function launch() {
  app = await _electron.launch({
    args: [...flags, root],
    env: { ...(process.env as Record<string, string>), RECORDER_TEST_FOLDER: join(folder, 'user') },
  });
  app.process().stderr?.on('data', (d: Buffer) => {
    if (process.env['DEBUG_APP']) process.stderr.write(d);
  });
  home = await app.firstWindow();
  // The person's browser, which only has to follow the server's answer back.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    shell.openExternal = async (url: string) => {
      opened.push(url);
      if (url.includes('/connect/')) void fetch(url);
    };
  });
  scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor);
}
const windowNamed = async (page: string) => {
  await expect.poll(() => app.windows().some((w) => w.url().includes(page))).toBe(true);
  return app.windows().find((w) => w.url().includes(page))!;
};
const count = async () => {
  const control = app.windows().find((w) => w.url().includes('control'));
  return control ? control.locator('.count').textContent() : '';
};
/** The colour of a picture at a place, in percent. */
async function colour(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at =
    (Math.floor((y / 100) * info.height) * info.width + Math.floor((x / 100) * info.width)) * 3;
  return [...data.subarray(at, at + 3)];
}
const near = (found: number[], wanted: number[]) =>
  found.every((n, i) => Math.abs(n - wanted[i]!) <= 6);
/** Checks one place in a picture. The pictures are kept when a test fails. */
async function expectColour(png: Buffer, x: number, y: number, wanted: number[], what: string) {
  const found = await colour(png, x, y);
  expect(near(found, wanted), `${what}: found ${found} instead of ${wanted}`).toBe(true);
}

test.beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'desktop-'));
  server = await startServer();
  await launch();
});
test.afterEach(async () => {
  if (test.info().status !== test.info().expectedStatus)
    for (const { details, png } of server.steps())
      writeFileSync(test.info().outputPath(`step-${details.index + 1}.png`), png);
  await app.close().catch(() => {});
  for (const s of samples) s.kill();
  samples = [];
  server.stop();
  await sleep(300);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

async function connect() {
  await home.getByLabel('Server address').fill(server.address);
  await home.getByRole('button', { name: 'Connect' }).click();
  await expect(home.getByText('Connected as Ada')).toBeVisible();
  // macOS asks for this one; recording works without it.
  await expect(home.getByRole('heading', { name: 'What to record' })).toBeVisible();
}
const chooseWindow = async (name: RegExp) => {
  const list = home.getByLabel('Or one window');
  const option = list.locator('option').filter({ hasText: name });
  await expect(option).toHaveCount(1);
  await list.selectOption(await option.getAttribute('value'));
};
const start = async () => {
  await home.getByRole('button', { name: 'Start recording' }).click();
  return windowNamed('control');
};

test('ten steps across two programs, each picture from just before its click', async () => {
  const one = await sample('First', 60, 60, 420, 340);
  const two = await sample('Second', 540, 60, 420, 340);
  await connect();
  // The whole screen has no room for the control on some systems, so an area with both programs.
  await home.evaluate(() => window.app.ask('sources'));
  const size = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds);
  const part = { x: 0, y: 0, w: (1000 / size.width) * 100, h: (440 / size.height) * 100 };
  const monitor = await app.evaluate(({ screen }) => String(screen.getPrimaryDisplay().id));
  await home.evaluate(
    ([area, m]) =>
      window.app.ask('start', {
        source: { kind: 'area', monitor: m, area },
        mode: 'clicks',
        microphone: false,
        workspaceId: '00000000-0000-4000-8000-000000000001',
      }),
    [part, monitor] as const,
  );
  const control = await windowNamed('control');
  await expect(control.getByText('Steps: 0')).toBeVisible();

  const places = [
    [200, 200],
    [700, 200],
  ] as const;
  for (let i = 0; i < 10; i++) {
    const [x, y] = places[i % 2]!;
    click(x + i * 10, y);
    await expect.poll(count).toBe(`Steps: ${i + 1}`);
    await sleep(600);
  }
  await expect.poll(() => one.at(-1)).toBe('First 5');
  await expect.poll(() => two.at(-1)).toBe('Second 5');
  await control.getByRole('button', { name: 'Finish' }).click();

  await expect(home.getByRole('heading', { name: 'Check before you upload' })).toBeVisible();
  await expect(home.locator('.steps li')).toHaveCount(10);
  // Nothing was sent so far.
  expect(server.seen.some((s) => s.includes('/recordings'))).toBe(false);
  await home.getByRole('button', { name: 'Upload' }).click();
  await expect(home.getByRole('heading', { name: 'Your demo is ready' })).toBeVisible();

  const steps = server.steps();
  expect(steps).toHaveLength(10);
  for (const [i, { details, png }] of steps.entries()) {
    const [x, y] = places[i % 2]!;
    expect(details.click!.x, `step ${i + 1}`).toBeCloseTo(((x + i * 10) / 1000) * 100, 0);
    expect(details.click!.y, `step ${i + 1}`).toBeCloseTo((y / 440) * 100, 0);
    // As many clicks as each program had before this one.
    const clicks = [Math.ceil(i / 2), Math.floor(i / 2)];
    for (const [p, n] of clicks.entries()) {
      const found = await colour(png, (places[p]![0] / 1000) * 100, 70);
      expect(near(found, [n * 20, 0, 120]), `step ${i + 1}, program ${p + 1}: ${found}`).toBe(true);
    }
  }
  if (platform !== 'linux')
    expect(steps.filter((s) => s.details.caption.includes('Next')).length).toBeGreaterThan(5);
  // It was uploaded, so it is gone from here.
  expect(readdirSync(join(folder, 'user/recordings'))).toEqual([]);
});

test('one window: other programs stay out, blur and delete happen before the upload', async () => {
  await sample('Front', 60, 60, 420, 340);
  await connect();
  await home.getByRole('button', { name: 'Look again' }).click();
  await chooseWindow(/Front/);
  await home.getByRole('button', { name: 'Show me what will be recorded' }).click();
  await windowNamed('outline');
  await expect.poll(() => app.windows().some((w) => w.url().includes('outline'))).toBe(false);
  const control = await start();
  await expect(control.getByText('Steps: 0')).toBeVisible();
  // Another program comes in front of a part of it.
  await sample('Secret', 330, 60, 300, 340);
  click(150, 200);
  await expect.poll(count).toBe('Steps: 1');
  await sleep(600);
  click(400, 200);
  await expect.poll(count).toContain('Not recorded');
  click(150, 250, 'right');
  await expect.poll(count).toBe('Steps: 2');
  await sleep(600);
  click(150, 300, 'left', 2);
  await expect.poll(count).toBe('Steps: 3');
  await sleep(600);
  await control.getByRole('button', { name: 'Undo step' }).click();
  await expect.poll(count).toBe('Steps: 2');
  await sleep(300);
  click(200, 300, 'left', 2);
  await expect.poll(count).toBe('Steps: 3');
  await sleep(600);
  await control.getByRole('button', { name: 'Finish' }).click();

  await expect(home.locator('.steps li')).toHaveCount(3);
  const picture = home.getByRole('group', { name: /Drag over/ });
  const box = (await picture.boundingBox())!;
  await home.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.5);
  await home.mouse.down();
  await home.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7, { steps: 4 });
  await home.mouse.up();
  await home.getByRole('button', { name: 'Cover with a box' }).click();
  await expect(home.getByRole('button', { name: 'Undo' })).toBeVisible();
  await home.getByLabel('Caption').fill('Press the blue part');
  await home.getByLabel('Caption').blur();
  await expect(home.locator('.steps li').first()).toContainText('Press the blue part');
  await home.locator('.steps button').nth(1).click();
  await home.getByRole('button', { name: 'Delete step' }).click();
  await expect(home.locator('.steps li')).toHaveCount(2);
  await home.getByRole('button', { name: 'Upload' }).click();
  await expect(home.getByRole('heading', { name: 'Your demo is ready' })).toBeVisible();

  const [first, last] = server.steps();
  expect(server.steps()).toHaveLength(2);
  expect(first!.details).toMatchObject({ caption: 'Press the blue part', label: '' });
  expect(last!.details.action).toBe('double_click');
  const dark = [23, 22, 28];
  await expectColour(first!.png, 20, 60, dark, 'covered by hand');
  await expectColour(
    first!.png,
    20,
    40,
    [0, 0, 120],
    `before the first click (uncertain: ${first!.details.uncertain})`,
  );
  // The other program covers the window's right part; the picture has nothing of it.
  for (const s of server.steps()) await expectColour(s.png, 85, 60, dark, 'the other program');
});

test('video: more steps can be made from it, and it is never uploaded', async () => {
  await sample('Film', 60, 60, 420, 340);
  await connect();
  await home.getByRole('button', { name: 'Look again' }).click();
  await chooseWindow(/Film/);
  await home.getByLabel(/^Video, and a picture/).check();
  const control = await start();
  await expect(control.getByText('Steps: 0')).toBeVisible();
  await sleep(1500);
  click(200, 200);
  await expect.poll(count).toBe('Steps: 1');
  await sleep(2500);
  await control.getByRole('button', { name: 'Finish' }).click();
  await expect(home.locator('.steps li')).toHaveCount(1);
  const film = home.locator('video');
  await expect
    .poll(() =>
      film.evaluate((v: HTMLVideoElement) =>
        v.duration === Infinity || v.seeking || v.currentTime ? 0 : v.duration,
      ),
    )
    .toBeGreaterThan(3);
  await film.evaluate(async (v: HTMLVideoElement) => {
    v.currentTime = v.duration - 0.5;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
  });
  await home.getByRole('button', { name: 'Add this moment as a step' }).click();
  await expect(home.locator('.steps li')).toHaveCount(2);
  await home.getByRole('button', { name: 'Upload' }).click();
  await expect(home.getByRole('heading', { name: 'Your demo is ready' })).toBeVisible();
  const [first, second] = server.steps();
  await expectColour(first!.png, 50, 70, [0, 0, 120], 'before the click');
  const after = await colour(second!.png, 50, 70);
  expect(after[0]! > 10 && after[2]! > 90, String(after)).toBe(true);
  expect(second!.details).toMatchObject({ action: 'manual', click: null });
});

test('a crash loses nothing, and the upload waits for the server', async () => {
  await sample('Crash', 60, 60, 420, 340);
  await connect();
  await home.getByRole('button', { name: 'Look again' }).click();
  await chooseWindow(/Crash/);
  await start();
  for (let i = 1; i <= 2; i++) {
    click(200, 100 + i * 50);
    await expect.poll(count).toBe(`Steps: ${i}`);
    await sleep(800);
  }
  // On Windows, app.process() is a shell around the recorder.
  const pid = await app.evaluate(() => process.pid);
  const ended = new Promise((r) => app.process().once('exit', r));
  process.kill(pid, 'SIGKILL');
  await ended;
  await sleep(2000);
  await launch();
  await expect(home.getByText('Unfinished recording: 2 steps', { exact: false })).toBeVisible();
  // Without a keychain the recorder has to be connected again.
  if (await home.getByLabel('Server address').isVisible()) await connect();
  await home.getByRole('button', { name: 'Look through it' }).click();
  await expect(home.locator('.steps li')).toHaveCount(2);
  server.state.down = true;
  await home.getByRole('button', { name: 'Upload' }).click();
  await expect(home.getByText("Can't reach the server", { exact: false })).toBeVisible();
  server.state.down = false;
  await expect(home.getByRole('heading', { name: 'Your demo is ready' })).toBeVisible({
    timeout: 30_000,
  });
  expect(server.steps()).toHaveLength(2);
});

test('pages can only ask what they may, and the token is not readable on disk', async () => {
  await connect();
  const refused = await home.evaluate(async () => {
    const tries: [string, unknown][] = [
      ['chunk', new Uint8Array(3)],
      ['recording', { id: '../../settings' }],
      ['constructor', undefined],
      ['open-demo', { url: 'file:///etc/passwd' }],
      ['settings', { shortcuts: { capture: 'A' } }],
    ];
    const out: string[] = [];
    for (const [name, value] of tries)
      out.push(
        await window.app.ask(name, value).then(
          () => 'fine',
          (e: Error) => e.message,
        ),
      );
    return out;
  });
  expect(refused).toEqual(['refused', 'refused', 'refused', 'fine', 'refused']);
  // "fine", but nothing outside of the server is ever opened.
  const opened = await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
  expect(opened.every((u) => u.startsWith(server.address))).toBe(true);
  expect(await home.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe(
    'undefined',
  );
  const settings = readFileSync(join(folder, 'user/settings.json'), 'utf8');
  expect(settings).not.toContain('secret-token');
  await home.getByRole('button', { name: 'Settings' }).click();
  await home.getByLabel('Save the screen without a click').focus();
  await home.keyboard.press('Control+Alt+KeyK');
  await expect(home.getByLabel('Save the screen without a click')).toHaveValue(
    platform === 'darwin' ? '⌃ ⌥ K' : 'Ctrl + Alt + K',
  );
  await home.getByRole('button', { name: 'Disconnect' }).click();
  await expect(home.getByLabel('Server address')).toBeVisible();
  await expect.poll(() => server.seen).toContain('DELETE /api/recorder/session');
});
