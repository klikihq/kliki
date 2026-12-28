'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  NoStage,
  plan,
  type Board,
  type Facts,
  type Material,
  type Problem,
  type Still,
} from '@kliki/studio';
import { Alert, Button, Dialog, DialogContent, Field, Select } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { Checks } from './checks';
import { FilmError } from '../film';
import { fileName, saveFile } from '../save-file';
import {
  beatFor,
  makePicture,
  makeVideo,
  qualities,
  soundFor,
  type Quality,
  type Sounds,
} from './make';
import { stillOf } from './material';
import { fileNames, type Person } from './people';

const kinds = ['video', 'loop', 'picture'] as const;
type Kind = (typeof kinds)[number];
const steps = Object.keys(qualities) as Quality[];
export type Target = { person: Person; logo: File | null };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** null = one video, as it is in the preview. */
  many: Target[] | null;
  board: Board;
  /** The storyboard for a person. */
  boardFor: (person: Person) => Board;
  facts: Facts;
  rtl: boolean;
  sounds: Sounds;
  materialFor: (logo?: Still | null) => Promise<Material>;
  /** Where the player stands. */
  now: () => number;
  unspoken: number;
  problems: Problem[];
  onFix: (board: Board) => void;
  onShow: (scene: string) => void;
};

export function MakeDialog(props: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        // A click beside the window mustn't throw away minutes of work.
        if (!busy || open) props.onOpenChange(open);
      }}
    >
      <DialogContent
        title={
          props.many
            ? t('video.people.makeMany', { count: props.many.length })
            : t('video.make.title')
        }
        closeLabel={t('common.close')}
      >
        <Make {...props} busy={busy} setBusy={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

function Make(props: Props & { busy: boolean; setBusy: (busy: boolean) => void }) {
  const t = useT();
  const { many, board, facts, rtl, busy, setBusy } = props;
  const [kind, setKind] = useState<Kind>('video');
  const [quality, setQuality] = useState<Quality>('standard');
  const [status, setStatus] = useState('');
  const [part, setPart] = useState(0);
  const [error, setError] = useState<MessageKey | null>(null);
  const work = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      work.current?.abort();
      setBusy(false);
    },
    [setBusy],
  );
  useEffect(() => {
    if (!busy) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [busy]);

  const loop = !many && kind === 'loop';
  const canLoop = board.scenes.some((s) => s.kind === 'screen');

  async function one(
    shown: Board,
    material: Material,
    signal: AbortSignal,
    say: (percent: number) => string,
  ) {
    const timing = plan(shown, facts, { beat: beatFor(shown.look, props.sounds.own), loop, rtl });
    setPart(0);
    setStatus(t('video.make.sound'));
    // Lets the words appear before the computer is busy.
    await new Promise((r) => setTimeout(r, 30));
    const sound = loop ? null : await soundFor(timing, shown.look, props.sounds);
    signal.throwIfAborted();
    return makeVideo({
      plan: timing,
      look: shown.look,
      material,
      sound,
      quality,
      title: props.title,
      signal,
      onProgress: (p) => {
        setPart(p);
        setStatus(say(Math.floor(p * 100)));
      },
    });
  }

  async function go() {
    const stop = new AbortController();
    work.current = stop;
    const { signal } = stop;
    setError(null);
    setBusy(true);
    try {
      const name = fileName(props.title);
      if (many) {
        const { Zip, ZipPassThrough } = await import('fflate');
        const parts: BlobPart[] = [];
        const zip = new Zip((problem, data) => {
          if (problem) throw problem;
          parts.push(data as Uint8Array<ArrayBuffer>);
        });
        const names = fileNames(
          name,
          many.map((m) => m.person),
        );
        for (const [i, { person, logo }] of many.entries()) {
          const material = await props.materialFor(logo ? await stillOf(logo) : null);
          const video = await one(props.boardFor(person), material, signal, (n) =>
            t('video.make.makingN', { i: i + 1, total: many.length, n }),
          );
          const file = new ZipPassThrough(`${names[i]}.mp4`);
          zip.add(file);
          file.push(new Uint8Array(await video.arrayBuffer()), true);
        }
        zip.end();
        saveFile(
          new Blob(parts, { type: 'application/zip' }),
          `${name} - ${t('video.people.zipName')}.zip`,
        );
      } else {
        const material = await props.materialFor();
        if (kind === 'picture') {
          const timing = plan(board, facts, { beat: beatFor(board.look, props.sounds.own), rtl });
          saveFile(await makePicture(timing, board.look, material, props.now()), `${name}.jpg`);
        } else {
          const video = await one(board, material, signal, (n) => t('video.make.making', { n }));
          signal.throwIfAborted();
          saveFile(video, `${name}${loop ? '-loop' : ''}.mp4`);
        }
      }
      setStatus(t('video.make.done'));
    } catch (e) {
      setStatus('');
      if (!signal.aborted)
        setError(
          e instanceof FilmError
            ? e.key
            : e instanceof NoStage
              ? 'video.noStage'
              : 'video.errors.failed',
        );
    } finally {
      setBusy(false);
      setPart(0);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {many ? null : (
        <Field label={t('video.make.kind')} hint={t(`video.make.kindHint.${kind}`)}>
          {(p) => (
            <Select
              {...p}
              value={kind}
              disabled={busy}
              onChange={(e) => {
                setKind(kinds.find((k) => k === e.target.value) ?? 'video');
                setStatus('');
              }}
            >
              {kinds.map((k) => (
                <option key={k} value={k} disabled={k === 'loop' && !canLoop}>
                  {t(`video.make.kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {many || kind !== 'picture' ? (
        <>
          <Field label={t('video.make.quality')}>
            {(p) => (
              <Select
                {...p}
                value={quality}
                disabled={busy}
                onChange={(e) => setQuality(steps[e.target.selectedIndex] ?? 'standard')}
              >
                {steps.map((q) => (
                  <option key={q} value={q}>
                    {t(`video.make.qualities.${q}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <p className="text-sm text-muted">{t('video.make.hint')}</p>
        </>
      ) : null}
      {busy || kind === 'picture' ? null : (
        <Checks board={board} problems={props.problems} onFix={props.onFix} onShow={props.onShow} />
      )}
      {props.unspoken && (many || kind === 'video') ? (
        <Alert tone="info">{t('video.make.unspoken', { count: props.unspoken })}</Alert>
      ) : null}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm empty:hidden">
        {status}
      </p>
      {busy ? (
        <progress className="h-2 w-full" value={part} max={1} aria-label={t('video.make.title')} />
      ) : null}
      {busy ? (
        <Button variant="secondary" className="self-end" onClick={() => work.current?.abort()}>
          {t('common.cancel')}
        </Button>
      ) : (
        <Button className="self-end" onClick={() => void go()}>
          {t('video.make.go')}
        </Button>
      )}
    </div>
  );
}
