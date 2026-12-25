import { brand } from '@kliki/brand';
import { GeistSans } from 'geist/font/sans';
import type { Metadata, Viewport } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { I18nProvider } from '@/components/i18n';
import './globals.css';

// Every page depends on who is signed in and on server settings, so nothing is
// rendered at build time. The build then needs no database or secrets.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: brand.description,
  applicationName: brand.name,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: brand.colors.ink };

const brandVariables = {
  '--brand-ink': brand.colors.ink,
  '--brand-accent': brand.colors.accent,
  '--brand-paper': brand.colors.paper,
  '--brand-muted': brand.colors.muted,
  '--brand-line': brand.colors.line,
  '--brand-surface': brand.colors.surface,
} as CSSProperties;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable} style={brandVariables}>
      <body className="min-h-dvh bg-paper font-sans text-ink antialiased">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
