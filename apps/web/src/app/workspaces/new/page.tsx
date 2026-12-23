import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { getT } from '@/lib/i18n';
import { requireUser } from '@/lib/session';
import { WorkspaceForm } from '../../onboarding/workspace-form';

export const metadata: Metadata = { title: 'New workspace' };

export default async function NewWorkspacePage() {
  await requireUser('/workspaces/new');
  const t = getT();
  return (
    <AuthShell title={t('newWorkspace.title')} intro={t('newWorkspace.intro')}>
      <WorkspaceForm submitLabel={t('newWorkspace.submit')} />
    </AuthShell>
  );
}
