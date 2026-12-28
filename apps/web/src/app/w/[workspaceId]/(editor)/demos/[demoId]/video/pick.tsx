'use client';

import { BOARD_LIMITS, type Card, type Found, type Place, type Still } from '@kliki/studio';
import {
  Button,
  ChevronDownIcon,
  cn,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Select,
  TrashIcon,
} from '@kliki/ui';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useT } from '@/components/i18n';

export type Picture = (step: string) => Promise<Still | null>;
type Box = Pick<Place, 'x' | 'y' | 'w' | 'h'>;
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  step: string;
  picture: Picture;
  found: Found | undefined;
  kind: 'focus' | 'cards';
  cards: Card[];
  focus: Place | null;
  hotspot: boolean;
  onCards: (cards: Card[]) => void;
  onFocus: (focus: Place | null) => void;
};

export function PickDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        size="xl"
        title={t(props.kind === 'cards' ? 'video.pick.titleCards' : 'video.pick.titleFocus')}
        description={t('video.pick.intro')}
        closeLabel={t('common.close')}
      >
        <Pick {...props} />
      </DialogContent>
    </Dialog>
  );
}

const inside = (b: Box, x: number, y: number) =>
  x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
const same = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 0.01;
const percent = (b: Box) => ({
  left: `${b.x * 100}%`,
  top: `${b.y * 100}%`,
  width: `${b.w * 100}%`,
  height: `${b.h * 100}%`,
});

