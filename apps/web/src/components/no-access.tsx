import { buttonVariants } from '@kliki/ui';
import Link from 'next/link';
import { getT } from '@/lib/i18n';

export function NoAccess() {
  const t = getT();
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">{t('errors.forbiddenTitle')}</h1>
      <p className="mt-2 text-muted">{t('errors.forbiddenBody')}</p>
      <Link href="/" className={buttonVariants({ variant: 'secondary', className: 'mt-6' })}>
        {t('errors.goHome')}
      </Link>
    </div>
  );
}
