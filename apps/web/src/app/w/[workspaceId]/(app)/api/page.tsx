import type { Metadata } from 'next';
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
    <div className="flex flex-col gap-12">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t('api.title')}</h1>
        <p className="mt-2 text-muted">{t('api.intro')}</p>
      </div>
      <section aria-labelledby="keys-title">
        <h2 id="keys-title" className="text-xl font-semibold">
          {t('api.keys')}
        </h2>
        <p className="mt-1 text-muted">{t('api.keysIntro')}</p>
        <ApiKeys workspaceId={workspaceId} keys={await listApiKeys(user.id, workspaceId)} />
      </section>
      <section aria-labelledby="addresses-title">
        <h2 id="addresses-title" className="text-xl font-semibold">
          {t('api.addresses')}
        </h2>
        <dl className="mt-4 flex flex-col gap-4 text-sm">
          {addresses.map(([name, url]) => (
            <div key={url}>
              <dt className="font-medium">{name}</dt>
              <dd className="font-mono break-all">{url}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm">{t('api.mcpHint')}</p>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-surface p-4 text-sm" tabIndex={0}>
          {`claude mcp add --transport http kliki ${base}/api/mcp \\\n  --header "Authorization: Bearer YOUR_KEY"`}
        </pre>
      </section>
      <section aria-labelledby="reference-title">
        <h2 id="reference-title" className="text-xl font-semibold">
          {t('api.reference')}
        </h2>
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
          {operations.map((op) => (
            <li key={op.name} className="p-4 text-sm">
              <p className="font-medium">{op.summary}</p>
              <p className="mt-1 font-mono text-xs break-all">
                {op.method} {op.path}
              </p>
              {op.description ? <p className="mt-1 text-muted">{op.description}</p> : null}
              <p className="mt-1 text-muted">{t('api.permission', { scope: op.scope })}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