function Pick(props: Props) {
  const t = useT();
  const { kind, step, picture, found, cards, focus } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 16, height: 10 });
  const [over, setOver] = useState<Card | null>(null);
  const [drawn, setDrawn] = useState<Box | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    void picture(step).then((still) => {
      const to = canvas.current;
      if (!live || !still || !to) return;
      const scale = Math.min(1, 1600 / still.width);
      [to.width, to.height] = [still.width * scale, still.height * scale];
      setSize({ width: to.width, height: to.height });
      const ctx = to.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, to.width, to.height);
      ctx.drawImage(still.source, 0, 0, to.width, to.height);
    });
    return () => {
      live = false;
    };
  }, [picture, step]);

  const places = found?.places ?? [];
  const full = cards.length >= BOARD_LIMITS.cards;
  function take(place: Card) {
    if (kind === 'focus') {
      const { name: _, ...only } = place;
      props.onFocus(only);
    } else if (cards.some((c) => same(c, place)))
      props.onCards(cards.filter((c) => !same(c, place)));
    else if (!full) props.onCards([...cards, place]);
  }

  const at = (event: PointerEvent) => {
    const r = event.currentTarget.getBoundingClientRect();
    const part = (v: number) => Math.min(1, Math.max(0, v));
    return {
      x: part((event.clientX - r.left) / r.width),
      y: part((event.clientY - r.top) / r.height),
    };
  };
  /** The smallest thing under the pointer. A chosen one comes first, so it can be taken back. */
  const under = ({ x, y }: { x: number; y: number }) =>
    (kind === 'cards' ? cards.find((c) => inside(c, x, y)) : undefined) ??
    places.findLast((p) => inside(p, x, y)) ??
    null;
  const boxTo = (to: { x: number; y: number }): Box | null => {
    const from = start.current;
    if (!from) return null;
    const box = {
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y),
      w: Math.abs(from.x - to.x),
      h: Math.abs(from.y - to.y),
    };
    return box.w > 0.02 && box.h > 0.015 ? box : null;
  };
  const chosen: Box[] = kind === 'cards' ? cards : focus ? [focus] : [];
  const named = places.filter((p) => p.name);
  const move = (i: number, by: -1 | 1) => {
    const next = [...cards];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    props.onCards(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        role="img"
        aria-label={t('video.pick.screen')}
        className="relative w-full cursor-crosshair touch-none overflow-hidden rounded-lg border border-line select-none"
        style={{
          aspectRatio: size.width / size.height,
          maxWidth: `calc(60dvh * ${size.width / size.height})`,
        }}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = at(e);
        }}
        onPointerMove={(e) => {
          const p = at(e);
          setDrawn(boxTo(p));
          setOver(under(p));
        }}
        onPointerLeave={() => setOver(null)}
        onPointerCancel={() => {
          start.current = null;
          setDrawn(null);
        }}
        onPointerUp={(e) => {
          const p = at(e);
          const box = boxTo(p);
          const began = !!start.current;
          start.current = null;
          setDrawn(null);
          if (!began) return;
          if (box) take({ ...box, k: null, name: '' });
          else {
            const place = under(p);
            if (place) take(place);
          }
        }}
      >
        <canvas ref={canvas} className="block size-full" />
        {over && !drawn ? (
          <div
            className="pointer-events-none absolute rounded border-2 border-ink/60 bg-ink/10"
            style={percent(over)}
          />
        ) : null}
        {[...chosen, ...(drawn ? [drawn] : [])].map((b, i) => (
          <div
            key={`${b.x} ${b.y} ${i}`}
            className="pointer-events-none absolute rounded border-2 border-ink ring-2 ring-paper"
            style={percent(b)}
          >
            {kind === 'cards' && b !== drawn ? (
              <span className="absolute -top-0.5 -left-0.5 rounded-br bg-ink px-1.5 text-xs font-semibold text-paper">
                {i + 1}
              </span>
            ) : null}
          </div>
        ))}
      </div>

      {kind === 'cards' && (found?.groups.length ?? 0) > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{t('video.pick.suggestions')}</span>
          {found!.groups.map((g) => {
            const label = g.map((c) => c.name).join(', ');
            return (
              <Button
                key={label}
                variant="secondary"
                size="sm"
                className="max-w-full"
                onClick={() => props.onCards(g)}
              >
                <span className="truncate">{label}</span>
              </Button>
            );
          })}
        </div>
      ) : null}

      {named.length ? (
        <Field label={t(kind === 'cards' ? 'video.pick.add' : 'video.pick.place')}>
          {(p) => (
            <Select
              {...p}
              value=""
              disabled={kind === 'cards' && full}
              onChange={(e) => {
                const place = named[Number(e.target.value)];
                if (place) take(place);
              }}
            >
              <option value="">{t('video.pick.choose')}</option>
              {named.map((n, i) => (
                <option key={i} value={i}>
                  {n.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}

      {kind === 'cards' && cards.length ? (
        <ol aria-label={t('video.pick.list')} className="flex flex-col gap-2">
          {cards.map((c, i) => {
            const name = c.name || t('video.pick.unnamed', { n: i + 1 });
            return (
              <li key={i} className="flex items-center gap-1">
                <span className="w-5 text-sm text-muted tabular-nums">{i + 1}</span>
                <Input
                  aria-label={t('video.pick.name', { n: i + 1 })}
                  className="min-w-0 flex-1"
                  maxLength={BOARD_LIMITS.name}
                  value={c.name}
                  onChange={(e) =>
                    props.onCards(
                      cards.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)),
                    )
                  }
                />
                {([-1, 1] as const).map((by) => (
                  <Button
                    key={by}
                    variant="ghost"
                    size="sm"
                    className="px-2"
                    disabled={!cards[i + by]}
                    aria-label={t(by < 0 ? 'video.pick.earlier' : 'video.pick.later', { name })}
                    onClick={() => move(i, by)}
                  >
                    <ChevronDownIcon className={cn(by < 0 && 'rotate-180')} />
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  size="sm"
                  className="px-2 text-danger"
                  aria-label={t('video.pick.remove', { name })}
                  onClick={() => props.onCards(cards.filter((_, n) => n !== i))}
                >
                  <TrashIcon />
                </Button>
              </li>
            );
          })}
        </ol>
      ) : null}
      {kind === 'cards' && full ? (
        <p className="text-sm text-muted">{t('video.pick.full', { max: BOARD_LIMITS.cards })}</p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        {kind === 'focus' && focus && props.hotspot ? (
          <Button variant="ghost" onClick={() => props.onFocus(null)}>
            {t('video.pick.useHotspot')}
          </Button>
        ) : null}
        {kind === 'cards' && found?.groups.length ? (
          <Button variant="ghost" onClick={() => props.onCards([])}>
            {t('video.pick.automatic')}
          </Button>
        ) : null}
        <DialogClose asChild>
          <Button>{t('video.pick.done')}</Button>
        </DialogClose>
      </div>
    </div>
  );
}
