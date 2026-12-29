'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Board, StepAbout } from '@kliki/studio';
import { BOARD_LIMITS } from '@kliki/studio/board';
import { Alert, Button, Field, SparkIcon, Textarea } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { DemoFacts } from './material';

/** What the AI director answers. */
export type Directing = {
  board: Board;
  openings: { text: string; voice: string }[];
  missing: string[];
};

/** What can be pointed at on the screens, so AI only names parts that are really there. */
export const foundOn = (facts: DemoFacts, steps: StepAbout[]) =>
  steps.flatMap((s) => {
    const found = facts.found(s.id) ?? { groups: [], places: [] };
    if (!s.types && !found.groups.length && !found.places.length) return [];
    const names = new Set<string>();
    const parts = found.places.filter((p) => {
      if (!p.name || names.has(p.name)) return false;
      names.add(p.name);
      return true;
    });
    return [
      {
        step: s.id,
        groups: found.groups.slice(0, 6).map((g) => g.slice(0, BOARD_LIMITS.cards)),
        parts: parts.slice(0, 40),
        types: s.types,
      },
    ];
  });

/** Asks for a storyboard, or for a change of one. */
export async function direct(
  demoId: string,
  what: 'new' | 'change',
  body: object,
  signal: AbortSignal,
): Promise<Directing | { problem: MessageKey } | null> {
  try {
    const response = await fetch(
      `/api/demos/${demoId}/storyboard${what === 'change' ? '?change' : ''}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      },
    );
    const answer = (await response.json()) as Directing & { error?: string; message?: MessageKey };
    return response.ok ? answer : { problem: answer.message ?? apiErrorMessage(answer.error) };
  } catch {
    return signal.aborted ? null : { problem: 'common.errorOffline' };
  }
}

/** Resolves with what went wrong, or null. */
export type Ask = (
  instruction: string,
  scene: string | null,
  signal: AbortSignal,
  /** Another storyboard than the one that is shown. */
  from?: Board,
) => Promise<MessageKey | null>;

/** A field to tell AI what to change: in the whole video, or in one scene. */
export function AskBox({
  scene = null,
  recipient,
  onAsk,
}: {
  scene?: string | null;
  recipient: string;
  onAsk: Ask;
}) {
  const t = useT();
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function ask() {
    const stop = new AbortController();
    running.current = stop;
    setBusy(true);
    setError(null);
    const problem = await onAsk(words.trim(), scene, stop.signal);
    if (!stop.signal.aborted && !problem) setWords('');
    setError(problem);
    setBusy(false);
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-lg bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (words.trim() && !busy) void ask();
      }}
    >
      <Field
        label={t(scene ? 'video.ask.scene' : 'video.ask.whole')}
        hint={t(scene ? 'video.ask.sceneHint' : 'video.ask.wholeHint', { recipient })}
      >
        {(p) => (
          <Textarea
            {...p}
            rows={2}
            maxLength={1000}
            disabled={busy}
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
        )}
      </Field>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <div className="flex items-center gap-3">
        {busy ? (
          <Button size="sm" variant="secondary" onClick={() => running.current?.abort()}>
            {t('common.cancel')}
          </Button>
        ) : (
          <Button type="submit" size="sm" variant="secondary" disabled={!words.trim()}>
            <SparkIcon />
            {t('video.ask.go')}
          </Button>
        )}
        <span role="status" className="text-sm text-muted">
          {busy ? t('video.ask.working') : ''}
        </span>
      </div>
    </form>
  );
}
