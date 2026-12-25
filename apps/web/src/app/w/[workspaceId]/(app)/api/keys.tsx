'use client';

import type { MessageKey } from '@kliki/i18n';
import { Button, Dialog, DialogContent, Field, Input, PlusIcon, Section, Select } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { createApiKeyAction, revokeApiKeyAction } from '@/actions/api-keys';
import { CopyField } from '@/components/copy-field';
import { FormMessage, LocalTime, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { listApiKeys } from '@/lib/api-keys';
import { apiScopes } from '@/lib/api-scopes';

type Key = Awaited<ReturnType<typeof listApiKeys>>[number];

export function ApiKeys({ workspaceId, keys }: { workspaceId: string; keys: Key[] }) {
  const t = useT();
  const [state, action] = useActionState(createApiKeyAction, {} as ActionState);
  const [removed, setRemoved] = useState<ActionState>({});
  const error = useFieldError(state);
  const [open, setOpen] = useState(false);
  // A key is shown once: opening the dialog again asks for a new one.
  const [seen, setSeen] = useState<string>();
  const made = state.data?.['key'];
  return (
    <Section
      title={t('api.keys')}
      intro={t('api.keysIntro')}
      flush
      action={
        <Button
          onClick={() => {
            setSeen(made);
            setOpen(true);
          }}
        >
          <PlusIcon />
          {t('api.create')}
        </Button>
      }
    >
      {removed.error || removed.success ? (
        <div className="border-b border-line p-5">
          <FormMessage state={removed} />
        </div>
      ) : null}
      {keys.length ? (
        <ul className="divide-y divide-line">
          {keys.map((key) => (
            <KeyItem key={key.id} item={key} onResult={setRemoved} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-5 text-[13px] text-muted sm:px-6">{t('api.none')}</p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t('api.create')} closeLabel={t('common.close')}>
          {made && made !== seen ? (
            <div className="flex flex-col gap-5">
              <div>
                <CopyField label={t('api.newKey')} value={made} />
                <p className="mt-1.5 text-[13px] text-muted">{t('api.newKeyHint')}</p>
              </div>
              <div className="flex justify-end">
                <Button onClick={() => setOpen(false)}>{t('common.close')}</Button>
              </div>
            </div>
          ) : (
            <form action={action} className="flex flex-col gap-4">
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <Field label={t('api.name')} error={error('name')}>
                {(p) => (
                  <Input
                    {...p}
                    name="name"
                    placeholder={t('api.namePlaceholder')}
                    defaultValue={state.values?.['name'] ?? ''}
                    maxLength={80}
                    required
                  />
                )}
              </Field>
              <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="mb-1 font-medium">{t('api.scopesTitle')}</legend>
                {apiScopes.map((scope) => (
                  <label key={scope} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="scopes"
                      value={scope}
                      defaultChecked={scope === 'demos:read'}
                      className="size-4"
                    />
                    {t(`api.scopes.${scope}`)}
                  </label>
                ))}
                {error('scopes') ? <p className="text-danger">{error('scopes')}</p> : null}
              </fieldset>
              <Field label={t('api.ends')}>
                {(p) => (
                  <Select {...p} name="days" defaultValue={state.values?.['days'] ?? '90'}>
                    {(['30', '90', '365', 'never'] as const).map((d) => (
                      <option key={d} value={d}>
                        {t(`api.endsAfter.${d}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <FormMessage state={state} />
              <div className="flex justify-end">
                <SubmitButton>{t('api.create')}</SubmitButton>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </Section>
  );
}

function KeyItem({ item, onResult }: { item: Key; onResult: (state: ActionState) => void }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      onResult(await revokeApiKeyAction(item.id));
    } catch {
      onResult({ error: 'common.errorOffline' });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm sm:px-6">
      <div className="mr-auto min-w-0">
        <p className="font-medium break-words">{item.name}</p>
        <p className="text-[13px] text-muted">
          {t('api.by', { name: item.by })} · {t('api.endingIn', { hint: item.hint })} ·{' '}
          {item.lastUsedAt ? (
            <>
              {t('api.lastUsed')} <LocalTime iso={item.lastUsedAt} />
            </>
          ) : (
            t('api.neverUsed')
          )}
          {item.expired ? (
            <> · {t('api.expired')}</>
          ) : item.expiresAt ? (
            <>
              {' '}
              · {t('api.until')} <LocalTime iso={item.expiresAt} />
            </>
          ) : null}
        </p>
        <p className="text-[13px] text-muted">
          {item.scopes.map((s) => t(`api.scopes.${s}` as MessageKey)).join(', ')}
        </p>
      </div>
      {asking ? (
        <>
          <Button variant="danger" size="sm" disabled={busy} onClick={() => void remove()}>
            {t('api.removeConfirm', { name: item.name })}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </Button>
        </>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
          {t('api.remove')}
        </Button>
      )}
    </li>
  );
}
