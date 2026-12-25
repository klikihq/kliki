import type { ComponentProps } from 'react';
import { cn } from './cn';

const tones = {
  plain: 'bg-ink/7 text-ink',
  live: 'bg-success/10 text-success-ink',
  warning: 'bg-accent/12 text-warning',
  danger: 'bg-danger/10 text-danger-ink',
  dark: 'bg-ink text-paper',
  outline: 'border border-line bg-paper text-ink',
};

/** A short state, such as "Published". Never the only sign of something: it holds the word. */
export function Badge({
  tone = 'plain',
  className,
  ...props
}: ComponentProps<'span'> & { tone?: keyof typeof tones }) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
