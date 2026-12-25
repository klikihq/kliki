'use client';

import { setVideo, type DraftStep, type Y } from '@kliki/doc';
import { DEMO_LIMITS } from '@kliki/schema';
import { Button, Field, PlayIcon, TrashIcon } from '@kliki/ui';
import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import { FilmDialog } from './film-dialog';
import { Section } from './inspector';
import { soundLink } from '@/lib/sound';
import type { SignedImage } from './use-demo-doc';

/** The clip of one step: watching, changing and removing it, and the words said in it. */
export function ClipSection({
  doc,
  workspaceId,
  demoId,
  step,
  onImage,
}: {
  doc: Y.Doc;
  workspaceId: string;
  demoId: string;
  step: DraftStep;
  onImage: (image: SignedImage) => void;
}) {
  const t = useT();
  const { video } = step;
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ id: string; src: string } | null>(null);

  const assetId = video?.assetId;
  useEffect(() => {
    if (!assetId || link?.id === assetId) return;
    let live = true;
    void soundLink(workspaceId, assetId).then((src) => {
      if (live && src) setLink({ id: assetId, src });
    });
    return () => {
      live = false;
    };
  }, [assetId, link, workspaceId]);

  return (
    <Section title={t('clip.title')}>
      <p className="text-sm text-muted">{t(video ? 'clip.about' : 'clip.intro')}</p>
      {video && link?.id === video.assetId ? (
        <video
          controls
          playsInline
          preload="metadata"
          src={link.src}
          aria-label={t('clip.watch')}
          className="w-full rounded-lg bg-surface"
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <PlayIcon />
          {t(video ? 'clip.change' : 'clip.add')}
        </Button>
        {video ? (
          <Button size="sm" variant="ghost" onClick={() => setVideo(doc, step.id, null)}>
            <TrashIcon />
            {t('clip.remove')}
          </Button>
        ) : null}
      </div>
      {video?.sound && !step.voice ? (
        <Field label={t('clip.words')} hint={t('clip.wordsHint')}>
          {(p) => (
            <Textarea
              {...p}
              value={video.text}
              maxLength={DEMO_LIMITS.voiceText}
              onChange={(e) => setVideo(doc, step.id, { ...video, text: e.target.value })}
            />
          )}
        </Field>
      ) : null}
      {video?.sound && step.voice ? (
        <p className="text-sm text-muted">{t('clip.silenced')}</p>
      ) : null}
      <FilmDialog
        single
        open={open}
        onOpenChange={setOpen}
        demoId={demoId}
        onPart={(part) => {
          onImage(part.image);
          setVideo(doc, step.id, part.video, part.image.id);
        }}
      />
    </Section>
  );
}
