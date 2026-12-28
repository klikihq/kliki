'use client';

import type { MessageKey } from '@kliki/i18n';
import { BOARD_LIMITS } from '@kliki/studio/board';
import { Alert, Button, Field, Input, TrashIcon } from '@kliki/ui';
import { useState } from 'react';
import { useT } from '@/components/i18n';
import { uploadImage, UploadError } from '../upload';

/** Logos of customers, or the photo of one person. They are kept with the workspace. */
export function Pictures({
  demoId,
  kind,
  images,
  onChange,
}: {
  demoId: string;
  kind: 'logos' | 'photo';
  images: string[];
  onChange: (images: string[]) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const most = kind === 'photo' ? 1 : BOARD_LIMITS.images;

  async function add(files: File[]) {
    setBusy(true);
    setError(null);
    const added: string[] = [];
    try {
      for (const file of files.slice(0, kind === 'photo' ? 1 : most - images.length))
        added.push((await uploadImage(demoId, file)).id);
    } catch (e) {
      setError(e instanceof UploadError ? e.key : 'common.errorGeneric');
    }
    setBusy(false);
    if (added.length) onChange(kind === 'photo' ? added : [...images, ...added]);
  }
  return (
    <div className="flex flex-col gap-3">
      {images.length ? (
        <ul className="flex flex-wrap gap-2">
          {images.map((id, i) => (
            <li
              key={id}
              className="flex items-center gap-1 rounded-lg border border-line bg-surface pl-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a private file */}
              <img
                src={`/api/assets/${encodeURIComponent(id)}/picture`}
                alt={t('video.pictures.n', { n: i + 1 })}
                className="h-8 max-w-24 object-contain"
              />
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                aria-label={t('video.pictures.remove', { n: i + 1 })}
                onClick={() => onChange(images.filter((x) => x !== id))}
              >
                <TrashIcon />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {images.length < most ? (
        <Field label={t(`video.pictures.${kind}`)} hint={t(`video.pictures.${kind}Hint`)}>
          {(p) => (
            <Input
              {...p}
              type="file"
              className="py-1.5 pointer-coarse:py-2.5"
              accept="image/png,image/jpeg,image/webp"
              multiple={kind === 'logos'}
              disabled={busy}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) void add(files);
              }}
            />
          )}
        </Field>
      ) : null}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm text-muted empty:hidden">
        {busy ? t('video.pictures.working') : ''}
      </p>
    </div>
  );
}
