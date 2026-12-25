'use client';

import type { MessageKey } from '@kliki/i18n';
import { DEMO_LIMITS, type Video } from '@kliki/schema';
import { Alert, Button, Dialog, DialogContent, RecordIcon, Select, UploadIcon } from '@kliki/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import {
  canRecordCamera,
  canRecordScreen,
  clock,
  FilmError,
  makeFilm,
  partsOf,
  record,
  SHORTEST_PART,
  stills,
  uploadFilm,
  type Film,
  type PartKind,
  type Recording,
  type RecordWhat,
} from './film';
import { uploadImage, UploadError } from './upload';
import type { SignedImage } from './use-demo-doc';

export type FilmPart = { image: SignedImage; video: Video | null };

type Stage =
  | { name: 'choose' }
  | { name: 'recording'; recording: Recording }
  | { name: 'working'; label: MessageKey; part: number }
  | { name: 'cut'; film: Film; src: string };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demoId: string;
  /** One clip for a step that exists, instead of steps cut from the film. */
  single?: boolean;
  /** Called with every finished part, in order. */
  onPart: (part: FilmPart) => void;
};

/** Records or reads a film, and makes steps of it. */
export function FilmDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        size="lg"
        title={t(props.single ? 'film.titleOne' : 'film.title')}
        closeLabel={t('common.close')}
        // A click beside it must not throw a recording away.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <FilmWork {...props} />
      </DialogContent>
    </Dialog>
  );
}

