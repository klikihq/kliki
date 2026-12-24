// Starts the packaged program, as it is in the installers, and checks that its window works.
/* global window */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { brand } from '../../../packages/brand/src/brand.ts';

const release = join(dirname(fileURLToPath(import.meta.url)), '../dist/release');
const name = `${brand.name} Recorder`;
const program = {
  darwin: () =>
    join(
      release,
      `mac${process.arch === 'arm64' ? '-arm64' : ''}`,
      `${name}.app/Contents/MacOS/${name}`,
    ),
  win32: () => join(release, 'win-unpacked', `${name}.exe`),
  linux: () => {
    const image = readdirSync(release).find((f) => f.endsWith('.AppImage'));
    return image
      ? join(release, image)
      : join(release, `linux-unpacked/${brand.name.toLowerCase()}-recorder`);
  },
}[process.platform]();

const folder = mkdtempSync(join(tmpdir(), 'packaged-'));
const port = 9377;
const child = spawn(
  program,
  [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${folder}`,
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
  ],
  { stdio: 'inherit', env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' } },
);
let ended = false;
child.on('exit', () => (ended = true));
try {
  let browser;
  for (let i = 0; !browser; i++) {
    if (ended) throw new Error('The program ended by itself');
    if (i > 60) throw new Error("The program didn't open");
    await sleep(1000);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
  }
  const pages = () => browser.contexts().flatMap((c) => c.pages());
  for (let i = 0; !pages().some((p) => p.url() === 'app://ui/home.html'); i++) {
    if (i > 30) throw new Error(`No window, only ${pages().map((p) => p.url())}`);
    await sleep(500);
  }
  const home = pages().find((p) => p.url() === 'app://ui/home.html');
  await home.getByLabel('Server address').waitFor({ timeout: 20_000 });
  const state = await home.evaluate(() => window.app.ask('state'));
  if (!state.clicksWork) throw new Error("The packaged program can't notice clicks");
  console.log(`The packaged program works (${state.version}).`);
  await browser.close();
} finally {
  child.kill();
  await sleep(1000);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
