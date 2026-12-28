'use client';

import {
  addChapter,
  addSteps,
  deleteSteps,
  duplicateSteps,
  nudgeSteps,
  pasteSteps,
  restoreStep,
  stepsMap,
  titleText,
  type Y,
  type DraftStep,
} from '@kliki/doc';
import type { MessageKey, Vars } from '@kliki/i18n';
import { DEMO_LIMITS, flowProblems, Step, waysOn, type HotspotStyle } from '@kliki/schema';
import {
  Alert,
  ArrowLeftIcon,
  Button,
  buttonVariants,
  CheckListIcon,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  HistoryIcon,
  ImageIcon,
  KeyboardIcon,
  LanguageIcon,
  MapIcon,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  MoreIcon,
  PlayIcon,
  RecordIcon,
  RedoIcon,
  ReplaceIcon,
  ResultsIcon,
  SoundIcon,
  SparkIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
  VideoIcon,
} from '@kliki/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { deleteDemoAction } from '@/actions/demos';
import { SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import { Canvas, CANVAS_SIZES, type Area } from './canvas';
import { ChapterCanvas } from './chapter';
import { useComments } from './comments-section';
import type { LinkableDemo } from './flow-section';
import { Inspector, type InspectorTab } from './inspector';
import { useLive } from './live';
import { PageCanvas } from './page-canvas';
import { People, useFollow } from './people';
import { usePictureText } from './picture-text';
import { SharedInput } from './shared-text';
import { MapDialog } from './map-dialog';
import { CheckDialog } from './check-dialog';
import { ReplaceDialog } from './replace-dialog';
import { ShareDialog, type Sharing } from './share-dialog';
import { StepList } from './step-list';
import { FilmDialog, type FilmPart } from './film-dialog';
import { imageFiles, uploadImage, UploadError } from './upload';
import { TranslateDialog } from './translate-dialog';
import { useDemoDoc, useImages, type SignedImage } from './use-demo-doc';
import { recordAgainAction } from '@/actions/recordings';
import { useWebPage, type Spot } from './web-page';
import { NarrationDialog } from './narration-dialog';
import { WritingDialog, type AiInfo, type WritingTask } from './writing-dialog';
import { VersionsDialog } from './versions-dialog';

export type EditorProps = {
  workspaceId: string;
  demoId: string;
  publicId: string;
  canDeletePeople: boolean;
  appUrl: string;
  /** Our script for the frames that show saved web pages. */
  pageScript: string;
  initialState: string;
  initialImages: SignedImage[];
  theme: { color: string; hotspotStyle: HotspotStyle };
  sharing: Sharing;
  canPublish: boolean;
  canDelete: boolean;
  canManageEmbed: boolean;
  /** It was recorded from a plan that can be carried out again. */
  canRecordAgain: boolean;
  embedDomains: string[];
  /** Published demos of this workspace that steps can lead to. */
  linkable: LinkableDemo[];
  /** null = AI isn't set up. */
  ai: AiInfo | null;
  canManageAi: boolean;
  canManageSpeech: boolean;
  /** Asked for with "New demo": opens the video window. */
  startWithVideo: boolean;
};

export type Notice = { tone: 'error' | 'success' | 'info'; key: MessageKey; vars?: Vars } | null;

const CLIPBOARD_TYPE = 'demo-steps';
const ClipboardSteps = z.object({
  type: z.literal(CLIPBOARD_TYPE),
  workspaceId: z.string(),
  steps: z.array(Step).min(1).max(DEMO_LIMITS.steps),
});

/** A step's picture, and pictures put into its web page. */
export const stepImages = (s: DraftStep) => [
  ...(s.assetId ? [s.assetId] : []),
  ...((s.page ?? s.pageAside)?.edits ?? []).flatMap((e) => (e.type === 'image' ? [e.assetId] : [])),
];

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

const mod = (event: KeyboardEvent | React.KeyboardEvent) => event.metaKey || event.ctrlKey;

export function Editor(props: EditorProps) {
  const t = useT();
  const demo = useDemoDoc(props.demoId, props.initialState);
  const { doc, undo, steps } = demo;
  const router = useRouter();
  const {
    images,
    add: addImage,
    refresh: refreshImage,
  } = useImages(props.workspaceId, props.initialImages, steps.flatMap(stepImages));
  const comments = useComments(props.demoId);
  const problems = useMemo(() => flowProblems({ steps }), [steps]);

  const [focusState, setFocus] = useState<string | 'end' | null>(() => steps[0]?.id ?? null);
  const [selectedState, setSelected] = useState<string[]>(() => (steps[0] ? [steps[0].id] : []));
  const [tab, setTab] = useState<InspectorTab>('step');
  const [blurAreas, setBlurAreas] = useState<Area[] | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  /** The step this person was on when someone else deleted it. */
  const [lost, setLost] = useState<DraftStep | null>(null);
  const [following, setFollowing] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [dialog, setDialog] = useState<
    | 'share'
    | 'film'
    | 'versions'
    | 'shortcuts'
    | 'delete'
    | 'map'
    | 'translate'
    | 'replace'
    | 'writing'
    | 'narration'
    | 'check'
    | null
  >(props.startWithVideo ? 'film' : null);
  const [writing, setWriting] = useState<{ task: WritingTask; lang?: string }>({
    task: 'captions',
  });
  /** The chosen element of the page on screen. */
  const [chosen, setChosen] = useState<{ step: string; k: number } | null>(null);
  const [changedSincePublish, setChangedSincePublish] = useState(props.sharing.changed);

  // Focus and selection only point at steps that still exist (after undo, delete or restore).
  const ids = useMemo(() => new Set(steps.map((s) => s.id)), [steps]);
  const { focus, selected } = useMemo(() => {
    const kept = selectedState.filter((id) => ids.has(id));
    const f: string | 'end' | null =
      focusState === 'end'
        ? 'end'
        : focusState && ids.has(focusState)
          ? focusState
          : (kept[0] ?? steps[0]?.id ?? null);
    return { focus: f, selected: kept.length || f === 'end' || f === null ? kept : [f] };
  }, [focusState, selectedState, ids, steps]);

  useEffect(() => {
    const onChange = () => setChangedSincePublish(true);
    doc.on('update', onChange);
    return () => doc.off('update', onChange);
  }, [doc]);

  const focusStep = useMemo(() => steps.find((s) => s.id === focus) ?? null, [steps, focus]);
  const focusIndex = focusStep ? steps.indexOf(focusStep) : -1;
  // ---------------------------------------------------------------------------
  // The others
  // ---------------------------------------------------------------------------

  const live = useLive(doc, props.demoId, focus, {
    onMessage: (message) => {
      if (message.t === 'comments') comments.reload();
      else if (message.t === 'image') refreshImage(message.id);
      else if (message.t === 'published') {
        setChangedSincePublish(false);
        router.refresh();
      } else if (message.t === 'role' && message.role !== 'viewer') router.refresh();
      else {
        // They may no longer edit, or not even look. The page itself knows what to show.
        live.close();
        setEnded(true);
      }
    },
  });
  const { saver, status } = demo;
  useEffect(() => {
    if (ended) void saver.flush();
  }, [ended, saver]);
  useEffect(() => {
    // Signed out with something unsaved: the saver goes on trying, and it can still be saved
    // after signing in in another tab. Without the right to edit it never can.
    if (!ended) return;
    if (saver.refused) saver.discard();
    if (!saver.dirty) window.location.reload();
  }, [ended, saver, status]);

  const lastFocus = useRef(focusStep);
  useEffect(() => {
    lastFocus.current = focusStep;
  }, [focusStep]);
  useEffect(() => {
    const map = stepsMap(doc);
    const onSteps: Parameters<typeof map.observe>[0] = (event, transaction) => {
      const mine = lastFocus.current;
      if (!transaction.local && mine && event.changes.keys.get(mine.id)?.action === 'delete')
        setLost(mine);
    };
    map.observe(onSteps);
    return () => map.unobserve(onSteps);
  }, [doc]);

  const webPage = useWebPage(props.workspaceId, focusStep?.page?.assetId ?? null);
  const chosenHere = chosen && chosen.step === focusStep?.id ? chosen.k : null;
  /** Where elements of the page on screen are. */
  const places = useRef(new Map<number, Spot>());
  const choose = (k: number | null) =>
    setChosen(k === null || !focusStep ? null : { step: focusStep.id, k });

  const focusImage = focusStep?.assetId ? (images.get(focusStep.assetId) ?? null) : null;

  const pictureText = usePictureText({
    doc,
    demoId: props.demoId,
    step: focusStep,
    image: focusImage,
    onImage: addImage,
    onNotice: setNotice,
  });
  const stopText = useRef(pictureText.stop);
  useEffect(() => {
    stopText.current = pictureText.stop;
  });

  // Load the neighbouring screenshots ahead, so moving between steps doesn't flash.
  const nearby = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    if (focusIndex < 0) return;
    nearby.current = [focusIndex + 1, focusIndex - 1].flatMap((i) => {
      const source = images.get(steps[i]?.assetId ?? '');
      if (!source) return [];
      const image = new Image();
      image.sizes = CANVAS_SIZES;
      if (source.srcset) image.srcset = source.srcset;
      image.src = source.src;
      return [image];
    });
    // Only when the step or the image links change, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusIndex, images]);

  const go = useCallback(
    (id: string | 'end', how: 'only' | 'toggle' | 'range' = 'only') => {
      setBlurAreas(null);
      stopText.current();
      if (id === 'end') {
        setFocus('end');
        setSelected([]);
        return;
      }
      setFocus(id);
      setSelected((current) => {
        if (how === 'toggle')
          return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
        if (how === 'range') {
          const anchor = current.at(-1);
          const from = steps.findIndex((s) => s.id === anchor);
          const to = steps.findIndex((s) => s.id === id);
          if (from < 0 || to < 0) return [id];
          const [a, b] = from < to ? [from, to] : [to, from];
          return steps.slice(a, b + 1).map((s) => s.id);
        }
        return [id];
      });
    },
    [steps],
  );
  /** Choosing a step yourself ends following someone. */
  const select = useCallback<typeof go>(
    (id, how) => {
      setFollowing(null);
      go(id, how);
    },
    [go],
  );
  useFollow(live, following, go, () => setFollowing(null));

  // ---------------------------------------------------------------------------
  // Step actions
  // ---------------------------------------------------------------------------

  const selection = useCallback(
    () => steps.filter((s) => selected.includes(s.id)).map((s) => s.id),
    [steps, selected],
  );

  const removeSelected = useCallback(() => {
    const list = selection();
    if (!list.length) return;
    const last = steps.findIndex((s) => s.id === list.at(-1));
    const after =
      steps.slice(last + 1).find((s) => !list.includes(s.id)) ??
      steps
        .slice(0, last)
        .reverse()
        .find((s) => !list.includes(s.id));
    deleteSteps(doc, list);
    setNotice({
      tone: 'info',
      key: list.length === 1 ? 'editor.deletedOne' : 'editor.deletedMany',
      vars: { count: list.length },
    });
    if (after) {
      setFocus(after.id);
      setSelected([after.id]);
    }
  }, [doc, selection, steps]);

  const duplicateSelected = useCallback(() => {
    const created = duplicateSteps(doc, selection());
    if (created.length) {
      setFocus(created[0]!);
      setSelected(created);
    }
  }, [doc, selection]);

  const move = useCallback(
    (direction: -1 | 1) => nudgeSteps(doc, selection(), direction),
    [doc, selection],
  );

  const addFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setNotice(null);
      setUploading({ done: 0, total: files.length });
      let after: string | 'end' = focus && focus !== 'end' ? focus : 'end';
      let firstNew: string | null = null;
      let failed: MessageKey | null = null;
      for (const [i, file] of files.entries()) {
        try {
          const image = await uploadImage(props.demoId, file);
          addImage(image);
          const [id] = addSteps(doc, [{ assetId: image.id }], after);
          if (id) {
            after = id;
            firstNew ??= id;
          }
        } catch (error) {
          failed = error instanceof UploadError ? error.key : 'common.errorGeneric';
        }
        setUploading({ done: i + 1, total: files.length });
      }
      setUploading(null);
      if (firstNew) {
        setFocus(firstNew);
        setSelected([firstNew]);
      }
      if (failed) setNotice({ tone: 'error', key: failed });
    },
    [addImage, doc, focus, props.demoId],
  );

  /** Every part of a film becomes a step after the one before it. */
  const filmPlace = useRef<string | 'end' | null>(null);
  const openFilm = useCallback(() => {
    filmPlace.current = null;
    setDialog('film');
  }, []);
  const addFilmPart = useCallback(
    ({ image, video }: FilmPart) => {
      addImage(image);
      const after = filmPlace.current ?? (focus && focus !== 'end' ? focus : 'end');
      const [id] = addSteps(doc, [{ assetId: image.id, video }], after);
      if (!id) return;
      if (!filmPlace.current) {
        setFocus(id);
        setSelected([id]);
      }
      filmPlace.current = id;
    },
    [addImage, doc, focus],
  );

  const newChapter = useCallback(() => {
    const id = addChapter(doc, focus && focus !== 'end' ? focus : 'end');
    setFocus(id);
    setSelected([id]);
  }, [doc, focus]);

  // ---------------------------------------------------------------------------
  // Keyboard, copy and paste
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (dialog) return;
      const typing = isTyping(event.target);
      const key = event.key.toLowerCase();
      if (mod(event) && key === 'z' && !typing) {
        event.preventDefault();
        if (event.shiftKey) undo.redo();
        else undo.undo();
        return;
      }
      if (mod(event) && key === 'y' && !typing) {
        event.preventDefault();
        undo.redo();
        return;
      }
      if (mod(event) && key === 's') {
        event.preventDefault();
        void demo.saver.flush();
        return;
      }
      if (typing) return;
      if (mod(event) && key === 'd') {
        event.preventDefault();
        duplicateSelected();
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && !mod(event)) {
        if (selected.length && !blurAreas) {
          event.preventDefault();
          removeSelected();
        }
      } else if (event.key === '?') {
        event.preventDefault();
        setDialog('shortcuts');
      } else if (event.key === 'Escape') {
        setBlurAreas(null);
        stopText.current();
      }
    };

    const onCopy = (event: ClipboardEvent) => {
      if (isTyping(event.target) || window.getSelection()?.toString()) return;
      const list = steps.filter((s) => selected.includes(s.id));
      if (!list.length || !event.clipboardData) return;
      const payload = {
        type: CLIPBOARD_TYPE,
        workspaceId: props.workspaceId,
        steps: list.map(({ order: _order, ...step }) => step),
      };
      event.clipboardData.setData('text/plain', JSON.stringify(payload));
      event.preventDefault();
      setNotice({
        tone: 'info',
        key: list.length === 1 ? 'editor.copiedOne' : 'editor.copiedMany',
        vars: { count: list.length },
      });
    };

    const onPaste = (event: ClipboardEvent) => {
      if (isTyping(event.target) || !event.clipboardData) return;
      const files = imageFiles(event.clipboardData.items);
      if (files.length) {
        event.preventDefault();
        void addFiles(files);
        return;
      }
      const raw = event.clipboardData.getData('text/plain');
      if (!raw.includes(CLIPBOARD_TYPE)) return;
      let parsed;
      try {
        parsed = ClipboardSteps.safeParse(JSON.parse(raw));
      } catch {
        return;
      }
      if (!parsed.success) return;
      event.preventDefault();
      if (parsed.data.workspaceId !== props.workspaceId) {
        setNotice({ tone: 'error', key: 'editor.pasteOtherWorkspace' });
        return;
      }
      const created = pasteSteps(doc, parsed.data.steps, focus && focus !== 'end' ? focus : 'end');
      if (created.length) {
        setFocus(created[0]!);
        setSelected(created);
      }
    };

    window.addEventListener('keydown', onKey);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [
    addFiles,
    blurAreas,
    demo.saver,
    dialog,
    doc,
    duplicateSelected,
    focus,
    props.workspaceId,
    removeSelected,
    selected,
    steps,
    undo,
  ]);

  // ---------------------------------------------------------------------------

  const previewHref = `/w/${props.workspaceId}/demos/${props.demoId}/preview`;
  async function openPreview(event: React.MouseEvent) {
    // Save first so the preview shows the latest changes.
    if (!demo.saver.dirty) return;
    event.preventDefault();
    const tab = window.open('about:blank', '_blank');
    await demo.saver.flush();
    if (tab) tab.location.href = previewHref;
    else window.open(previewHref, '_blank');
  }

  return (
    <div className="flex h-dvh flex-col bg-paper">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2">
        <Link
          href={`/w/${props.workspaceId}`}
          className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2' })}
          aria-label={t('editor.back')}
        >
          <ArrowLeftIcon />
        </Link>
        <TitleField value={demo.title} text={() => titleText(doc)} />
        <SaveIndicator
          status={demo.status}
          error={demo.saveError}
          onRetry={() => void demo.saver.flush()}
        />
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            onClick={() => undo.undo()}
            disabled={!demo.canUndo}
            aria-label={t('editor.undo')}
            title={t('editor.undo')}
          >
            <UndoIcon />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            onClick={() => undo.redo()}
            disabled={!demo.canRedo}
            aria-label={t('editor.redo')}
            title={t('editor.redo')}
          >
            <RedoIcon />
          </Button>
          <People live={live} following={following} onFollow={setFollowing} />
          <Link
            href={`/w/${props.workspaceId}/demos/${props.demoId}/results`}
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
            aria-label={t('editor.results')}
            title={t('editor.results')}
          >
            <ResultsIcon />
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDialog('versions')}
            aria-label={t('editor.versions')}
            title={t('editor.versions')}
          >
            <HistoryIcon />
          </Button>
          <a
            href={previewHref}
            target="_blank"
            rel="noopener"
            onClick={openPreview}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <PlayIcon />
            <span className="max-sm:sr-only">{t('editor.preview')}</span>
          </a>
          <Button size="sm" onClick={() => setDialog('share')}>
            {props.sharing.published ? t('editor.share') : t('editor.publish')}
          </Button>
          <Menu>
            <MenuTrigger
              className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2' })}
              aria-label={t('editor.more')}
            >
              <MoreIcon />
            </MenuTrigger>
            <MenuContent align="end">
              <MenuLabel>{t('editor.wholeDemo')}</MenuLabel>
              <MenuItem
                onSelect={() => {
                  setWriting({ task: 'captions' });
                  setDialog('writing');
                }}
              >
                <SparkIcon />
                {t('writing.title')}
              </MenuItem>
              <MenuItem onSelect={() => setDialog('narration')}>
                <SoundIcon />
                {t('narration.title')}
              </MenuItem>
              <MenuItem
                onSelect={() =>
                  void demo.saver
                    .flush()
                    .then(() => router.push(`/w/${props.workspaceId}/demos/${props.demoId}/video`))
                }
              >
                <VideoIcon />
                {t('video.open')}
              </MenuItem>
              <MenuItem onSelect={() => setDialog('check')}>
                <CheckListIcon />
                {t('check.title')}
              </MenuItem>
              <MenuItem onSelect={() => setDialog('map')}>
                <MapIcon />
                {t('flow.map')}
              </MenuItem>
              <MenuItem onSelect={() => setDialog('translate')}>
                <LanguageIcon />
                {t('translate.title')}
              </MenuItem>
              <MenuItem onSelect={() => setDialog('replace')}>
                <ReplaceIcon />
                {t('replace.title')}
              </MenuItem>
              <MenuItem onSelect={() => setDialog('shortcuts')}>
                <KeyboardIcon />
                {t('editor.shortcuts')}
              </MenuItem>
              {props.canRecordAgain ? (
                <MenuItem
                  onSelect={() => {
                    void recordAgainAction(props.demoId).then((state) => {
                      if (state.error) setNotice({ tone: 'error', key: state.error });
                    });
                  }}
                >
                  <RecordIcon />
                  {t('editor.recordAgain')}
                </MenuItem>
              ) : null}
              {props.canDelete ? (
                <>
                  <MenuSeparator />
                  <MenuItem onSelect={() => setDialog('delete')} className="text-danger">
                    <TrashIcon />
                    {t('editor.deleteDemo')}
                  </MenuItem>
                </>
              ) : null}
            </MenuContent>
          </Menu>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <StepList
          steps={steps}
          images={images}
          focus={focus}
          selected={selected}
          endProblem={demo.endProblem !== null}
          uploading={uploading}
          onSelect={select}
          onFiles={addFiles}
          doc={doc}
          onMove={move}
          onAddChapter={newChapter}
          onAddFilm={openFilm}
          problems={problems}
          onOpenMap={() => setDialog('map')}
          comments={comments}
          live={live}
        />

        <main
          id="main"
          className="relative flex min-h-0 min-w-0 flex-col overflow-auto bg-[#eeeef1] max-md:order-first max-md:max-h-[45dvh] max-md:shrink-0 md:flex-1"
        >
          {lost ? (
            <div className="sticky top-0 z-10 p-3">
              <Alert tone="info" className="flex items-center gap-3 shadow-sm">
                <span className="flex-1">{t('live.stepDeleted')}</span>
                {ids.has(lost.id) ? null : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      restoreStep(doc, lost);
                      setLost(null);
                      setFocus(lost.id);
                      setSelected([lost.id]);
                    }}
                  >
                    {t('live.bringBack')}
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setLost(null)}>
                  {t('common.dismiss')}
                </Button>
              </Alert>
            </div>
          ) : null}
          {notice ? (
            <div className="sticky top-0 z-10 p-3">
              <Alert tone={notice.tone} className="flex items-center gap-3 shadow-sm">
                <span className="flex-1">{t(notice.key, notice.vars)}</span>
                {notice.key.startsWith('editor.deleted') && demo.canUndo ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      undo.undo();
                      setNotice(null);
                    }}
                  >
                    {t('editor.undo')}
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
                  {t('common.dismiss')}
                </Button>
              </Alert>
            </div>
          ) : null}
          {focusStep?.kind === 'chapter' ? (
            <ChapterCanvas step={focusStep} image={focusImage} />
          ) : focusStep?.page ? (
            <PageCanvas
              key={focusStep.id}
              step={focusStep}
              loaded={webPage.page}
              failed={webPage.failed}
              onRetry={webPage.retry}
              images={images}
              scriptPath={props.pageScript}
              index={focusIndex}
              total={steps.length}
              themeColor={props.theme.color}
              live={live}
              chosen={chosenHere}
              onChoose={choose}
              doc={doc}
              placesRef={places}
            />
          ) : focusStep ? (
            <Canvas
              key={focusStep.id}
              step={focusStep}
              image={focusImage}
              doc={doc}
              index={focusIndex}
              total={steps.length}
              themeColor={props.theme.color}
              blurAreas={blurAreas}
              onBlurAreas={setBlurAreas}
              text={pictureText}
              live={live}
              demoId={props.demoId}
              onImage={addImage}
              onNotice={setNotice}
            />
          ) : focus === 'end' ? (
            <EndPreview message={demo.endMessage} button={demo.endButton} />
          ) : (
            <EmptyCanvas onFiles={addFiles} onFilm={openFilm} uploading={uploading} />
          )}
        </main>

        <Inspector
          doc={doc}
          tab={tab}
          onTab={setTab}
          onSpeak={() => setDialog('narration')}
          step={focusStep}
          isEnd={focus === 'end'}
          demo={demo}
          themeStyle={props.theme.hotspotStyle}
          image={focusImage}
          webPage={webPage.page}
          chosen={chosenHere}
          onChoose={choose}
          placeOf={(k) => places.current.get(k)}
          workspaceId={props.workspaceId}
          demoId={props.demoId}
          linkable={props.linkable}
          comments={comments}
          blurAreas={blurAreas}
          onBlurAreas={setBlurAreas}
          pictureText={pictureText}
          images={images}
          onImageReplaced={addImage}
          onNotice={setNotice}
          onDuplicate={duplicateSelected}
          onDelete={removeSelected}
          onMove={move}
          isFirst={focusIndex === 0}
          isLast={focusIndex === steps.length - 1}
          selectedCount={selected.length}
        />
      </div>

      <ShareDialog
        open={dialog === 'share'}
        onOpenChange={(open) => setDialog(open ? 'share' : null)}
        demoId={props.demoId}
        publicId={props.publicId}
        appUrl={props.appUrl}
        title={demo.title}
        sharing={props.sharing}
        changed={changedSincePublish}
        onPublished={() => setChangedSincePublish(false)}
        canPublish={props.canPublish}
        canManageEmbed={props.canManageEmbed}
        embedDomains={props.embedDomains}
        flush={() => demo.saver.flush()}
        variables={demo.variables}
        languages={demo.languages}
        problems={problems.length}
        leadsToDemos={steps.some((s) => waysOn(s).some((w) => w.target?.to === 'demo'))}
        onOpenMap={() => setDialog('map')}
        hasForms={demo.endForm !== null || steps.some((s) => s.form)}
        canDeletePeople={props.canDeletePeople}
        workspaceId={props.workspaceId}
      />
      <FilmDialog
        open={dialog === 'film'}
        onOpenChange={(open) => setDialog(open ? 'film' : null)}
        demoId={props.demoId}
        onPart={addFilmPart}
      />
      <VersionsDialog
        open={dialog === 'versions'}
        onOpenChange={(open) => setDialog(open ? 'versions' : null)}
        demoId={props.demoId}
        doc={doc}
        canPublish={props.canPublish}
        onRestored={() => setNotice({ tone: 'success', key: 'versions.restored' })}
      />
      <MapDialog
        open={dialog === 'map'}
        onOpenChange={(open) => setDialog(open ? 'map' : null)}
        steps={steps}
        problems={problems}
        demos={props.linkable}
        onSelect={(place) => {
          setTab('flow');
          select(place);
        }}
      />
      <TranslateDialog
        open={dialog === 'translate'}
        onOpenChange={(open) => setDialog(open ? 'translate' : null)}
        doc={doc}
        version={demo.version}
        onAi={(lang) => {
          setWriting({ task: 'translate', lang });
          setDialog('writing');
        }}
      />
      <WritingDialog
        open={dialog === 'writing'}
        onOpenChange={(open) => setDialog(open ? 'writing' : null)}
        doc={doc}
        demo={demo}
        demoId={props.demoId}
        workspaceId={props.workspaceId}
        ai={props.ai}
        canManageAi={props.canManageAi}
        selected={selected}
        start={writing}
        onNotice={setNotice}
      />
      <NarrationDialog
        open={dialog === 'narration'}
        onOpenChange={(open) => setDialog(open ? 'narration' : null)}
        doc={doc}
        version={demo.version}
        demoId={props.demoId}
        workspaceId={props.workspaceId}
        canManage={props.canManageSpeech}
      />
      <CheckDialog
        open={dialog === 'check'}
        onOpenChange={(open) => setDialog(open ? 'check' : null)}
        doc={doc}
        workspaceId={props.workspaceId}
        onOpenStep={(place, code) => {
          setDialog(null);
          setTab(code === 'path' ? 'flow' : code === 'no_words' ? 'sound' : 'step');
          select(place);
        }}
      />
      <ReplaceDialog
        open={dialog === 'replace'}
        onOpenChange={(open) => setDialog(open ? 'replace' : null)}
        doc={doc}
        demo={demo}
        workspaceId={props.workspaceId}
        onNotice={setNotice}
      />
      <ShortcutsDialog
        open={dialog === 'shortcuts'}
        onOpenChange={(open) => setDialog(open ? 'shortcuts' : null)}
      />
      {props.canDelete ? (
        <DeleteDialog
          open={dialog === 'delete'}
          onOpenChange={(open) => setDialog(open ? 'delete' : null)}
          demoId={props.demoId}
          title={demo.title}
        />
      ) : null}
    </div>
  );
}

