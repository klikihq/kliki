import { brand } from '@kliki/brand';
import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export { brand };

const here = dirname(fileURLToPath(import.meta.url));
export const authDir = join(here, '..', '.auth');
export const adminState = join(authDir, 'admin.json');
const statePath = join(authDir, 'story.json');

export const admin = {
  name: 'Ada Admin',
  email: 'ada@example.com',
  password: 'correct-horse-battery',
};
export const PASSWORD = 'another-long-password';

type Story = { workspaceId: string; workspaceName: string };

export function saveStory(story: Story) {
  mkdirSync(authDir, { recursive: true });
  writeFileSync(statePath, JSON.stringify(story));
}

export function loadStory(): Story {
  return JSON.parse(readFileSync(statePath, 'utf8')) as Story;
}

/** Looks like a person's browser: Playwright's own says it is automated, and isn't counted. */
export const PERSON =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
/**
 * For the whole browser: what a page sends while it is being left carries the browser's
 * own name, whatever the page's is.
 */
export const asPerson = `--user-agent=${PERSON}`;

let lastIp = 0;
/** A fresh visitor address, so each visitor has its own login rate limit. */
export function visitorIp() {
  lastIp += 1;
  return `203.0.113.${((process.pid + lastIp * 7) % 250) + 1}`;
}

export function asVisitor(options: BrowserContextOptions = {}): BrowserContextOptions {
  return { ...options, extraHTTPHeaders: { 'x-forwarded-for': visitorIp() } };
}

export async function newVisitor(browser: Browser, options: BrowserContextOptions = {}) {
  const context = await browser.newContext(asVisitor(options));
  return { context, page: await context.newPage() };
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Starts an empty demo and waits for the editor. Before 0.3 the button did that without a menu,
 * and scripts/test-upgrade.sh makes a demo with those versions too. The same goes for the
 * other helpers that look for a menu or a tab first.
 */
export async function newDemo(page: Page) {
  await page.getByRole('button', { name: 'New demo' }).click();
  const upload = page.getByRole('menuitem', { name: 'Upload screenshots' });
  const title = page.getByLabel('Demo title');
  await expect(upload.or(title)).toBeVisible();
  if (await upload.isVisible()) await upload.click();
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}/);
}

/** Chooses from the list of ways to add a step. */
export async function addStep(page: Page, what: 'Add screenshots' | 'Add video' | 'Add chapter') {
  const menu = page.getByRole('button', { name: 'Add steps' });
  if (await menu.isVisible()) {
    await menu.click();
    await page.getByRole('menuitem', { name: what }).click();
  } else await page.getByRole('button', { name: what }).click();
}

/** Opens a tab: of a step's settings, or of the Share window. */
export async function openTab(page: Page, name: string) {
  const tab = page.getByRole('tab', { name });
  if (await tab.isVisible()) await tab.click();
}

export async function createInviteLink(
  page: Page,
  workspaceId: string,
  role: 'admin' | 'editor' | 'viewer',
) {
  await page.goto(`/w/${workspaceId}/members`);
  await page.getByRole('button', { name: 'Invite people' }).click();
  await page.getByLabel('Join as').selectOption(role);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = page.getByRole('textbox', { name: 'Invite people' });
  await expect(link).toHaveValue(/\/invite\//);
  return link.inputValue();
}

/** Opens an invite as a signed-out stranger, creates an account and joins. */
export async function joinWithNewAccount(
  browser: Browser,
  inviteUrl: string,
  person: { name: string; email: string },
) {
  const { context, page } = await newVisitor(browser);
  await page.goto(inviteUrl);
  await page.getByRole('link', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  await page.getByLabel('Your name').fill(person.name);
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Join workspace' }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  return { context, page };
}

/**
 * A small PNG drawn without any image library: a coloured background with a
 * dark "button" box and thin stripes standing in for text.
 */
export async function makeScreenshot(index: number, width = 960, height = 600): Promise<Buffer> {
  const { deflateSync, crc32 } = await import('node:zlib');
  const bg = [
    [235, 240, 250],
    [250, 236, 228],
    [230, 247, 236],
    [246, 236, 250],
    [250, 248, 226],
  ][index % 5]!;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      let c = bg;
      if (x > width * 0.1 && x < width * 0.3 && y > height * 0.12 && y < height * 0.2)
        c = [20, 20, 30];
      else if (
        y > height * 0.4 &&
        y < height * 0.46 &&
        x > width * 0.5 &&
        x < width * 0.9 &&
        Math.floor(x / 2) % 2 === 0
      )
        c = [0, 0, 0];
      row.set(c, 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

type DemoStory = { demoId: string; publicId: string; exportPath: string };
const demoPath = join(authDir, 'demo.json');
export function saveDemo(story: DemoStory) {
  writeFileSync(demoPath, JSON.stringify(story));
}
export function loadDemo(): DemoStory {
  return JSON.parse(readFileSync(demoPath, 'utf8')) as DemoStory;
}
