'use client';

import { AI_SERVICES, serviceOf, type AiService } from '@kliki/ai/catalog';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState, type ReactNode } from 'react';
import { removeAiAction, saveAiAction } from '@/actions/recordings';
import { FormMessage, keepValues, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { getAiSettings } from '@/lib/ai';
import { dollars } from '@/lib/recording-view';

type Props = { workspaceId: string } & Awaited<ReturnType<typeof getAiSettings>>;

const OTHER = 'other';

/** What a provider starts with. Your own server is free until you say otherwise. */
const startWith = (service: AiService) => {
  const model = service.models[0];
  const price = service.id === 'ollama' ? '0' : '';
  return {
    service,
    baseUrl: service.baseUrl,
    model: model?.id ?? '',
    otherModel: false,
    inputPrice: model ? String(model.input) : price,
    outputPrice: model ? String(model.output) : price,
  };
};

export function AiForm({ workspaceId, settings, spent, privateAllowed }: Props) {
  const t = useT();
  const [state, action] = useActionState(async (old: ActionState, form: FormData) => {
    const next = await saveAiAction(old, form);
    // A new name empties the key field once the key is saved.
    return {
      ...next,
      data: { saved: next.ok ? crypto.randomUUID() : (old.data?.['saved'] ?? '') },
    };
  }, {} as ActionState);
  const [removal, setRemoval] = useState<ActionState>({});
  const [removing, setRemoving] = useState(false);
  const error = useFieldError(state);
  const saved = settings && serviceOf(settings);
  const [form, setForm] = useState({
    ...startWith(saved ?? AI_SERVICES[0]!),
    ...(settings && {
      baseUrl: settings.baseUrl,
      model: settings.model,
      otherModel: !saved?.models.some((m) => m.id === settings.model),
      inputPrice: String(settings.inputPrice),
      outputPrice: String(settings.outputPrice),
    }),
    monthlyLimit: String(settings?.monthlyLimit ?? 20),
    recordingLimit: String(settings?.recordingLimit ?? 3),
  });
  const set = (values: Partial<typeof form>) => setForm((old) => ({ ...old, ...values }));
  const { service } = form;
  const keySaved = settings?.keyHint && saved?.id === service.id ? settings.keyHint : null;
  const free = Number(form.inputPrice) + Number(form.outputPrice) === 0;

  const money = (
    name: 'inputPrice' | 'outputPrice' | 'monthlyLimit' | 'recordingLimit',
    hint?: ReactNode,
  ) => (
    <Field label={t(`ai.${name}`)} hint={hint} error={error(name)}>
      {(p) => (
        <Input
          {...p}
          name={name}
          type="number"
          min={0}
          step="any"
          required
          value={form[name]}
          onChange={(e) => set({ [name]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <div className="mt-4 flex max-w-md flex-col gap-4">
      {settings ? (
        <p className="text-sm">
          {settings.inputPrice + settings.outputPrice > 0
            ? t('ai.spent', { spent: dollars(spent), limit: dollars(settings.monthlyLimit) })
            : t('ai.spentNoLimit', { spent: dollars(spent) })}
        </p>
      ) : null}
      <form onSubmit={keepValues(action)} className="flex flex-col gap-4">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="provider" value={service.provider} />
        <Field label={t('ai.provider')}>
          {(p) => (
            <Select
              {...p}
              value={service.id}
              onChange={(e) => {
                const next = AI_SERVICES.find((s) => s.id === e.target.value)!;
                // Back to the saved one: its own model and prices.
                set({
                  ...startWith(next),
                  ...(settings &&
                    saved?.id === next.id && {
                      baseUrl: settings.baseUrl,
                      model: settings.model,
                      otherModel: !next.models.some((m) => m.id === settings.model),
                      inputPrice: String(settings.inputPrice),
                      outputPrice: String(settings.outputPrice),
                    }),
                });
              }}
            >
              {AI_SERVICES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id === 'ollama' ? t('ai.ollama') : s.name || t('ai.custom')}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {service.ownAddress ? (
          <Field label={t('ai.baseUrl')} hint={t('ai.baseUrlHint')} error={error('baseUrl')}>
            {(p) => (
              <Input
                {...p}
                name="baseUrl"
                type="url"
                placeholder="https://"
                required
                value={form.baseUrl}
                onChange={(e) => set({ baseUrl: e.target.value })}
              />
            )}
          </Field>
        ) : (
          <input type="hidden" name="baseUrl" value={form.baseUrl} />
        )}
        {service.id === 'ollama' && !privateAllowed ? (
          <Alert tone="info">{t('ai.ollamaBlocked')}</Alert>
        ) : null}
        <Field
          label={t('ai.key')}
          hint={
            <>
              {keySaved ? t('ai.keySaved', { hint: keySaved }) : t('ai.keyHint')}
              {service.ownAddress && !keySaved ? ` ${t('ai.keyOptional')}` : null}
              {service.keyUrl && !keySaved ? (
                <>
                  {' '}
                  <OutsideLink href={service.keyUrl}>{t('ai.getKey')}</OutsideLink>
                </>
              ) : null}
            </>
          }
          error={error('key')}
        >
          {(p) => (
            <Input
              {...p}
              // Empty again after saving, and for another provider.
              key={`${service.id} ${state.data?.['saved'] ?? ''}`}
              name="key"
              type="password"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        {service.models.length ? (
          <Field label={t('ai.model')}>
            {(p) => (
              <Select
                {...p}
                value={form.otherModel ? OTHER : form.model}
                onChange={(e) => {
                  const known = service.models.find((m) => m.id === e.target.value);
                  set(
                    known
                      ? {
                          model: known.id,
                          otherModel: false,
                          inputPrice: String(known.input),
                          outputPrice: String(known.output),
                        }
                      : { model: '', otherModel: true, inputPrice: '', outputPrice: '' },
                  );
                }}
              >
                {service.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
                <option value={OTHER}>{t('ai.otherModel')}</option>
              </Select>
            )}
          </Field>
        ) : null}
        {service.models.length && !form.otherModel ? (
          <input type="hidden" name="model" value={form.model} />
        ) : (
          <Field
            label={t(service.models.length ? 'ai.modelName' : 'ai.model')}
            hint={t('ai.modelHint')}
            error={error('model')}
          >
            {(p) => (
              <Input
                {...p}
                name="model"
                required
                autoComplete="off"
                spellCheck={false}
                value={form.model}
                onChange={(e) => set({ model: e.target.value })}
              />
            )}
          </Field>
        )}
        {money('inputPrice')}
        {money(
          'outputPrice',
          <>
            {t('ai.priceHint')}
            {service.priceUrl ? (
              <>
                {' '}
                <OutsideLink href={service.priceUrl}>{t('ai.seePrices')}</OutsideLink>
              </>
            ) : null}
          </>,
        )}
        {money('monthlyLimit', t('ai.monthlyLimitHint'))}
        {money('recordingLimit')}
        {free ? <Alert tone="info">{t('ai.freeNote')}</Alert> : null}
        <FormMessage state={state} />
        <div>
          <SubmitButton>{t('ai.save')}</SubmitButton>
        </div>
      </form>
      {settings ? (
        <div className="flex flex-wrap gap-2">
          {removing ? (
            <>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setRemoving(false);
                  void removeAiAction(workspaceId).then(setRemoval, () =>
                    setRemoval({ error: 'common.errorOffline' }),
                  );
                }}
              >
                {t('ai.removeConfirm')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setRemoving(false)}>
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setRemoving(true)}>
              {t('ai.remove')}
            </Button>
          )}
        </div>
      ) : null}
      <FormMessage state={removal} />
    </div>
  );
}

function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium underline">
      {children}
    </a>
  );
}
