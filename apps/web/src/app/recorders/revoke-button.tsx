'use client';

import { useActionState } from 'react';
import { revokeRecorderAction } from '@/actions/recorder';
import { FormMessage, SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function RevokeButton({ deviceId, name }: { deviceId: string; name: string }) {
  const t = useT();
  const [state, action] = useActionState(revokeRecorderAction, {} as ActionState);
  return (
    <form action={action}>
      <input type="hidden" name="deviceId" value={deviceId} />
      <FormMessage state={state} />
      <SubmitButton
        variant="secondary"
        size="sm"
        aria-label={t('recorder.disconnectNamed', { name })}
      >
        {t('recorder.disconnect')}
      </SubmitButton>
    </form>
  );
}
