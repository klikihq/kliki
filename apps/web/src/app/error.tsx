'use client';

import { Button } from '@kliki/ui';
import { useT } from '@/components/i18n';

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
      <h1 className="text-2xl font-semibold">{t('errors.serverTitle')}</h1>
      <p className="mt-2 text-muted">{t('errors.serverBody')}</p>
      <Button variant="secondary" className="mt-6" onClick={reset}>
        {t('errors.retry')}
      </Button>
    </main>
  );
}
