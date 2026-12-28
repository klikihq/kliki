import { realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import type { NextConfig } from 'next';

// One .env at the repo root serves every package. Real environment variables win.
config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const here = fileURLToPath(new URL('.', import.meta.url));
// Loads parts of itself in ways the build can't see, so all of it goes along.
const playwright = relative(here, realpathSync(`${here}node_modules/playwright-core`));

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  outputFileTracingIncludes: { '/**': [`${playwright}/**/*`] },
  transpilePackages: [
    '@kliki/ai',
    '@kliki/autopilot',
    '@kliki/brand',
    '@kliki/capture',
    '@kliki/db',
    '@kliki/doc',
    '@kliki/i18n',
    '@kliki/netguard',
    '@kliki/player',
    '@kliki/schema',
    '@kliki/storage',
    '@kliki/studio',
    '@kliki/ui',
  ],
  serverExternalPackages: [
    'mediabunny',
    '@prisma/client',
    '@prisma/adapter-pg',
    'pg',
    'pg-boss',
    'playwright-core',
    'sharp',
    'yjs',
  ],
  poweredByHeader: false,
  async headers() {
    // Embeds set their own frame-ancestors policy (see app/embed); everything else refuses frames.
    return [
      { source: '/:path*', headers: securityHeaders },
      // The editor records voiceover and film. Pages that visitors see never get a microphone or camera.
      {
        source: '/:path((?!a/|d/|embed/|p/|v/).*)',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
      { source: '/:path((?!embed/).*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }] },
    ];
  },
};

export default nextConfig;
