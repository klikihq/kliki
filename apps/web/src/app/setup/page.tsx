import { db } from '@kliki/db';
import Link from 'next/link';
import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { getEnv } from '@/env';
import { getT } from '@/lib/i18n';
import { connection } from 'next/server';
import { SetupForm } from './setup-form';

export const metadata: Metadata = { title: 'Setup' };

export default async function SetupPage() {
  await connection();
  const t = getT();
  if ((await db.user.count()) > 0) {
    return (
      <AuthShell title={t('setup.title')} intro={t('setup.done')}>
        <Link href="/sign-in" className="font-medium underline underline-offset-4">
          {t('signIn.title')}
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('setup.title')} intro={t('setup.intro')}>
      <SetupForm needsToken={!!getEnv().SETUP_TOKEN} />
    </AuthShell>
  );
}
