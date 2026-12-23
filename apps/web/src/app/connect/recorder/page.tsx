import { ConnectRequest } from '@kliki/schema';
import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { getT } from '@/lib/i18n';
import { requireUser } from '@/lib/session';
import { ApproveForm } from './approve-form';

export const metadata: Metadata = { title: 'Connect the recorder' };

/** Opened by the browser extension. Approving hands it a one-time code. */
export default async function ConnectRecorderPage(props: PageProps<'/connect/recorder'>) {
  const params = await props.searchParams;
  const t = getT();
  const parsed = ConnectRequest.safeParse(params);
  if (!parsed.success)
    return (
      <AuthShell title={t('recorder.connectTitle')} intro={t('recorder.badRequest')}>
        {null}
      </AuthShell>
    );
  const query = new URLSearchParams(parsed.data).toString();
  const user = await requireUser(`/connect/recorder?${query}`);
  return (
    <AuthShell
      title={t('recorder.connectTitle')}
      intro={t('recorder.connectIntro', { name: parsed.data.name, email: user.email })}
    >
      <ul className="mb-6 list-disc space-y-1 pl-5 text-sm">
        <li>{t('recorder.canRecord')}</li>
        <li>{t('recorder.cannotRead')}</li>
        <li>{t('recorder.canRevoke')}</li>
      </ul>
      <ApproveForm request={parsed.data} />
    </AuthShell>
  );
}
