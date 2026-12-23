'use client';

import { Field, Input } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { deleteWorkspaceAction, renameWorkspaceAction } from '@/actions/workspace';
import { FormMessage, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function RenameForm({ workspaceId, name }: { workspaceId: string; name: string }) {
  const t = useT();
  const [state, action] = useActionState(renameWorkspaceAction, {} as ActionState);
  const error = useFieldError(state);
  return (
    <form action={action} className="mt-4 flex max-w-md flex-col gap-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <Field label={t('fields.workspaceName')} error={error('name')}>
        {(p) => (
          <Input
            {...p}
            name="name"
            defaultValue={state.values?.['name'] ?? name}
            maxLength={80}
            required
          />
        )}
      </Field>
      <FormMessage state={state} />
      <div>
        <SubmitButton>{t('settings.rename')}</SubmitButton>
      </div>
    </form>
  );
}

export function DeleteWorkspaceForm({ workspaceId, name }: { workspaceId: string; name: string }) {
  const t = useT();
  const [state, action] = useActionState(deleteWorkspaceAction, {} as ActionState);
  const [typed, setTyped] = useState('');
  return (
    <form action={action} className="mt-4 flex max-w-md flex-col gap-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <Field label={t('settings.dangerConfirm', { name })}>
        {(p) => (
          <Input
            {...p}
            name="confirm"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        )}
      </Field>
      <FormMessage state={state} />
      <div>
        <SubmitButton variant="danger" disabled={typed.trim() !== name}>
          {t('settings.dangerSubmit')}
        </SubmitButton>
      </div>
    </form>
  );
}
