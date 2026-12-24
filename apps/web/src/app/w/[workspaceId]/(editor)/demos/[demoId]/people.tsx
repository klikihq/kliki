'use client';

import type { MessageKey } from '@kliki/i18n';
import { cn } from '@kliki/ui';
import { useEffect } from 'react';
import { useT } from '@/components/i18n';
import { useLiveValue, useOthers, type Live, type LiveStatus, type Other } from './live';

const statusText: Record<LiveStatus, MessageKey> = {
  online: 'live.online',
  reconnecting: 'live.reconnecting',
  offline: 'live.offline',
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toUpperCase())
    .join('') || '?';

function Badge({ other, small }: { other: Other; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-semibold text-white',
        small ? 'size-4 text-[8px]' : 'size-8 text-xs',
      )}
      style={{ background: other.user.color }}
    >
      {initials(other.user.name)}
    </span>
  );
}

/** One per person: someone with two tabs open is shown once. */
const oneEach = (others: Other[]) => [...new Map(others.map((o) => [o.user.id, o])).values()];

/** Who else is here, and whether we hear from them. Choose someone to follow them. */
export function People({
  live,
  following,
  onFollow,
}: {
  live: Live;
  following: string | null;
  onFollow: (user: string | null) => void;
}) {
  const t = useT();
  const others = oneEach(useOthers(live));
  const status = useLiveValue(live, () => live.status);
  const shown = others.slice(0, 5);
  return (
    <div className="flex items-center gap-2">
      <span
        role="status"
        data-live={status}
        title={t(status === 'online' ? 'live.onlineHint' : 'live.aloneHint')}
        className="flex items-center gap-1.5 text-sm text-muted"
      >
        <span
          aria-hidden="true"
          className={cn('size-2 rounded-full', status === 'online' ? 'bg-[#16a34a]' : 'bg-muted')}
        />
        <span className="max-sm:sr-only">{t(statusText[status])}</span>
      </span>
      {shown.length ? (
        <ul aria-label={t('live.people')} className="flex gap-1">
          {shown.map((o) => {
            const on = following === o.user.id;
            const label = t(
              on ? 'live.stopFollowing' : o.user.viewer ? 'live.followViewer' : 'live.follow',
              { name: o.user.name },
            );
            return (
              <li key={o.user.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={label}
                  title={label}
                  onClick={() => onFollow(on ? null : o.user.id)}
                  className={cn('rounded-full p-0.5', on && 'ring-2 ring-ink')}
                >
                  <Badge other={o} />
                </button>
              </li>
            );
          })}
          {others.length > shown.length ? (
            <li className="self-center text-sm text-muted">
              {t('live.more', { count: others.length - shown.length })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/** For the spoken name of a step: who is on it. */
export function useHere(live: Live) {
  const t = useT();
  const all = useLiveValue(live, () =>
    JSON.stringify(oneEach(live.others).map((o) => [o.step, o.user.name])),
  );
  const pairs = JSON.parse(all) as [string | null, string][];
  return (step: string) => {
    const names = pairs.filter(([at]) => at === step).map(([, name]) => name);
    return names.length ? t('live.here', { names: names.join(', ') }) : '';
  };
}

/** Small badges for those on a step. */
export function StepPeople({ live, step }: { live: Live; step: string }) {
  // Only draws again when who is here changes, not with every movement of a mouse.
  const key = useLiveValue(live, () =>
    oneEach(live.others.filter((o) => o.step === step))
      .map((o) => o.client)
      .join(' '),
  );
  if (!key) return null;
  const here = key
    .split(' ')
    .flatMap((client) => live.others.find((o) => o.client === Number(client)) ?? []);
  return (
    <span aria-hidden="true" className="absolute top-1 right-1 flex gap-0.5">
      {here.slice(0, 4).map((o) => (
        <Badge key={o.client} other={o} small />
      ))}
    </span>
  );
}

/** The others' mouse pointers on this step's picture. */
export function Cursors({ live, step }: { live: Live; step: string }) {
  const here = useOthers(live).filter((o) => o.step === step && o.cursor);
  return here.map((o) => (
    <span
      key={o.client}
      aria-hidden="true"
      data-cursor={o.user.name}
      className="pointer-events-none absolute z-10 motion-safe:transition-[left,top] motion-safe:duration-75"
      style={{ left: `${o.cursor!.x}%`, top: `${o.cursor!.y}%` }}
    >
      <svg width="16" height="18" viewBox="0 0 16 18" className="drop-shadow">
        <path d="M1 1l13 7-6 1.5L5 16z" fill={o.user.color} stroke="white" strokeWidth="1.2" />
      </svg>
      <span
        className="absolute top-4 left-3 max-w-40 truncate rounded px-1.5 py-0.5 text-xs font-medium text-white"
        style={{ background: o.user.color }}
      >
        {o.user.name}
      </span>
    </span>
  ));
}

/** Goes where the followed person goes. Stops when they leave. */
export function useFollow(
  live: Live,
  following: string | null,
  go: (step: string) => void,
  stop: () => void,
) {
  const at = useLiveValue(live, () => {
    if (!following) return '';
    const o = live.others.find((x) => x.user.id === following);
    return o ? (o.step ?? '') : null;
  });
  const online = useLiveValue(live, () => live.status) === 'online';
  useEffect(() => {
    if (at) go(at);
    else if (at === null && online) stop();
    // Only when they move, not when this page draws again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, online]);
}
