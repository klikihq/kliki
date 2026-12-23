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

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  transpilePackages: [
    '@kliki/brand',
    '@kliki/capture',
    '@kliki/db',
    '@kliki/doc',
    '@kliki/i18n',
    '@kliki/netguard',
    '@kliki/player',
    '@kliki/schema',
    '@kliki/storage',
    '@kliki/ui',
  ],
  serverExternalPackages: ['@prisma/client', '@prisma/adapter-pg', 'pg', 'pg-boss', 'sharp', 'yjs'],
  poweredByHeader: false,
  async headers() {
    // Embeds set their own frame-ancestors policy (see app/embed); everything else refuses frames.
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/:path((?!embed/).*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }] },
    ];
  },
};

export default nextConfig;
