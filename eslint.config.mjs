import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/.next/**',
    '**/dist/**',
    '**/.output/**',
    '**/.wxt/**',
    '**/coverage/**',
    'packages/db/src/generated/**',
    'apps/web/next-env.d.ts',
    // Copied from tesseract.js by scripts/text-reader.mjs.
    'apps/web/public/text-reader/**',
    'e2e/test-results/**',
    'e2e/test-results-sites/**',
    'apps/desktop/test-results/**',
    'e2e/playwright-report/**',
    'docs/brand/logo-options/**',
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      eqeqeq: ['error', 'always'],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [nextVitals, nextTs],
    settings: { next: { rootDir: 'apps/web' } },
  },
  {
    files: ['packages/**/*.tsx'],
    extends: [nextVitals],
    settings: { next: { rootDir: 'apps/web' } },
  },
  {
    files: [
      '**/scripts/**',
      'scripts/**',
      'docker/**',
      '**/*.test.ts',
      'e2e/**',
      'apps/desktop/test/**',
    ],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