const PlainInput = (props: React.ComponentProps<'input'>) => <input {...props} />;

function TitleField({ value, text }: { value: string; text: () => Y.Text }) {
  const t = useT();
  return (
    <SharedInput
      as={PlainInput}
      value={value}
      text={text}
      maxLength={DEMO_LIMITS.title}
      placeholder={t('editor.untitled')}
      aria-label={t('editor.titleLabel')}
      className="h-9 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-[15px] font-semibold hover:border-line focus:border-line sm:max-w-sm"
    />
  );
}

function SaveIndicator({
  status,
  error,
  onRetry,
}: {
  status: string;
  error: MessageKey | null;
  onRetry: () => void;
}) {
  const t = useT();
  const label: Record<string, MessageKey> = {
    saved: 'editor.saved',
    unsaved: 'editor.unsaved',
    saving: 'editor.saving',
    error: 'editor.saveFailed',
    offline: 'editor.offline',
    signedOut: 'apiErrors.signedOut',
  };
  const bad = status === 'error' || status === 'offline' || status === 'signedOut';
  return (
    <div className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
      <span
        className={cn(
          'rounded-md px-2 py-0.5 text-xs font-medium',
          bad ? 'bg-danger/10 text-danger-ink' : 'bg-ink/7 text-ink',
        )}
      >
        {t(label[status] ?? 'editor.saved')}
        {status === 'error' && error ? `: ${t(error)}` : ''}
      </span>
      {status === 'signedOut' ? (
        <a href="/sign-in" target="_blank" rel="noopener" className="font-medium underline">
          {t('signIn.submit')}
        </a>
      ) : bad ? (
        <button type="button" onClick={onRetry} className="font-medium underline">
          {t('errors.retry')}
        </button>
      ) : null}
    </div>
  );
}

