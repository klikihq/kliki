'use client';

import type { Role } from '@kliki/schema';
import { Button, CheckIcon, CopyIcon, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { createInviteAction, revokeInviteAction } from '@/actions/invites';
import { FormMessage, LocalTime, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

export function InvitePanel({
  workspaceId,
  roles,
  email,
}: {
  workspaceId: string;
  roles: Role[];
  email: boolean;
}) {
  const t = useT();
  const [state, action] = useActionState(createInviteAction, {} as ActionState);
  const error = useFieldError(state);
  const url = state.data?.['url'];

  return (
    <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-line p-4 sm:p-6">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <Field label={t('invites.role')} className="sm:w-48">
            {(p) => (
              <Select {...p} name="role" defaultValue={state.values?.['role'] ?? 'editor'}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {t(`roles.${r}`)} · {t(`roles.${r}Help`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {email ? (
            <Field
              label={t('invites.emailLabel')}
              hint={t('invites.emailHint')}
              error={error('email')}
              className="flex-1"
            >
              {(p) => <Input {...p} name="email" type="email" autoComplete="off" />}
            </Field>
          ) : null}
        </div>
        <div>
          <SubmitButton>{t('invites.create')}</SubmitButton>
        </div>
      </form>
      <FormMessage state={state} />
      {url ? <CopyLink url={url} /> : null}
    </div>
  );
}

function CopyLink({ url }: { url: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input
        value={url}
        readOnly
        aria-label={t('invites.title')}
        onFocus={(e) => e.currentTarget.select()}
      />
      <Button
        variant="secondary"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? t('common.copied') : t('common.copy')}
      </Button>
    </div>
  );
}

type Pending = { id: string; role: Role; email: string | null; expiresAt: string };

export function PendingInvites({
  workspaceId,
  invites,
}: {
  workspaceId: string;
  invites: Pending[];
}) {
  const t = useT();
  return (
    <div className="mt-8">
      <h3 className="font-semibold">{t('invites.pending')}</h3>
      {invites.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t('invites.none')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
          {invites.map((invite) => (
            <PendingRow key={invite.id} workspaceId={workspaceId} invite={invite} />
          ))}
        </ul>
      )}
    </div>
  );
}

function PendingRow({ workspaceId, invite }: { workspaceId: string; invite: Pending }) {
  const t = useT();
  const [state, action] = useActionState(revokeInviteAction, {} as ActionState);
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-6">
      <div className="flex-1 text-sm">
        <p className="font-medium">{invite.email ?? t('invites.anyone')}</p>
        <p className="text-muted">
          {t(`roles.${invite.role}`)} · <LocalTime iso={invite.expiresAt} />
        </p>
      </div>
      <form action={action}>
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="inviteId" value={invite.id} />
        <SubmitButton variant="ghost" size="sm">
          {t('invites.revoke')}
        </SubmitButton>
      </form>
      {state.error ? <p className="text-sm text-danger">{t(state.error)}</p> : null}
    </li>
  );
}
