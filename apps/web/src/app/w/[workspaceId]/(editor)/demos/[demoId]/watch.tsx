'use client';

import { ArrowLeftIcon, buttonVariants, cn, PlayIcon } from '@kliki/ui';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useT } from '@/components/i18n';
import { CANVAS_SIZES } from './canvas';
import { ChapterCanvas } from './chapter';
import { EndPreview, stepImages } from './editor';
import { hotspotLook } from './hotspot-look';
import { useLive } from './live';
import { Cursors, People, StepPeople, useFollow, useHere } from './people';
import { PageCanvas } from './page-canvas';
import { useWebPage } from './web-page';
import { useDemoDoc, useImages, type SignedImage } from './use-demo-doc';

/** The draft as it is being made, for people who may look but not change it. */
export function Watch(props: {
  workspaceId: string;
  demoId: string;
  initialState: string;
  initialImages: SignedImage[];
  themeColor: string;
  pageScript: string;
}) {
  const t = useT();
  const demo = useDemoDoc(props.demoId, props.initialState);
  const { steps } = demo;
  const { images, refresh } = useImages(
    props.workspaceId,
    props.initialImages,
    steps.flatMap(stepImages),
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [following, setFollowing] = useState<string | null>(null);
  const step = steps.find((s) => s.id === chosen) ?? (chosen === 'end' ? null : (steps[0] ?? null));
  const at = step?.id ?? (chosen === 'end' ? 'end' : null);
  const live = useLive(demo.doc, props.demoId, at, {
    onMessage: (message) => {
      if (message.t === 'image') refresh(message.id);
      // Another role or no access any more: the page itself knows what to show.
      else if (message.t === 'role' || message.t === 'out') {
        live.close();
        window.location.reload();
      }
    },
  });
  const go = useCallback((id: string) => setChosen(id), []);
  useFollow(live, following, go, () => setFollowing(null));
  const pick = (id: string) => {
    setFollowing(null);
    go(id);
  };
  const image = step?.assetId ? (images.get(step.assetId) ?? null) : null;
  const webPage = useWebPage(props.workspaceId, step?.page?.assetId ?? null);
  const here = useHere(live);
  const n = step ? steps.indexOf(step) + 1 : 0;

  return (
    <div className="flex h-dvh flex-col bg-paper">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <Link
          href={`/w/${props.workspaceId}`}
          className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2' })}
          aria-label={t('editor.back')}
        >
          <ArrowLeftIcon />
        </Link>
        <h1 className="min-w-0 truncate font-semibold">{demo.title || t('editor.untitled')}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <People live={live} following={following} onFollow={setFollowing} />
          <Link
            href={`/w/${props.workspaceId}/demos/${props.demoId}/results`}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            {t('editor.results')}
          </Link>
          <a
            href={`/w/${props.workspaceId}/demos/${props.demoId}/preview`}
            target="_blank"
            rel="noopener"
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <PlayIcon />
            {t('editor.preview')}
          </a>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav
          aria-label={t('editor.steps')}
          className="shrink-0 overflow-auto border-line max-md:max-h-48 max-md:border-b md:w-60 md:border-r"
        >
          <ol className="flex flex-col gap-1 p-2">
            {[...steps, null].map((s, i) => (
              <li key={s?.id ?? 'end'}>
                <button
                  type="button"
                  aria-current={at === (s?.id ?? 'end') ? 'step' : undefined}
                  onClick={() => pick(s?.id ?? 'end')}
                  className={cn(
                    'relative flex min-h-11 w-full items-center gap-2 rounded-xl border p-2 text-left text-sm',
                    at === (s?.id ?? 'end')
                      ? 'border-ink bg-surface'
                      : 'border-transparent hover:bg-surface',
                  )}
                >
                  <span className="w-5 shrink-0 text-right text-xs text-muted tabular-nums">
                    {s ? i + 1 : ''}
                  </span>
                  <span className="line-clamp-2 pr-6">
                    {s
                      ? (s.kind === 'chapter' ? s.heading : s.caption) || t('player.untitledStep')
                      : t('editor.endScreen')}
                  </span>
                  <StepPeople live={live} step={s?.id ?? 'end'} />
                  <span className="sr-only">{here(s?.id ?? 'end')}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <main
          id="main"
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto bg-surface p-4 sm:p-8"
        >
          <p className="text-sm text-muted">{t('live.watching')}</p>
          {step?.kind === 'chapter' ? (
            <ChapterCanvas step={step} image={image} watching />
          ) : step?.page ? (
            <>
              <PageCanvas
                key={step.id}
                step={step}
                loaded={webPage.page}
                failed={webPage.failed}
                onRetry={webPage.retry}
                images={images}
                scriptPath={props.pageScript}
                index={n - 1}
                total={steps.length}
                themeColor={props.themeColor}
                live={live}
                chosen={null}
              />
              <p className="mx-auto w-full max-w-5xl whitespace-pre-wrap">{step.caption}</p>
            </>
          ) : step ? (
            <>
              <div
                className="relative w-full max-w-5xl self-center overflow-hidden rounded-xl border border-line bg-paper"
                style={{ aspectRatio: image ? `${image.width} / ${image.height}` : '16 / 10' }}
                onPointerMove={(e) => {
                  if (e.pointerType !== 'mouse') return;
                  const box = e.currentTarget.getBoundingClientRect();
                  live.setCursor({
                    x: ((e.clientX - box.left) / box.width) * 100,
                    y: ((e.clientY - box.top) / box.height) * 100,
                  });
                }}
                onPointerLeave={() => live.setCursor(null)}
              >
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image.src}
                    srcSet={image.srcset}
                    sizes={CANVAS_SIZES}
                    alt={t('editor.screenshotAlt', { n })}
                    draggable={false}
                    className="size-full"
                  />
                ) : null}
                {step.hotspot ? (
                  <span
                    aria-hidden="true"
                    className="absolute rounded-md border-2"
                    style={{
                      left: `${step.hotspot.x}%`,
                      top: `${step.hotspot.y}%`,
                      width: `${step.hotspot.w}%`,
                      height: `${step.hotspot.h}%`,
                      ...hotspotLook(step.hotspot, props.themeColor),
                    }}
                  />
                ) : null}
                <Cursors live={live} step={step.id} />
              </div>
              <p className="mx-auto w-full max-w-5xl whitespace-pre-wrap">{step.caption}</p>
            </>
          ) : at === 'end' ? (
            <EndPreview message={demo.endMessage} button={demo.endButton} />
          ) : (
            <p className="m-auto text-muted">{t('live.noSteps')}</p>
          )}
        </main>
      </div>
    </div>
  );
}
