'use client';

import type { MessageKey } from '@kliki/i18n';
import { fillVariables, fingerprint, type Sound } from '@kliki/schema';
import { findBeat, tracks, type Board, type Scene } from '@kliki/studio';
import { Alert, Button, buttonVariants, Field, Input, Select, SoundIcon } from '@kliki/ui';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { SpeechOptions } from '@/lib/speech';
import { FilmError } from '../film';
import { Corner, type OwnCamera } from './corner';
import type { OwnMusic } from './make';
import { musicFrom } from './material';

type Props = {
  board: Board;
  demoId: string;
  workspaceId: string;
  /** Code of the language the video is in. */
  lang: string;
  /** Values of names in the texts, for speaking. */
  fallbacks: Record<string, string>;
  own: OwnMusic | null;
  camera: OwnCamera | null;
  onCamera: (camera: OwnCamera | null) => void;
  /** Which recordings are still there. */
  sounds: Record<string, boolean>;
  canManageSpeech: boolean;
  onOwn: (own: OwnMusic | null) => void;
  onLook: (look: Board['look']) => void;
  /** Recordings by scene. */
  onSpoken: (spoken: Map<string, NonNullable<Scene['voice']>>, ai: boolean) => void;
};

/** Scenes whose words were never spoken, or were changed since. */
export const unspoken = (board: Board, sounds: Record<string, boolean>): Scene[] =>
  board.scenes.filter((s) => {
    const words = s.voice?.text.trim();
    if (!words) return false;
    const { assetId, from } = s.voice!;
    return !assetId || !(assetId in sounds) || from !== fingerprint(words);
  });

export function SoundTab(props: Props) {
  const t = useT();
  const { board, own, onOwn, onLook } = props;
  const { look } = board;
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [reading, setReading] = useState(false);
  const mine = !!own || choosing;

  async function take(file: File) {
    setError(null);
    setReading(true);
    try {
      const sound = await musicFrom(file);
      onOwn({ name: file.name, sound, beat: findBeat(sound) });
    } catch (e) {
      setError(e instanceof FilmError ? e.key : 'video.errors.music');
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Field label={t('video.sound.music')} hint={t('video.sound.musicHint')}>
        {(p) => (
          <Select
            {...p}
            value={mine ? 'own' : look.track}
            onChange={(e) => {
              const track = tracks.find((x) => x === e.target.value);
              setChoosing(!track);
              if (!track) return;
              onOwn(null);
              onLook({ ...look, track });
            }}
          >
            {tracks.map((x) => (
              <option key={x} value={x}>
                {t(`video.sound.tracks.${x}`)}
              </option>
            ))}
            <option value="own">{t('video.sound.tracks.own')}</option>
          </Select>
        )}
      </Field>
      {mine ? (
        <Field label={t('video.sound.file')} hint={t('video.sound.fileHint')}>
          {(p) => (
            <Input
              {...p}
              type="file"
              className="py-1.5 pointer-coarse:py-2.5"
              accept="audio/*"
              disabled={reading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void take(file);
              }}
            />
          )}
        </Field>
      ) : null}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      {own ? (
        <p role="status" className="text-sm text-muted">
          {t('video.sound.chosen', { name: own.name })} {own.beat ? '' : t('video.sound.noBeat')}
        </p>
      ) : null}
      <label className="flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11">
        <input
          type="checkbox"
          className="size-4"
          checked={look.effects}
          onChange={(e) => onLook({ ...look, effects: e.target.checked })}
        />
        {t('video.sound.effects')}
      </label>
      <section className="flex flex-col gap-3 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">{t('video.sound.voice')}</h3>
        <Voices {...props} />
      </section>
      <Corner camera={props.camera} onCamera={props.onCamera} />
    </div>
  );
}

/** Shared with the voiceover of the demo, so both speak with one voice. */
const memoryOf = (workspaceId: string) => `kliki:voice:${workspaceId}`;

