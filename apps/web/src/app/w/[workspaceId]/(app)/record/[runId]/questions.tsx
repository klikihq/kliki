'use client';

import { Button, Field, Input } from '@kliki/ui';
import { useState } from 'react';
import { answerAction } from '@/actions/recordings';
import { FormMessage } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import { DiscardButton } from './discard-button';
import { useAction } from './use-action';

export function Questions({
  workspaceId,
  runId,
  questions,
}: {
  workspaceId: string;
  runId: string;
  questions: string[];
}) {
  const t = useT();
  const { state, busy, run } = useAction();
  const [answers, setAnswers] = useState(() => questions.map(() => ''));
  return (
    <form
      className="mt-6 flex max-w-xl flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => answerAction(runId, answers));
      }}
    >
      {questions.map((question, i) => (
        <Field key={i} label={question}>
          {(p) => (
            <Input
              {...p}
              maxLength={500}
              placeholder={t('recordings.answerPlaceholder')}
              value={answers[i]}
              onChange={(e) => setAnswers(answers.map((a, n) => (n === i ? e.target.value : a)))}
            />
          )}
        </Field>
      ))}
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? t('recordings.planning') : t('recordings.sendAnswers')}
        </Button>
        <DiscardButton workspaceId={workspaceId} runId={runId} />
      </div>
    </form>
  );
}
