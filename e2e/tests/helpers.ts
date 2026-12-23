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

export async function createInviteLink(
  page: Page,
  workspaceId: string,
  role: 'admin' | 'editor' | 'viewer',
) {
  await page.goto(`/w/${workspaceId}/members`);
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
