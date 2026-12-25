import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
loadEnv({ path: join(root, '.env'), quiet: true });

const PORT = 3100;
const RECORDING_PORT = 3101;
// E2E_BASE_URL points the tests at a server that is already running and freshly
// set up (for example the Docker image). Otherwise the built app is started here.
const external = process.env.E2E_BASE_URL;
const baseURL = external ?? `http://127.0.0.1:${PORT}`;
const databaseUrl = process.env.E2E_DATABASE_URL;
if (!external && !databaseUrl)
  throw new Error('Set E2E_DATABASE_URL (a database whose name ends in _e2e). See .env.example.');

/** What both copies of the app have in common. */
function server(port: number, more: Record<string, string>) {
  return {
    cwd: root,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe' as const,
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: databaseUrl ?? '',
      APP_URL: `http://127.0.0.1:${port}`,
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
      ALLOW_REGISTRATION: 'false',
      SETUP_TOKEN: '',
      // Each test sends its own X-Forwarded-For, so login rate limits apply per
      // test rather than to the whole run. The server only listens on 127.0.0.1.
      TRUST_PROXY: 'true',
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_PATH: join(root, 'e2e/.data/storage'),
      // A closed port: email is switched on, and every send fails.
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '9',
      SMTP_FROM: 'demos@example.com',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      ZANOO_CLIENT_ID: '',
      ZANOO_CLIENT_SECRET: '',
      ...more,
    },
  };
}

export default defineConfig({
  testDir: './tests',
  // The tests tell one story on one database: set up, invite, join.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.10' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /setup\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'desktop',
      testMatch: /\.spec\.ts/,
      testIgnore: /mobile\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.ts/,
      dependencies: ['desktop'],
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: external
    ? undefined
    : [
        {
          // Built app, as in production. The database is wiped first.
          command: `node ${join(root, 'scripts/prepare-test-db.mjs')} E2E_DATABASE_URL --fresh && pnpm --filter @kliki/web start`,
          url: `${baseURL}/api/health`,
          ...server(PORT, {}),
        },
        {
          // The same app, allowed to record the sample product on this machine.
          command: `node ${join(root, 'scripts/wait-for.mjs')} ${baseURL}/api/health && pnpm --filter @kliki/web start`,
          url: `http://127.0.0.1:${RECORDING_PORT}/api/health`,
          ...server(RECORDING_PORT, {
            ALLOW_PRIVATE_NETWORK: 'true',
            BACKGROUND_JOBS: 'off',
            BROWSER_SERVER_URL: '',
            // Zanoo's part is played by a stand-in; see zanoo.spec.ts.
            ZANOO_CLIENT_ID: 'kliki-test',
            NODE_OPTIONS: `--require ${join(root, 'e2e/reach-zanoo-stand-in.cjs')}`,
            BROWSER_SANDBOX: process.env.BROWSER_SANDBOX ?? 'off',
          }),
        },
      ],
});
