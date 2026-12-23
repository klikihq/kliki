'use client';

import type { MessageKey } from '@kliki/i18n';
import { FORM_LIMITS, TRACKING_LIMITS, type Variable } from '@kliki/schema';
import { Alert, Button, CheckIcon, CopyIcon, Field, Input, TrashIcon } from '@kliki/ui';
import { useActionState, useCallback, useEffect, useState } from 'react';
import { createLinkAction, deleteLinkAction, listLinksAction } from '@/actions/analytics';
import { FormMessage, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

type ShareLink = { id: string; name: string; code: string; values: Record<string, string> };

/** Links for one person or place, with their own values for the demo's variables. */
export function TrackedLinks({
  demoId,
  link,
  variables,
  canDeletePeople,
}: {
  demoId: string;
  link: string;
  variables: Variable[];
  canDeletePeople: boolean;
}) {
  const t = useT();
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [state, action] = useActionState(createLinkAction, {} as ActionState);
  const fieldError = useFieldError(state);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(
    () =>
      listLinksAction(demoId).then((result) => {
        if (result.ok) setLinks(result.value);
        else setError(result.error);
      }),
    [demoId],
  );
  // Again after each new link.
  const created = state.data?.['code'];
  useEffect(() => {
    void load();
  }, [load, created]);

  return (
    <section className="flex flex-col gap-3 border-t border-line pt-4">
      <h3 className="font-semibold">{t('links.title')}</h3>
      <p className="text-sm text-muted">{t('links.intro')}</p>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      {links === null ? (
        <p className="text-sm text-muted" role="status">
          {error ? null : t('common.working')}
        </p>
      ) : links.length ? (
        <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {links.map((l) => (
            <li key={l.id} className="flex flex-col gap-2 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-sm break-words">
                  {l.name}
                  {Object.keys(l.values).length ? (
                    <span className="block text-muted">{Object.values(l.values).join(', ')}</span>
                  ) : null}
                </span>
                <CopyButton name={l.name} value={`${link}?via=${l.code}`} />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('links.delete', { name: l.name })}
                  onClick={() => setDeleting(deleting === l.id ? null : l.id)}
                >
                  <TrashIcon />
                </Button>
              </div>
              {deleting === l.id ? (
                <DeleteLink
                  canDeletePeople={canDeletePeople}
                  onCancel={() => setDeleting(null)}
                  onDelete={async (withVisits) => {
                    const result = await deleteLinkAction(l.id, withVisits);
                    setError(result.error ?? null);
                    setDeleting(null);
                    await load();
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('links.none')}</p>
      )}
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="demoId" value={demoId} />
        <Field label={t('links.name')} hint={t('links.nameHint')} error={fieldError('name')}>
          {(p) => (
            <Input
              {...p}
              name="name"
              maxLength={TRACKING_LIMITS.linkName}
              defaultValue={state.fields ? (state.values?.['name'] ?? '') : ''}
              required
            />
          )}
        </Field>
        {variables.map((v) => (
          <Field
            key={v.name}
            label={t('links.value', { name: `{{${v.name}}}` })}
            hint={t('links.valueHint', { fallback: v.fallback })}
          >
            {(p) => <Input {...p} name={`value:${v.name}`} maxLength={FORM_LIMITS.fallback} />}
          </Field>
        ))}
        <FormMessage state={state} />
        <div>
          <SubmitButton size="sm" variant="secondary">
            {t('links.create')}
          </SubmitButton>
        </div>
      </form>
    </section>
  );
}

function CopyButton({ name, value }: { name: string; value: string }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  if (state === 'manual')
    return (
      <Input
        readOnly
        autoFocus
        value={value}
        aria-label={t('links.copy', { name })}
        onFocus={(e) => e.currentTarget.select()}
        className="max-w-52"
      />
    );
  return (
    <Button
      variant="secondary"
      size="sm"
      aria-label={state === 'copied' ? t('links.copied') : t('links.copy', { name })}
      data-link={value}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState('copied');
          setTimeout(() => setState('idle'), 2000);
        } catch {
          setState('manual'); // No clipboard over plain http: show it for copying by hand.
        }
      }}
    >
      {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
      {state === 'copied' ? t('common.copied') : t('common.copyShort')}
    </Button>
  );
}

function DeleteLink({
  canDeletePeople,
  onCancel,
  onDelete,
}: {
  canDeletePeople: boolean;
  onCancel: () => void;
  onDelete: (withVisits: boolean) => Promise<void>;
}) {
  const t = useT();
  const [withVisits, setWithVisits] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface p-3 text-sm">
      <p className="font-medium">{t('links.deleteTitle')}</p>
      <p>{t('links.deleteBody')}</p>
      {canDeletePeople ? (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4"
            checked={withVisits}
            onChange={(e) => setWithVisits(e.target.checked)}
          />
          {t('links.deleteWithVisits')}
        </label>
      ) : null}
      <div className="flex gap-2">
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onDelete(withVisits);
          }}
        >
          {busy ? t('common.working') : t('links.deleteConfirm')}
        </Button>
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
