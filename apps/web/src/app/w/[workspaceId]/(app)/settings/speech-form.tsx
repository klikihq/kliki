'use client';

import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useId, useState } from 'react';
import { removeSpeechAction, saveSpeechAction } from '@/actions/voices';
import { FormMessage, keepValues, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { getSpeechSettings } from '@/lib/speech';

type Props = { workspaceId: string } & Awaited<ReturnType<typeof getSpeechSettings>>;

const link = 'underline underline-offset-4';

export function SpeechForm({ workspaceId, settings, used, voices }: Props) {
  const t = useT();
  const id = useId();
  const [state, action] = useActionState(saveSpeechAction, {} as ActionState);
  const error = useFieldError(state);
  const [provider, setProvider] = useState(settings?.provider ?? 'elevenlabs');
  const [cloning, setCloning] = useState(settings?.cloning ?? false);
  const [asking, setAsking] = useState(false);
  const [removal, setRemoval] = useState<ActionState>({});
  const own = provider === 'openai';
  const saved = settings?.provider === provider ? settings : null;

  return (
    <div className="mt-4 flex max-w-md flex-col gap-4">
      {settings ? (
        <p className="text-sm">
          {t('speech.used', {
            characters: used.characters.toLocaleString('en'),
            dollars: used.dollars.toFixed(2),
          })}
        </p>
      ) : null}
      <form
        // Fields start over for another provider and after saving.
        key={`${provider} ${settings?.keyHint ?? ''}`}
        onSubmit={keepValues(action)}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <Field label={t('speech.provider')}>
          {(p) => (
            <Select
              {...p}
              name="provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value === 'openai' ? 'openai' : 'elevenlabs')}
            >
              <option value="elevenlabs">{t('speech.elevenlabs')}</option>
              <option value="openai">{t('speech.own')}</option>
            </Select>
          )}
        </Field>
        {own ? (
          <Field
            label={t('speech.baseUrl')}
            hint={t('speech.baseUrlHint')}
            error={error('baseUrl')}
          >
            {(p) => (
              <Input
                {...p}
                name="baseUrl"
                type="url"
                placeholder="https://"
                required
                defaultValue={saved?.baseUrl}
              />
            )}
          </Field>
        ) : null}
        <Field
          label={t('speech.key')}
          hint={saved?.keyHint ? t('speech.keySaved', { hint: saved.keyHint }) : undefined}
          error={error('key')}
        >
          {(p) => <Input {...p} name="key" type="password" autoComplete="off" spellCheck={false} />}
        </Field>
        <Field label={t('speech.model')} hint={t('speech.modelHint')} error={error('model')}>
          {(p) => (
            <Input
              {...p}
              name="model"
              required
              autoComplete="off"
              spellCheck={false}
              defaultValue={saved?.model ?? (own ? '' : 'eleven_v4')}
            />
          )}
        </Field>
        <Field label={t('speech.price')} hint={t('speech.priceHint')} error={error('price')}>
          {(p) => (
            <Input
              {...p}
              name="price"
              type="number"
              min={0}
              step="any"
              required
              defaultValue={saved?.price ?? (own ? 0 : 0.08)}
            />
          )}
        </Field>
        <Field label={t('speech.monthlyLimit')} error={error('monthlyLimit')}>
          {(p) => (
            <Input
              {...p}
              name="monthlyLimit"
              type="number"
              min={0}
              step="any"
              required
              defaultValue={settings?.monthlyLimit ?? 10}
            />
          )}
        </Field>
        <Field label={t('speech.monthlyCharacters')} error={error('monthlyCharacters')}>
          {(p) => (
            <Input
              {...p}
              name="monthlyCharacters"
              type="number"
              min={0}
              required
              defaultValue={settings?.monthlyCharacters ?? 100000}
            />
          )}
        </Field>
        <div className="flex flex-col gap-3 rounded-xl border border-line p-4">
          <label htmlFor={`${id}-cloning`} className="flex items-start gap-2 text-sm font-medium">
            <input
              id={`${id}-cloning`}
              type="checkbox"
              name="cloning"
              className="mt-0.5 size-4 shrink-0"
              checked={cloning}
              onChange={(e) => setCloning(e.target.checked)}
            />
            {t('speech.cloning')}
          </label>
          <p className="text-sm text-muted">{t('speech.cloningHint')}</p>
          {cloning ? (
            <>
              {own ? (
                <>
                  <Field
                    label={t('speech.listenUrl')}
                    hint={t('speech.listenHint')}
                    error={error('listenUrl')}
                  >
                    {(p) => (
                      <Input
                        {...p}
                        name="listenUrl"
                        type="url"
                        placeholder="https://"
                        defaultValue={saved?.listenUrl}
                      />
                    )}
                  </Field>
                  <Field label={t('speech.listenModel')}>
                    {(p) => <Input {...p} name="listenModel" defaultValue={saved?.listenModel} />}
                  </Field>
                  <p className="text-sm">{t('speech.termsOwn')}</p>
                </>
              ) : (
                <p className="flex flex-wrap gap-4 text-sm">
                  <a
                    className={link}
                    href="https://elevenlabs.io/terms-of-use"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('speech.termsLink')}
                  </a>
                  <a
                    className={link}
                    href="https://elevenlabs.io/use-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('speech.useLink')}
                  </a>
                </p>
              )}
              <label htmlFor={`${id}-terms`} className="flex items-start gap-2 text-sm">
                <input
                  id={`${id}-terms`}
                  type="checkbox"
                  name="terms"
                  className="mt-0.5 size-4 shrink-0"
                  defaultChecked={saved?.cloning}
                />
                {t('speech.terms')}
              </label>
              {error('terms') ? (
                <p role="alert" className="text-sm text-danger">
                  {error('terms')}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
        {voices ? <Alert tone="info">{t('speech.changing', { count: voices })}</Alert> : null}
        <FormMessage state={state} />
        <div>
          <SubmitButton>{t('speech.save')}</SubmitButton>
        </div>
      </form>
      {settings ? (
        <div className="flex flex-wrap items-center gap-2">
          {asking ? (
            <>
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  setRemoval(await removeSpeechAction(workspaceId));
                  setAsking(false);
                }}
              >
                {t('speech.removeConfirm')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
              {t('speech.remove')}
            </Button>
          )}
        </div>
      ) : null}
      <FormMessage state={removal} />
    </div>
  );
}
