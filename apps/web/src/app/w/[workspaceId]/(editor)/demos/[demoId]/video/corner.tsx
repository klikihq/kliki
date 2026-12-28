'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Moving, Stereo } from '@kliki/studio';
import { Alert, Button, Field, Input } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { canRecordCamera, FilmError, record, walk, type Recording } from '../film';
import { soundOf } from '../exports/source';

/** Somebody who talks in the corner. Only this browser has it. */
export type OwnCamera = {
  name: string;
  seconds: number;
  open: () => Promise<Moving>;
  sound: Stereo | null;
};

const BYTES = 300 * 1024 * 1024;

export async function cameraFrom(file: Blob, name: string): Promise<OwnCamera> {
  if (file.size > BYTES) throw new FilmError('video.corner.tooBig');
  const m = await import('mediabunny');
  const open = async () => {
    const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    if (!track || !(await track.canDecode())) {
      input.dispose();
      throw new FilmError('film.unreadable');
    }
    return { input, track, seconds: await input.computeDuration() };
  };
  const first = await open();
  const heard = !!(await first.input.getPrimaryAudioTrack());
  first.input.dispose();
  let sound: Stereo | null = null;
  if (heard) {
    const decoded = await soundOf(new Uint8Array(await file.arrayBuffer())).catch(() => null);
    if (decoded) {
      const left = decoded.getChannelData(0);
      sound = [left, decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left];
    }
  }
  return {
    name,
    seconds: first.seconds,
    sound,
    open: async () => {
      const { input, track, seconds } = await open();
      // Enough for a small circle.
      const wide = Math.min(640, await track.getDisplayWidth());
      const pictures = walk(new m.CanvasSink(track, { poolSize: 4, width: wide }).canvases());
      return {
        // Nobody stands still in the corner when they are done.
        at: async (t) => (t > seconds ? null : pictures.at(t)),
        close: () => {
          pictures.close();
          input.dispose();
        },
      };
    },
  };
}

export function Corner({
  camera,
  onCamera,
}: {
  camera: OwnCamera | null;
  onCamera: (camera: OwnCamera | null) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const running = useRef<Recording | null>(null);
  useEffect(() => () => running.current?.cancel(), []);

  async function take(get: () => Promise<{ file: Blob; name: string } | null>) {
    setBusy(true);
    setError(null);
    try {
      const got = await get();
      if (got) onCamera(await cameraFrom(got.file, got.name));
    } catch (e) {
      setError(e instanceof FilmError ? e.key : 'film.unreadable');
    }
    setBusy(false);
  }
  const film = () =>
    take(async () => {
      const now = await record({ screen: false, camera: true, microphone: true });
      running.current = now;
      setRecording(now);
      const made = await now.done;
      running.current = null;
      setRecording(null);
      return made && { file: made.main, name: t('video.corner.recorded') };
    });

  return (
    <section className="flex flex-col gap-3 border-t border-line pt-4">
      <h2 className="text-sm font-semibold">{t('video.corner.title')}</h2>
      <p className="text-sm text-muted">{t('video.corner.intro')}</p>
      {camera ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 truncate">
            {t('video.corner.chosen', { name: camera.name, n: camera.seconds.toFixed(0) })}
          </span>
          <Button size="sm" variant="secondary" onClick={() => onCamera(null)}>
            {t('video.corner.remove')}
          </Button>
        </div>
      ) : recording ? (
        <Button size="sm" className="self-start" onClick={() => recording.stop()}>
          {t('video.corner.stop')}
        </Button>
      ) : (
        <>
          <Field label={t('video.corner.file')} hint={t('video.corner.fileHint')}>
            {(p) => (
              <Input
                {...p}
                type="file"
                className="py-1.5 pointer-coarse:py-2.5"
                accept="video/*"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void take(async () => ({ file, name: file.name }));
                }}
              />
            )}
          </Field>
          {canRecordCamera() ? (
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              disabled={busy}
              onClick={() => void film()}
            >
              {t('video.corner.record')}
            </Button>
          ) : null}
        </>
      )}
      <p role="status" className="text-sm text-muted empty:hidden">
        {recording ? t('video.corner.recording') : busy ? t('video.corner.reading') : ''}
      </p>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
    </section>
  );
}
