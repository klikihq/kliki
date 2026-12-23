'use client';

import { Button } from '@kliki/ui';
import { useState } from 'react';
import { discardAction } from '@/actions/recordings';
import { FormMessage } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import { useAction } from './use-action';

export function DiscardButton({ workspaceId, runId }: { workspaceId: string; runId: string }) {
  const t = useT();
  const { state, busy, run } = useAction();
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button variant="ghost" onClick={() => setAsking(true)}>
        {t('recordings.discard')}
      </Button>
    );
  return (
    <>
      <Button
        variant="danger"
        disabled={busy}
        onClick={() => void run(() => discardAction(workspaceId, runId))}
      >
        {t('recordings.discardConfirm')}
      </Button>
      <Button variant="ghost" onClick={() => setAsking(false)}>
        {t('common.cancel')}
      </Button>
      <FormMessage state={state} />
    </>
  );
}
