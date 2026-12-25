'use client';

import { Alert, Button, Dialog, DialogContent } from '@kliki/ui';
import { useState } from 'react';
import { useT } from '@/components/i18n';

export type Match = {
  /** The step, and which match in it. */
  id: string;
  step: number;
  /** The words, or what the element says. */
  before: string;
  after: string | null;
  /** A piece of the picture. */
  piece?: string;
};

/** Shows where else the same thing was found. Nothing changes before the person says so. */
export function ElsewhereDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null while it is looking. */
  matches: Match[] | null;
  progress?: { done: number; total: number } | null;
  /** Some steps couldn't be looked at. */
  incomplete: boolean;
  onApply: (ids: string[]) => Promise<boolean>;
}) {
  const t = useT();
  const { matches, progress } = props;
  const [left, setLeft] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = (matches ?? []).filter((m) => !left.has(m.id));

  async function apply() {
    setBusy(true);
    setFailed(false);
    const ok = await props.onApply(chosen.map((m) => m.id)).catch(() => false);
    setBusy(false);
    if (ok) props.onOpenChange(false);
    else setFailed(true);
  }

  return (
    <Dialog open={props.open} onOpenChange={(open) => !busy && props.onOpenChange(open)}>
      <DialogContent title={t('elsewhere.title')} closeLabel={t('common.close')}>
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm">
            {matches === null
              ? progress
                ? t('elsewhere.reading', progress)
                : t('elsewhere.looking')
              : matches.length
                ? t('elsewhere.found', { count: matches.length })
                : t('elsewhere.none')}
          </p>
          {props.incomplete ? <Alert tone="info">{t('elsewhere.incomplete')}</Alert> : null}
          {matches?.length ? (
            <ul className="flex max-h-[45dvh] flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {matches.map((m) => (
                <li key={m.id}>
                  <label className="flex cursor-pointer items-start gap-3 p-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0"
                      checked={!left.has(m.id)}
                      disabled={busy}
                      onChange={(e) => {
                        const next = new Set(left);
                        if (e.target.checked) next.delete(m.id);
                        else next.add(m.id);
                        setLeft(next);
                      }}
                    />
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="font-medium">{t('elsewhere.step', { n: m.step })}</span>
                      {m.piece ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={m.piece}
                          alt=""
                          className="max-h-16 max-w-full self-start rounded border border-line"
                        />
                      ) : null}
                      <span className="break-words text-muted">
                        {m.after === null
                          ? m.before
                          : t('elsewhere.change', { before: m.before, after: m.after })}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          {failed ? <Alert tone="error">{t('elsewhere.failed')}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => props.onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!chosen.length || busy} onClick={() => void apply()}>
              {busy ? t('common.working') : t('elsewhere.apply', { count: chosen.length })}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
