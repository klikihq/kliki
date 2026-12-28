'use client';

import type { Board, Problem } from '@kliki/studio';
import { Button } from '@kliki/ui';
import { useT } from '@/components/i18n';

/** What a careful friend would point out before a video goes out. It never stops anybody. */
export function Checks({
  board,
  problems,
  onFix,
  onShow,
}: {
  board: Board;
  problems: Problem[];
  onFix: (board: Board) => void;
  onShow: (scene: string) => void;
}) {
  const t = useT();
  if (!problems.length) return <p className="text-sm text-muted">{t('video.checks.fine')}</p>;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <h3 className="font-medium">{t('video.checks.title')}</h3>
      <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto">
        {problems.map((p) => {
          const n = board.scenes.findIndex((s) => s.id === p.scene) + 1;
          return (
            <li key={`${p.kind} ${p.scene}`} className="flex flex-wrap items-center gap-2">
              <span className="min-w-48 flex-1 break-words">
                {n ? `${t('video.checks.scene', { n })} ` : ''}
                {t(`video.checks.${p.kind}`, { found: p.found ?? '' })}
              </span>
              {p.scene ? (
                <Button variant="ghost" size="sm" onClick={() => onShow(p.scene!)}>
                  {t('video.checks.show')}
                </Button>
              ) : null}
              {p.fix ? (
                <Button variant="secondary" size="sm" onClick={() => onFix(p.fix!)}>
                  {t('video.checks.fix')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
