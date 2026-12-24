import { cn } from '@kliki/ui';
import type { ComponentProps } from 'react';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      {...props}
      className={cn(
        'min-h-24 w-full rounded-lg border border-line bg-paper px-3 py-2 text-base text-ink placeholder:text-muted/70 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus sm:text-sm',
        className,
      )}
    />
  );
}
