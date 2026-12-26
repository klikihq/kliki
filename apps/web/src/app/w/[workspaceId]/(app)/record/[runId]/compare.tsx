'use client';

import { Button } from '@kliki/ui';
import { useState } from 'react';
import { applyRunAction } from '@/actions/recordings';
import { FormMessage } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { compareRun } from '@/lib/prompt-recording';
import { useAction } from './use-action';

type Step = Awaited<ReturnType<typeof compareRun>>['steps'][number];

export function Compare({
  workspaceId,
  runId,
  steps,
}: {
  workspaceId: string;
  runId: string;
  steps: Step[];
}) {
  const t = useT();
  const { state, busy, run } = useAction();
  // Pictures someone changed by hand are left alone unless the person says so.
  const [chosen, setChosen] = useState(
    () => new Set(steps.filter((s) => s.after && !s.edited).map((s) => s.id)),
  );
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const picture = (image: Step['before'], label: string) => (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-sm text-muted">{label}</figcaption>
      {image ? (
        // Signed, short-lived links: Next's image optimiser can't cache them.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image.src}
          srcSet={image.srcset}
          sizes="(min-width: 640px) 480px, 100vw"
          alt=""
          className="w-full rounded-lg border border-line"
        />
      ) : (
        <p className="rounded-lg border border-dashed border-line p-6 text-sm text-muted">
          {t('recordings.noNew')}
        </p>
      )}
    </figure>
  );
  return (
    <section aria-labelledby="compare-title" className="mt-10">
      <h2 id="compare-title" className="text-xl font-semibold">
        {t('recordings.compareTitle')}
      </h2>
      <p className="mt-1 text-muted">{t('recordings.compareIntro')}</p>
      <ol className="mt-4 flex flex-col gap-8">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-col gap-2">
            <p className="font-medium break-words">
              {step.number}. {step.caption}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {picture(step.before, t('recordings.before'))}
              {picture(step.after, t('recordings.after'))}
            </div>
            {step.after ? (
              <label className="flex items-start gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4"
                  checked={chosen.has(step.id)}
                  onChange={() => toggle(step.id)}
                />
                {t('recordings.replace', { n: step.number })}
              </label>
            ) : null}
            {step.highlight ? (
              <p className="text-sm break-words text-muted">
                {step.highlight.caption
                  ? t('recordings.addsCaption', { caption: step.highlight.caption })
                  : t('recordings.addsHighlight')}
              </p>
            ) : null}
            {step.after && step.edited ? (
              <p className="text-sm text-danger">{t('recordings.edited')}</p>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-col items-start gap-3">
        <FormMessage state={state} />
        <Button
          disabled={busy}
          onClick={() => void run(() => applyRunAction(workspaceId, runId, [...chosen]))}
        >
          {chosen.size ? t('recordings.apply', { n: chosen.size }) : t('recordings.applyNone')}
        </Button>
      </div>
    </section>
  );
}
