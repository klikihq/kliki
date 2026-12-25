'use client';

import type { DraftStep } from '@kliki/doc';
import { Button } from '@kliki/ui';
import { useRef, useState } from 'react';
import { useT } from '@/components/i18n';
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
                    void find.current(p.x, p.y).then(onChoose);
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
                      style={{ ...style(hot), borderColor: props.themeColor }}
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
