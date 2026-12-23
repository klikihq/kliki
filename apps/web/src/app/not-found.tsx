import { buttonVariants } from '@kliki/ui';
import Link from 'next/link';
import { getT } from '@/lib/i18n';

export default function NotFound() {
  const t = getT();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
      <h1 className="text-2xl font-semibold">{t('errors.notFoundTitle')}</h1>
      <p className="mt-2 text-muted">{t('errors.notFoundBody')}</p>
      <Link href="/" className={buttonVariants({ variant: 'secondary', className: 'mt-6' })}>
        {t('errors.goHome')}
      </Link>
    </main>
  );
}
