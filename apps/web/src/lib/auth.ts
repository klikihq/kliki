import { brand } from '@kliki/brand';
import { db } from '@kliki/db';
import { PASSWORD_MAX, PASSWORD_MIN } from '@kliki/schema';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { nextCookies } from 'better-auth/next-js';
import { getEnv } from '@/env';
import { audit } from './audit';
import { decideRegistration, INVITE_COOKIE, readCookie } from './registration';

type HookContext = { headers?: Headers; request?: Request; path?: string } | null;

function cookieHeader(ctx: HookContext): string | null {
  return ctx?.headers?.get('cookie') ?? ctx?.request?.headers.get('cookie') ?? null;
}

function createAuth() {
  const env = getEnv();
  return betterAuth({
    appName: brand.name,
    baseURL: env.APP_URL,
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: prismaAdapter(db, { provider: 'postgresql' }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      autoSignIn: true,
    },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
        : {},
    user: {
      additionalFields: {
        // Set by the server only; a sign-up request can't make itself an administrator.
        isAdmin: { type: 'boolean', defaultValue: false, input: false },
      },
    },
    rateLimit: {
      enabled: env.NODE_ENV !== 'test',
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 60, max: 5 },
      },
    },
    advanced: {
      ipAddress: {
        // Set by client-ip.cjs on every request, replacing anything the visitor sent.
        // X-Forwarded-For is not used directly: visitors can make it up.
        ipAddressHeaders: ['x-client-ip'],
      },
      useSecureCookies: env.APP_URL.startsWith('https://'),
    },
    telemetry: { enabled: false },
    // Errors on redirect flows (such as Google sign-in) come back to our own page.
    onAPIError: { errorURL: '/sign-in' },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const token = readCookie(cookieHeader(ctx as HookContext), INVITE_COOKIE);
            const decision = await decideRegistration(user.email, token);
            if (!decision.allowed) {
              throw new APIError('FORBIDDEN', {
                code: decision.reason.toUpperCase(),
                message:
                  decision.reason === 'setup_required'
                    ? 'Create the administrator on the setup page first.'
                    : 'Registration is closed. Ask a workspace admin for an invite link.',
              });
            }
            return { data: { ...user, isAdmin: decision.isAdmin } };
          },
          after: async (user) => {
            await audit(db, { action: 'auth.sign_up', actorId: user.id });
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            await audit(db, { action: 'auth.sign_in', actorId: session.userId });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const shared = globalThis as unknown as { __auth?: Auth };

/** Created on first use, so building the app doesn't need settings or a database. */
export function getAuth(): Auth {
  shared.__auth ??= createAuth();
  return shared.__auth;
}

export type Session = Auth['$Infer']['Session'];
