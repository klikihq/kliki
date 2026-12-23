'use client';

import type { MessageKey } from '@kliki/i18n';
import { Alert, Button } from '@kliki/ui';
import { startTransition, type ComponentProps, type SubmitEvent } from 'react';
import { useFormStatus } from 'react-dom';
import type { ActionState } from '@/lib/action-state';
import { useT } from './i18n';

/**
 * Sends a form without emptying it. With `<form action>`, React resets the form
 * afterwards, and lists jump back to their first choice while the page's own
 * state still says otherwise. Use this for forms that keep their values.
 */
export function keepValues(action: (form: FormData) => void) {
  return (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => action(form));
  };
}

/** Submit button that shows progress while its form is being sent. */
export function SubmitButton({ children, ...props }: ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  const t = useT();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-disabled={pending} {...props}>
      {pending ? t('common.working') : children}
    </Button>
  );
}

/** The form-level error or success message from an action. */
export function FormMessage({ state }: { state: ActionState }) {
  const t = useT();
  if (state.error) return <Alert tone="error">{t(state.error, state.errorVars)}</Alert>;
  if (state.success) return <Alert tone="success">{t(state.success, state.successVars)}</Alert>;
  return null;
}

/** Translates a field's error key, with the limits some messages need. */
export function useFieldError(state: ActionState) {
  const t = useT();
  return (name: string) => {
    const key = state.fields?.[name];
    return key ? t(key as MessageKey, { min: 12, max: 128 }) : undefined;
  };
}

/** Shows a date and time in the viewer's own time zone. */
export function LocalTime({ iso }: { iso: string }) {
  const date = new Date(iso);
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  );
}
