import { Logo } from '@kliki/brand/react';
import { Card } from '@kliki/ui';
import type { ReactNode } from 'react';

/** Centered card used by setup, sign-in, sign-up, invites and onboarding. */
export function AuthShell({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-surface px-4 py-12">
      <Logo className="h-10" />
      <Card className="w-full max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro ? <p className="mt-2 text-sm text-muted">{intro}</p> : null}
        <div className="mt-6">{children}</div>
      </Card>
    </main>
  );
}