function EmptyCanvas({
  onFiles,
  onFilm,
  uploading,
}: {
  onFiles: (files: File[]) => void;
  onFilm: () => void;
  uploading: { done: number; total: number } | null;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={cn(
        'm-4 flex flex-1 flex-col items-center justify-center rounded-xl sm:m-8',
        over && 'outline-2 outline-offset-4 outline-ink outline-dashed',
      )}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(imageFiles(e.dataTransfer.files));
      }}
    >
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
          onFiles(files);
        }}
      />
      <EmptyState
        icon={<ImageIcon />}
        title={t('editor.emptyTitle')}
        className="w-full max-w-3xl"
        actions={
          <>
            <Button onClick={() => input.current?.click()} disabled={!!uploading}>
              <UploadIcon />
              {uploading ? t('editor.uploading', uploading) : t('editor.chooseScreenshots')}
            </Button>
            <Button variant="secondary" onClick={onFilm}>
              <VideoIcon />
              {t('film.add')}
            </Button>
          </>
        }
      >
        {t('editor.emptyBody')}
      </EmptyState>
    </div>
  );
}

export function EndPreview({
  message,
  button,
}: {
  message: string;
  button: { text: string; url: string };
}) {
  const t = useT();
  return (
    <div className="m-4 flex flex-1 items-center justify-center sm:m-8">
      <div className="w-full max-w-3xl rounded-xl border border-line bg-paper px-8 py-16 text-center shadow-lg">
        <p className="text-sm font-medium text-muted">{t('editor.endScreen')}</p>
        <h2 className="mt-3 text-2xl font-semibold">{t('player.endTitle')}</h2>
        {message ? <p className="mt-3 whitespace-pre-wrap text-muted">{message}</p> : null}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {button.text ? <span className={buttonVariants()}>{button.text}</span> : null}
          <span className={buttonVariants({ variant: 'secondary' })}>{t('player.restart')}</span>
        </div>
      </div>
    </div>
  );
}

