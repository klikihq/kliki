'use client';

import { DEFAULT_MODEL, KNOWN_MODELS, type AiProviderName } from '@kliki/ai/catalog';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { removeAiAction, saveAiAction } from '@/actions/recordings';
import { FormMessage, keepValues, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { getAiSettings } from '@/lib/ai';
import { dollars } from '@/lib/recording-view';

type Props = { workspaceId: string } & Awaited<ReturnType<typeof getAiSettings>>;

export function AiForm({ workspaceId, settings, spent }: Props) {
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
  const [form, setForm] = useState({
    provider: settings?.provider ?? ('anthropic' as AiProviderName),
    baseUrl: settings?.baseUrl ?? '',
    model: settings?.model ?? DEFAULT_MODEL.id,
    inputPrice: String(settings?.inputPrice ?? DEFAULT_MODEL.input),
    outputPrice: String(settings?.outputPrice ?? DEFAULT_MODEL.output),
    monthlyLimit: String(settings?.monthlyLimit ?? 20),
    recordingLimit: String(settings?.recordingLimit ?? 3),
  });
  const set = (values: Partial<typeof form>) => setForm((old) => ({ ...old, ...values }));
  const claude = form.provider === 'anthropic';
  const free = Number(form.inputPrice) + Number(form.outputPrice) === 0;

  const money = (
    name: 'inputPrice' | 'outputPrice' | 'monthlyLimit' | 'recordingLimit',
    hint?: string,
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
        <Field label={t('ai.provider')}>
          {(p) => (
            <Select
              {...p}
              name="provider"
              value={form.provider}
              onChange={(e) => {
                const provider = e.target.value as AiProviderName;
                set(
                  provider === 'anthropic'
                    ? {
                        provider,
                        model: DEFAULT_MODEL.id,
                        inputPrice: String(DEFAULT_MODEL.input),
                        outputPrice: String(DEFAULT_MODEL.output),
                      }
                    : { provider, model: '', inputPrice: '', outputPrice: '' },
                );
              }}
            >
              <option value="anthropic">{t('ai.anthropic')}</option>
              <option value="openai">{t('ai.openai')}</option>
            </Select>
          )}
        </Field>
        {claude ? (
          <input type="hidden" name="baseUrl" value="" />
        ) : (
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
        )}
        <Field
          label={t('ai.key')}
          hint={
            settings?.keyHint
              ? t('ai.keySaved', { hint: settings.keyHint })
              : `${t('ai.keyHint')}${claude ? '' : ` ${t('ai.keyOptional')}`}`
          }
          error={error('key')}
        >
          {(p) => (
            <Input
              {...p}
              key={state.data?.['saved']}
              name="key"
              type="password"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        <Field label={t('ai.model')} hint={t('ai.modelHint')} error={error('model')}>
          {(p) => (
            <>
              <Input
                {...p}
                name="model"
                list={claude ? 'known-models' : undefined}
                required
                value={form.model}
                onChange={(e) => {
                  const known = claude && KNOWN_MODELS.find((m) => m.id === e.target.value);
                  set({
                    model: e.target.value,
                    ...(known && {
                      inputPrice: String(known.input),
                      outputPrice: String(known.output),
                    }),
                  });
                }}
              />
              <datalist id="known-models">
                {KNOWN_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </datalist>
            </>
          )}
        </Field>
        {money('inputPrice')}
        {money('outputPrice', t('ai.priceHint'))}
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
