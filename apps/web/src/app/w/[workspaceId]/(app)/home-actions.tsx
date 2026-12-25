'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  Alert,
  Button,
  ChevronDownIcon,
  ImageIcon,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuTrigger,
  PlusIcon,
  RecordIcon,
  SparkIcon,
  UploadIcon,
  VideoIcon,
} from '@kliki/ui';
import { useRouter } from 'next/navigation';
import { startTransition, useActionState, useRef, useState, type ReactNode } from 'react';
import { createDemoAction } from '@/actions/demos';
import { SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import { apiErrorMessage } from '@/lib/api-errors';

/** Every way to start a demo. */
export function NewDemoMenu({ workspaceId, withAi }: { workspaceId: string; withAi: boolean }) {
  const t = useT();
  const router = useRouter();
  const [state, action, pending] = useActionState(createDemoAction, {} as ActionState);
  function create(start: 'images' | 'video') {
    const form = new FormData();
    form.set('workspaceId', workspaceId);
    form.set('start', start);
    startTransition(() => action(form));
  }
  const way = (icon: ReactNode, name: MessageKey, help: MessageKey, go: () => void) => (
    <MenuItem onSelect={go} className="items-start">
      <span className="mt-0.5">{icon}</span>
      <span>
        <span className="block">{t(name)}</span>
        <span className="block text-[13px] text-muted">{t(help)}</span>
      </span>
    </MenuItem>
  );
  return (
    <div>
      <Menu>
        <MenuTrigger asChild>
          <Button disabled={pending}>
            <PlusIcon />
            {pending ? t('common.working') : t('home.newDemo')}
            <ChevronDownIcon />
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
          <MenuLabel>{t('home.newTitle')}</MenuLabel>
          {way(<RecordIcon />, 'home.newRecord', 'home.newRecordHelp', () =>
            router.push('/recorders'),
          )}
          {withAi
            ? way(<SparkIcon />, 'home.newAi', 'home.newAiHelp', () =>
                router.push(`/w/${workspaceId}/record`),
              )
            : null}
          {way(<ImageIcon />, 'home.newUpload', 'home.newUploadHelp', () => create('images'))}
          {way(<VideoIcon />, 'home.newVideo', 'home.newVideoHelp', () => create('video'))}
        </MenuContent>
      </Menu>
      {state.error ? (
        <Alert tone="error" className="mt-2">
          {t(state.error)}
        </Alert>
      ) : null}
    </div>
  );
}

export function UploadDemoButton({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const [state, action] = useActionState(createDemoAction, {} as ActionState);
  return (
    <form action={action}>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <SubmitButton variant="secondary">
        <ImageIcon />
        {t('home.newUpload')}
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
