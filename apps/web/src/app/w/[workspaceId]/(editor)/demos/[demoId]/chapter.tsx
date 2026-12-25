'use client';

import { headingText, setStepImage, type DraftStep, type Y } from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import { DEMO_LIMITS } from '@kliki/schema';
import { Button, buttonVariants, Field, ImageIcon, Input } from '@kliki/ui';
import { useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { Section } from './inspector';
import { SharedInput } from './shared-text';
import { uploadImage, UploadError } from './upload';
import type { SignedImage } from './use-demo-doc';

/** A chapter as viewers will see it. */
export function ChapterCanvas({
  step,
  image,
  watching = false,
}: {
  step: DraftStep;
  image: SignedImage | null;
  watching?: boolean;
}) {
  const t = useT();
  const buttons = step.choices.length
    ? step.choices.map((c) => c.text)
    : [step.buttonText || t('player.next')];
  return (
    <div className="flex flex-1 flex-col gap-3 p-4 sm:p-8">
      {watching ? null : <p className="text-sm text-muted">{t('chapter.help')}</p>}
      <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-4 rounded-xl border border-line bg-paper px-8 py-14 text-center shadow-lg">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image.src}
            srcSet={image.srcset}
            sizes="640px"
            width={image.width}
            height={image.height}
            alt=""
            className="h-auto max-h-96 w-auto max-w-full rounded-xl"
          />
        ) : null}
        <h2 className="text-2xl font-semibold break-words">
          {step.heading || t('chapter.untitled')}
        </h2>
        {step.caption ? <p className="whitespace-pre-wrap text-muted">{step.caption}</p> : null}
        <div className="flex flex-wrap justify-center gap-2">
          {buttons.map((text, i) => (
            <span key={i} className={buttonVariants()}>
              {text || '…'}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Title and picture of a chapter. */
export function ChapterSection({
  doc,
  demoId,
  step,
  onImage,
}: {
  doc: Y.Doc;
  demoId: string;
  step: DraftStep;
  onImage: (image: SignedImage) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const image = await uploadImage(demoId, file);
      onImage(image);
      setStepImage(doc, step.id, image.id);
    } catch (e) {
      setError(e instanceof UploadError ? e.key : 'common.errorGeneric');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t('chapter.title')}>
      <Field label={t('chapter.heading')}>
        {(p) => (
          <SharedInput
            {...p}
            as={Input}
            text={() => headingText(doc, step.id)}
            value={step.heading}
            maxLength={DEMO_LIMITS.heading}
            placeholder={t('chapter.headingPlaceholder')}
          />
        )}
      </Field>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{t('chapter.picture')}</p>
        <p className="text-sm text-muted">{t('chapter.pictureHint')}</p>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <ImageIcon />
            {busy
              ? t('common.working')
              : t(step.assetId ? 'chapter.changePicture' : 'chapter.addPicture')}
          </Button>
          {step.assetId ? (
            <Button variant="ghost" size="sm" onClick={() => setStepImage(doc, step.id, null)}>
              {t('chapter.removePicture')}
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {t(error)}
          </p>
        ) : null}
      </div>
    </Section>
  );
}
