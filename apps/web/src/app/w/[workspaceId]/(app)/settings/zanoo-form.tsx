'use client';

import type { MessageKey } from '@kliki/i18n';
import type { ZanooInput } from '@kliki/schema';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useState, useTransition } from 'react';
import { connectZanooAction, saveZanooAction, zanooOptionsAction } from '@/actions/analytics';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { ZanooOptions } from '@/lib/zanoo-connection';

/** Leaves for Zanoo's own page to sign in there. */
export function ConnectZanoo({
  workspaceId,
  webhookId = null,
}: {
  workspaceId: string;
  webhookId?: string | null;
}) {
  const t = useT();
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant={webhookId ? 'secondary' : 'primary'}
          size={webhookId ? 'sm' : undefined}
          disabled={busy}
          onClick={() =>
            start(async () => {
              setError(null);
              const state = await connectZanooAction(workspaceId, webhookId);
              if (state?.error) setError(state.error);
            })
          }
        >
          {t(webhookId ? 'zanoo.again' : 'zanoo.connect')}
        </Button>
      </div>
      {webhookId ? null : <p className="text-sm text-muted">{t('zanoo.connectHint')}</p>}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
    </div>
  );
}

/** What goes to Zanoo: a lead, an alert on WhatsApp, or both. */
export function ZanooSetup({ id, saved }: { id: string; saved: ZanooInput }) {
  const t = useT();
  const [leads, setLeads] = useState(saved.leads);
  const [alert, setAlert] = useState(!!saved.alert);
  const [options, setOptions] = useState<ZanooOptions | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [state, setState] = useState<ActionState>({});
  const [busy, start] = useTransition();
  const field = (name: string) => {
    const key = state.fields?.[name] as MessageKey | undefined;
    return key ? t(key) : undefined;
  };

  function load() {
    setProblem(null);
    start(async () => {
      try {
        const result = await zanooOptionsAction(id);
        if (result.ok) setOptions(result.value);
        else setProblem(result.error);
      } catch {
        setProblem('common.errorOffline');
      }
    });
  }

  function save(form: FormData) {
    const value = (name: string) => String(form.get(name) ?? '');
    const [template = '', language = ''] = value('template').split(' ');
    start(async () => {
      try {
        setState(
          await saveZanooAction(id, {
            leads,
            alert: alert ? { to: value('to'), from: value('from'), template, language } : null,
          }),
        );
      } catch {
        setState({ error: 'common.errorOffline' });
      }
    });
  }

  const ready = !!options?.numbers.length && !!options.templates.length;
  return (
    <details onToggle={(e) => e.currentTarget.open && alert && !options && load()}>
      <summary className="cursor-pointer text-sm font-medium">{t('zanoo.options')}</summary>
      <form
        className="mt-3 flex max-w-xl flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save(new FormData(e.currentTarget));
        }}
      >
        <div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={leads}
              onChange={(e) => setLeads(e.target.checked)}
              aria-describedby={`leads-${id}`}
            />
            {t('zanoo.leads')}
          </label>
          <p id={`leads-${id}`} className="mt-1 pl-6 text-sm text-muted">
            {t('zanoo.leadsHint')}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={alert}
            onChange={(e) => {
              setAlert(e.target.checked);
              if (e.target.checked && !options) load();
            }}
          />
          {t('zanoo.alert')}
        </label>
        {field('leads') ? <p className="text-sm text-danger">{field('leads')}</p> : null}
        {alert && !options && busy ? (
          <p role="status" className="text-sm text-muted">
            {t('zanoo.loading')}
          </p>
        ) : null}
        {alert && problem ? <Alert tone="error">{t(problem)}</Alert> : null}
        {alert && options && !options.numbers.length ? (
          <Alert tone="info">{t('zanoo.noNumbers')}</Alert>
        ) : null}
        {alert && options && !options.templates.length ? (
          <Alert tone="info">{t('zanoo.noTemplates')}</Alert>
        ) : null}
        {alert && ready ? (
          <>
            <Field label={t('zanoo.from')} error={field('alert.from')}>
              {(p) => (
                <Select {...p} name="from" defaultValue={saved.alert?.from}>
                  {options.numbers.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.number}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label={t('zanoo.template')}
              hint={t('zanoo.templateHint')}
              error={field('alert.template')}
            >
              {(p) => (
                <Select
                  {...p}
                  name="template"
                  defaultValue={
                    saved.alert ? `${saved.alert.template} ${saved.alert.language}` : undefined
                  }
                >
                  {options.templates.map((o) => (
                    <option key={`${o.name} ${o.language}`} value={`${o.name} ${o.language}`}>
                      {`${o.name} (${o.language}): ${o.text.slice(0, 80)}`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('zanoo.to')} hint={t('connections.toHint')} error={field('alert.to')}>
              {(p) => (
                <Input
                  {...p}
                  name="to"
                  type="tel"
                  required
                  autoComplete="off"
                  defaultValue={saved.alert?.to}
                />
              )}
            </Field>
          </>
        ) : null}
        {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
        {state.success ? <Alert tone="success">{t(state.success)}</Alert> : null}
        <div>
          <Button type="submit" variant="secondary" size="sm" disabled={busy || (alert && !ready)}>
            {t('zanoo.save')}
          </Button>
        </div>
      </form>
    </details>
  );
}
