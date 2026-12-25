'use client';

import { Tabs as RadixTabs } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const Tabs = RadixTabs.Root;

export function TabsList({ className, ...props }: ComponentProps<typeof RadixTabs.List>) {
  return (
    <RadixTabs.List
      className={cn('flex max-w-full gap-0.5 overflow-x-auto rounded-lg bg-ink/7 p-0.5', className)}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof RadixTabs.Trigger>) {
  return (
    <RadixTabs.Trigger
      className={cn(
        'flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap text-ink/75 hover:text-ink focus-visible:outline-3 focus-visible:-outline-offset-1 focus-visible:outline-focus data-[state=active]:bg-paper data-[state=active]:text-ink data-[state=active]:shadow-xs pointer-coarse:h-11',
        className,
      )}
      {...props}
    />
  );
}

/** Stays in the page while another tab is shown, so nothing typed or being recorded is lost. */
export function TabsContent({ className, ...props }: ComponentProps<typeof RadixTabs.Content>) {
  return (
    <RadixTabs.Content
      forceMount
      className={cn(
        'focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus data-[state=inactive]:hidden',
        className,
      )}
      {...props}
    />
  );
}
