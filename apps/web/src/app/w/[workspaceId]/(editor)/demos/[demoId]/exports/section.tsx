'use client';

import type { MessageKey } from '@kliki/i18n';
import { languageName } from '@kliki/schema';
import { Alert, Button, buttonVariants, DownloadIcon, Field, Select, VideoIcon } from '@kliki/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { FilmError } from '../film';
import { fileName, saveFile } from '../save-file';
import type { MadeFormat, Speed } from './make';

const formats = ['html', 'video', 'mp4', 'gif', 'pdf', 'scorm12', 'scorm2004'] as const;
type Format = (typeof formats)[number];
/** What the address of a file from the server ends with. */
const serverFormats: Partial<Record<Format, string>> = {
  scorm12: '?format=scorm12',
  scorm2004: '?format=scorm2004',
};
/** Made here in the browser. The others come from the server. */
const made = new Set<Format>(['mp4', 'gif', 'pdf']);
const timed = new Set<Format>(['mp4', 'gif']);
const speeds: Speed[] = ['quick', 'normal', 'slow'];

type Props = {
  demoId: string;
  workspaceId: string;
  title: string;
  /** Saves what was typed last. */
  flush: () => Promise<unknown>;
  hasForms: boolean;
  leadsToDemos: boolean;
  /** The original first. */
  languages: string[];
};

/** Everything a demo can be downloaded as. */
export function DownloadSection(props: Props) {
  const t = useT();
  const router = useRouter();
  const [format, setFormat] = useState<Format>('html');
  const [language, setLanguage] = useState('');
  const [speed, setSpeed] = useState<Speed>('normal');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [done, setDone] = useState(false);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);

  async function make(kind: MadeFormat) {
    const controller = new AbortController();
    work.current = controller;
    setError(null);
    setDone(false);
    setProgress(0);
    try {
      await props.flush();
      const { makeExport } = await import('./make');
      const blob = await makeExport(props.demoId, kind, {
        language: language || null,
        speed,
        signal: controller.signal,
        onProgress: (part) => setProgress(Math.round(part * 100)),
      });
      controller.signal.throwIfAborted();
      saveFile(blob, `${fileName(props.title)}.${kind}`);
      setDone(true);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof FilmError ? e.key : 'exports.failed');
    } finally {
      setProgress(null);
    }
  }

  const studio = format === 'video';
  const whole = !studio && !made.has(format);
  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-semibold">{t('share.downloadTitle')}</h3>
      <Field label={t('exports.as')} hint={t(`exports.about.${format}`)}>
        {(p) => (
          <Select
            {...p}
            value={format}
            disabled={progress !== null}
            onChange={(e) => {
              setFormat(formats[e.target.selectedIndex] ?? 'html');
              setError(null);
              setDone(false);
            }}
          >
            {formats.map((f) => (
              <option key={f} value={f}>
                {t(`exports.formats.${f}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {timed.has(format) ? (
        <Field label={t('exports.speed')} hint={t('exports.speedHint')}>
          {(p) => (
            <Select
              {...p}
              value={speed}
              disabled={progress !== null}
              onChange={(e) => setSpeed(speeds[e.target.selectedIndex] ?? 'normal')}
            >
              {speeds.map((s) => (
                <option key={s} value={s}>
                  {t(`exports.speeds.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      {made.has(format) && props.languages.length > 1 ? (
        <Field label={t('exports.language')}>
          {(p) => (
            <Select
              {...p}
              value={language}
              disabled={progress !== null}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {props.languages.map((l, i) => (
                <option key={l} value={i ? l : ''}>
                  {languageName(l)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      {whole && props.hasForms ? (
        <p className="text-sm text-muted">{t('share.downloadForms')}</p>
      ) : null}
      {whole && props.leadsToDemos ? (
        <p className="text-sm text-muted">{t('share.downloadLinks')}</p>
      ) : null}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm empty:hidden">
        {progress !== null ? t('exports.making', { n: progress }) : done ? t('exports.done') : ''}
      </p>
      <div className="flex gap-2">
        {studio ? (
          <Button
            size="sm"
            onClick={() =>
              void props
                .flush()
                .then(() => router.push(`/w/${props.workspaceId}/demos/${props.demoId}/video`))
            }
          >
            <VideoIcon />
            {t('exports.openVideo')}
          </Button>
        ) : whole ? (
          <a
            href={`/api/demos/${props.demoId}/export${serverFormats[format] ?? ''}`}
            download
            onClick={() => void props.flush()}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <DownloadIcon />
            {t('exports.download')}
          </a>
        ) : progress === null ? (
          <Button variant="secondary" size="sm" onClick={() => void make(format as MadeFormat)}>
            <DownloadIcon />
            {t('exports.download')}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => work.current?.abort()}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </section>
  );
}
