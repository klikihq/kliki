import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: join(dirname(fileURLToPath(import.meta.url)), '..', '.env'), quiet: true });

/** Prompt-based recording on its own, against the sample product. Needs no server or database. */
export default defineConfig({
  testDir: './recording',
  outputDir: './test-results-recording',
  fullyParallel: true,
  workers: process.env.RECORDING_CHECK === 'real' ? 1 : 3,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: process.env.RECORDING_CHECK === 'real' ? 15 * 60_000 : 90_000,
  reporter: 'list',
});
