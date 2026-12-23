'use client';

import { replaceContent, type Y } from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import { Alert, Button, Dialog, DialogContent } from '@kliki/ui';
import { useEffect, useState } from 'react';
import { listVersionsAction, makeVersionLiveAction, versionContentAction } from '@/actions/demos';
import { LocalTime } from '@/components/form-bits';
import { useT } from '@/components/i18n';

type Version = {
  id: string;
  number: number;
  createdAt: string;
  by: string | null;
  steps: number;
  live: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demoId: string;
  doc: Y.Doc;
  canPublish: boolean;
  onRestored: () => void;
};

/**
 * Every publish is kept as a fixed version. Restoring copies a version into
 * the editor (undo brings the draft back); making one live changes what
 * viewers see without touching the draft.
 */
export function VersionsDialog({ open, onOpenChange, demoId, doc, canPublish, onRestored }: Props) {
  const t = useT();
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listVersionsAction(demoId).then((result) => {
      if (cancelled) return;
      setError(result.ok ? null : result.error);
      if (result.ok) setVersions(result.value);
    });
    return () => {
      cancelled = true;
    };
  }, [open, demoId]);

  async function restore(version: Version) {
    setBusy(version.id);
    setError(null);
    const result = await versionContentAction(demoId, version.id);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    replaceContent(doc, result.value);
    onOpenChange(false);
    onRestored();
  }

  async function makeLive(version: Version) {
    setBusy(version.id);
    setError(null);
    const result = await makeVersionLiveAction(demoId, version.id);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setVersions((list) => list?.map((v) => ({ ...v, live: v.id === version.id })) ?? null);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('versions.title')}
        description={t('versions.intro')}
        closeLabel={t('common.close')}
        size="lg"
      >
        {error ? <Alert tone="error">{t(error)}</Alert> : null}
        {versions === null && !error ? <p className="text-muted">{t('common.loading')}</p> : null}
        {versions?.length === 0 ? <p className="text-muted">{t('versions.none')}</p> : null}
        {versions?.length ? (
          <ul className="flex flex-col divide-y divide-line">
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {t('versions.name', { n: v.number })}
                    {v.live ? (
                      <span className="ml-2 rounded-full bg-success/10 px-2 py-0.5 text-xs text-success">
                        {t('versions.live')}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-sm text-muted">
                    <LocalTime iso={v.createdAt} />
                    {v.by ? ` · ${v.by}` : ''} ·{' '}
                    {t(v.steps === 1 ? 'home.stepOne' : 'home.steps', { count: v.steps })}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => restore(v)}
                  disabled={busy !== null}
                >
                  {t('versions.restore')}
                </Button>
                {canPublish && !v.live ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => makeLive(v)}
                    disabled={busy !== null}
                  >
                    {t('versions.makeLive')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
