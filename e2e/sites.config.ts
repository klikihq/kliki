import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/** Copies real websites with the real recorder and measures the copies. Needs the internet, so CI doesn't run it. */
export default defineConfig({
  ...base,
  testDir: '.',
  outputDir: './test-results-sites',
  projects: [
    {
      name: 'setup',
      testMatch: /tests\/setup\.setup\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    { name: 'sites', testMatch: /sites\/.*\.spec\.ts/, dependencies: ['setup'] },
  ],
});
