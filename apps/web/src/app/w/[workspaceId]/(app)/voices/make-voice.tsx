'use client';

import type { MessageKey } from '@kliki/i18n';
import { languageName } from '@kliki/schema';
import { Alert, Button, Field, Input, RecordIcon, Select } from '@kliki/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { startReadingAction } from '@/actions/voices';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import { SoundError, toWav } from '@/lib/sound';

/** Agree, read what is shown, send. There is no way to choose a file here, on purpose. */
export function MakeVoice({
  workspaceId,
  consent,
  recipient,
  name: person,
  langs,
}: {
  workspaceId: string;
  consent: string;
  recipient: string;
  name: string;
  langs: string[];
}) {
  const t = useT();
  const id = useId();
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(person);
  const [lang, setLang] = useState(langs[0]!);
  const [keep, setKeep] = useState(false);
  const [reading, setReading] = useState<{ id: string; text: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [sound, setSound] = useState<{ wav: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [made, setMade] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => () => void (sound && URL.revokeObjectURL(sound.url)), [sound]);

  async function start() {
    setBusy(true);
    setError(null);
    setMade(false);
    setSound(null);
    try {
      const answer = await startReadingAction(workspaceId, lang);
      if (answer.reading) setReading(answer.reading);
      else setError(answer.error ?? 'common.errorGeneric');
    } catch {
      setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
  }

  async function record() {
    setError(null);
    setSound(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
      return setError('voice.unsupported');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const missing = e instanceof DOMException && e.name === 'NotFoundError';
      return setError(missing ? 'voice.noMicrophone' : 'voice.denied');
    }
    if (gone.current) return stream.getTracks().forEach((track) => track.stop());
    const parts: Blob[] = [];
    const media = new MediaRecorder(stream);
    recorder.current = media;
    media.addEventListener('dataavailable', (e) => parts.push(e.data));
    media.addEventListener('stop', () => {
      stream.getTracks().forEach((track) => track.stop());
      if (gone.current) return;
      setRecording(false);
      toWav(new Blob(parts, { type: media.mimeType })).then(
        (wav) => setSound({ wav, url: URL.createObjectURL(wav) }),
        (e: unknown) => setError(e instanceof SoundError ? e.key : 'common.errorGeneric'),
      );
    });
    media.start();
    setRecording(true);
  }

  async function send() {
    if (!sound || !reading) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set(
      'about',
      JSON.stringify({ readingId: reading.id, name, consent: agreed, keepWhenLeaving: keep }),
    );
    form.set('recording', sound.wav);
    try {
      const response = await fetch(`/api/w/${workspaceId}/voices`, { method: 'POST', body: form });
      const answer = (await response.json()) as { message?: MessageKey; error?: string };
      // These sentences are used up either way.
      setReading(null);
      setSound(null);
      if (response.ok) {
        setMade(true);
        router.refresh();
      } else setError(answer.message ?? apiErrorMessage(answer.error));
    } catch {
      setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-line p-6">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t('voices.make')}
      </h2>
      <div className="mt-4 flex flex-col gap-4">
        {reading ? (
          <>
            <h3 className="font-medium">{t('voices.read')}</h3>
            <p className="text-sm text-muted">{t('voices.readHint')}</p>
            <p
              data-testid="reading"
              lang={lang}
              className="rounded-xl bg-surface p-5 text-lg leading-relaxed"
            >
              {reading.text}
            </p>
            {sound && !recording ? (
              <audio controls src={sound.url} aria-label={t('voices.listen')} className="w-full" />
            ) : null}
            <div className="flex flex-wrap gap-2">
              {recording ? (
                <Button variant="danger" onClick={() => recorder.current?.stop()}>
                  {t('voices.stop')}
                </Button>
              ) : (
                <>
                  {sound ? (
                    <Button disabled={busy} onClick={() => void send()}>
                      {t('voices.send')}
                    </Button>
                  ) : null}
                  <Button
                    variant={sound ? 'secondary' : 'primary'}
                    disabled={busy}
                    onClick={() => void record()}
                  >
                    <RecordIcon />
                    {t(sound ? 'voices.again' : 'voices.record')}
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={() => setReading(null)}>
                    {t('voices.cancel')}
                  </Button>
                </>
              )}
            </div>
            {busy ? (
              <p role="status" className="text-sm">
                {t('voices.working')}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <h3 className="font-medium">{t('voices.consentTitle')}</h3>
            <p className="rounded-xl bg-surface p-5 leading-relaxed">{consent}</p>
            <p className="text-sm">{t('voices.notOthers')}</p>
            <p className="text-sm text-muted">{t('voices.notStored', { recipient })}</p>
            <label htmlFor={`${id}-agree`} className="flex items-center gap-2 font-medium">
              <input
                id={`${id}-agree`}
                type="checkbox"
                className="size-4"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              {t('voices.agree')}
            </label>
            <Field label={t('voices.name')} className="max-w-sm">
              {(p) => (
                <Input
                  {...p}
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label={t('voices.lang')} className="max-w-sm">
              {(p) => (
                <Select {...p} value={lang} onChange={(e) => setLang(e.target.value)}>
                  {langs.map((l) => (
                    <option key={l} value={l}>
                      {languageName(l)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <label htmlFor={`${id}-keep`} className="flex items-start gap-2 text-sm">
              <input
                id={`${id}-keep`}
                type="checkbox"
                className="mt-0.5 size-4 shrink-0"
                checked={keep}
                onChange={(e) => setKeep(e.target.checked)}
              />
              {t('voices.leave')}
            </label>
            <div>
              <Button disabled={!agreed || !name.trim() || busy} onClick={() => void start()}>
                {t('voices.start')}
              </Button>
            </div>
          </>
        )}
        {error ? <Alert tone="error">{t(error)}</Alert> : null}
        {made ? <Alert tone="success">{t('voices.made')}</Alert> : null}
      </div>
    </section>
  );
}
