import { brand } from '@kliki/brand';
import { buttonVariants, DownloadIcon } from '@kliki/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LocalTime } from '@/components/form-bits';
import { getEnv } from '@/env';
import { getT } from '@/lib/i18n';
import { listRecorders } from '@/lib/recorder';
import { recorderFile } from '@/lib/recorder-file';
import { requireUser } from '@/lib/session';
import { RevokeButton } from './revoke-button';

export const metadata: Metadata = { title: 'Recorder' };

/** Get the browser recorder, and see or disconnect the ones linked to your account. */
export default async function RecordersPage() {
  const user = await requireUser('/recorders');
  const t = getT();
  const recorders = await listRecorders(user.id);
  const available = !!(await recorderFile());
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <Link href="/" className="text-sm font-medium underline underline-offset-4">
        {t('errors.goHome')}
      </Link>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">{t('recorder.title')}</h1>
      <p className="mt-2 text-muted">{t('recorder.intro')}</p>

      <section aria-labelledby="install-title" className="mt-10">
        <h2 id="install-title" className="text-xl font-semibold">
          {t('recorder.installTitle')}
        </h2>
        {available ? (
          <a href="/recorders/download" download className={buttonVariants({ className: 'mt-4' })}>
            <DownloadIcon />
            {t('recorder.download')}
          </a>
        ) : (
          <p className="mt-4 text-sm">{t('recorder.notBuilt')}</p>
        )}
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
          <li>{t('recorder.install1')}</li>
          <li>{t('recorder.install2')}</li>
          <li>{t('recorder.install3')}</li>
          <li>{t('recorder.install4', { url: getEnv().APP_URL })}</li>
        </ol>
      </section>

      <section aria-labelledby="desktop-title" className="mt-10">
        <h2 id="desktop-title" className="text-xl font-semibold">
          {t('recorder.desktopTitle')}
        </h2>
        <p className="mt-2 text-sm">{t('recorder.desktopIntro')}</p>
        <a
          href={brand.releases}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: 'secondary', className: 'mt-4' })}
        >
          {t('recorder.desktopDownload')}
        </a>
      </section>

      <section aria-labelledby="connected-title" className="mt-10">
        <h2 id="connected-title" className="text-xl font-semibold">
          {t('recorder.connectedTitle')}
        </h2>
        {recorders.length ? (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
            {recorders.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="mr-auto">
                  <p className="font-medium">{r.name}</p>
                  <p className="text-sm text-muted">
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
          <p className="mt-2 text-muted">{t('recorder.none')}</p>
        )}
      </section>
    </main>
  );
}
