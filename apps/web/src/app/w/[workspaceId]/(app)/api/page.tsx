import { PageHeader, Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { CopyField } from '@/components/copy-field';
import { NoAccess } from '@/components/no-access';
import { getEnv } from '@/env';
import { listApiKeys } from '@/lib/api-keys';
import { operations } from '@/lib/api-operations';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { ApiKeys } from './keys';

export const metadata: Metadata = { title: 'API' };

export default async function ApiPage(props: PageProps<'/w/[workspaceId]/api'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  if (!can(member.role, 'api.use')) return <NoAccess />;
  const t = getT();
  const base = getEnv().APP_URL.replace(/\/$/, '');
  const addresses = [
    [t('api.restAddress'), `${base}/api/v1`],
    [t('api.mcpAddress'), `${base}/api/mcp`],
    [t('api.descriptionAddress'), `${base}/api/v1/openapi.json`],
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('api.title')} intro={t('api.intro')} />
      <ApiKeys workspaceId={workspaceId} keys={await listApiKeys(user.id, workspaceId)} />
      <Section title={t('api.addresses')}>
        <div className="flex max-w-2xl flex-col gap-4">
          {addresses.map(([name, url]) => (
            <CopyField key={url} label={name} value={url} />
          ))}
        </div>
        <p className="mt-4 text-sm">{t('api.mcpHint')}</p>
        <pre
          className="mt-2 overflow-x-auto rounded-lg bg-ink p-4 text-[13px] text-paper"
          tabIndex={0}
        >
          {`claude mcp add --transport http kliki ${base}/api/mcp \\\n  --header "Authorization: Bearer YOUR_KEY"`}
        </pre>
      </Section>
      <Section title={t('api.reference')} flush>
        <ul className="divide-y divide-line">
          {operations.map((op) => (
            <li key={op.name} className="px-5 py-4 text-sm sm:px-6">
              <p className="font-medium">{op.summary}</p>
              <p className="mt-1 font-mono text-xs break-all">
                {op.method} {op.path}
              </p>
              {op.description ? <p className="mt-1 text-muted">{op.description}</p> : null}
              <p className="mt-1 text-muted">{t('api.permission', { scope: op.scope })}</p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
