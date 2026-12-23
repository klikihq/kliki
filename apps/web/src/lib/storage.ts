import 'server-only';
import { createHmac } from 'node:crypto';
import { createStorage, type Storage } from '@kliki/storage';
import { getEnv } from '@/env';

const shared = globalThis as unknown as { __storage?: Storage };

/** Signing key for local file links, derived so it never equals the sign-in secret. */
export function fileSigningSecret(): string {
  return createHmac('sha256', getEnv().AUTH_SECRET).update('file-links').digest('base64url');
}

export function getStorage(): Storage {
  if (shared.__storage) return shared.__storage;
  const env = getEnv();
  shared.__storage =
    env.STORAGE_DRIVER === 's3'
      ? createStorage({
          driver: 's3',
          bucket: env.S3_BUCKET!,
          region: env.S3_REGION,
          endpoint: env.S3_ENDPOINT,
          accessKeyId: env.S3_ACCESS_KEY_ID!,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
        })
      : createStorage({
          driver: 'local',
          root: env.STORAGE_LOCAL_PATH,
          publicBaseUrl: env.APP_URL,
          signingSecret: fileSigningSecret(),
        });
  return shared.__storage;
}

/** Origin that images are served from, for content security policies. */
export function fileOrigin(): string {
  const env = getEnv();
  if (env.STORAGE_DRIVER !== 's3') return new URL(env.APP_URL).origin;
  if (env.S3_ENDPOINT) {
    const url = new URL(env.S3_ENDPOINT);
    return env.S3_FORCE_PATH_STYLE ? url.origin : `${url.protocol}//${env.S3_BUCKET}.${url.host}`;
  }
  return `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com`;
}

/** For tests: use another storage. */
export function setStorageForTests(storage: Storage | undefined) {
  shared.__storage = storage;
}
