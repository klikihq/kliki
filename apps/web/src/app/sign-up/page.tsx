import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { features } from '@/env';
import { getT } from '@/lib/i18n';
import { INVITE_COOKIE, registrationOpen } from '@/lib/registration';
import { getSession, safeNext } from '@/lib/session';
import { findInvite } from '@/lib/workspaces';
import { SignUpForm } from './sign-up-form';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignUpPage(props: PageProps<'/sign-up'>) {
  const next = safeNext((await props.searchParams).next);
  if (await getSession()) redirect(next ?? '/');
  const t = getT();
  const token = (await cookies()).get(INVITE_COOKIE)?.value;

  if (!(await registrationOpen(token))) {
    return (
      <AuthShell title={t('signUp.title')} intro={t('signUp.closed')}>
        <Link href="/sign-in" className="font-medium underline underline-offset-4">
          {t('signUp.signIn')}
        </Link>
      </AuthShell>
    );
  }

  const invite = token ? await findInvite(token) : null;
  return (
    <AuthShell
      title={t('signUp.title')}
      intro={invite ? t('signUp.joining', { workspace: invite.workspace.name }) : undefined}
    >
      <SignUpForm next={next} google={features.google()} lockedEmail={invite?.email ?? undefined} />
    </AuthShell>
  );
}
