'use client';

import { Field, Input } from '@kliki/ui';
import { useActionState } from 'react';
import { createWorkspaceAction } from '@/actions/workspace';
import { FormMessage, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function WorkspaceForm({ submitLabel }: { submitLabel: string }) {
  const t = useT();
  const [state, action] = useActionState(createWorkspaceAction, {} as ActionState);
  const error = useFieldError(state);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label={t('fields.workspaceName')} error={error('name')}>
        {(p) => (
          <Input
            {...p}
            name="name"
            placeholder={t('onboarding.placeholder')}
            defaultValue={state.values?.name}
            maxLength={80}
            required
            autoFocus
          />
        )}
      </Field>
      <SubmitButton className="mt-2">{submitLabel}</SubmitButton>
    </form>
  );
}
