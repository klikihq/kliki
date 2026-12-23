import { buttonVariants } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell } from '@/components/auth-shell';
import { getT } from '@/lib/i18n';
import { getSession } from '@/lib/session';
import { findInvite, getMembership } from '@/lib/workspaces';
import { AcceptInviteForm } from './accept-form';

export const metadata: Metadata = { title: 'Invite' };

export default async function InvitePage(props: PageProps<'/invite/[token]'>) {
  const { token } = await props.params;
  const t = getT();
  const invite = await findInvite(token);

  if (!invite) {
    return (
      <AuthShell title={t('errors.notFoundTitle')} intro={t('invite.invalid')}>
        <Link href="/" className="font-medium underline underline-offset-4">
          {t('errors.goHome')}
        </Link>
      </AuthShell>
    );
  }

  const workspace = invite.workspace.name;
  const intro = t('invite.body', {
    inviter: invite.createdBy?.name ?? workspace,
    role: t(`roles.${invite.role}`),
  });
  const session = await getSession();

  if (!session) {
    return (
      <AuthShell title={t('invite.title', { workspace })} intro={intro}>
        <p className="mb-4 text-sm">{t('invite.signInFirst')}</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <a href={`/invite/${token}/start?to=sign-up`} className={buttonVariants()}>
            {t('signUp.submit')}
          </a>
          <a
            href={`/invite/${token}/start?to=sign-in`}
            className={buttonVariants({ variant: 'secondary' })}
          >
            {t('signIn.submit')}
          </a>
        </div>
      </AuthShell>
    );
  }

  if (await getMembership(invite.workspace.id, session.user.id)) {
    return (
      <AuthShell
        title={t('invite.title', { workspace })}
        intro={t('invite.alreadyMember', { workspace })}
      >
        <Link href={`/w/${invite.workspace.id}`} className={buttonVariants()}>
          {t('invite.open')}
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('invite.title', { workspace })} intro={intro}>
      <AcceptInviteForm token={token} />
    </AuthShell>
  );
}
