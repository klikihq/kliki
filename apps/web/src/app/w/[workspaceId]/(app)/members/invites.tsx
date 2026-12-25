'use client';

import type { Role } from '@kliki/schema';
import {
  Button,
  CheckIcon,
  CopyIcon,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  InviteIcon,
  Section,
  Select,
} from '@kliki/ui';
import { useActionState, useEffect, useState, type ComponentProps } from 'react';
import { createInviteAction, revokeInviteAction } from '@/actions/invites';
import { FormMessage, LocalTime, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

/** Opens by itself for links that end in #invite. */
export function InvitePeople({
  days,
  ...props
}: ComponentProps<typeof InvitePanel> & { days: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't see the hash
    if (location.hash === '#invite') setOpen(true);
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <InviteIcon />
          {t('invites.title')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('invites.title')}
        description={t('invites.intro', { days })}
        closeLabel={t('common.close')}
      >
        <InvitePanel {...props} />
      </DialogContent>
    </Dialog>
  );
}

function InvitePanel({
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
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <div className="flex flex-col gap-4">
          <Field label={t('invites.role')}>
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
            >
              {(p) => <Input {...p} name="email" type="email" autoComplete="off" />}
            </Field>
          ) : null}
        </div>
        <div className="flex justify-end">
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
    <Section title={t('invites.pending')} flush>
      {invites.length === 0 ? (
        <p className="px-5 py-5 text-sm text-muted sm:px-6">{t('invites.none')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {invites.map((invite) => (
            <PendingRow key={invite.id} workspaceId={workspaceId} invite={invite} />
          ))}
        </ul>
      )}
    </Section>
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
