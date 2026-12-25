'use client';

import type { MessageKey } from '@kliki/i18n';
import { Alert, Badge, Button, Dialog, DialogContent } from '@kliki/ui';
import Link from 'next/link';
import { useId, useState } from 'react';
import {
  removeAudioAction,
  retryDeletionAction,
  shareVoiceAction,
  withdrawVoiceAction,
} from '@/actions/voices';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { listMyVoices } from '@/lib/voices';

type Mine = Awaited<ReturnType<typeof listMyVoices>>;

/** One voice of the person: who may use it, where it was used, and the way back. */
export function MyVoice({
  workspaceId,
  voice,
  members,
}: {
  workspaceId: string;
  voice: Mine['voices'][number];
  members: Mine['members'];
}) {
  const t = useT();
  const id = useId();
  const [who, setWho] = useState<'me' | 'some' | 'everyone'>(
    voice.everyone ? 'everyone' : voice.sharedWith.length ? 'some' : 'me',
  );
  const [people, setPeople] = useState<string[]>(voice.sharedWith);
  const [keepLeaving, setKeepLeaving] = useState(voice.keepWhenLeaving);
  const [asking, setAsking] = useState(false);
  const [keep, setKeep] = useState(true);
  const [state, setState] = useState<ActionState>({});
  const [busy, setBusy] = useState(false);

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
  const radio = (value: typeof who, label: string) => (
    <label className="flex items-center gap-2">
      <input
        type="radio"
        name={`${id}-who`}
        className="size-4"
        checked={who === value}
        onChange={() => setWho(value)}
      />
      {label}
    </label>
  );
  const withdrawn = voice.status === 'withdrawn';

  return (
    <li className="flex flex-col gap-4 px-5 py-5 text-sm sm:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold break-words">{voice.name}</h3>
        <Badge tone={voice.status === 'ready' ? 'live' : 'plain'}>
          {t(`voices.status.${voice.status}`)}
        </Badge>
      </div>

      {withdrawn ? (
        voice.deletion ? (
          <div className="flex flex-col items-start gap-3">
            <p role="status">
              {voice.deletion.problem
                ? t('voices.deleteProblem', {
                    problem: t(voice.deletion.problem as MessageKey),
                    name: voice.deletion.name,
                  })
                : t('voices.deleting')}
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => retryDeletionAction(voice.id))}
            >
              {t('voices.retry')}
            </Button>
          </div>
        ) : (
          <p role="status">{t('voices.deleted')}</p>
        )
      ) : null}

      {voice.status === 'ready' ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-medium">{t('voices.who')}</legend>
          {radio('me', t('voices.onlyMe'))}
          {members.length ? radio('some', t('voices.some')) : null}
          {who === 'some' ? (
            <div className="ml-6 flex flex-col gap-2">
              {members.map((m) => (
                <label key={m.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={people.includes(m.id)}
                    onChange={(e) =>
                      setPeople(
                        e.target.checked ? [...people, m.id] : people.filter((p) => p !== m.id),
                      )
                    }
                  />
                  {m.name}
                </label>
              ))}
            </div>
          ) : null}
          {radio('everyone', t('voices.everyone'))}
          <label className="mt-2 flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0"
              checked={keepLeaving}
              onChange={(e) => setKeepLeaving(e.target.checked)}
            />
            {t('voices.leave')}
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  shareVoiceAction(voice.id, {
                    everyone: who === 'everyone',
                    sharedWith: who === 'some' ? people : [],
                    keepWhenLeaving: keepLeaving,
                  }),
                )
              }
            >
              {t('voices.shareSave')}
            </Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => setAsking(true)}>
              {t('voices.withdraw')}
            </Button>
          </div>
        </fieldset>
      ) : null}

      <div>
        <h4 className="font-medium">{t('voices.usedIn')}</h4>
        {voice.uses.length ? (
          <ul className="mt-1 flex flex-col gap-1">
            {voice.uses.map((u, i) => {
              const text = t('voices.use', {
                title: u.title ?? t('voices.goneDemo'),
                name: u.by ?? t('voices.someone'),
                count: u.count,
              });
              return (
                <li key={i}>
                  {u.demoId ? (
                    <Link
                      className="underline underline-offset-4"
                      href={`/w/${workspaceId}/demos/${u.demoId}`}
                    >
                      {text}
                    </Link>
                  ) : (
                    text
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 text-muted">{t('voices.unused')}</p>
        )}
      </div>
      {withdrawn && voice.uses.length ? (
        <div>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => removeAudioAction(voice.id))}
          >
            {t('voices.removeAudio')}
          </Button>
        </div>
      ) : null}
      {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
      {state.success ? <Alert tone="success">{t(state.success)}</Alert> : null}

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent title={t('voices.withdrawTitle')} closeLabel={t('common.close')}>
          <div className="flex flex-col gap-4 text-sm">
            <p>{t('voices.withdrawBody')}</p>
            {[true, false].map((value) => (
              <label key={String(value)} className="flex items-start gap-2">
                <input
                  type="radio"
                  name={`${id}-keep`}
                  className="mt-0.5 size-4 shrink-0"
                  checked={keep === value}
                  onChange={() => setKeep(value)}
                />
                {t(value ? 'voices.keep' : 'voices.lose')}
              </label>
            ))}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAsking(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void run(() => withdrawVoiceAction(voice.id, keep))}
              >
                {t('voices.withdrawYes')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </li>
  );
}
