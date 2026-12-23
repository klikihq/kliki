'use client';

import { PASSWORD_MIN } from '@kliki/schema';
import { Field, Input } from '@kliki/ui';
import { useActionState } from 'react';
import { setupAction } from '@/actions/setup';
import { FormMessage, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function SetupForm({ needsToken }: { needsToken: boolean }) {
  const t = useT();
  const [state, action] = useActionState(setupAction, {} as ActionState);
  const error = useFieldError(state);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      {needsToken ? (
        <Field label={t('setup.token')} hint={t('setup.tokenHint')} error={error('setupToken')}>
          {(p) => <Input {...p} name="setupToken" autoComplete="off" required />}
        </Field>
      ) : null}
      <Field label={t('fields.name')} error={error('name')}>
        {(p) => (
          <Input
            {...p}
            name="name"
            autoComplete="name"
            defaultValue={state.values?.name}
            required
          />
        )}
      </Field>
      <Field label={t('fields.email')} error={error('email')}>
        {(p) => (
          <Input
            {...p}
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={state.values?.email}
            required
          />
        )}
      </Field>
      <Field
        label={t('fields.password')}
        hint={t('fields.passwordHint', { min: PASSWORD_MIN })}
        error={error('password')}
      >
        {(p) => (
          <Input
            {...p}
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            required
          />
        )}
      </Field>
      <SubmitButton className="mt-2">{t('setup.submit')}</SubmitButton>
    </form>
  );
}
