import { defineConfig, devices } from '@playwright/test';

/**
 * Takes the pictures in docs/images from a running app that already has the
 * account and workspace the browser tests make:
 *
 *   E2E_BASE_URL=http://localhost:3200 pnpm screenshot
 */
const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) throw new Error('Set E2E_BASE_URL to a test installation.');

export default defineConfig({
  testDir: './screenshots',
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    viewport: { width: 1280, height: 760 },
    deviceScaleFactor: 2,
  },
});
