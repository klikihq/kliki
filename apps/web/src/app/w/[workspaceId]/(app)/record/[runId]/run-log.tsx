'use client';

import type { MessageKey } from '@kliki/i18n';
import { useT } from '@/components/i18n';
import type { RunState } from '@/lib/recording-view';

/** Newest first. Details were masked before they were stored. */
export function RunLog({ log }: { log: RunState['log'] }) {
  const t = useT();
  if (!log.length) return <p className="mt-2 text-sm text-muted">{t('recordings.logEmpty')}</p>;
  // Details that are codes; the entry itself already says it.
  const plain = new Set(['asked', 'answered', 'finished', 'stopped']);
  return (
    <ol className="mt-2 flex flex-col gap-1 text-sm">
      {log.map((entry) => (
        <li key={entry.n} className="break-words">
          {t(`recordings.logs.${entry.code}` as MessageKey)}
          {entry.detail && !plain.has(entry.code) ? (
            <span className="text-muted"> {entry.detail}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
