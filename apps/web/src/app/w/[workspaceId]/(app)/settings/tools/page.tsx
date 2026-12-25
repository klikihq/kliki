import { Alert, Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { listWebhooks } from '@/lib/webhooks';
import { loadWorkspace } from '@/lib/workspace-context';
import { zanooResults } from '@/lib/zanoo-connection';
import { Webhooks } from '../analytics-forms';

export const metadata: Metadata = { title: 'Connected tools' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings/tools'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'webhooks.manage')) return null; // The layout says why.
  const t = getT();
  const { zanoo } = await props.searchParams;
  const zanooResult = zanooResults.find((r) => r === zanoo);
  const hooks = await listWebhooks(user.id, workspaceId);
  return (
    <>
      {zanooResult && (zanooResult !== 'connected' || hooks.some((h) => h.kind === 'zanoo')) ? (
        <Alert tone={zanooResult === 'connected' ? 'success' : 'error'}>
          {t(`zanoo.${zanooResult}`)}
        </Alert>
      ) : null}
      <Section title={t('webhooks.title')} intro={t('webhooks.intro')}>
        <Webhooks workspaceId={workspaceId} hooks={hooks} />
      </Section>
    </>
  );
}
