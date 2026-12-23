'use client';

import type { ConnectRequest } from '@kliki/schema';
import { useActionState } from 'react';
import { approveRecorderAction } from '@/actions/recorder';
import { FormMessage, SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function ApproveForm({ request }: { request: ConnectRequest }) {
  const t = useT();
  const [state, action] = useActionState(approveRecorderAction, {} as ActionState);
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      {Object.entries(request).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton>{t('recorder.approve')}</SubmitButton>
      <p className="text-sm text-muted">{t('recorder.notYou')}</p>
    </form>
  );
}
