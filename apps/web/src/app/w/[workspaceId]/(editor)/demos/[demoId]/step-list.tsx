'use client';

import { moveSteps, type DraftStep, type Y } from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import type { FlowProblem } from '@kliki/schema';
import {
  Button,
  buttonVariants,
  ChapterIcon,
  cn,
  FlagIcon,
  ImageIcon,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  PlusIcon,
  RoutingIcon,
  SoundIcon,
  VideoIcon,
} from '@kliki/ui';
import { useRef, useState, type ReactNode } from 'react';
import { useT } from '@/components/i18n';
import { openComments, type Comments } from './comments-section';
import type { Live } from './live';
import { StepPeople, useHere } from './people';
import { imageFiles } from './upload';
import type { SignedImage } from './use-demo-doc';

type Props = {
  steps: DraftStep[];
  images: Map<string, SignedImage>;
  focus: string | 'end' | null;
  selected: string[];
  endProblem: boolean;
  uploading: { done: number; total: number } | null;
  onSelect: (id: string | 'end', how?: 'only' | 'toggle' | 'range') => void;
  onFiles: (files: File[]) => void;
  doc: Y.Doc;
  onMove: (direction: -1 | 1) => void;
  onAddChapter: () => void;
  onAddFilm: () => void;
  /** Steps with something to check, and how many things there are in all. */
  problems: FlowProblem[];
  onOpenMap: () => void;
  comments: Comments;
  live: Live;
};

const DRAG_TYPE = 'application/x-demo-step';

/**
 * The demo's steps in order. Click to select (Shift for a range, Ctrl or ⌘ to
 * add), drag to reorder, or use Alt + arrow keys. Screenshots dropped here or
 * picked with the button become new steps.
 */
