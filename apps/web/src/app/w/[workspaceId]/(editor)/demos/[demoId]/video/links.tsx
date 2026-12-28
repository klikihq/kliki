'use client';

import type { MessageKey } from '@kliki/i18n';
import { Alert, Button, TrashIcon } from '@kliki/ui';
import { useEffect, useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { VideoLinkInfo } from '@/lib/video-links';
import { FilmError } from '../film';

const addressOf = (demoId: string) => `/api/demos/${demoId}/storyboard/links`;

/** Puts a finished video on a page of its own. */
export async function publishVideo(
  demoId: string,
  film: Blob,
  poster: Blob,
  about: { title: string; subtitles: string; sounds: string[] },
  signal: AbortSignal,
): Promise<VideoLinkInfo> {
  const form = new FormData();
  form.set('film', film);
  form.set('poster', poster);
  form.set('about', JSON.stringify(about));
  let response: Response;
  try {
    response = await fetch(addressOf(demoId), { method: 'POST', body: form, signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new FilmError('common.errorOffline');
  }
  const answer = (await response.json().catch(() => ({}))) as VideoLinkInfo & {
    error?: string;
    message?: MessageKey;
  };
  if (!response.ok) throw new FilmError(answer.message ?? apiErrorMessage(answer.error));
  return answer;
}

/** The videos of a demo that have a page, with how often they were seen. */
export function Links({ demoId, made }: { demoId: string; made: VideoLinkInfo[] }) {
  const t = useT();
  const [kept, setKept] = useState<VideoLinkInfo[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    let live = true;
    fetch(addressOf(demoId))
      .then(async (r) => {
        if (!r.ok) throw new Error('links');
        const { links } = (await r.json()) as { links: VideoLinkInfo[] };
        if (live) setKept(links);
      })
      .catch(() => live && setError('video.links.failed'));
    return () => {
      live = false;
    };
  }, [demoId]);
  async function remove(id: string) {
    setError(null);
    const response = await fetch(`${addressOf(demoId)}?id=${id}`, { method: 'DELETE' }).catch(
      () => null,
    );
    if (response?.ok) setGone((all) => [...all, id]);
    else setError(response ? 'common.errorGeneric' : 'common.errorOffline');
  }
  const news = new Set(made.map((l) => l.id));
  const links = [...made, ...kept.filter((l) => !news.has(l.id))].filter(
    (l) => !gone.includes(l.id),
  );
  return (
    <>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      {links.length ? (
        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 className="text-sm font-semibold">{t('video.links.title')}</h3>
          <ul className="flex max-h-72 flex-col gap-4 overflow-y-auto">
            {links.map((l) => (
              <li key={l.id} className="flex flex-col gap-1.5">
                <CopyField label={l.title} value={l.url} />
                <div className="flex items-center gap-2 text-sm text-muted">
                  <span className="flex-1">
                    {t('video.links.counts', {
                      opened: l.opened,
                      played: l.played,
                      finished: l.finished,
                    })}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2 text-danger"
                    aria-label={t('video.links.remove', { title: l.title })}
                    title={t('video.links.removeHint')}
                    onClick={() => void remove(l.id)}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
