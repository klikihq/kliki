'use client';

import { Alert, Button, buttonVariants } from '@kliki/ui';
import Link from 'next/link';
import { exploreAgainAction, makeDemoAction } from '@/actions/recordings';
import { FormMessage } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { RunState } from '@/lib/recording-view';
import { DiscardButton } from './discard-button';
import { RunLog } from './run-log';
import { useAction } from './use-action';

export function RunEnded({
  workspaceId,
  runId,
  state,
  update,
  planned,
}: {
  workspaceId: string;
  runId: string;
  state: RunState;
  /** A "Record again": its pictures are for an existing demo. */
  update: boolean;
  /** false: it ended while looking around, before there was a plan. */
  planned: boolean;
}) {
  const t = useT();
  const action = useAction();
  const reason = state.endReason ?? 'failed';
  return (
    <div className="mt-4 flex flex-col gap-4">
      {update && reason === 'finished' && state.recorded ? null : (
        <Alert tone={reason === 'finished' && state.recorded ? 'success' : 'info'}>
          {reason === 'finished' && !state.recorded ? null : `${t(`recordings.end.${reason}`)} `}
          {state.recorded || !planned ? null : t('recordings.keepNone')}
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {state.demoId ? (
          <Link href={`/w/${workspaceId}/demos/${state.demoId}`} className={buttonVariants()}>
            {t('recordings.openDemo')}
          </Link>
        ) : null}
        {!state.demoId && !update && state.recorded ? (
          <Button
            disabled={action.busy}
            onClick={() => void action.run(() => makeDemoAction(workspaceId, runId))}
          >
            {t('recordings.keep', { n: state.recorded })}
          </Button>
        ) : null}
        {planned ? null : (
          <Button
            disabled={action.busy}
            onClick={() => void action.run(() => exploreAgainAction(runId))}
          >
            {t('recordings.retry')}
          </Button>
        )}
        <Link
          href={`/w/${workspaceId}/record`}
          className={buttonVariants({ variant: 'secondary' })}
        >
          {t('recordings.newOne')}
        </Link>
        {state.demoId ? null : <DiscardButton workspaceId={workspaceId} runId={runId} />}
      </div>
      <FormMessage state={action.state} />
      <details>
        <summary className="cursor-pointer text-sm font-medium">{t('recordings.log')}</summary>
        <RunLog log={state.log} />
      </details>
    </div>
  );
}
