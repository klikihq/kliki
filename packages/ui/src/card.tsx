import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn('rounded-xl border border-line bg-paper p-6 shadow-xs sm:p-8', className)}
      {...props}
    />
  );
}
