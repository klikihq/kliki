import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { features } from '@/env';
import { getT } from '@/lib/i18n';
import { INVITE_COOKIE, registrationOpen } from '@/lib/registration';
import { getSession, safeNext } from '@/lib/session';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage(props: PageProps<'/sign-in'>) {
  const params = await props.searchParams;
  const next = safeNext(params.next);
  if (await getSession()) redirect(next ?? '/');
  const t = getT();
  const invite = (await cookies()).get(INVITE_COOKIE)?.value;
  return (
    <AuthShell title={t('signIn.title')}>
      <SignInForm
        next={next}
        google={features.google()}
        canSignUp={await registrationOpen(invite)}
        failed={params.error !== undefined}
      />
    </AuthShell>
  );
}
