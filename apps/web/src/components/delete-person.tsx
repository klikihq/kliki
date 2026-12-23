'use client';

import { Button, Dialog, DialogContent, TrashIcon } from '@kliki/ui';
import { useActionState, useState } from 'react';
import { deletePersonAction } from '@/actions/analytics';
import type { ActionState } from '@/lib/action-state';
import { FormMessage, SubmitButton } from './form-bits';
import { useT } from './i18n';

/** Deletes everything about the person behind a visit or an answer, after a clear warning. */
export function DeletePerson({
  workspaceId,
  target,
  next,
}: {
  workspaceId: string;
  target: { visitId: string } | { responseId: string };
  /** Where to go afterwards. */
  next: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(deletePersonAction, {} as ActionState);
  return (
    <>
      <Button variant="secondary" size="sm" className="text-danger" onClick={() => setOpen(true)}>
        <TrashIcon />
        {t('people.delete')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t('people.deleteTitle')} closeLabel={t('common.close')}>
          <form action={action} className="flex flex-col gap-4">
            <input type="hidden" name="workspaceId" value={workspaceId} />
            <input type="hidden" name="next" value={next} />
            {Object.entries(target).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <p>{t('people.deleteBody')}</p>
            <p className="text-sm text-muted">{t('people.deleteLinks')}</p>
            <FormMessage state={state} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <SubmitButton variant="danger">{t('people.confirm')}</SubmitButton>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
