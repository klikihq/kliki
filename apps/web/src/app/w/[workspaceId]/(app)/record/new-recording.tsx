'use client';

import { PLAN_LIMITS } from '@kliki/autopilot/plan';
import { Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { createRunAction, deleteSessionAction } from '@/actions/recordings';
import {
  FormMessage,
  keepValues,
  LocalTime,
  SubmitButton,
  useFieldError,
} from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { listSessions } from '@/lib/prompt-recording';
import { TextArea } from './text-area';

export function NewRecordingForm({
  workspaceId,
  recipient,
}: {
  workspaceId: string;
  recipient: string;
}) {
  const t = useT();
  const [state, action, pending] = useActionState(createRunAction, {} as ActionState);
  const error = useFieldError(state);
  return (
    <form onSubmit={keepValues(action)} className="mt-6 flex max-w-xl flex-col gap-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <Field label={t('recordings.url')} hint={t('recordings.urlHint')} error={error('url')}>
        {(p) => (
          <Input {...p} name="url" type="url" placeholder="https://" required maxLength={2000} />
        )}
      </Field>
      <Field
        label={t('recordings.prompt')}
        hint={t('recordings.promptHint')}
        error={error('prompt')}
      >
        {(p) => (
          <TextArea
            {...p}
            name="prompt"
            rows={4}
            required
            maxLength={PLAN_LIMITS.prompt}
            placeholder={t('recordings.promptPlaceholder')}
          />
        )}
      </Field>
      <Field label={t('recordings.audience')}>
        {(p) => <Input {...p} name="audience" maxLength={PLAN_LIMITS.audience} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('recordings.language')}>
          {(p) => (
            <Input {...p} name="language" maxLength={PLAN_LIMITS.language} defaultValue="English" />
          )}
        </Field>
        <Field label={t('recordings.screen')}>
          {(p) => (
            <Select {...p} name="screen" defaultValue="desktop">
              {(['desktop', 'large', 'phone'] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`recordings.screens.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('recordings.maxSteps')} error={error('maxSteps')}>
          {(p) => (
            <Input
              {...p}
              name="maxSteps"
              type="number"
              min={1}
              max={PLAN_LIMITS.steps}
              required
              defaultValue="15"
            />
          )}
        </Field>
      </div>
      <div>
        <label className="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name="signIn"
            className="mt-0.5 size-4"
            aria-describedby="sign-in-hint"
          />
          {t('recordings.signIn')}
        </label>
        <p id="sign-in-hint" className="mt-1 pl-6 text-sm text-muted">
          {t('recordings.signInHint')}
        </p>
      </div>
      <Field
        label={t('recordings.hideWords')}
        hint={t('recordings.hideWordsHint')}
        error={error('hideWords')}
      >
        {(p) => <Input {...p} name="hideWords" />}
      </Field>
      <p className="rounded-lg bg-surface p-3 text-sm">{t('recordings.sent', { recipient })}</p>
      <div>
        <label className="flex items-start gap-2 text-sm font-medium">
          <input type="checkbox" name="allowed" required className="mt-0.5 size-4" />
          {t('recordings.allowed')}
        </label>
        {error('allowed') ? (
          <p className="mt-1 pl-6 text-sm text-danger">{error('allowed')}</p>
        ) : null}
      </div>
      <FormMessage state={state} />
      <div>
        <SubmitButton>{t('recordings.makePlan')}</SubmitButton>
        <span role="status" className="ml-3 text-sm text-muted">
          {pending ? t('recordings.planning') : ''}
        </span>
      </div>
    </form>
  );
}

export function SavedSessions({
  sessions,
}: {
  sessions: Awaited<ReturnType<typeof listSessions>>;
}) {
  const t = useT();
  const [state, setState] = useState<ActionState>({});
  return (
    <>
      <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="mr-auto min-w-0">
              <p className="font-medium break-all">{s.site}</p>
              <p className="text-sm text-muted">
                {t('recordings.sessionUntil')} <LocalTime iso={s.expiresAt} />
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${t('recordings.deleteSession')}: ${s.site}`}
              onClick={() =>
                void deleteSessionAction(s.id).then(setState, () =>
                  setState({ error: 'common.errorOffline' }),
                )
              }
            >
              {t('recordings.deleteSession')}
            </Button>
          </li>
        ))}
      </ul>
      <FormMessage state={state} />
    </>
  );
}
