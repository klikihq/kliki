'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Board, Look } from '@kliki/studio/board';
import {
  Alert,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  Field,
  Select,
  SparkIcon,
  Textarea,
} from '@kliki/ui';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';

const lengths = [15, 25, 40] as const;
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demoId: string;
  workspaceId: string;
  language: string;
  look: Look;
  recipient: string | null;
  canManageAi: boolean;
  onBoard: (board: Board) => void;
};

/** AI chooses the moments and writes the words. A person looks it over before a video is made. */
export function LaunchDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent title={t('video.launch.title')} closeLabel={t('common.close')}>
        {props.recipient ? (
          <Launch {...props} recipient={props.recipient} />
        ) : (
          <div className="flex flex-col items-start gap-4 text-sm">
            <p>{t('ai.errors.notSetUp')}</p>
            {props.canManageAi ? (
              <Link href={`/w/${props.workspaceId}/settings/ai`} className={buttonVariants()}>
                {t('video.launch.setUp')}
              </Link>
            ) : (
              <p className="text-muted">{t('narration.askAdmin')}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Launch(props: Props & { recipient: string }) {
  const t = useT();
  const [seconds, setSeconds] = useState<number>(25);
  const [instruction, setInstruction] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function ask() {
    const stop = new AbortController();
    running.current = stop;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/demos/${props.demoId}/storyboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: props.language, seconds, instruction, look: props.look }),
        signal: stop.signal,
      });
      const answer = (await response.json()) as {
        board: Board;
        error?: string;
        message?: MessageKey;
      };
      if (!response.ok) setError(answer.message ?? apiErrorMessage(answer.error));
      else props.onBoard(answer.board);
    } catch {
      if (!stop.signal.aborted) setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        {t('video.launch.intro', { recipient: props.recipient })}
      </p>
      <Field label={t('video.launch.seconds')}>
        {(p) => (
          <Select
            {...p}
            value={seconds}
            disabled={busy}
            onChange={(e) => setSeconds(Number(e.target.value))}
          >
            {lengths.map((n) => (
              <option key={n} value={n}>
                {t('video.launch.secondsN', { n })}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('video.launch.instruction')} hint={t('video.launch.instructionHint')}>
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={1000}
            disabled={busy}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
        )}
      </Field>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm text-muted">
        {busy ? t('video.launch.working') : t('video.launch.replaces')}
      </p>
      {busy ? (
        <Button variant="secondary" className="self-end" onClick={() => running.current?.abort()}>
          {t('common.cancel')}
        </Button>
      ) : (
        <Button className="self-end" onClick={() => void ask()}>
          <SparkIcon />
          {t('video.launch.go')}
        </Button>
      )}
    </div>
  );
}
