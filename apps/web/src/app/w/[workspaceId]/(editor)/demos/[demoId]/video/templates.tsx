'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Board } from '@kliki/studio/board';
import { Alert, Button, Field, Input, Select } from '@kliki/ui';
import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { VideoTemplate } from '@/lib/video-templates';

/** Styles of videos that were kept for other demos of the workspace. */
export function Templates({
  workspaceId,
  board,
  onUse,
}: {
  workspaceId: string;
  board: Board;
  onUse: (template: Board) => void;
}) {
  const t = useT();
  const [all, setAll] = useState<VideoTemplate[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const address = `/api/w/${workspaceId}/video-templates`;
  useEffect(() => {
    let live = true;
    fetch(address)
      .then(async (r) => {
        if (!r.ok) throw new Error('templates');
        const { templates } = (await r.json()) as { templates: VideoTemplate[] };
        if (live) setAll(templates);
      })
      .catch(() => live && setError('video.templates.failed'));
    return () => {
      live = false;
    };
  }, [address]);

  async function send(to: string, init: RequestInit) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const response = await fetch(to, init);
      if (response.ok) return response;
      const { error: code, message } = (await response.json()) as {
        error?: string;
        message?: MessageKey;
      };
      setError(message ?? apiErrorMessage(code));
    } catch {
      setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
    return null;
  }
  async function save() {
    const response = await send(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, board }),
    });
    if (!response) return;
    const made = (await response.json()) as VideoTemplate;
    setAll((list) => [...(list ?? []), made]);
    setChosen(made.id);
    setName('');
    setDone('video.templates.saved');
  }
  async function remove() {
    if (!(await send(`${address}?id=${chosen}`, { method: 'DELETE' }))) return;
    setAll((list) => (list ?? []).filter((x) => x.id !== chosen));
    setChosen('');
  }
  const template = all?.find((x) => x.id === chosen);

  return (
    <section className="flex flex-col gap-3 border-t border-line pt-4">
      <h2 className="text-sm font-semibold">{t('video.templates.title')}</h2>
      <p className="text-sm text-muted">{t('video.templates.intro')}</p>
      {all?.length ? (
        <>
          <Field label={t('video.templates.choose')}>
            {(p) => (
              <Select {...p} value={chosen} onChange={(e) => setChosen(e.target.value)}>
                <option value="">{t('video.templates.none')}</option>
                {all.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={!template || busy}
              onClick={() => {
                onUse(template!.board);
                setDone('video.templates.used');
              }}
            >
              {t('video.templates.use')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-danger"
              disabled={!template || busy}
              onClick={() => void remove()}
            >
              {t('video.templates.remove')}
            </Button>
          </div>
        </>
      ) : null}
      <form
        className="flex flex-col items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !busy) void save();
        }}
      >
        <Field label={t('video.templates.name')} className="w-full">
          {(p) => (
            <Input {...p} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Button type="submit" size="sm" variant="secondary" disabled={!name.trim() || busy}>
          {t('video.templates.save')}
        </Button>
      </form>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p role="status" className="text-sm text-muted empty:hidden">
        {done ? t(done) : ''}
      </p>
    </section>
  );
}
