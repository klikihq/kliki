import { z } from 'zod';

/** Empty strings in .env files mean "not set". */
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());
const flag = z.preprocess(
  (v) => (v === '' || v === undefined ? 'false' : String(v).toLowerCase()),
  z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1'),
);

/** Values from .env.example and other well-known defaults. Never accepted in production. */
const KNOWN_DEFAULT_SECRETS = new Set([
  'change-me-to-a-long-random-string-before-production',
  'changeme',
  'secret',
  'password',
]);

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_URL: z.url({ protocol: /^https?$/ }).transform((u) => u.replace(/\/$/, '')),
    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
    DATABASE_URL: z.string().min(1),
    ALLOW_REGISTRATION: flag,
    SETUP_TOKEN: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    ZANOO_CLIENT_ID: optional,
    ZANOO_CLIENT_SECRET: optional,
    SMTP_HOST: optional,
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: optional,
    SMTP_PASSWORD: optional,
    SMTP_SECURE: flag,
    SMTP_FROM: optional,
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_PATH: z.string().default('./data/files'),
    S3_BUCKET: optional,
    S3_REGION: z.string().default('us-east-1'),
    S3_ENDPOINT: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_FORCE_PATH_STYLE: flag,
    TRUST_PROXY: flag,
    /** Lets webhooks and prompt recording reach private addresses. */
    ALLOW_PRIVATE_NETWORK: flag,
    /** A browser server for prompt-based recording, such as ws://browser:3000/. Empty: start one here. */
    BROWSER_SERVER_URL: optional,
    /** How that browser reaches this server. */
    BROWSER_PROXY_HOST: z.preprocess((v) => (v === '' ? undefined : v), z.string().default('web')),
    BROWSER_PROXY_PORT: z.coerce.number().int().min(1).max(65535).default(3128),
    /** Chrome's own sandbox, for a browser started here. */
    BROWSER_SANDBOX: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.enum(['on', 'off']).default('on'),
    ),
    /** Clean-up jobs. Turn off only on extra app servers, or in tests. */
    BACKGROUND_JOBS: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.enum(['on', 'off']).default('on'),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && KNOWN_DEFAULT_SECRETS.has(env.AUTH_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_SECRET'],
        message: 'AUTH_SECRET is still the example value',
      });
    }
    if (!!env.GOOGLE_CLIENT_ID !== !!env.GOOGLE_CLIENT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_ID'],
        message: 'Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither',
      });
    }
    if (env.ZANOO_CLIENT_SECRET && !env.ZANOO_CLIENT_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['ZANOO_CLIENT_ID'],
        message: 'ZANOO_CLIENT_SECRET needs ZANOO_CLIENT_ID',
      });
    }
    if (env.STORAGE_DRIVER === 's3') {
      for (const key of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when STORAGE_DRIVER=s3`,
          });
      }
    }
    if (env.SMTP_HOST && !env.SMTP_FROM) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_FROM'],
        message: 'SMTP_FROM is required when SMTP_HOST is set',
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export class EnvError extends Error {
  constructor(public readonly problems: string[]) {
    super(
      `The server can't start because of its settings:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
    this.name = 'EnvError';
  }
}

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((i) => `${i.path.join('.') || 'settings'}: ${i.message}`),
    );
  }
  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= readEnv();
  return cached;
}

export const features = {
  google: () => !!getEnv().GOOGLE_CLIENT_ID,
  email: () => !!getEnv().SMTP_HOST,
};
