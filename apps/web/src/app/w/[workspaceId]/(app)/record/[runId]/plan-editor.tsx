'use client';

import { PLAN_LIMITS, planKinds, type PlanStep, type RecordingPlan } from '@kliki/autopilot/plan';
import { Alert, Button, Field, Input, PlusIcon, Select, TrashIcon } from '@kliki/ui';
import { useState } from 'react';
import { approveAction } from '@/actions/recordings';
import { FormMessage } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { getRun } from '@/lib/prompt-recording';
import { dollars } from '@/lib/recording-view';
import { DiscardButton } from './discard-button';
import { useAction } from './use-action';

const needsValue = (step: PlanStep) => step.kind === 'type' || step.kind === 'choose';

export function PlanEditor({
  workspaceId,
  runId,
  plan,
  ai,
  sessionFor,
  signedInAt,
  seen,
}: {
  workspaceId: string;
  runId: string;
  plan: RecordingPlan;
  ai: Awaited<ReturnType<typeof getRun>>['ai'];
  sessionFor: string | null;
  signedInAt: string | null;
  seen: { path: string; title: string }[];
}) {
  const t = useT();
  const { state, busy, run } = useAction();
  const [title, setTitle] = useState(plan.title);
  const [endText, setEndText] = useState(plan.endText);
  const [steps, setSteps] = useState(plan.steps);
  const [problem, setProblem] = useState(false);
  const change = (id: string, values: Partial<PlanStep>) =>
    setSteps(steps.map((s) => (s.id === id ? { ...s, ...values } : s)));
  const move = (from: number, to: number) => {
    const next = [...steps];
    next.splice(to, 0, ...next.splice(from, 1));
    setSteps(next);
  };
  const cost = (ai?.perStep ?? 0) * steps.length;

  function start() {
    const bad =
      !steps.length || steps.some((s) => !s.text.trim() || (needsValue(s) && !s.value?.trim()));
    setProblem(bad);
    if (bad) return;
    void run(() =>
      approveAction(runId, {
        title,
        endText,
        steps: steps.map((s) => ({ ...s, value: needsValue(s) ? s.value : null })),
      }),
    );
  }

  return (
    <form
      className="mt-2 flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
    >
      <p className="text-muted">{t('recordings.planIntro')}</p>
      <Field label={t('recordings.demoTitle')}>
        {(p) => (
          <Input {...p} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        )}
      </Field>
      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => {
          const n = i + 1;
          return (
            <li key={step.id}>
              <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <legend className="px-1 text-sm font-medium">{t('recordings.step', { n })}</legend>
                <div className="grid gap-3 sm:grid-cols-[11rem_1fr]">
                  <Field label={t('recordings.kind')}>
                    {(p) => (
                      <Select
                        {...p}
                        value={step.kind}
                        onChange={(e) =>
                          change(step.id, { kind: e.target.value as PlanStep['kind'] })
                        }
                      >
                        {planKinds.map((kind) => (
                          <option key={kind} value={kind}>
                            {t(`recordings.kinds.${kind}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label={t('recordings.what')}>
                    {(p) => (
                      <Input
                        {...p}
                        value={step.text}
                        maxLength={PLAN_LIMITS.text}
                        onChange={(e) => change(step.id, { text: e.target.value })}
                      />
                    )}
                  </Field>
                </div>
                {needsValue(step) ? (
                  <Field label={t(step.kind === 'type' ? 'recordings.value' : 'recordings.option')}>
                    {(p) => (
                      <Input
                        {...p}
                        value={step.value ?? ''}
                        maxLength={PLAN_LIMITS.value}
                        onChange={(e) => change(step.id, { value: e.target.value })}
                      />
                    )}
                  </Field>
                ) : null}
                {step.risk ? (
                  <label className="flex items-start gap-2 rounded-lg bg-surface p-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4"
                      checked={step.allowed}
                      onChange={(e) => change(step.id, { allowed: e.target.checked })}
                    />
                    <span>
                      <span className="font-medium">
                        {t('recordings.mayRisk', { risk: t(`recordings.risk.${step.risk}`) })}
                      </span>{' '}
                      {t('recordings.allowRisk')}
                    </span>
                  </label>
                ) : null}
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={i === 0}
                    aria-label={t('recordings.up', { n })}
                    onClick={() => move(i, i - 1)}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={i === steps.length - 1}
                    aria-label={t('recordings.down', { n })}
                    onClick={() => move(i, i + 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={steps.length === 1}
                    aria-label={t('recordings.delete', { n })}
                    onClick={() => setSteps(steps.filter((s) => s.id !== step.id))}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div>
        <Button
          variant="secondary"
          size="sm"
          disabled={steps.length >= PLAN_LIMITS.steps}
          onClick={() =>
            setSteps([
              ...steps,
              {
                id: crypto.randomUUID(),
                text: '',
                kind: 'click',
                value: null,
                risk: null,
                allowed: false,
              },
            ])
          }
        >
          <PlusIcon />
          {t('recordings.addStep')}
        </Button>
      </div>
      <Field label={t('recordings.endText')}>
        {(p) => (
          <Input
            {...p}
            value={endText}
            maxLength={500}
            onChange={(e) => setEndText(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-col gap-3">
        {ai ? (
          <p className="text-sm text-muted">
            {ai.perStep
              ? t('recordings.estimate', {
                  cost: dollars(cost),
                  n: steps.length,
                  limit: dollars(ai.recordingLimit),
                })
              : t('recordings.estimateFree')}
          </p>
        ) : null}
        {ai && cost > ai.left ? (
          <Alert>{t('recordings.estimateOver', { left: dollars(ai.left) })}</Alert>
        ) : null}
        {seen.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">
              {t('recordings.madeFrom', { n: seen.length })}
            </summary>
            <ul className="mt-2 flex flex-col gap-1 text-muted">
              {seen.map((page, i) => (
                <li key={i} className="break-words">
                  {page.title || page.path}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {sessionFor || signedInAt ? (
          <p className="text-sm text-muted">
            {sessionFor
              ? t('recordings.usesSession', { site: sessionFor })
              : t('recordings.staysSignedIn', { site: signedInAt ?? '' })}
          </p>
        ) : null}
        {ai ? null : <Alert tone="error">{t('recordings.notSetUp')}</Alert>}
        {problem ? <Alert tone="error">{t('recordings.planBad')}</Alert> : null}
        <FormMessage state={state} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={busy || !ai}>
            {busy ? t('recordings.starting') : t('recordings.start')}
          </Button>
          <DiscardButton workspaceId={workspaceId} runId={runId} />
        </div>
      </div>
    </form>
  );
}
