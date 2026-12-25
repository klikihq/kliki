import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-ink text-paper hover:bg-ink/85',
        secondary: 'border border-ink/20 bg-paper text-ink shadow-xs hover:bg-surface',
        ghost: 'text-ink hover:bg-ink/5',
        /** Starts a recording. Orange means "click here", so nothing else in the app uses it. */
        record: 'bg-accent text-ink hover:bg-accent/90',
        danger: 'bg-danger text-paper hover:bg-danger/90',
      },
      size: {
        md: 'h-9 px-3.5 pointer-coarse:h-11',
        /** A square button with only an icon. Give it an aria-label. */
        icon: 'size-9 pointer-coarse:size-11',
        sm: 'h-8 px-2.5 text-[13px] pointer-coarse:h-11 pointer-coarse:px-3',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button';
  return (
    <Component
      className={cn(buttonVariants({ variant, size }), className)}
      {...(asChild ? {} : { type: type ?? 'button' })}
      {...props}
    />
  );
}
