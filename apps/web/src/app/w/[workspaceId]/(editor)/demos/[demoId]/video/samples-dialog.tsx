'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Samples } from '@kliki/studio/board';
import { Alert, Button, Dialog, DialogContent, Field, Input, SparkIcon } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import { pictureOf, type Demo } from '../exports/source';
import { withSamples } from './material';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demo: Demo;
  demoId: string;
  language: string;
  step: string;
  /** What the screen looks like now: samples only fit this one. */
  mark: string;
  now: Samples | undefined;
  recipient: string;
  onUse: (samples: Samples | null) => void;
};

/** AI fills an empty screen with invented data. Nothing is used before a person has seen it. */
export function SamplesDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        size="xl"
        title={t('video.samples.title')}
        description={t('video.samples.intro', { recipient: props.recipient })}
        closeLabel={t('common.close')}
      >
        <Fill {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Fill({ demo, demoId, language, step, mark, now, onUse, onOpenChange }: Props) {
  const t = useT();
  const [samples, setSamples] = useState<Samples | null>(now ?? null);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const running = useRef<AbortController | null>(null);
  const place = useRef<HTMLCanvasElement>(null);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    let live = true;
    const dressed = withSamples(demo, samples ? { [step]: samples } : undefined);
    const about = dressed.data.steps.find((s) => s.id === step);
    void (about ? pictureOf(dressed, about) : Promise.resolve(null))
      .then((picture) => {
        const canvas = place.current;
        if (!live || !canvas || !picture) return;
        const wide = Math.min(1600, picture.width * 2);
        [canvas.width, canvas.height] = [wide, (wide * picture.height) / picture.width];
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(picture.source, 0, 0, canvas.width, canvas.height);
      })
      .catch(() => live && setError('exports.pageFailed'));
    return () => {
      live = false;
    };
  }, [demo, step, samples]);

  async function ask() {
    const stop = new AbortController();
    running.current = stop;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/demos/${demoId}/storyboard/samples`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, step, instruction }),
        signal: stop.signal,
      });
      const answer = (await response.json()) as {
        samples: Omit<Samples, 'mark'>;
        error?: string;
        message?: MessageKey;
      };
      if (response.ok) setSamples({ ...answer.samples, mark });
      else setError(answer.message ?? apiErrorMessage(answer.error));
    } catch {
      if (!stop.signal.aborted) setError('common.errorOffline');
    }
    setBusy(false);
  }
  const use = (next: Samples | null) => {
    onUse(next);
    onOpenChange(false);
  };
  return (
    <div className="flex flex-col gap-4">
      <canvas
        ref={place}
        role="img"
        aria-label={t(samples ? 'video.samples.filled' : 'video.samples.empty')}
        className="max-h-[50dvh] w-full rounded-lg border border-line bg-white object-contain"
      />
      <Field label={t('video.samples.instruction')} hint={t('video.samples.instructionHint')}>
        {(p) => (
          <Input
            {...p}
            maxLength={500}
            value={instruction}
            disabled={busy}
            onChange={(e) => setInstruction(e.target.value)}
          />
        )}
      </Field>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm text-muted">
        {busy ? t('video.samples.working') : samples ? t('video.samples.check') : ''}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {now ? (
          <Button
            variant="ghost"
            className="mr-auto text-danger"
            disabled={busy}
            onClick={() => use(null)}
          >
            {t('video.samples.remove')}
          </Button>
        ) : null}
        {busy ? (
          <Button variant="secondary" onClick={() => running.current?.abort()}>
            {t('common.cancel')}
          </Button>
        ) : (
          <Button variant={samples ? 'secondary' : 'primary'} onClick={() => void ask()}>
            <SparkIcon />
            {t(samples ? 'video.samples.again' : 'video.samples.go')}
          </Button>
        )}
        {samples ? (
          <Button disabled={busy} onClick={() => use(samples)}>
            {t('video.samples.use')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
