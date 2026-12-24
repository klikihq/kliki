'use client';

import type { MessageKey } from '@kliki/i18n';
import { COMMENT_MAX } from '@kliki/schema';
import { Alert, Button, cn, Field } from '@kliki/ui';
import { useCallback, useEffect, useState } from 'react';
import {
  addCommentAction,
  deleteCommentAction,
  listCommentsAction,
  resolveCommentAction,
} from '@/actions/storytelling';
import { LocalTime } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import type { CommentView } from '@/lib/comments';
import { Section } from './inspector';

export type Comments = ReturnType<typeof useComments>;

/** The demo's comments. Loaded with the editor, when they change and when someone comes back to the tab. */
export function useComments(demoId: string) {
  const [list, setList] = useState<CommentView[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  const run = useCallback(async (work: ReturnType<typeof listCommentsAction>) => {
    try {
      const result = await work;
      if (result.ok) setList(result.value);
      setError(result.ok ? null : result.error);
      return result.ok;
    } catch {
      setError('common.errorOffline');
      return false;
    }
  }, []);
  const reload = useCallback(() => {
    if (document.visibilityState === 'visible') void run(listCommentsAction(demoId));
  }, [demoId, run]);
  useEffect(() => {
    const load = () => reload();
    load();
    document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, [reload]);
  return { list, error, run, reload };
}

export const openComments = (comments: Comments, place: string) =>
  comments.list.filter((c) => c.place === place && !c.resolved).length;

/** Comments on one step, or on the end screen. */
export function CommentsSection({
  demoId,
  place,
  comments,
}: {
  demoId: string;
  place: string;
  comments: Comments;
}) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const here = comments.list.filter((c) => c.place === place);
  const resolved = here.filter((c) => c.resolved).length;
  const shown = here.filter((c) => showResolved || !c.resolved);

  async function change(work: ReturnType<typeof listCommentsAction>) {
    setBusy(true);
    const ok = await comments.run(work);
    setBusy(false);
    return ok;
  }

  return (
    <Section title={t('comments.title')}>
      {here.length ? null : <p className="text-sm text-muted">{t('comments.intro')}</p>}
      {comments.error ? <Alert tone="error">{t(comments.error)}</Alert> : null}
      {shown.length ? (
        <ul className="flex flex-col gap-3">
          {shown.map((c) => (
            <li
              key={c.id}
              className={cn(
                'rounded-xl border border-line p-3 text-sm',
                c.resolved && 'bg-surface',
              )}
            >
              <p className="text-muted">
                <span className="font-medium text-ink">{c.author ?? t('comments.someone')}</span>{' '}
                <LocalTime iso={c.createdAt} />
              </p>
              <p className="mt-1 break-words whitespace-pre-wrap">{c.body}</p>
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void change(resolveCommentAction(c.id, !c.resolved))}
                >
                  {t(c.resolved ? 'comments.reopen' : 'comments.resolve')}
                </Button>
                {c.canDelete ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void change(deleteCommentAction(c.id))}
                  >
                    {t('comments.delete')}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {resolved ? (
        <button
          type="button"
          className="self-start text-sm underline"
          onClick={() => setShowResolved(!showResolved)}
        >
          {showResolved
            ? t('comments.hideResolved')
            : t('comments.showResolved', { count: resolved })}
        </button>
      ) : null}
      <Field label={t('comments.add')}>
        {(p) => (
          <Textarea
            {...p}
            value={draft}
            maxLength={COMMENT_MAX}
            onChange={(e) => setDraft(e.target.value)}
          />
        )}
      </Field>
      <div>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || !draft.trim()}
          onClick={() =>
            void change(addCommentAction({ demoId, place, body: draft })).then(
              (ok) => ok && setDraft(''),
            )
          }
        >
          {t('comments.send')}
        </Button>
      </div>
    </Section>
  );
}
