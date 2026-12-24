'use client';

import { PAGE_LIMITS, pageKinds } from '@kliki/schema';
import { Button, Dialog, DialogContent, DialogTrigger, Field, Input, PlusIcon } from '@kliki/ui';
import { useActionState } from 'react';
import { createPageAction } from '@/actions/storytelling';
import { FormMessage, keepValues, SubmitButton, useFieldError } from '@/components/form-bits';
import { useT } from '@/components/i18n';

export function NewPage({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const [state, action] = useActionState(createPageAction, {});
  const fieldError = useFieldError(state);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon />
          {t('pages.new')}
        </Button>
      </DialogTrigger>
      <DialogContent title={t('pages.new')} closeLabel={t('common.close')}>
        <form onSubmit={keepValues(action)} className="flex flex-col gap-5">
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <Field label={t('pages.name')} hint={t('pages.nameHint')} error={fieldError('title')}>
            {(p) => <Input {...p} name="title" maxLength={PAGE_LIMITS.title} required />}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t('pages.kind')}</legend>
            {pageKinds.map((kind) => (
              <label
                key={kind}
                className="flex cursor-pointer gap-3 rounded-xl border border-line p-3 has-checked:border-ink"
              >
                <input
                  type="radio"
                  name="kind"
                  value={kind}
                  defaultChecked={kind === 'showcase'}
                  className="mt-1 size-4 accent-ink"
                />
                <span>
                  <span className="block text-sm font-medium">{t(`pages.kinds.${kind}`)}</span>
                  <span className="block text-sm text-muted">{t(`pages.kinds.${kind}Body`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <FormMessage state={state} />
          <SubmitButton>{t('pages.create')}</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
