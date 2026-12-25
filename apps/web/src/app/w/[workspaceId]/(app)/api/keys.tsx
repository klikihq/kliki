'use client';

import type { MessageKey } from '@kliki/i18n';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { createApiKeyAction, revokeApiKeyAction } from '@/actions/api-keys';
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
  const made = state.data?.['key'];
  return (
    <div className="mt-4 flex flex-col gap-6">
      {removed.error ? <Alert tone="error">{t(removed.error)}</Alert> : null}
      {removed.success ? <Alert tone="success">{t(removed.success)}</Alert> : null}
      {keys.length ? (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {keys.map((key) => (
            <KeyItem key={key.id} item={key} onResult={setRemoved} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('api.none')}</p>
      )}
      {made ? (
        <Field label={t('api.newKey')} hint={t('api.newKeyHint')} className="max-w-xl">
          {(p) => (
            <Input
              {...p}
              readOnly
              value={made}
              onFocus={(e) => e.currentTarget.select()}
              className="bg-surface font-mono"
            />
          )}
        </Field>
      ) : null}
      {/* A new key empties the form after each one. */}
      <form key={made ?? ''} action={action} className="flex max-w-md flex-col gap-4">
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
        <div>
          <SubmitButton variant="secondary">{t('api.create')}</SubmitButton>
        </div>
      </form>
    </div>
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
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="mr-auto min-w-0">
        <p className="font-medium break-words">{item.name}</p>
        <p className="text-sm text-muted">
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
        <p className="text-sm text-muted">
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
