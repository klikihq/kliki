'use client';

import { Dialog as D } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';
import { CloseIcon } from './icons';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

type ContentProps = ComponentProps<typeof D.Content> & {
  title: ReactNode;
  description?: ReactNode;
  /** Accessible name of the close button. */
  closeLabel: string;
  size?: 'md' | 'lg' | 'xl';
};

/** A modal dialog: focus stays inside, Escape closes it, and it has a visible title. */
export function DialogContent({
  title,
  description,
  closeLabel,
  size = 'md',
  className,
  children,
  ...props
}: ContentProps) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-ink/40" />
      <D.Content
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line bg-paper shadow-2xl outline-none',
          { md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-5xl' }[size],
          className,
        )}
        {...(description ? {} : { 'aria-describedby': undefined })}
        {...props}
      >
        <div className="flex items-start gap-4 px-6 pt-5 pb-4">
          <div className="min-w-0 flex-1">
            <D.Title className="text-lg leading-6 font-semibold tracking-tight">{title}</D.Title>
            {description ? (
              <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>
            ) : null}
          </div>
          <D.Close
            aria-label={closeLabel}
            className="-mt-1 -mr-2 flex size-8 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink"
          >
            <CloseIcon />
          </D.Close>
        </div>
        <div className="overflow-y-auto px-6 pt-0.5 pb-6">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
