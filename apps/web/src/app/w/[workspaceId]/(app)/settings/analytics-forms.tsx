'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  keepLeadsDays,
  keepVisitsDays,
  connectionKinds,
  personEvents,
  webhookEvents,
  type ConnectionKind,
  type PrivacyInput,
  type WebhookEvent,
} from '@kliki/schema';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState, type ComponentProps } from 'react';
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
import { CopyField } from '@/components/copy-field';
import { useT } from '@/components/i18n';
import { sheetScript } from '@/lib/sheet-script';
import type { ActionState } from '@/lib/action-state';
import type { listWebhooks } from '@/lib/webhooks';
import { ConnectZanoo, ZanooSetup } from './zanoo-form';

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
  const [kind, setKind] = useState<ConnectionKind>('webhook');
  const [added, setAdded] = useState<{ n: number; state: ActionState }>({ n: 0, state: {} });
  const secret = added.state.data?.['secret'];
  return (
    <div className="mt-4 flex flex-col gap-6">
      {hooks.length ? (
        <ul className="flex flex-col gap-4">
          {hooks.map((hook) => (
            <li key={hook.id} className="rounded-xl border border-line p-4">
              <WebhookItem hook={hook} workspaceId={workspaceId} />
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
      <div className="flex max-w-xl flex-col gap-4">
        <Field label={t('connections.tool')} hint={t(`connections.hints.${kind}`)}>
          {(p) => (
            <Select
              {...p}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as ConnectionKind);
                setAdded({ n: added.n + 1, state: {} });
              }}
            >
              {connectionKinds.map((k) => (
                <option key={k} value={k}>
                  {k === 'zanoo'
                    ? t('connections.recommended', { tool: t(`connections.kinds.${k}`) })
                    : t(`connections.kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {/* A new key empties the form after each one added, and when another tool is chosen. */}
        <AddConnection
          key={added.n}
          kind={kind}
          workspaceId={workspaceId}
          onAdded={(state) => setAdded({ n: added.n + 1, state })}
        />
        <FormMessage state={added.state} />
      </div>
    </div>
  );
}

function AddConnection({
  kind,
  workspaceId,
  onAdded,
}: {
  kind: ConnectionKind;
  workspaceId: string;
  onAdded: (state: ActionState) => void;
}) {
  const t = useT();
  const [state, action] = useActionState(async (before: ActionState, form: FormData) => {
    const next = await addWebhookAction(before, form);
    if (next.ok) onAdded(next);
    return next;
  }, {});
  const error = useFieldError(state);
  const [key, setKey] = useState('');
  const failed = !!(state.fields ?? state.error);
  const events = kind === 'hubspot' ? personEvents : webhookEvents;
  const input = (
    name: string,
    label: MessageKey,
    hint?: MessageKey,
    more: ComponentProps<typeof Input> = {},
  ) => (
    <Field label={t(label)} hint={hint && t(hint)} error={error(name)}>
      {(p) => (
        <Input
          {...p}
          name={name}
          defaultValue={failed ? state.values?.[name] : ''}
          maxLength={2000}
          autoComplete="off"
          required
          {...more}
        />
      )}
    </Field>
  );
  const url = { type: 'url', placeholder: 'https://' };
  // Nothing to fill in: signing in at Zanoo adds the connection.
  if (kind === 'zanoo') return <ConnectZanoo workspaceId={workspaceId} />;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="kind" value={kind} />
      {kind === 'webhook' ? input('url', 'webhooks.url', 'webhooks.urlHint', url) : null}
      {kind === 'slack'
        ? input('url', 'connections.slackUrl', 'connections.slackUrlHint', url)
        : null}
      {kind === 'sheets' ? (
        <>
          <input type="hidden" name="key" value={key} />
          {key ? (
            <div className="flex flex-col gap-1.5">
              <CopyField label={t('connections.script')} value={sheetScript(key)} multiline />
              <p className="text-sm text-muted">{t('connections.scriptHint')}</p>
            </div>
          ) : (
            <div>
              <Button variant="secondary" onClick={() => setKey(newKey())}>
                {t('connections.showScript')}
              </Button>
            </div>
          )}
          {key ? input('url', 'connections.sheetsUrl', 'connections.sheetsUrlHint', url) : null}
        </>
      ) : null}
      {kind === 'hubspot'
        ? input('token', 'connections.hubspotToken', 'connections.hubspotTokenHint', {
            type: 'password',
          })
        : null}
      {kind === 'whatsapp' ? (
        <>
          {input('token', 'connections.whatsappToken', 'connections.whatsappTokenHint', {
            type: 'password',
          })}
          {input('phoneId', 'connections.phoneId', 'connections.phoneIdHint')}
          {input('to', 'connections.to', 'connections.toHint', { type: 'tel' })}
          {input('template', 'connections.template')}
          {input('language', 'connections.language', 'connections.languageHint')}
        </>
      ) : null}
      {kind !== 'sheets' || key ? (
        <>
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-1 font-medium">{t('webhooks.events')}</legend>
            {events.map((event) => (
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
        </>
      ) : null}
    </form>
  );
}

/** The script proves with this that a message comes from here. 24 bytes are 32 letters. */
const newKey = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
    .replaceAll('+', '-')
    .replaceAll('/', '_');

function WebhookItem({ hook, workspaceId }: { hook: Hook; workspaceId: string }) {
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
        <p className="font-medium break-all">
          {hook.kind === 'webhook' ? null : `${t(`connections.kinds.${hook.kind}`)} · `}
          {hook.label}
        </p>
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
      {hook.zanoo ? (
        <>
          <ZanooSetup id={hook.id} saved={hook.zanoo} />
          <ConnectZanoo workspaceId={workspaceId} webhookId={hook.id} />
        </>
      ) : null}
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
                  {d.detail ? ` ${t('connections.said', { text: d.detail })}` : null}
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
