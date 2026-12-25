'use client';

import type { Role } from '@kliki/schema';
import { Alert, Button, Select } from '@kliki/ui';
import { useActionState, useId, useState } from 'react';
import { changeRoleAction, removeMemberAction } from '@/actions/members';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

type Props = {
  workspaceId: string;
  workspaceName: string;
  member: { id: string; role: Role; name: string; email: string };
  isMe: boolean;
  roleOptions: Role[];
  canRemove: boolean;
};

export function MemberRow({
  workspaceId,
  workspaceName,
  member,
  isMe,
  roleOptions,
  canRemove,
}: Props) {
  const t = useT();
  const selectId = useId();
  const [roleState, roleAction, rolePending] = useActionState(changeRoleAction, {} as ActionState);
  const [removeState, removeAction, removePending] = useActionState(
    removeMemberAction,
    {} as ActionState,
  );
  const [confirming, setConfirming] = useState(false);
  const error = roleState.error ?? removeState.error;

  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6">
      <span
        aria-hidden="true"
        className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-ink/7 text-[13px] font-semibold sm:flex"
      >
        {member.name.trim().charAt(0).toUpperCase() || '?'}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {member.name}
          {isMe ? <span className="font-normal text-muted"> ({t('common.you')})</span> : null}
        </p>
        <p className="truncate text-[13px] text-muted">{member.email}</p>
      </div>

      {roleOptions.length > 0 ? (
        <form action={roleAction} className="sm:w-40">
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <input type="hidden" name="memberId" value={member.id} />
          <label htmlFor={selectId} className="sr-only">
            {t('members.roleFor', { name: member.name })}
          </label>
          <Select
            id={selectId}
            name="role"
            defaultValue={member.role}
            disabled={rolePending}
            onChange={(e) => e.currentTarget.form?.requestSubmit()}
          >
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {t(`roles.${r}`)}
              </option>
            ))}
          </Select>
        </form>
      ) : (
        <p className="text-sm sm:w-40">{t(`roles.${member.role}`)}</p>
      )}

      {canRemove || isMe ? (
        <form action={removeAction} className="flex items-center gap-2 sm:w-auto">
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <input type="hidden" name="memberId" value={member.id} />
          <input type="hidden" name="leaving" value={String(isMe)} />
          {confirming ? (
            <>
              <span className="text-sm">
                {isMe
                  ? t('members.leaveConfirm', { workspace: workspaceName })
                  : t('members.removeConfirm', { name: member.name })}
              </span>
              <Button type="submit" variant="danger" size="sm" disabled={removePending}>
                {isMe ? t('members.leave') : t('members.remove')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              {isMe ? t('members.leave') : t('members.remove')}
            </Button>
          )}
        </form>
      ) : null}

      {error ? (
        <Alert tone="error" className="sm:basis-full">
          {t(error)}
        </Alert>
      ) : null}
    </li>
  );
}
