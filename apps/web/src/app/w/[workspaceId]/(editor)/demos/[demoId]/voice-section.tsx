'use client';

import { setVoice, type DraftStep, type Y } from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import { DEMO_LIMITS, fingerprint } from '@kliki/schema';
import { Alert, Button, Field, RecordIcon, SoundIcon, TrashIcon, UploadIcon } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import { SoundError, soundLink, toWav, uploadSound } from '@/lib/sound';
import { Section } from './inspector';

type Work = 'preparing' | 'uploading' | null;

/** Records or uploads the voiceover of one step, and holds the words that are said. */
export function VoiceSection({
  doc,
  workspaceId,
  demoId,
  step,
  onSpeak,
}: {
  doc: Y.Doc;
  workspaceId: string;
  demoId: string;
  step: DraftStep;
  onSpeak: () => void;
}) {
  const t = useT();
  const { voice } = step;
  const input = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [work, setWork] = useState<Work>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [link, setLink] = useState<{ id: string; src: string | null } | null>(null);

  // Leaving the step ends a recording and lets go of the microphone.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const recording = seconds !== null;
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds((s) => (s === null ? null : s + 1)), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if (seconds !== null && seconds >= DEMO_LIMITS.voiceSeconds) recorder.current?.stop();
  }, [seconds]);

  const assetId = voice?.assetId;
  useEffect(() => {
    if (!assetId || link?.id === assetId) return;
    let live = true;
    void soundLink(workspaceId, assetId).then((src) => {
      if (live && src !== undefined) setLink({ id: assetId, src });
    });
    return () => {
      live = false;
    };
  }, [assetId, link, workspaceId]);

  async function save(sound: Blob) {
    setError(null);
    try {
      setWork('preparing');
      const wav = await toWav(sound);
      setWork('uploading');
      const stored = await uploadSound(demoId, wav);
      setLink({ id: stored.id, src: stored.src });
      setVoice(doc, step.id, {
        assetId: stored.id,
        seconds: stored.seconds,
        text: voice?.text ?? '',
        langs: voice?.langs ?? {},
      });
    } catch (e) {
      setError(e instanceof SoundError ? e.key : 'common.errorGeneric');
    } finally {
      setWork(null);
    }
  }

  async function record() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('voice.unsupported');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const missing = e instanceof DOMException && e.name === 'NotFoundError';
      setError(missing ? 'voice.noMicrophone' : 'voice.denied');
      return;
    }
    if (gone.current) return stream.getTracks().forEach((track) => track.stop());
    const parts: Blob[] = [];
    const media = new MediaRecorder(stream);
    recorder.current = media;
    media.addEventListener('dataavailable', (e) => parts.push(e.data));
    media.addEventListener('stop', () => {
      stream.getTracks().forEach((track) => track.stop());
      if (gone.current) return;
      setSeconds(null);
      void save(new Blob(parts, { type: media.mimeType }));
    });
    media.start();
    setSeconds(0);
  }

  const sound = voice && link?.id === voice.assetId ? link : null;
  const changed = !!voice?.from && voice.from !== fingerprint(voice.text.trim());

  return (
    <Section title={t('voice.title')}>
      {voice ? null : <p className="text-sm text-muted">{t('voice.intro')}</p>}
      {sound && !sound.src ? <Alert tone="info">{t('voice.audioRemoved')}</Alert> : null}
      {sound?.src && !recording ? (
        <audio
          controls
          preload="metadata"
          src={sound.src}
          aria-label={t('voice.listen')}
          className="w-full"
        />
      ) : null}
      <input
        ref={input}
        type="file"
        accept="audio/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void save(file);
        }}
      />
      {recording ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="danger" onClick={() => recorder.current?.stop()}>
            {t('voice.stop')}
          </Button>
          <span className="text-sm tabular-nums">{t('voice.recording', { s: seconds })}</span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!!work} onClick={() => void record()}>
            <RecordIcon />
            {work ? t(`voice.${work}`) : t(voice ? 'voice.again' : 'voice.record')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!!work}
            onClick={() => input.current?.click()}
          >
            <UploadIcon />
            {t('voice.upload')}
          </Button>
          <Button size="sm" variant="secondary" disabled={!!work} onClick={onSpeak}>
            <SoundIcon />
            {t('voice.speak')}
          </Button>
          {voice ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!work}
              onClick={() => setVoice(doc, step.id, null)}
            >
              <TrashIcon />
              {t('voice.remove')}
            </Button>
          ) : null}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {t(error)}
        </p>
      ) : null}
      {voice ? (
        <Field label={t('voice.words')} hint={t('voice.wordsHint')}>
          {(p) => (
            <Textarea
              {...p}
              value={voice.text}
              maxLength={DEMO_LIMITS.voiceText}
              onChange={(e) => setVoice(doc, step.id, { ...voice, text: e.target.value })}
            />
          )}
        </Field>
      ) : null}
      {changed ? <p className="text-sm text-danger">{t('voice.changed')}</p> : null}
    </Section>
  );
}
