'use client';

import { BOARD_LIMITS, type Plan, type Scene } from '@kliki/studio';
import { cn } from '@kliki/ui';
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from '@/components/i18n';

/** So wide is a second at least; longer videos are scrolled. */
const SECOND = 34;
const LATEST = 20;
const tidy = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** The scenes in their real lengths, with the voices below. Both can be dragged or moved by keys. */
export function Timeline({
  plan,
  now,
  chosen,
  onChoose,
  onEdit,
}: {
  plan: Plan;
  now: number;
  chosen: string | null;
  onChoose: (id: string) => void;
  onEdit: (id: string, more: Partial<Scene>, of: string) => void;
}) {
  const t = useT();
  const strip = useRef<HTMLDivElement>(null);
  const { seconds } = plan;
  // The place that is shown stays in sight.
  useEffect(() => {
    const window = strip.current?.parentElement;
    if (!window || window.scrollWidth <= window.clientWidth) return;
    const at = (now / seconds) * window.scrollWidth;
    if (at < window.scrollLeft || at > window.scrollLeft + window.clientWidth - 24)
      window.scrollLeft = at - window.clientWidth / 4;
  }, [now, seconds]);
  const left = (at: number) => `${(at / seconds) * 100}%`;

  /** A handle: dragged, or moved with the arrow keys. */
  const handle = (
    value: number,
    low: number,
    high: number,
    step: number,
    set: (n: number) => void,
  ) => ({
    role: 'slider' as const,
    tabIndex: 0,
    'aria-valuemin': low,
    'aria-valuemax': high,
    'aria-valuenow': tidy(value),
    'aria-valuetext': t('video.timeline.seconds', { n: value.toFixed(1) }),
    onKeyDown: (e: KeyboardEvent) => {
      const by = {
        ArrowLeft: -1,
        ArrowDown: -1,
        ArrowRight: 1,
        ArrowUp: 1,
        PageUp: 5,
        PageDown: -5,
      }[e.key];
      if (!by) return;
      e.preventDefault();
      set(tidy(clamp(value + by * step, low, high)));
    },
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const wide = strip.current?.getBoundingClientRect().width;
      if (!wide || e.button) return;
      e.preventDefault();
      const el = e.currentTarget;
      el.focus();
      el.setPointerCapture(e.pointerId);
      const [x, scale] = [e.clientX, seconds / wide];
      const move = (to: globalThis.PointerEvent) =>
        set(tidy(clamp(value + (to.clientX - x) * scale, low, high)));
      const stop = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', stop);
        el.removeEventListener('pointercancel', stop);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointercancel', stop);
    },
  });

  return (
    <div className="w-full max-w-3xl">
      <div className="overflow-x-auto rounded-lg border border-line bg-paper p-2">
        <div
          ref={strip}
          className="relative flex flex-col gap-1"
          style={{ width: `max(100%, ${Math.round(seconds * SECOND)}px)` }}
        >
          <ol aria-label={t('video.timeline.scenes')} className="relative h-11">
            {plan.parts.map((p, i) => (
              <li
                key={p.scene.id}
                className="absolute inset-y-0 pr-0.5"
                style={{ left: left(p.from), width: left(p.length) }}
              >
                <button
                  type="button"
                  aria-pressed={p.scene.id === chosen}
                  aria-label={t('video.scenes.n', { n: i + 1 })}
                  title={p.scene.text.replaceAll('*', '')}
                  onClick={() => onChoose(p.scene.id)}
                  className={cn(
                    'size-full truncate rounded-md border px-2 pr-6 text-left text-xs',
                    p.scene.id === chosen
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line bg-surface text-ink hover:border-ink',
                  )}
                >
                  {i + 1}
                </button>
                <div
                  {...handle(p.length, 1, BOARD_LIMITS.seconds, 0.5, (n) =>
                    onEdit(p.scene.id, { seconds: n }, 'seconds'),
                  )}
                  aria-label={t('video.timeline.length', { n: i + 1 })}
                  className="absolute inset-y-0 right-0 flex w-6 cursor-ew-resize touch-none items-center justify-center rounded-md"
                >
                  <span
                    className={cn(
                      'h-5 w-1 rounded-full',
                      p.scene.id === chosen ? 'bg-paper' : 'bg-ink/50',
                    )}
                  />
                </div>
              </li>
            ))}
          </ol>
          {plan.voices.length ? (
            <div role="group" aria-label={t('video.timeline.voices')} className="relative h-7">
              {plan.voices.map((v) => {
                const part = plan.parts[v.index]!;
                return (
                  <div
                    key={part.scene.id}
                    {...handle(part.scene.voiceAt, 0, LATEST, 0.1, (n) =>
                      onEdit(part.scene.id, { voiceAt: n }, 'voiceAt'),
                    )}
                    aria-label={t('video.timeline.voice', { n: v.index + 1 })}
                    title={part.scene.voice?.text}
                    className="absolute inset-y-0 min-w-6 cursor-grab touch-none truncate rounded-md bg-ink/15 px-2 text-xs leading-7 text-ink select-none"
                    style={{ left: left(v.at), width: left(v.seconds) }}
                  >
                    {part.scene.voice?.text}
                  </div>
                );
              })}
            </div>
          ) : null}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-danger"
            style={{ left: left(Math.min(now, seconds)) }}
          />
        </div>
      </div>
      <p className="mt-1.5 text-xs text-muted">{t('video.timeline.hint')}</p>
    </div>
  );
}
