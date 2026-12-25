'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  keepLeadsDays,
  keepVisitsDays,
  webhookEvents,
  type PrivacyInput,
  type WebhookEvent,
} from '@kliki/schema';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState } from 'react';
import {
  addWebhookAction,
  removeWebhookAction,
  setWebhookEnabledAction,
  testWebhookAction,
  updatePrivacyAction,
} from '@/actions/analytics';
import {
  FormMessage,
  keepValues,
  LocalTime,
  SubmitButton,
  useFieldError,
} from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { listWebhooks } from '@/lib/webhooks';

export function PrivacyForm({
  workspaceId,
  privacy,
}: {
  workspaceId: string;
  privacy: PrivacyInput;
}) {
  const t = useT();
  const [state, action] = useActionState(updatePrivacyAction, {} as ActionState);
  const [askFirst, setAskFirst] = useState(privacy.askFirst);
  const [visits, setVisits] = useState(String(privacy.keepVisitsDays ?? ''));
  const [leads, setLeads] = useState(String(privacy.keepLeadsDays ?? ''));
  const period = (days: number) =>
    days === 365
      ? t('privacy.year')
      : days % 365 === 0
        ? t('privacy.years', { n: days / 365 })
        : t('privacy.days', { n: days });
  const select = (
    name: 'keepVisitsDays' | 'keepLeadsDays',
    label: MessageKey,
    days: readonly number[],
    value: string,
    set: (value: string) => void,
  ) => (
    <Field label={t(label)} hint={t('privacy.keepHint')}>
      {(p) => (
        <Select {...p} name={name} value={value} onChange={(e) => set(e.target.value)}>
          {days.map((d) => (
            <option key={d} value={d}>
              {period(d)}
            </option>
          ))}
          <option value="">{t('privacy.forever')}</option>
        </Select>
      )}
    </Field>
  );
  return (
    <form onSubmit={keepValues(action)} className="mt-4 flex max-w-md flex-col gap-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <div>
        <label className="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name="askFirst"
            className="mt-0.5 size-4"
            checked={askFirst}
            onChange={(e) => setAskFirst(e.target.checked)}
            aria-describedby="ask-first-hint"
          />
          {t('privacy.askFirst')}
        </label>
        <p id="ask-first-hint" className="mt-1 pl-6 text-sm text-muted">
          {t('privacy.askFirstHint')}
        </p>
      </div>
      {select('keepVisitsDays', 'privacy.keepVisits', keepVisitsDays, visits, setVisits)}
      {select('keepLeadsDays', 'privacy.keepLeads', keepLeadsDays, leads, setLeads)}
      <FormMessage state={state} />
      <div>
        <SubmitButton>{t('privacy.save')}</SubmitButton>
      </div>
    </form>
  );
}

type Hook = Awaited<ReturnType<typeof listWebhooks>>[number];

export function Webhooks({ workspaceId, hooks }: { workspaceId: string; hooks: Hook[] }) {
  const t = useT();
  const [state, action] = useActionState(addWebhookAction, {} as ActionState);
  const error = useFieldError(state);
  const secret = state.data?.['secret'];
  return (
    <div className="mt-4 flex flex-col gap-6">
      {hooks.length ? (
        <ul className="flex flex-col gap-4">
          {hooks.map((hook) => (
            <li key={hook.id} className="rounded-xl border border-line p-4">
              <WebhookItem hook={hook} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('webhooks.none')}</p>
      )}
      {secret ? (
        <Field label={t('webhooks.secret')} hint={t('webhooks.secretHint')} className="max-w-xl">
          {(p) => (
            <Input
              {...p}
              readOnly
              value={secret}
              onFocus={(e) => e.currentTarget.select()}
              className="bg-surface font-mono"
            />
          )}
        </Field>
      ) : null}
      {/* A new key empties the form after each webhook. */}
      <form key={secret ?? ''} action={action} className="flex max-w-md flex-col gap-4">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <Field label={t('webhooks.url')} hint={t('webhooks.urlHint')} error={error('url')}>
          {(p) => (
            <Input
              {...p}
              name="url"
              type="url"
              placeholder="https://"
              defaultValue={state.fields ? state.values?.['url'] : ''}
              maxLength={2000}
              required
            />
          )}
        </Field>
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium">{t('webhooks.events')}</legend>
          {webhookEvents.map((event) => (
            <label key={event} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="events"
                value={event}
                defaultChecked={event === 'form.submitted'}
                className="size-4"
              />
              {t(`webhooks.eventNames.${event}`)}
            </label>
          ))}
          {error('events') ? <p className="text-danger">{error('events')}</p> : null}
        </fieldset>
        <FormMessage state={state} />
        <div>
          <SubmitButton variant="secondary">{t('webhooks.add')}</SubmitButton>
        </div>
      </form>
    </div>
  );
}

function WebhookItem({ hook }: { hook: Hook }) {
  const t = useT();
  const [state, setState] = useState<ActionState>({});
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  async function run(work: () => Promise<ActionState>) {
    setBusy(true);
    setState({});
    try {
      setState(await work());
    } catch {
      setState({ error: 'common.errorOffline' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="font-medium break-all">{hook.url}</p>
        <p className="text-sm text-muted">
          {t(hook.enabled ? 'webhooks.on' : 'webhooks.off')} ·{' '}
          {hook.events.map((e) => t(`webhooks.eventNames.${e}`)).join(', ')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => testWebhookAction(hook.id))}
        >
          {t('webhooks.test')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => setWebhookEnabledAction(hook.id, !hook.enabled))}
        >
          {t(hook.enabled ? 'webhooks.pause' : 'webhooks.resume')}
        </Button>
        {removing ? (
          <>
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => removeWebhookAction(hook.id))}
            >
              {t('webhooks.removeConfirm')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setRemoving(false)}>
              {t('common.cancel')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setRemoving(true)}>
            {t('webhooks.remove')}
          </Button>
        )}
      </div>
      {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
      {state.success ? <Alert tone="success">{t(state.success)}</Alert> : null}
      <details open={!!state.error || undefined}>
        <summary className="cursor-pointer text-sm font-medium">{t('webhooks.log')}</summary>
        {hook.deliveries.length ? (
          <ul className="mt-2 divide-y divide-line text-sm">
            {hook.deliveries.map((d) => (
              <li key={d.id} className="py-2">
                <span className="font-medium">{t(`webhooks.status.${d.status}`)}</span> ·{' '}
                {t(`webhooks.eventNames.${d.event as WebhookEvent | 'test'}`)} ·{' '}
                <LocalTime iso={d.createdAt} />
                <span className="block text-muted">
                  {t('webhooks.tries', { n: d.attempts })}
                  {d.error
                    ? ` · ${t(`webhooks.errors.${d.error}`, { status: d.httpStatus ?? '' })}`
                    : null}
                  {d.nextAt ? (
                    <>
                      {' '}
                      · {t('webhooks.nextTry')}: <LocalTime iso={d.nextAt} />
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">{t('webhooks.logEmpty')}</p>
        )}
      </details>
    </div>
  );
}
