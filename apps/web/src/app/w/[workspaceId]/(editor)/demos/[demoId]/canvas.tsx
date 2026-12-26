'use client';

import { clampHotspot, setHotspot, setStepImage, type DraftStep, type Y } from '@kliki/doc';
import type { Hotspot } from '@kliki/schema';
import {
  BlurIcon,
  Button,
  cn,
  EditTextIcon,
  RecordIcon,
  ReplacePictureIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '@kliki/ui';
import { useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import type { Notice } from './editor';
import { hotspotLook } from './hotspot-look';
import type { Live } from './live';
import { Cursors } from './people';
import { TextLayer, type PictureText } from './picture-text';
import { uploadImage, UploadError } from './upload';
import type { SignedImage } from './use-demo-doc';

export type Area = { x: number; y: number; w: number; h: number };

type Props = {
  step: DraftStep;
  image: SignedImage | null;
  doc: Y.Doc;
  index: number;
  total: number;
  themeColor: string;
  blurAreas: Area[] | null;
  /** Changing texts in the picture. */
  text: PictureText;
  demoId: string;
  onBlurAreas: (areas: Area[] | null) => void;
  live: Live;
  onImage: (image: SignedImage) => void;
  onNotice: (notice: Notice) => void;
};

type Drag =
  | {
      kind: 'move' | 'nw' | 'ne' | 'sw' | 'se';
      startX: number;
      startY: number;
      start: Hotspot;
      moved: boolean;
    }
  | { kind: 'draw'; startX: number; startY: number; moved: boolean };

/** Shared with the editor's preloading, so both pick the same file. */
export const CANVAS_SIZES = '(min-width: 1280px) 1024px, 100vw';

/** Sources are listed from small to large. */
const smallestSource = (image: SignedImage) => image.srcset?.split(' ')[0] ?? image.src;

const DEFAULT_SIZE = { w: 12, h: 8 };
const CLICK_SLOP = 0.8; // percent of the image; less than this counts as a click

const round = (n: number) => Math.round(n * 100) / 100;

function rectFrom(x1: number, y1: number, x2: number, y2: number): Area {
  const x = Math.max(0, Math.min(x1, x2));
  const y = Math.max(0, Math.min(y1, y2));
  return {
    x: round(x),
    y: round(y),
    w: round(Math.min(100, Math.max(x1, x2)) - x),
    h: round(Math.min(100, Math.max(y1, y2)) - y),
  };
}

/**
 * The selected step's screenshot. Click or drag on it to place the hotspot;
 * drag the hotspot or its corners to adjust it, or use the arrow keys (Shift
 * resizes). In blur mode, drag to mark areas to hide.
 */
export function Canvas({
  step,
  image,
  doc,
  index,
  total,
  themeColor,
  blurAreas,
  onBlurAreas,
  text,
  live,
  demoId,
  onImage,
  onNotice,
}: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const clicked = useRef(-1000);
  const [draft, setDraft] = useState<Hotspot | null>(null);
  const [drawing, setDrawing] = useState<Area | null>(null);
  const hotspot = draft ?? step.hotspot;
  const blurring = blurAreas !== null;
  /** Drawing marks a part of the picture and doesn't move the hotspot. */
  const marking = blurring || text.on;
  /** Where the hotspot was before a click that turns out to be a double click. */
  const before = useRef<Hotspot | null>(null);
  const [zoom, setZoom] = useState(100);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function replace(picture: File) {
    setBusy(true);
    try {
      const next = await uploadImage(demoId, picture);
      onImage(next);
      setStepImage(doc, step.id, next.id);
      onNotice({ tone: 'success', key: 'editor.pictureReplaced' });
    } catch (error) {
      onNotice({
        tone: 'error',
        key: error instanceof UploadError ? error.key : 'common.errorGeneric',
      });
    } finally {
      setBusy(false);
    }
  }

  function point(event: React.MouseEvent) {
    const rect = box.current!.getBoundingClientRect();
    return {
      x: Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.min(100, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100)),
    };
  }

  function commit(next: Hotspot | null) {
    setHotspot(doc, step.id, next);
  }

  function startHotspotDrag(event: React.PointerEvent, kind: 'move' | 'nw' | 'ne' | 'sw' | 'se') {
    if (marking || !step.hotspot || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    box.current!.setPointerCapture(event.pointerId);
    const p = point(event);
    drag.current = { kind, startX: p.x, startY: p.y, start: step.hotspot, moved: false };
  }

  function onPointerDown(event: React.PointerEvent) {
    if (event.button !== 0 || !image) return;
    event.preventDefault();
    box.current!.setPointerCapture(event.pointerId);
    const p = point(event);
    drag.current = { kind: 'draw', startX: p.x, startY: p.y, moved: false };
  }

  function onPointerMove(event: React.PointerEvent) {
    if (event.pointerType === 'mouse') live.setCursor(point(event));
    const d = drag.current;
    if (!d) return;
    const p = point(event);
    const dx = p.x - d.startX;
    const dy = p.y - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
    d.moved = true;
    if (d.kind === 'draw') {
      const area = rectFrom(d.startX, d.startY, p.x, p.y);
      if (marking) setDrawing(area);
      else
        setDraft(
          clampHotspot({
            ...area,
            style: step.hotspot?.style ?? null,
            side: step.hotspot?.side ?? 'auto',
          }),
        );
      return;
    }
    const s = d.start;
    let next: Hotspot;
    if (d.kind === 'move') next = { ...s, x: s.x + dx, y: s.y + dy };
    else {
      const left = d.kind === 'nw' || d.kind === 'sw' ? s.x + dx : s.x;
      const right = d.kind === 'ne' || d.kind === 'se' ? s.x + s.w + dx : s.x + s.w;
      const top = d.kind === 'nw' || d.kind === 'ne' ? s.y + dy : s.y;
      const bottom = d.kind === 'sw' || d.kind === 'se' ? s.y + s.h + dy : s.y + s.h;
      next = { ...s, ...rectFrom(left, top, right, bottom) };
    }
    setDraft(clampHotspot(next));
  }

  function onPointerUp(event: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'draw') {
      if (marking) {
        const area = drawing;
        setDrawing(null);
        if (!d.moved || !area || area.w < 0.5 || area.h < 0.5) return;
        if (text.on) void text.mark(area);
        else onBlurAreas([...(blurAreas ?? []), area]);
        return;
      }
      if (d.moved && draft) commit(draft);
      else {
        // A click puts the hotspot there, keeping its size if it already has one.
        const p = point(event);
        // The second click of two mustn't take the first one's place for the old one.
        if (event.timeStamp - clicked.current > 500) before.current = step.hotspot;
        clicked.current = event.timeStamp;
        const size = step.hotspot ?? { ...DEFAULT_SIZE, style: null, side: 'auto' as const };
        commit(clampHotspot({ ...size, x: p.x - size.w / 2, y: p.y - size.h / 2 }));
      }
      setDraft(null);
      return;
    }
    if (d.moved && draft) commit(draft);
    setDraft(null);
  }

  function onHotspotKey(event: React.KeyboardEvent) {
    if (!step.hotspot) return;
    const delta = event.altKey ? 0.25 : 1;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-delta, 0],
      ArrowRight: [delta, 0],
      ArrowUp: [0, -delta],
      ArrowDown: [0, delta],
    };
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      commit(null);
      return;
    }
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    const h = step.hotspot;
    commit(
      event.shiftKey
        ? clampHotspot({ ...h, w: h.w + move[0], h: h.h + move[1] })
        : clampHotspot({ ...h, x: h.x + move[0], y: h.y + move[1] }),
    );
  }

  const ratio = image ? `${image.width} / ${image.height}` : '16 / 10';

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-3 p-4 sm:p-6 md:justify-center">
      <p className="max-w-2xl text-center text-[13px] text-muted max-md:sr-only" id="canvas-help">
        {blurring
          ? t('editor.blurHelp')
          : text.on
            ? t('pictureText.help')
            : step.hotspot
              ? t('editor.hotspotHelp')
              : t('editor.placeHelp')}
      </p>
      <div className="flex w-full justify-[safe_center] overflow-x-auto">
        <div
          ref={box}
          role="group"
          aria-label={t('editor.canvasLabel', { n: index + 1, total })}
          aria-describedby="canvas-help"
          className={cn(
            'relative max-w-none shrink-0 touch-none overflow-hidden rounded-xl border border-line bg-paper shadow-lg select-none',
            marking ? 'cursor-crosshair' : 'cursor-copy',
          )}
          style={{ aspectRatio: ratio, width: `min(${zoom}%, ${zoom * 0.64}rem)` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => live.setCursor(null)}
          onDoubleClick={(event) => {
            if (marking || step.video || !image) return;
            // The clicks before it have moved the hotspot.
            if (event.timeStamp - clicked.current < 500) commit(before.current);
            text.start(point(event));
          }}
          onPointerCancel={() => {
            drag.current = null;
            setDraft(null);
            setDrawing(null);
          }}
        >
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image.src}
              srcSet={image.srcset}
              sizes={CANVAS_SIZES}
              decoding="sync"
              alt={t('editor.screenshotAlt', { n: index + 1 })}
              draggable={false}
              className="pointer-events-none size-full bg-cover"
              // The step list has already loaded the small copy: show it until the sharp one arrives.
              style={{ backgroundImage: `url("${smallestSource(image)}")` }}
            />
          ) : (
            <div className="flex size-full items-center justify-center text-sm text-muted">
              {t('editor.imageLoading')}
            </div>
          )}
          <Cursors live={live} step={step.id} />

          {text.on ? <TextLayer tool={text} /> : null}

          {hotspot && !marking ? (
            <button
              type="button"
              aria-label={t('editor.hotspotLabel')}
              aria-describedby="canvas-help"
              onPointerDown={(e) => startHotspotDrag(e, 'move')}
              onKeyDown={onHotspotKey}
              onClick={(e) => e.stopPropagation()}
              className="absolute cursor-move rounded-md border-2 bg-white/10 outline-offset-2"
              style={{
                left: `${hotspot.x}%`,
                top: `${hotspot.y}%`,
                width: `${hotspot.w}%`,
                height: `${hotspot.h}%`,
                boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.05), 0 0 0 1px white inset',
                ...hotspotLook(hotspot, themeColor),
              }}
            >
              {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                <span
                  key={corner}
                  aria-hidden="true"
                  onPointerDown={(e) => startHotspotDrag(e, corner)}
                  className={cn(
                    'absolute size-3.5 rounded-full border-2 border-white shadow',
                    corner[0] === 'n' ? '-top-2' : '-bottom-2',
                    corner[1] === 'w' ? '-left-2' : '-right-2',
                    corner === 'nw' || corner === 'se'
                      ? 'cursor-nwse-resize'
                      : 'cursor-nesw-resize',
                  )}
                  style={{ background: themeColor }}
                />
              ))}
            </button>
          ) : null}

          {marking
            ? [...(blurAreas ?? []), ...(drawing ? [drawing] : [])].map((area, i) => (
                <div
                  key={i}
                  className="absolute border-2 border-dashed border-ink bg-ink/30"
                  style={{
                    left: `${area.x}%`,
                    top: `${area.y}%`,
                    width: `${area.w}%`,
                    height: `${area.h}%`,
                  }}
                >
                  {i < (blurAreas?.length ?? 0) ? (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => onBlurAreas((blurAreas ?? []).filter((_, j) => j !== i))}
                      aria-label={t('editor.removeArea', { n: i + 1 })}
                      className="absolute -top-3 -right-3 flex size-6 items-center justify-center rounded-full bg-ink text-xs text-paper"
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              ))
            : null}
        </div>
      </div>
      <div
        role="toolbar"
        aria-label={t('editor.tools')}
        className="sticky bottom-3 flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-paper p-1 shadow-lg"
      >
        {step.video ? null : (
          <>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={!marking}
              className="aria-pressed:bg-ink/7"
              onClick={() => {
                onBlurAreas(null);
                text.stop();
              }}
            >
              <RecordIcon />
              {t('editor.hotspot')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={text.on}
              className="aria-pressed:bg-ink/7"
              disabled={!image}
              onClick={() => {
                onBlurAreas(null);
                if (!text.on) text.start();
              }}
            >
              <EditTextIcon />
              {t('pictureText.start')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={blurring}
              className="aria-pressed:bg-ink/7"
              disabled={!image}
              onClick={() => {
                text.stop();
                onBlurAreas(blurAreas ?? []);
              }}
            >
              <BlurIcon />
              {t('editor.hideInformation')}
            </Button>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const picture = e.target.files?.[0];
                e.target.value = '';
                if (picture) void replace(picture);
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || marking}
              onClick={() => file.current?.click()}
            >
              <ReplacePictureIcon />
              {busy ? t('common.working') : t('editor.replacePicture')}
            </Button>
            <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line" />
          </>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('editor.zoomOut')}
          disabled={zoom <= 50}
          onClick={() => setZoom(zoom - 25)}
        >
          <ZoomOutIcon />
        </Button>
        <span className="w-10 text-center text-[13px] tabular-nums" aria-live="polite">
          {zoom}%
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('editor.zoomIn')}
          disabled={zoom >= 200}
          onClick={() => setZoom(zoom + 25)}
        >
          <ZoomInIcon />
        </Button>
      </div>
    </div>
  );
}