function Voices({
  board,
  demoId,
  workspaceId,
  lang,
  fallbacks,
  sounds,
  canManageSpeech,
  onSpoken,
}: Props) {
  const t = useT();
  const [options, setOptions] = useState<SpeechOptions | null | undefined>(undefined);
  const [voice, setVoice] = useState('');
  const [working, setWorking] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const running = useRef<AbortController | null>(null);
  // Speaking takes a while, and the storyboard may have changed by then.
  const latest = useRef(onSpoken);
  useEffect(() => {
    latest.current = onSpoken;
  }, [onSpoken]);
  useEffect(() => {
    let live = true;
    fetch(`/api/demos/${demoId}/speech`)
      .then(async (r) => {
        if (!r.ok) throw new Error('speech');
        const { options } = (await r.json()) as { options: SpeechOptions | null };
        if (!live) return;
        let last = '';
        try {
          last = localStorage.getItem(memoryOf(workspaceId)) ?? '';
        } catch {
          // Only a convenience.
        }
        const { voices = [] } = options ?? {};
        setVoice(voices.some((v) => v.id === last) ? last : (voices[0]?.id ?? ''));
        setOptions(options);
      })
      .catch(() => live && setError('narration.failed'));
    return () => {
      live = false;
      running.current?.abort();
    };
  }, [demoId, workspaceId]);

  const open = unspoken(board, sounds);
  const gone = open.filter((s) => s.voice?.assetId && !(s.voice.assetId in sounds)).length;
  const some = board.scenes.some((s) => s.voice?.text.trim());

  async function speak() {
    const stop = new AbortController();
    running.current = stop;
    setError(null);
    setWorking({ done: 0, total: open.length });
    const spoken = new Map<string, NonNullable<Scene['voice']>>();
    for (const [i, scene] of open.entries()) {
      const words = scene.voice!.text.trim();
      try {
        const response = await fetch(`/api/demos/${demoId}/speech`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: fillVariables(words, fallbacks), lang, voice, speed: 1 }),
          signal: stop.signal,
        });
        const answer = (await response.json()) as Sound & { error?: string; message?: MessageKey };
        if (!response.ok) {
          setError(answer.message ?? apiErrorMessage(answer.error));
          break;
        }
        spoken.set(scene.id, {
          text: scene.voice!.text,
          assetId: answer.assetId,
          seconds: answer.seconds,
          from: fingerprint(words),
        });
      } catch {
        if (!stop.signal.aborted) setError('common.errorOffline');
        break;
      }
      setWorking({ done: i + 1, total: open.length });
    }
    running.current = null;
    setWorking(null);
    // What came before a problem was paid for, so it is used.
    if (spoken.size) latest.current(spoken, true);
  }

  if (options === undefined)
    return error ? (
      <Alert tone="error">{t(error)}</Alert>
    ) : (
      <p role="status" className="text-sm text-muted">
        {t('narration.loading')}
      </p>
    );
  if (options === null)
    return (
      <div className="flex flex-col items-start gap-3 text-sm">
        <p>{t('speech.errors.notSetUp')}</p>
        {canManageSpeech ? (
          <Link
            href={`/w/${workspaceId}/settings/speech`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            {t('narration.setUp')}
          </Link>
        ) : (
          <p className="text-muted">{t('narration.askAdmin')}</p>
        )}
      </div>
    );
  const letters = open.reduce((n, s) => n + s.voice!.text.trim().length, 0);
  return (
    <>
      <p className="text-sm text-muted">{t('narration.intro', { recipient: options.recipient })}</p>
      {options.problem ? <Alert tone="error">{t(options.problem)}</Alert> : null}
      <Field label={t('narration.voice')}>
        {(p) => (
          <Select
            {...p}
            value={voice}
            disabled={!!working}
            onChange={(e) => {
              setVoice(e.target.value);
              try {
                localStorage.setItem(memoryOf(workspaceId), e.target.value);
              } catch {
                // Only a convenience.
              }
            }}
          >
            {options.voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.about ? `${v.name} (${v.about})` : v.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {gone ? <Alert tone="info">{t('video.sound.removed', { count: gone })}</Alert> : null}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm text-muted">
        {working
          ? t('video.sound.working', working)
          : !some
            ? t('video.sound.voiceNone')
            : open.length
              ? t('video.sound.count', { count: letters.toLocaleString('en') })
              : t('video.sound.spoken')}
      </p>
      {working ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => running.current?.abort()}
        >
          {t('narration.stop')}
        </Button>
      ) : open.length ? (
        <Button size="sm" className="self-start" disabled={!voice} onClick={() => void speak()}>
          <SoundIcon />
          {open.length === 1
            ? t('video.sound.speakOne')
            : t('video.sound.speak', { count: open.length })}
        </Button>
      ) : null}
    </>
  );
}
