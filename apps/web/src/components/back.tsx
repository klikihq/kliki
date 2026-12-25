import { ArrowLeftIcon } from '@kliki/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** The way up from a page that isn't in the side menu. */
export function Back({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-6 items-center gap-1.5 hover:text-ink hover:underline pointer-coarse:min-h-11"
    >
      <ArrowLeftIcon size={14} />
      <span className="min-w-0 break-words">{children}</span>
    </Link>
  );
}