function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const rows: [string, MessageKey][] = [
    ['⌘/Ctrl Z', 'shortcuts.undo'],
    ['⌘/Ctrl Shift Z', 'shortcuts.redo'],
    ['↑ ↓', 'shortcuts.selectStep'],
    ['Shift / ⌘ click', 'shortcuts.multiSelect'],
    ['Alt ↑ ↓', 'shortcuts.moveStep'],
    ['⌘/Ctrl D', 'shortcuts.duplicate'],
    ['⌘/Ctrl C, ⌘/Ctrl V', 'shortcuts.copyPaste'],
    ['Delete', 'shortcuts.delete'],
    ['← ↑ → ↓', 'shortcuts.moveHotspot'],
    ['Shift ← ↑ → ↓', 'shortcuts.resizeHotspot'],
    ['⌘/Ctrl S', 'shortcuts.save'],
    ['?', 'shortcuts.help'],
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('editor.shortcuts')} closeLabel={t('common.close')}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {rows.map(([keys, label]) => (
            <div key={label} className="contents">
              <dt>
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-xs">
                  {keys}
                </kbd>
              </dt>
              <dd className="text-muted">{t(label)}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  open,
  onOpenChange,
  demoId,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demoId: string;
  title: string;
}) {
  const t = useT();
  const [state, action] = useActionState(deleteDemoAction, {} as ActionState);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('editor.deleteTitle')} closeLabel={t('common.close')}>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="demoId" value={demoId} />
          <p>{t('editor.deleteBody', { title: title || t('editor.untitled') })}</p>
          {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <SubmitButton variant="danger">{t('editor.deleteDemo')}</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type { DraftStep };