export function StepList(props: Props) {
  const t = useT();
  const { steps, focus, selected } = props;
  const input = useRef<HTMLInputElement>(null);
  const items = useRef(new Map<string, HTMLElement>());
  const [drop, setDrop] = useState<{ id: string | null; edge: 'before' | 'after' } | null>(null);
  const [dragging, setDragging] = useState<string[] | null>(null);
  const [filesOver, setFilesOver] = useState(false);

  function focusItem(id: string | 'end') {
    props.onSelect(id);
    requestAnimationFrame(() => items.current.get(id)?.focus());
  }

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const next = (delta: number) => {
      const target = index + delta;
      if (target >= steps.length) return focusItem('end');
      const step = steps[Math.max(0, target)];
      if (step) focusItem(step.id);
    };
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      props.onMove(event.key === 'ArrowUp' ? -1 : 1);
      const id = steps[index]?.id;
      if (id) requestAnimationFrame(() => items.current.get(id)?.focus());
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      next(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      next(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      if (steps[0]) focusItem(steps[0].id);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusItem('end');
    }
  }

  function dropTarget(event: React.DragEvent, id: string) {
    const rect = event.currentTarget.getBoundingClientRect();
    const horizontal = rect.width > rect.height * 1.5 ? false : window.innerWidth < 768;
    const edge = horizontal
      ? event.clientX < rect.left + rect.width / 2
        ? 'before'
        : 'after'
      : event.clientY < rect.top + rect.height / 2
        ? 'before'
        : 'after';
    return { id, edge } as const;
  }

  function finishDrop(event: React.DragEvent) {
    event.preventDefault();
    setFilesOver(false);
    const files = imageFiles(event.dataTransfer.files);
    const target = drop;
    setDrop(null);
    if (files.length) {
      props.onFiles(files);
      return;
    }
    if (!dragging || !target) return;
    let afterId: string | null | 'end';
    if (target.id === null) afterId = 'end';
    else if (target.edge === 'after') afterId = target.id;
    else {
      const index = steps.findIndex((s) => s.id === target.id);
      afterId =
        steps
          .slice(0, index)
          .filter((s) => !dragging.includes(s.id))
          .at(-1)?.id ?? null;
    }
    moveSteps(props.doc, dragging, afterId);
    setDragging(null);
  }

  const here = useHere(props.live);

  return (
    <nav
      aria-label={t('editor.steps')}
      className={cn(
        'flex shrink-0 flex-col border-line bg-surface md:w-52 md:border-r',
        'max-md:border-t',
        filesOver && 'bg-ink/10',
      )}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setFilesOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFilesOver(false);
      }}
      onDrop={finishDrop}
    >
      <div className="flex items-center gap-1 px-3 pt-2 md:pt-3">
        <p className="mr-auto text-[13px] font-semibold">
          {props.uploading
            ? t('editor.uploading', props.uploading)
            : steps.length === 1
              ? t('editor.stepCountOne')
              : steps.length
                ? t('editor.stepCount', { count: steps.length })
                : t('editor.noSteps')}
        </p>
        {props.problems.length ? (
          <Button variant="ghost" size="sm" className="px-2 text-danger" onClick={props.onOpenMap}>
            {t('flow.checkCount', { count: props.problems.length })}
          </Button>
        ) : null}
        <input
          ref={input}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const files = imageFiles(e.target.files);
            e.target.value = '';
            props.onFiles(files);
          }}
        />
        <Menu>
          <MenuTrigger
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
            aria-label={t('editor.addSteps')}
            title={t('editor.addSteps')}
            disabled={!!props.uploading}
          >
            <PlusIcon />
          </MenuTrigger>
          <MenuContent align="start" className="w-64">
            <Way
              icon={<ImageIcon />}
              name="editor.addScreenshots"
              help="editor.addScreenshotsHelp"
              go={() => input.current?.click()}
            />
            <Way
              icon={<VideoIcon />}
              name="film.add"
              help="editor.addVideoHelp"
              go={props.onAddFilm}
            />
            <Way
              icon={<ChapterIcon />}
              name="chapter.add"
              help="editor.addChapterHelp"
              go={props.onAddChapter}
            />
          </MenuContent>
        </Menu>
      </div>
      <ol
        role="listbox"
        aria-label={t('editor.steps')}
        aria-multiselectable="true"
        className="flex min-h-0 flex-1 gap-1.5 overflow-auto p-2 max-md:flex-row md:flex-col"
      >
        {steps.map((step, index) => {
          const image = step.assetId ? props.images.get(step.assetId) : undefined;
          const isSelected = selected.includes(step.id);
          const isFocus = focus === step.id;
          const chapter = step.kind === 'chapter';
          const name = chapter ? step.heading || t('chapter.untitled') : step.caption;
          const trouble = props.problems.some((p) => p.stepId === step.id);
          const notes = openComments(props.comments, step.id);
          return (
            <li
              key={step.id}
              ref={(node) => {
                if (node) items.current.set(step.id, node);
                else items.current.delete(step.id);
              }}
              role="option"
              aria-selected={isSelected}
              aria-label={`${t('player.stepOf', { n: index + 1, total: steps.length })}. ${name || t('player.untitledStep')}${trouble ? `. ${t('editor.needsAttention')}` : ''}${notes ? `. ${t('comments.open', { count: notes })}` : ''}${here(step.id) ? `. ${here(step.id)}` : ''}`}
              tabIndex={isFocus || (focus === null && index === 0) ? 0 : -1}
              draggable
              onDragStart={(e) => {
                const ids = isSelected
                  ? steps.filter((s) => selected.includes(s.id)).map((s) => s.id)
                  : [step.id];
                setDragging(ids);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(DRAG_TYPE, ids.join(','));
              }}
              onDragEnd={() => {
                setDragging(null);
                setDrop(null);
              }}
              onDragOver={(e) => {
                if (!dragging && !e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                if (dragging) setDrop(dropTarget(e, step.id));
                else setFilesOver(true);
              }}
              onDrop={finishDrop}
              onClick={(e) =>
                props.onSelect(
                  step.id,
                  e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'only',
                )
              }
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  props.onSelect(
                    step.id,
                    e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'only',
                  );
                  return;
                }
                onKeyDown(e, index);
              }}
              className={cn(
                'group relative flex shrink-0 cursor-pointer flex-col gap-1.5 rounded-xl border-2 p-1.5 outline-none select-none max-md:w-32',
                isSelected ? 'border-ink bg-paper' : 'border-transparent hover:bg-ink/5',
                isFocus && 'ring-2 ring-ink/20',
                dragging?.includes(step.id) && 'opacity-50',
                'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus',
              )}
            >
              {drop?.id === step.id ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute right-1 left-1 h-0.5 rounded bg-focus',
                    drop.edge === 'before' ? '-top-1.5' : '-bottom-1.5',
                  )}
                />
              ) : null}
              <span className="relative aspect-[16/10] w-full shrink-0 overflow-hidden rounded-md border border-line bg-paper">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image.src}
                    srcSet={image.srcset}
                    sizes="160px"
                    alt=""
                    draggable={false}
                    className="size-full object-cover object-top"
                  />
                ) : chapter ? (
                  <span
                    aria-hidden="true"
                    className="flex size-full items-center justify-center gap-1.5 text-xs font-medium"
                  >
                    <ChapterIcon size={14} />
                    {t('chapter.title')}
                  </span>
                ) : null}
                {step.hotspot ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute rounded-sm border border-white',
                      step.hotspot.style === 'spotlight'
                        ? 'shadow-[0_0_0_999px_rgb(0_0_0/0.45)]'
                        : 'bg-[#ff5a1f]/70',
                    )}
                    style={{
                      left: `${step.hotspot.x}%`,
                      top: `${step.hotspot.y}%`,
                      width: `${step.hotspot.w}%`,
                      height: `${step.hotspot.h}%`,
                    }}
                  />
                ) : null}
                <StepPeople live={props.live} step={step.id} />
              </span>
              <span className="flex min-w-0 items-start gap-1.5 text-xs">
                <span className="shrink-0 text-muted tabular-nums">{index + 1}</span>
                <span className={cn('line-clamp-2 min-w-0 flex-1', isFocus && 'font-semibold')}>
                  {name}
                </span>
                <span aria-hidden="true" className="flex shrink-0 gap-1">
                  {step.choices.length ? <RoutingIcon size={14} className="text-muted" /> : null}
                  {step.voice ? <SoundIcon size={14} className="text-muted" /> : null}
                  {trouble ? (
                    <span className="rounded bg-danger px-1.5 font-medium text-paper">!</span>
                  ) : null}
                  {notes ? (
                    <span className="rounded border border-line bg-paper px-1.5 tabular-nums">
                      {notes}
                    </span>
                  ) : null}
                </span>
              </span>
            </li>
          );
        })}
        <li
          ref={(node) => {
            if (node) items.current.set('end', node);
            else items.current.delete('end');
          }}
          role="option"
          aria-selected={focus === 'end'}
          tabIndex={focus === 'end' ? 0 : -1}
          onClick={() => props.onSelect('end')}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              props.onSelect('end');
              return;
            }
            onKeyDown(e, steps.length);
          }}
          onDragOver={(e) => {
            if (!dragging) return;
            e.preventDefault();
            setDrop({ id: null, edge: 'before' });
          }}
          onDrop={finishDrop}
          className={cn(
            'relative flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border-2 bg-paper p-2.5 text-[13px] outline-none max-md:w-32',
            focus === 'end' ? 'border-ink' : 'border-line hover:border-ink/30',
            'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus',
          )}
        >
          {drop?.id === null ? (
            <span
              aria-hidden="true"
              className="absolute right-1 -top-1.5 left-1 h-0.5 rounded bg-focus"
            />
          ) : null}
          <FlagIcon size={14} />
          <span className="flex-1 font-medium">{t('editor.endScreen')}</span>
          <StepPeople live={props.live} step="end" />
          <span className="sr-only">{here('end')}</span>
          {props.endProblem ? (
            <span className="text-xs font-medium text-danger">{t('editor.needsAttention')}</span>
          ) : null}
        </li>
      </ol>
    </nav>
  );
}

function Way(props: { icon: ReactNode; name: MessageKey; help: MessageKey; go: () => void }) {
  const t = useT();
  return (
    <MenuItem onSelect={props.go} className="items-start">
      <span className="mt-0.5">{props.icon}</span>
      <span>
        <span className="block">{t(props.name)}</span>
        <span className="block text-[13px] text-muted">{t(props.help)}</span>
      </span>
    </MenuItem>
  );
}
