'use client';

import { removePageEdits, setPageEdits, type DraftStep, type Y } from '@kliki/doc';
import { elementOf, textsOf } from '@kliki/page';
import { editKey, PAGE_EDIT_LIMITS, type PageEdit } from '@kliki/schema';
import { Button } from '@kliki/ui';
import { useMemo, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { hotspotLook } from './hotspot-look';
import { InlineText } from './inline-text';
import type { Live } from './live';
import { Cursors } from './people';
import type { SignedImage } from './use-demo-doc';
import { WebPageView, type Find, type LoadedPage, type Spot } from './web-page';

const style = (p: Spot) => ({
  left: `${p.x}%`,
  top: `${p.y}%`,
  width: `${p.w}%`,
  height: `${p.h}%`,
});

/**
 * The selected step's saved web page. A click chooses an element; what can be done
 * with it stands in the panel beside it, where elements can also be found by their text.
 */
export function PageCanvas(props: {
  step: DraftStep;
  loaded: LoadedPage | null;
  failed: boolean;
  onRetry: () => void;
  images: Map<string, SignedImage>;
  scriptPath: string;
  index: number;
  total: number;
  themeColor: string;
  live: Live;
  /** null for people who may only watch. */
  chosen: number | null;
  onChoose?: (k: number | null) => void;
  /** For changing a text right where it stands. */
  doc?: Y.Doc;
  /** Told where things are, for the panel beside it. */
  placesRef?: React.RefObject<Map<number, Spot>>;
}) {
  const t = useT();
  const { step, loaded, chosen, onChoose, live } = props;
  const [hover, setHover] = useState<number | null>(null);
  const asking = useRef(false);
  const find = useRef<Find>(async () => null);
  const page = step.page!;
  const spot = step.hotspot;
  const wanted = [
    ...new Set(
      [spot?.k, chosen, hover, ...page.links.map((l) => l.k)].filter((k) => typeof k === 'number'),
    ),
  ];
  /** The text someone double-clicked, and what it said then. */
  const [typing, setTyping] = useState<{ k: number; n: number; before: string } | null>(null);
  const texts = useMemo(
    () => (loaded ? textsOf(loaded.page).filter((x) => x.type === 'text') : []),
    [loaded],
  );
  const now = (k: number, n: number) => {
    const edit = page.edits.find((e) => e.type === 'text' && e.k === k && e.n === n);
    if (edit?.type === 'text') return edit.text;
    return texts.find((x) => x.k === k && x.n === n)?.text ?? '';
  };
  function write(k: number, n: number, text: string) {
    const edit: PageEdit = { type: 'text', k, n, text };
    if (texts.some((x) => x.k === k && x.n === n && x.text === text))
      removePageEdits(props.doc!, step.id, [editKey(edit)]);
    else setPageEdits(props.doc!, step.id, [edit]);
  }
  /** With more than one text in it, the panel beside it has a field for each. */
  function type(k: number | null) {
    const inside = new Set(k !== null && loaded ? elementOf(loaded.page, k)?.inside : []);
    const own = texts.filter((x) => x.k === k);
    const all = own.length ? own : texts.filter((x) => inside.has(x.k));
    const [only] = all;
    if (all.length !== 1 || !only) return;
    if (page.edits.some((e) => e.type === 'hide' && e.k === k)) return;
    onChoose?.(only.k);
    setTyping({ k: only.k, n: only.n, before: now(only.k, only.n) });
  }
  const point = (event: React.PointerEvent | React.MouseEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * 100,
      y: ((event.clientY - box.top) / box.height) * 100,
    };
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-3 p-4 sm:p-8">
      {onChoose ? (
        <p className="self-stretch text-sm text-muted" id="canvas-help">
          {t('webPage.help')}
        </p>
      ) : null}
      <div
        role="group"
        aria-label={t('editor.canvasLabel', { n: props.index + 1, total: props.total })}
        className="relative w-full max-w-5xl overflow-hidden rounded-xl border border-line bg-paper shadow-sm select-none"
        style={{ aspectRatio: loaded ? `${loaded.page.width} / ${loaded.page.height}` : '16 / 10' }}
      >
        {loaded ? (
          <WebPageView
            key={page.assetId}
            step={step}
            loaded={loaded}
            images={props.images}
            scriptPath={props.scriptPath}
            spots={wanted}
            findRef={find}
            placesRef={props.placesRef}
          >
            {(places) => {
              const hot = (typeof spot?.k === 'number' && places.get(spot.k)) || spot;
              return (
                <div
                  className={onChoose ? 'absolute inset-0 cursor-pointer' : 'absolute inset-0'}
                  onPointerMove={(event) => {
                    const p = point(event);
                    if (event.pointerType !== 'mouse') return;
                    live.setCursor(p);
                    if (!onChoose || asking.current) return;
                    asking.current = true;
                    void find
                      .current(p.x, p.y)
                      .then(setHover)
                      .finally(() => (asking.current = false));
                  }}
                  onPointerLeave={() => {
                    setHover(null);
                    live.setCursor(null);
                  }}
                  onClick={(event) => {
                    if (!onChoose) return;
                    const p = point(event);
                    setTyping(null);
                    void find.current(p.x, p.y).then(onChoose);
                  }}
                  onDoubleClick={(event) => {
                    if (!props.doc) return;
                    const p = point(event);
                    void find.current(p.x, p.y).then(type);
                  }}
                >
                  {page.links.map((l) => {
                    const place = places.get(l.k);
                    return place ? (
                      <span
                        key={l.k}
                        aria-hidden="true"
                        className="absolute rounded border-2 border-dotted border-ink"
                        style={style(place)}
                      />
                    ) : null;
                  })}
                  {hot && page.guide ? (
                    <span
                      aria-hidden="true"
                      className="absolute rounded-md border-2"
                      style={{ ...style(hot), ...hotspotLook(spot!, props.themeColor) }}
                    />
                  ) : null}
                  {hover !== null && hover !== chosen && places.has(hover) ? (
                    <span
                      aria-hidden="true"
                      className="absolute bg-ink/10"
                      style={style(places.get(hover)!)}
                    />
                  ) : null}
                  {chosen !== null && places.has(chosen) ? (
                    <span
                      aria-hidden="true"
                      data-chosen=""
                      className="absolute bg-ink/10 outline-2 outline-offset-1 outline-ink outline-dashed"
                      style={style(places.get(chosen)!)}
                    />
                  ) : null}
                  {typing && typing.k === chosen && places.has(typing.k) ? (
                    <InlineText
                      key={`${typing.k} ${typing.n}`}
                      place={places.get(typing.k)!}
                      value={now(typing.k, typing.n)}
                      maxLength={PAGE_EDIT_LIMITS.text}
                      onChange={(text) => write(typing.k, typing.n, text)}
                      onDone={() => setTyping(null)}
                      onCancel={() => {
                        write(typing.k, typing.n, typing.before);
                        setTyping(null);
                      }}
                    />
                  ) : null}
                </div>
              );
            }}
          </WebPageView>
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-3 text-sm text-muted">
            {props.failed ? t('webPage.failed') : t('webPage.loading')}
            {props.failed ? (
              <Button variant="secondary" size="sm" onClick={props.onRetry}>
                {t('errors.retry')}
              </Button>
            ) : null}
          </div>
        )}
        <Cursors live={live} step={step.id} />
      </div>
    </div>
  );
}
