'use client';

import { useActionState } from 'react';
import { acceptInviteAction } from '@/actions/invites';
import { FormMessage, SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function AcceptInviteForm({ token }: { token: string }) {
  const t = useT();
  const [state, action] = useActionState(acceptInviteAction, {} as ActionState);
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <SubmitButton>{t('invite.accept')}</SubmitButton>
    </form>
  );
}
