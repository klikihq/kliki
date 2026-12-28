'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  NoStage,
  plan,
  shapes,
  srt,
  subtitles,
  vtt,
  type Board,
  type Facts,
  type Material,
  type Plan,
  type Problem,
  type Still,
} from '@kliki/studio';
import { Alert, Button, Dialog, DialogContent, Field, Select } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import type { VideoLinkInfo } from '@/lib/video-links';
import { Checks } from './checks';
import { Links, publishVideo } from './links';
import { postText } from './post-text';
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

const kinds = ['video', 'pack', 'link', 'languages', 'subtitles', 'loop', 'picture'] as const;
type Kind = (typeof kinds)[number];
const steps = Object.keys(qualities) as Quality[];
export type Target = { person: Person; logo: File | null };
/** The same video in another language. */
export type Version = {
  name: string;
  open: (signal: AbortSignal) => Promise<{
    title: string;
    board: Board;
    facts: Facts;
    rtl: boolean;
    material: Material;
  }>;
};
type Shown = Omit<Awaited<ReturnType<Version['open']>>, 'material'>;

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
  demoId: string;
  canPublish: boolean;
  /** Empty for a demo in one language. */
  versions: Version[];
  /** A whole video was made. */
  onMade: () => void;
};

/** Files in one file. */
async function zipped() {
  const { Zip, ZipPassThrough } = await import('fflate');
  const parts: BlobPart[] = [];
  const zip = new Zip((problem, data) => {
    if (problem) throw problem;
    parts.push(data as Uint8Array<ArrayBuffer>);
  });
  return {
    async add(name: string, content: Blob | string) {
      const file = new ZipPassThrough(name);
      zip.add(file);
      const blob = typeof content === 'string' ? new Blob([content]) : content;
      file.push(new Uint8Array(await blob.arrayBuffer()), true);
    },
    done() {
      zip.end();
      return new Blob(parts, { type: 'application/zip' });
    },
  };
}
/** When the first words can be read: good for the picture of a video. */
const best = (timing: Plan) => {
  const [first] = timing.parts;
  return first ? first.from + Math.max(first.words[0] + 1, first.length * 0.7) : 0;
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
  const [links, setLinks] = useState<VideoLinkInfo[]>([]);
  const possible: Record<Kind, boolean> = {
    video: true,
    pack: true,
    link: props.canPublish,
    languages: props.versions.length > 1,
    subtitles: board.scenes.some((s) => s.voice?.assetId),
    loop: board.scenes.some((s) => s.kind === 'screen'),
    picture: true,
  };
  /** Kinds that make at least one whole video. */
  const whole = !!many || !['subtitles', 'picture'].includes(kind);
  const timed = (v: Shown) =>
    plan(v.board, v.facts, {
      beat: beatFor(v.board.look, props.sounds.own),
      loop,
      rtl: v.rtl,
    });

  async function one(
    version: Shown,
    material: Material,
    signal: AbortSignal,
    say: (percent: number) => string,
  ) {
    const timing = timed(version);
    const { look } = version.board;
    setPart(0);
    setStatus(t('video.make.sound'));
    // Lets the words appear before the computer is busy.
    await new Promise((r) => setTimeout(r, 30));
    const sound = loop ? null : await soundFor(timing, look, props.sounds);
    signal.throwIfAborted();
    return makeVideo({
      plan: timing,
      look,
      material,
      sound,
      quality,
      title: version.title,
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
      const now: Shown = { title: props.title, board, facts, rtl };
      const ofMany = (i: number, total: number) => (n: number) =>
        t('video.make.makingN', { i: i + 1, total, n });
      if (many) {
        const zip = await zipped();
        const names = fileNames(
          name,
          many.map((m) => m.person),
        );
        for (const [i, { person, logo }] of many.entries()) {
          const material = await props.materialFor(logo ? await stillOf(logo) : null);
          const theirs = { ...now, board: props.boardFor(person) };
          const video = await one(theirs, material, signal, ofMany(i, many.length));
          await zip.add(`${names[i]}.mp4`, video);
        }
        saveFile(zip.done(), `${name} - ${t('video.people.zipName')}.zip`);
      } else if (kind === 'languages') {
        const zip = await zipped();
        for (const [i, version] of props.versions.entries()) {
          const { material, ...theirs } = await version.open(signal);
          const video = await one(theirs, material, signal, ofMany(i, props.versions.length));
          const file = `${name} - ${version.name}`;
          await zip.add(`${file}.mp4`, video);
          const said = subtitles(timed(theirs));
          if (said.length) await zip.add(`${file}.srt`, srt(said));
        }
        saveFile(zip.done(), `${name} - ${t('video.make.languagesName')}.zip`);
      } else if (kind === 'subtitles') {
        const file = new Blob([srt(subtitles(timed(now)))], { type: 'application/x-subrip' });
        saveFile(file, `${name}.srt`);
      } else {
        const material = await props.materialFor();
        if (kind === 'picture') {
          saveFile(await makePicture(timed(now), board.look, material, props.now()), `${name}.jpg`);
        } else if (kind === 'pack') {
          const zip = await zipped();
          for (const [i, shape] of shapes.entries()) {
            const look = { ...board.look, shape };
            const version = { ...now, board: { ...board, look } };
            const timing = timed(version);
            const video = await one(version, material, signal, ofMany(i, shapes.length));
            await zip.add(`${name} - ${shape}.mp4`, video);
            const picture = await makePicture(timing, look, material, best(timing));
            await zip.add(`${name} - ${shape}.jpg`, picture);
          }
          const said = subtitles(timed(now));
          if (said.length) await zip.add(`${name}.srt`, srt(said));
          await zip.add(`${name} - ${t('video.make.postName')}.txt`, postText(board));
          saveFile(zip.done(), `${name} - ${t('video.make.packName')}.zip`);
        } else {
          const video = await one(now, material, signal, (n) => t('video.make.making', { n }));
          signal.throwIfAborted();
          if (kind === 'link') {
            setStatus(t('video.links.uploading'));
            const timing = timed(now);
            const poster = await makePicture(timing, board.look, material, best(timing));
            const said = subtitles(timing);
            const about = {
              title: props.title || name,
              subtitles: said.length ? vtt(said) : '',
              sounds: [...new Set(timing.voices.map((v) => v.assetId))],
            };
            const link = await publishVideo(props.demoId, video, poster, about, signal);
            setLinks((all) => [link, ...all]);
          } else saveFile(video, `${name}${loop ? '-loop' : ''}.mp4`);
        }
      }
      if (whole && !loop) props.onMade();
      if (!many && kind === 'link') setStatus(t('video.links.done'));
      else setStatus(t('video.make.done'));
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
                <option key={k} value={k} disabled={!possible[k]}>
                  {t(`video.make.kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {whole ? (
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
      {busy || !whole ? null : (
        <Checks board={board} problems={props.problems} onFix={props.onFix} onShow={props.onShow} />
      )}
      {props.unspoken && whole && !loop ? (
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
          {t(kind === 'link' && !many ? 'video.links.go' : 'video.make.go')}
        </Button>
      )}
      {!many && kind === 'link' ? <Links demoId={props.demoId} made={links} /> : null}
    </div>
  );
}
