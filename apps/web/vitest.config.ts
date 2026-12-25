import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./test/empty.ts', import.meta.url)),
    },
  },
  test: {
    // These use a real database and make real pictures, next to all other packages.
    testTimeout: 30_000,
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
    // Integration tests share one database, so files run one at a time.
    fileParallelism: false,
  },
});
