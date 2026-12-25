import type { ReactNode } from 'react';
import Link from 'next/link';
import { buttonVariants } from '@kliki/ui';
import { getT } from '@/lib/i18n';

export function duration(seconds: number): string {
  const t = getT();
  const s = Math.round(seconds);
  return s < 60
    ? t('results.seconds', { s })
    : t('results.minutes', { m: Math.floor(s / 60), s: s % 60 });
}

export const percent = (part: number) => `${Math.round(part * 100)}%`;

/** One headline number with a sentence saying what it means. */
export function Metric({
  label,
  value,
  help,
}: {
  label: string;
  value: string | null;
  help: string;
}) {
  return (
    <div className="bg-paper p-5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1">
        <span
          className={
            value === null ? 'text-muted' : 'text-2xl font-semibold tracking-tight tabular-nums'
          }
        >
          {value ?? getT()('results.unknown')}
        </span>
        <span className="mt-1 block text-[13px] text-muted">{help}</span>
      </dd>
    </div>
  );
}

/** A thin bar beside a written number. The number carries the meaning; the bar helps compare. */
export function Bar({ part }: { part: number }) {
  return (
    <span aria-hidden="true" className="block h-2 w-full min-w-16 rounded-full bg-ink/7">
      <span
        className="block h-2 rounded-full bg-ink"
        style={{ width: `${Math.max(0, Math.min(1, part)) * 100}%` }}
      />
    </span>
  );
}

export const cell = 'px-3 py-2.5 text-left align-top first:pl-0 last:pr-0';
export const numberCell = `${cell} text-right tabular-nums`;

export function Table({ label, children }: { label: string; children: ReactNode }) {
  return (
    // Focusable, so it can be scrolled by keyboard on small screens.
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-sm [&_thead_th]:text-[13px] [&_thead_th]:font-medium [&_thead_th]:text-muted [&_thead]:border-b [&_thead]:border-line [&_tbody_tr]:border-b [&_tbody_tr]:border-line">
        {children}
      </table>
    </div>
  );
}

export function Pages({
  page,
  total,
  href,
}: {
  page: number;
  total: number;
  href: (page: number) => string;
}) {
  const t = getT();
  if (total <= 1) return null;
  const style = buttonVariants({ variant: 'secondary', size: 'sm' });
  return (
    <nav className="mt-4 flex items-center gap-3 text-sm" aria-label={t('results.period')}>
      {page > 1 ? (
        <Link className={style} href={href(page - 1)}>
          {t('results.previous')}
        </Link>
      ) : null}
      <span>{t('results.page', { n: page, total })}</span>
      {page < total ? (
        <Link className={style} href={href(page + 1)}>
          {t('results.next')}
        </Link>
      ) : null}
    </nav>
  );
}

export const pageNumber = (value: string | string[] | undefined) =>
  Math.min(10_000, Math.max(1, Math.floor(Number(value)) || 1));
