import type { ComponentProps } from 'react';
import { cn } from './cn';
import { ErrorIcon, InfoIcon, SuccessIcon } from './icons';

const tones = {
  info: { box: 'border-line bg-paper', mark: 'text-muted', Icon: InfoIcon },
  success: { box: 'border-success/30 bg-success/5', mark: 'text-success', Icon: SuccessIcon },
  warning: { box: 'border-accent/40 bg-accent/5', mark: 'text-warning', Icon: ErrorIcon },
  error: { box: 'border-danger/30 bg-danger/5', mark: 'text-danger', Icon: ErrorIcon },
};

export function Alert({
  tone = 'info',
  className,
  children,
  ...props
}: ComponentProps<'div'> & { tone?: keyof typeof tones }) {
  const { box, mark, Icon } = tones[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-lg border px-4 py-3 text-sm text-ink', box, className)}
      {...props}
    >
      <Icon className={cn('mt-0.5', mark)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
