import { brand } from '@kliki/brand';
import {
  BrowserIcon,
  buttonVariants,
  DownloadIcon,
  MonitorIcon,
  PageHeader,
  Section,
} from '@kliki/ui';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { LocalTime } from '@/components/form-bits';
import { getEnv } from '@/env';
import { getT } from '@/lib/i18n';
import { listRecorders } from '@/lib/recorder';
import { recorderFile } from '@/lib/recorder-file';
import { requireUser } from '@/lib/session';
import { shellProps } from '@/lib/shell';
import { getMembership, listWorkspaces } from '@/lib/workspaces';
import { RevokeButton } from './revoke-button';

export const metadata: Metadata = { title: 'Recorder' };

/** Get the browser recorder, and see or disconnect the ones linked to your account. */
export default async function RecordersPage() {
  const user = await requireUser('/recorders');
  const t = getT();
  const recorders = await listRecorders(user.id);
  const available = !!(await recorderFile());
  // Recorders belong to a person, not to a workspace. The side menu still needs one to lead back to.
  const [first] = await listWorkspaces(user.id);
  const member = first ? await getMembership(first.id, user.id) : null;
  if (!member) redirect('/onboarding');
  const step = (n: number, text: string) => (
    <li className="flex gap-3 text-sm">
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/7 text-xs font-semibold"
      >
        {n}
      </span>
      <span className="min-w-0 pt-0.5 break-words">{text}</span>
    </li>
  );
  return (
    <AppShell {...await shellProps(user, member)}>
      <div className="flex flex-col gap-6">
        <PageHeader title={t('recorder.title')} intro={t('recorder.intro')} />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Section title={t('recorder.installTitle')} action={<BrowserIcon size={20} />}>
            <ol className="flex flex-col gap-3">
              {step(1, t('recorder.install1'))}
              {step(2, t('recorder.install2'))}
              {step(3, t('recorder.install3'))}
              {step(4, t('recorder.install4', { url: getEnv().APP_URL }))}
            </ol>
            {available ? (
              <a
                href="/recorders/download"
                download
                className={buttonVariants({ className: 'mt-5' })}
              >
                <DownloadIcon />
                {t('recorder.download')}
              </a>
            ) : (
              <p className="mt-5 text-sm">{t('recorder.notBuilt')}</p>
            )}
          </Section>
          <Section title={t('recorder.desktopTitle')} action={<MonitorIcon size={20} />}>
            <p className="text-sm">{t('recorder.desktopIntro')}</p>
            <a
              href={brand.releases}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'secondary', className: 'mt-5' })}
            >
              <DownloadIcon />
              {t('recorder.desktopDownload')}
            </a>
          </Section>
        </div>
        <Section title={t('recorder.connectedTitle')} flush>
          {recorders.length ? (
            <ul className="divide-y divide-line">
              {recorders.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-4 sm:px-6">
                  <div className="mr-auto min-w-0">
                    <p className="text-sm font-medium break-words">{r.name}</p>
                    <p className="text-[13px] text-muted">
                      {t('recorder.connected')} <LocalTime iso={r.createdAt.toISOString()} />
                      {r.lastUsedAt ? (
                        <>
                          {' · '}
                          {t('recorder.lastUsed')} <LocalTime iso={r.lastUsedAt.toISOString()} />
                        </>
                      ) : null}
                    </p>
                  </div>
                  <RevokeButton deviceId={r.id} name={r.name} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-5 text-sm text-muted sm:px-6">{t('recorder.none')}</p>
          )}
        </Section>
      </div>
    </AppShell>
  );
}
