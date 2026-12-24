import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EnvError, readEnv } from './env';

const base = {
  APP_URL: 'http://localhost:3000/',
  AUTH_SECRET: 'a'.repeat(48),
  DATABASE_URL: 'postgresql://x@localhost/x',
};

describe('settings', () => {
  it('accepts a minimal configuration and applies defaults', () => {
    const env = readEnv(base);
    expect(env.APP_URL).toBe('http://localhost:3000');
    expect(env.ALLOW_REGISTRATION).toBe(false);
    expect(env.STORAGE_DRIVER).toBe('local');
  });

  it('treats empty values as unset', () => {
    const env = readEnv({
      ...base,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      ALLOW_REGISTRATION: '',
    });
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(env.ALLOW_REGISTRATION).toBe(false);
  });

  it('refuses to start in production with the example secret', () => {
    expect(() =>
      readEnv({
        ...base,
        NODE_ENV: 'production',
        AUTH_SECRET: 'change-me-to-a-long-random-string-before-production',
      }),
    ).toThrow(EnvError);
  });

  it('refuses a short secret in any mode', () => {
    expect(() => readEnv({ ...base, AUTH_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('refuses a missing secret', () => {
    expect(() => readEnv({ ...base, AUTH_SECRET: undefined })).toThrow(EnvError);
  });

  it('requires both Google settings together', () => {
    expect(() => readEnv({ ...base, GOOGLE_CLIENT_ID: 'id' })).toThrow(/GOOGLE_CLIENT_SECRET/);
  });

  it('requires S3 settings when S3 storage is chosen', () => {
    expect(() => readEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET/);
  });

  it('rejects links that are not http or https', () => {
    expect(() => readEnv({ ...base, APP_URL: 'javascript:alert(1)' })).toThrow(EnvError);
  });
});

describe('the written settings', () => {
  const read = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
  const names = [...read('apps/web/src/env.ts').matchAll(/^ {4}([A-Z][A-Z0-9_]+): /gm)]
    .map((match) => match[1]!)
    .filter((name) => name !== 'NODE_ENV');

  it('are all in .env.example and docs/configuration.md', () => {
    expect(names.length).toBeGreaterThan(25);
    const example = read('.env.example');
    const guide = read('docs/configuration.md');
    expect(names.filter((name) => !new RegExp(`^${name}=`, 'm').test(example))).toEqual([]);
    expect(names.filter((name) => !guide.includes(`\`${name}\``))).toEqual([]);
  });
});
