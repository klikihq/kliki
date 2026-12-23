import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { getT } from '@/lib/i18n';
import { requireUser } from '@/lib/session';
import { listWorkspaces } from '@/lib/workspaces';
import { WorkspaceForm } from './workspace-form';

export const metadata: Metadata = { title: 'Name your workspace' };

export default async function OnboardingPage() {
  const user = await requireUser('/onboarding');
  if ((await listWorkspaces(user.id)).length > 0) redirect('/');
  const t = getT();
  return (
    <AuthShell title={t('onboarding.title')} intro={t('onboarding.intro')}>
      <WorkspaceForm submitLabel={t('onboarding.submit')} />
    </AuthShell>
  );
}