function FilmWork({ demoId, single, onPart, onOpenChange }: Props) {
  const t = useT();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const work = useRef<AbortController | null>(null);
  const active = useRef<Recording | null>(null);
  const address = useRef<string | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'choose' });
  const [error, setError] = useState<MessageKey | null>(null);
  const [what, setWhat] = useState<RecordWhat>({ screen: true, camera: false, microphone: false });
  const [seconds, setSeconds] = useState(0);
  const [moments, setMoments] = useState<number[]>([]);
  const [kinds, setKinds] = useState<ReadonlyMap<number, PartKind>>(new Map());

  // Closing the dialog lets go of the screen, the camera and all work.
  useEffect(() => {
    const controller = new AbortController();
    work.current = controller;
    return () => {
      controller.abort();
      active.current?.cancel();
      if (address.current) URL.revokeObjectURL(address.current);
    };
  }, []);

  const recording = stage.name === 'recording' ? stage.recording : null;
  useEffect(() => {
    if (!recording) return;
    const began = Date.now();
    const timer = setInterval(() => {
      const now = (Date.now() - began) / 1000;
      setSeconds(Math.floor(now));
      if (now >= DEMO_LIMITS.videoSeconds) recording.stop();
    }, 250);
    return () => clearInterval(timer);
  }, [recording]);

  function fail(e: unknown, back: Stage) {
    if (work.current?.signal.aborted) return;
    setError(e instanceof FilmError || e instanceof UploadError ? e.key : 'common.errorGeneric');
    setStage(back);
  }

  async function prepare(source: Blob, face: Blob | null = null) {
    const signal = work.current!.signal;
    setError(null);
    const show = (part: number) =>
      setStage({ name: 'working', label: 'film.preparing', part: Math.round(part * 100) });
    show(0);
    try {
      const film = await makeFilm(source, { face, signal, onProgress: show });
      if (signal.aborted) return;
      address.current = URL.createObjectURL(film.blob);
      setMoments([]);
      setKinds(new Map());
      setStage({ name: 'cut', film, src: address.current });
    } catch (e) {
      fail(e, { name: 'choose' });
    }
  }

  async function startRecording() {
    setError(null);
    try {
      const next = await record(what);
      if (work.current?.signal.aborted) return next.cancel();
      active.current = next;
      setSeconds(0);
      setStage({ name: 'recording', recording: next });
      const made = await next.done;
      active.current = null;
      if (made && !work.current?.signal.aborted) await prepare(made.main, made.face);
    } catch (e) {
      fail(e, { name: 'choose' });
    }
  }

  async function save(cut: Extract<Stage, { name: 'cut' }>) {
    const signal = work.current!.signal;
    const parts = partsOf(cut.film.seconds, moments, kinds).filter((p) => p.kind !== 'none');
    setError(null);
    const begun = [...parts];
    try {
      for (const [i, part] of parts.entries()) {
        const show = (done: number) =>
          setStage({
            name: 'working',
            label: 'film.saving',
            part: Math.round(((i + done) / parts.length) * 100),
          });
        show(0);
        // The film as it is needs no second round.
        const whole = part.start === 0 && part.end === cut.film.seconds;
        const film =
          part.kind === 'picture'
            ? null
            : whole
              ? cut.film
              : await makeFilm(cut.film.blob, {
                  start: part.start,
                  end: part.end,
                  signal,
                  onProgress: (done) => show(done * 0.7),
                });
        // The picture of a step is the last moment of its part.
        const [still] = await stills(film?.blob ?? cut.film.blob, [
          film ? film.seconds : part.end - 0.02,
        ]);
        signal.throwIfAborted();
        const image = await uploadImage(demoId, still!);
        const stored = film && (await uploadFilm(demoId, film.blob));
        signal.throwIfAborted();
        onPart({
          image,
          video: stored && {
            assetId: stored.id,
            seconds: stored.seconds,
            width: stored.width,
            height: stored.height,
            sound: stored.sound,
            text: '',
          },
        });
        begun.shift();
      }
      onOpenChange(false);
    } catch (e) {
      // What is already a step is not made again.
      if (begun.length < parts.length)
        setKinds(
          new Map(
            partsOf(cut.film.seconds, moments, kinds).map((p) => [
              p.start,
              begun.some((b) => b.start === p.start) ? p.kind : 'none',
            ]),
          ),
        );
      fail(e, cut);
    }
  }

  const alert = error ? <Alert tone="error">{t(error)}</Alert> : null;

  if (stage.name === 'recording')
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm">
          {t('film.recording')}
        </p>
        <p className="text-3xl font-semibold tabular-nums">{clock(seconds).slice(0, -2)}</p>
        <div>
          <Button variant="danger" onClick={() => stage.recording.stop()}>
            {t('film.stop')}
          </Button>
        </div>
      </div>
    );

  if (stage.name === 'working')
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-sm">
          {t(stage.label)}
        </p>
        <progress
          className="h-2 w-full accent-ink"
          max={100}
          value={stage.part}
          aria-label={t(stage.label)}
        />
        <p className="text-sm text-muted">{t('film.keepOpen')}</p>
      </div>
    );

  if (stage.name === 'cut') {
    const parts = partsOf(stage.film.seconds, moments, kinds);
    const chosen = parts.filter((p) => p.kind !== 'none').length;
    return (
      <div className="flex flex-col gap-4">
        {alert}
        <video
          ref={player}
          src={stage.src}
          controls
          playsInline
          aria-label={t('film.preview')}
          className="max-h-[45dvh] w-full rounded-xl bg-surface"
        />
        {single ? null : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const at = Math.round((player.current?.currentTime ?? 0) * 100) / 100;
                  if (partsOf(stage.film.seconds, [...moments, at]).length === parts.length)
                    setError('film.tooClose');
                  else {
                    setError(null);
                    setMoments([...moments, at]);
                  }
                }}
              >
                {t('film.cutHere')}
              </Button>
              <p className="flex-1 text-sm text-muted">{t('film.cutHint')}</p>
            </div>
            <ul className="flex flex-col gap-2" aria-label={t('film.parts')}>
              {parts.map((part, i) => (
                <li key={part.start} className="flex flex-wrap items-center gap-2 text-sm">
                  <button
                    type="button"
                    className="min-h-9 flex-1 text-left tabular-nums hover:underline"
                    onClick={() => {
                      if (player.current) player.current.currentTime = part.start;
                    }}
                  >
                    {t('film.part', {
                      n: i + 1,
                      from: clock(part.start),
                      to: clock(part.end),
                    })}
                  </button>
                  <Select
                    aria-label={t('film.partAs', { n: i + 1 })}
                    className="w-auto"
                    value={part.kind}
                    onChange={(e) =>
                      setKinds(new Map(kinds).set(part.start, e.target.value as PartKind))
                    }
                  >
                    <option value="clip">{t('film.asClip')}</option>
                    <option value="picture">{t('film.asPicture')}</option>
                    <option value="none">{t('film.asNone')}</option>
                  </Select>
                  {i ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setMoments(moments.filter((m) => m !== part.start))}
                    >
                      {t('film.join')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="text-sm text-muted">{t('film.private')}</p>
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              if (address.current) URL.revokeObjectURL(address.current);
              address.current = null;
              setError(null);
              setStage({ name: 'choose' });
            }}
          >
            {t('film.other')}
          </Button>
          <Button disabled={!chosen} onClick={() => void save(stage)}>
            {single ? t('film.use') : t('film.make', { count: chosen })}
          </Button>
        </div>
      </div>
    );
  }

  const box = (key: keyof RecordWhat, label: MessageKey, usable: boolean) => (
    <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-${key}`}>
      <input
        id={`${id}-${key}`}
        type="checkbox"
        className="size-4"
        checked={what[key]}
        disabled={!usable}
        onChange={(e) => setWhat({ ...what, [key]: e.target.checked })}
      />
      {t(label)}
    </label>
  );
  const screen = canRecordScreen();
  const camera = canRecordCamera();
  return (
    <div className="flex flex-col gap-5">
      {alert}
      <p className="text-sm text-muted">
        {t('film.intro', { minutes: DEMO_LIMITS.videoSeconds / 60, shortest: SHORTEST_PART })}
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t('film.record')}</legend>
        {screen || camera ? (
          <>
            {box('screen', 'film.screen', screen)}
            {box('camera', 'film.camera', camera)}
            {box('microphone', 'film.microphone', camera)}
            <div className="mt-2">
              <Button
                disabled={!((what.screen && screen) || what.camera)}
                onClick={() => void startRecording()}
              >
                <RecordIcon />
                {t('film.start')}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">{t('film.cantRecord')}</p>
        )}
      </fieldset>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('film.file')}</h3>
        <p className="text-sm text-muted">{t('film.fileHint')}</p>
        <input
          ref={input}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void prepare(file);
          }}
        />
        <div>
          <Button variant="secondary" onClick={() => input.current?.click()}>
            <UploadIcon />
            {t('film.choose')}
          </Button>
        </div>
      </div>
    </div>
  );
}
