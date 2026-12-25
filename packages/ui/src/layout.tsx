import { useId, type ReactNode } from 'react';
import { cn } from './cn';

/** The top of a page: where you are, its title, one line about it, and what you can do. */
export function PageHeader({
  title,
  intro,
  back,
  badge,
  children,
}: {
  title: ReactNode;
  intro?: ReactNode;
  back?: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3">
      {back ? <div className="text-[13px] text-muted">{back}</div> : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] leading-8 font-semibold tracking-tight break-words">
              {title}
            </h1>
            {badge}
          </div>
          {intro ? <p className="mt-1 max-w-2xl text-sm text-muted">{intro}</p> : null}
        </div>
        {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
    </header>
  );
}

/** A titled card. Its title names the region for screen readers. */
export function Section({
  title,
  intro,
  action,
  id,
  danger = false,
  flush = false,
  className,
  children,
}: {
  title: ReactNode;
  intro?: ReactNode;
  action?: ReactNode;
  id?: string;
  danger?: boolean;
  /** For lists and tables that reach the card's edges. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn(
        'min-w-0 scroll-mt-8 rounded-xl border bg-paper shadow-xs',
        danger ? 'border-danger/30' : 'border-line',
        className,
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6',
          flush ? 'border-b border-line pb-4' : 'pb-4',
        )}
      >
        <div className="min-w-0">
          <h2 id={titleId} className="text-base leading-6 font-semibold">
            {title}
          </h2>
          {intro ? <p className="mt-1 max-w-2xl text-sm text-muted">{intro}</p> : null}
        </div>
        {action}
      </div>
      {flush ? children : <div className="px-5 pb-6 sm:px-6">{children}</div>}
    </section>
  );
}

/** Says what will be here and what to do next, with the hotspot as its picture. */
export function EmptyState({
  icon,
  title,
  children,
  actions,
  className,
}: {
  icon: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'flex flex-col items-center gap-4 rounded-xl border border-dashed border-ink/25 bg-paper px-6 py-14 text-center',
        className,
      )}
    >
      <div aria-hidden="true" className="relative h-20 w-32">
        <span className="absolute inset-0 rounded-xl border-2 border-ink bg-paper" />
        <span className="absolute top-3 left-3 [&_svg]:size-6">{icon}</span>
        <span className="absolute top-4 left-12 h-1.5 w-16 rounded-full bg-ink/15" />
        <span className="absolute top-8 left-12 h-1.5 w-10 rounded-full bg-ink/10" />
        <span className="absolute -right-3 -bottom-3 size-11 rounded-full bg-accent/20" />
        <span className="absolute -right-0.5 -bottom-0.5 size-6 rounded-full border-3 border-paper bg-accent" />
      </div>
      <div className="mt-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {children ? (
          <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap justify-center gap-2">{actions}</div> : null}
    </section>
  );
}
