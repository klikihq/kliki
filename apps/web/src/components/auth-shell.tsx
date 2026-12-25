import { Logo } from '@kliki/brand/react';
import type { ReactNode } from 'react';
import { getT } from '@/lib/i18n';

/** Used by setup, sign-in, sign-up, invites and onboarding: the form, and a picture beside it. */
export function AuthShell({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  const t = getT();
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <Logo className="h-8 self-start" />
        <div className="m-auto w-full max-w-sm py-12">
          <h1 className="text-[26px] leading-8 font-semibold tracking-tight">{title}</h1>
          {intro ? <p className="mt-2 text-sm text-muted">{intro}</p> : null}
          <div className="mt-6">{children}</div>
        </div>
      </main>
      <aside
        aria-hidden="true"
        className="hidden flex-col items-center justify-center gap-10 bg-ink p-12 text-paper lg:flex"
      >
        <div className="w-full max-w-md rounded-xl bg-paper p-4 shadow-2xl">
          <div className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2.5 rounded-full bg-ink/15" />
            ))}
          </div>
          <div className="mt-4 flex gap-4">
            <div className="flex w-20 flex-col gap-3">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="h-2 rounded-full bg-ink/10" />
              ))}
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <span className="h-3 w-24 rounded-full bg-ink/20" />
                <span className="relative h-8 w-24 rounded-lg bg-ink">
                  <span className="absolute -right-3 -bottom-3 size-10 rounded-full bg-accent/30" />
                  <span className="absolute -right-1 -bottom-1 size-6 rounded-full border-3 border-paper bg-accent" />
                </span>
              </div>
              {[0, 1, 2].map((i) => (
                <span key={i} className="mt-4 block h-9 rounded-lg bg-surface" />
              ))}
            </div>
          </div>
        </div>
        <p className="max-w-sm text-center text-lg leading-7 text-balance">{t('auth.picture')}</p>
      </aside>
    </div>
  );
}
