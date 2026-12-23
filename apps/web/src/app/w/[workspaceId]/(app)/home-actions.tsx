'use client';

import type { MessageKey } from '@kliki/i18n';
import { Alert, Button, PlusIcon, UploadIcon } from '@kliki/ui';
import { useRouter } from 'next/navigation';
import { useActionState, useRef, useState } from 'react';
import { createDemoAction } from '@/actions/demos';
import { SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import { apiErrorMessage } from '@/lib/api-errors';

export function NewDemoButton({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const [state, action] = useActionState(createDemoAction, {} as ActionState);
  return (
    <form action={action}>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <SubmitButton>
        <PlusIcon />
        {t('home.newDemo')}
      </SubmitButton>
      {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
    </form>
  );
}

/** Picks an exported .html demo file and creates a new demo from it. */
export function ImportDemoButton({
  workspaceId,
  variant,
}: {
  workspaceId: string;
  variant?: 'secondary';
}) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/w/${workspaceId}/import`, {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': 'text/html' },
      });
      const body = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!response.ok || !body.id) {
        setError(apiErrorMessage(body.error));
        return;
      }
      router.push(`/w/${workspaceId}/demos/${body.id}`);
    } catch {
      setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept=".html,text/html"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
      <Button variant={variant} disabled={busy} onClick={() => input.current?.click()}>
        <UploadIcon />
        {busy ? t('home.importing') : t('home.import')}
      </Button>
      {error ? (
        <Alert tone="error" className="mt-2">
          {t(error)}
        </Alert>
      ) : null}
    </div>
  );
}
