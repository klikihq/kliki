import { cn } from '@kliki/ui';
import type { ComponentProps } from 'react';

export function TextArea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg border border-line bg-paper px-3 py-2 text-base text-ink placeholder:text-muted focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-focus aria-invalid:border-danger sm:text-sm',
        className,
      )}
      {...props}
    />
  );
}
