import type { ComponentProps } from 'react';
import { cn } from './cn';

const tones = {
  info: 'border-line bg-surface text-ink',
  success: 'border-success/30 bg-success/10 text-ink',
  error: 'border-danger/30 bg-danger/10 text-ink',
};

export function Alert({
  tone = 'info',
  className,
  ...props
}: ComponentProps<'div'> & { tone?: keyof typeof tones }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('rounded-lg border px-4 py-3 text-sm', tones[tone], className)}
      {...props}
    />
  );
}
