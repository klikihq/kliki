'use client';

import { Alert, Button } from '@kliki/ui';
import { useState } from 'react';
import { deleteQuestionAction, questionDoneAction } from '@/actions/assistant';
import { LocalTime } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { listQuestions } from '@/lib/assistant';

type Question = Awaited<ReturnType<typeof listQuestions>>['questions'][number];

/** What visitors asked and were told. Those who wait for a person come first. */
export function Questions({ questions, canDelete }: { questions: Question[]; canDelete: boolean }) {
  const t = useT();
  if (!questions.length)
    return <p className="px-5 py-5 text-sm text-muted sm:px-6">{t('assistant.none')}</p>;
  return (
    <ul className="divide-y divide-line">
      {questions.map((q) => (
        <Item key={q.id} item={q} canDelete={canDelete} />
      ))}
    </ul>
  );
}

function Item({ item, canDelete }: { item: Question; canDelete: boolean }) {
  const t = useT();
  const [state, setState] = useState<ActionState>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  async function run(work: () => Promise<ActionState>) {
    setBusy(true);
    try {
      setState(await work());
    } catch {
      setState({ error: 'common.errorOffline' });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }
  return (
    <li className="px-5 py-4 text-sm sm:px-6">
      <p className="font-medium break-words">{item.question}</p>
      <p className="mt-1 break-words whitespace-pre-wrap text-muted">
        {item.answer ?? t('assistant.unknown')}
      </p>
      <p className="mt-1 text-[13px] text-muted">
        <LocalTime iso={item.createdAt} />
        {item.sources.length ? (
          <> · {t('assistant.from', { sources: item.sources.join(', ') })}</>
        ) : null}
      </p>
      {item.email ? (
        <p className="mt-2 break-words">
          {t('assistant.wants', {
            name: item.name ?? t('assistant.someone'),
            email: item.email,
          })}
        </p>
      ) : null}
      {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {item.email ? (
          item.handled ? (
            <span className="text-muted">{t('assistant.undone')}</span>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => questionDoneAction(item.id))}
            >
              {t('assistant.done')}
            </Button>
          )
        ) : null}
        {canDelete ? (
          asking ? (
            <>
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={() => void run(() => deleteQuestionAction(item.id))}
              >
                {t('assistant.deleteConfirm')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
              {t('assistant.delete')}
            </Button>
          )
        ) : null}
      </div>
    </li>
  );
}
