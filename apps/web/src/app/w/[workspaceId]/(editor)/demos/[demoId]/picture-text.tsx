'use client';

import { setStepImage, type DraftStep, type Y } from '@kliki/doc';
import { Button, EditTextIcon, Field, Input, Select } from '@kliki/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { sameText, type FoundText, type PixelBox } from '@/lib/picture-text';
import type { Area } from './canvas';
import type { Notice } from './editor';
import { ElsewhereDialog, type Match } from './elsewhere-dialog';
import { InlineText } from './inline-text';
import { Section } from './inspector';
import {
  aligns,
  changedPicture,
  drawText,
  fontNames,
  knownTexts,
  pictureOf,
  pieceOf,
  readPlace,
  targetFor,
  textsIn,
  type FontName,
  type Picture,
  type Target,
  type TextStyle,
} from './picture-reader';
import { uploadImage, UploadError } from './upload';
import type { SignedImage } from './use-demo-doc';

/** Changing texts in the picture of a step. A changed picture is a new one, so undo works. */

const MAX_TEXT = 200;

type Editing = { picture: Picture; target: Target; style: TextStyle };
/** A saved change, to offer it for the other steps. */
type Change = { step: string; old: string; text: string; style: Partial<TextStyle> };
type Tool = {
  step: string;
  image: SignedImage;
  /** null while the picture is read. */
  texts: FoundText[] | null;
  failed: boolean;
  /** A double click waits here for the texts, in percent of the picture. */
  wanted: { x: number; y: number } | null;
};

/** Only what the person set themselves; the rest follows from each picture. */
function changedStyle(target: Target, style: TextStyle): Partial<TextStyle> {
  const out: Partial<TextStyle> = {};
  if (style.bold !== target.style.bold) out.bold = style.bold;
  if (style.colour !== target.style.colour) out.colour = style.colour;
  if (style.font !== target.style.font) out.font = style.font;
  if (style.align !== target.style.align) out.align = style.align;
  if (style.size !== target.style.size) out.size = style.size;
  return out;
}

const holds = (box: PixelBox, x: number, y: number) =>
  x >= box.x - 4 && x <= box.x + box.w + 4 && y >= box.y - 4 && y <= box.y + box.h + 4;

/** Pictures whose texts can be changed: a saved page has its own way, and a clip isn't a picture. */
export const hasPictureText = (s: DraftStep) =>
  !!s.assetId && !s.page && !s.video && s.kind !== 'chapter';

export function usePictureText(props: {
  doc: Y.Doc;
  demoId: string;
  step: DraftStep | null;
  image: SignedImage | null;
  onImage: (image: SignedImage) => void;
  onNotice: (notice: Notice) => void;
}) {
  const { doc, demoId, step, image, onImage, onNotice } = props;
  const [tool, setTool] = useState<Tool | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const on = !!tool && tool.step === step?.id && hasPictureText(step);

  const pick = async (from: SignedImage, line: FoundText) => {
    const picture = await pictureOf(from);
    const target = targetFor(picture, line);
    setEditing({ picture, target, style: target.style });
  };

  function read(from: SignedImage, stepId: string, wanted: Tool['wanted']) {
    setTool({ step: stepId, image: from, texts: null, failed: false, wanted });
    const mine = (t: Tool | null) => t?.step === stepId && t.image.id === from.id;
    textsIn(from).then(
      (texts) => {
        setTool((t) => (mine(t) ? { ...t!, texts, wanted: null } : t));
        const at = wanted && {
          x: (wanted.x / 100) * from.width,
          y: (wanted.y / 100) * from.height,
        };
        const line = at && texts.find((l) => holds(l.box, at.x, at.y));
        if (line) void pick(from, line);
      },
      (error: unknown) => {
        console.error('Reading the picture:', error);
        // A box can still be drawn around a text.
        setTool((t) => (mine(t) ? { ...t!, texts: [], failed: true, wanted: null } : t));
      },
    );
  }

  // Someone else changed or blurred the picture meanwhile, or undo brought another one back.
  const file = image && `${image.id} ${image.src.split('?')[0]}`;
  const toolFile = tool && `${tool.image.id} ${tool.image.src.split('?')[0]}`;
  useEffect(() => {
    if (!on || busy || !image || file === toolFile) return;
    const timer = setTimeout(() => {
      setEditing(null);
      read(image, step!.id, null);
    });
    return () => clearTimeout(timer);
    // Only when it is another picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, busy, file, toolFile]);

  /** The picture as it is then, or null if it couldn't be saved. */
  async function save(): Promise<SignedImage | null> {
    if (!editing || !tool || busy) return tool?.image ?? null;
    const { picture, target, style } = editing;
    if (JSON.stringify(style) === JSON.stringify(target.style)) {
      setEditing(null);
      return tool.image;
    }
    setBusy(true);
    try {
      const { blob, box } = await changedPicture(picture, target, style);
      const next = await uploadImage(demoId, blob, tool.image.id);
      onImage(next);
      setStepImage(doc, tool.step, next.id);
      // No need to read all of it again.
      const texts = [
        ...(tool.texts ?? []).filter((l) => l !== target.line),
        ...(style.text.trim() ? [{ text: style.text, box }] : []),
      ].sort((a, b) => a.box.y - b.box.y);
      if (tool.texts && !tool.failed) knownTexts(next, texts);
      setTool((t) => (t?.step === tool.step ? { ...t, image: next, texts } : t));
      setEditing(null);
      const old = target.line.text;
      setChange(
        old ? { step: tool.step, old, text: style.text, style: changedStyle(target, style) } : null,
      );
      return next;
    } catch (error) {
      onNotice({
        tone: 'error',
        key: error instanceof UploadError ? error.key : 'common.errorGeneric',
      });
      return null;
    } finally {
      setBusy(false);
    }
  }

  return {
    on,
    texts: on ? tool.texts : null,
    failed: on && tool.failed,
    image: on ? tool.image : null,
    editing: on ? editing : null,
    busy,
    change: change && change.step === step?.id ? change : null,
    /** `at`: a double click on a text, in percent. */
    start(at: { x: number; y: number } | null = null) {
      if (!step || !image || !hasPictureText(step)) return;
      setEditing(null);
      setChange(null);
      read(image, step.id, at);
    },
    /** What was typed isn't lost when someone goes on to another step. */
    stop() {
      if (editing) void save();
      setTool(null);
    },
    async pick(line: FoundText) {
      const from = await save();
      if (from) await pick(from, line);
    },
    /** A person drew a box around a text. */
    async mark(area: Area) {
      const from = await save();
      if (!from) return;
      const picture = await pictureOf(from);
      const line = await readPlace(picture, {
        x: (area.x / 100) * from.width,
        y: (area.y / 100) * from.height,
        w: (area.w / 100) * from.width,
        h: (area.h / 100) * from.height,
      });
      await pick(from, line);
    },
    restyle: (part: Partial<TextStyle>) =>
      setEditing((e) => e && { ...e, style: { ...e.style, ...part } }),
    save,
    cancel: () => setEditing(null),
  };
}
export type PictureText = ReturnType<typeof usePictureText>;

/** On the picture: what can be changed, and the change as it will look. */
export function TextLayer({ tool }: { tool: PictureText }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { editing, image, texts } = tool;
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context || !editing) return;
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    drawText(context, editing.picture, editing.target, editing.style);
  }, [editing]);
  if (!image) return null;
  const place = (box: PixelBox) => ({
    x: (box.x / image.width) * 100,
    y: (box.y / image.height) * 100,
    w: (box.w / image.width) * 100,
    h: (box.h / image.height) * 100,
  });
  return (
    <>
      {editing ? (
        <canvas
          ref={canvas}
          width={image.width}
          height={image.height}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full"
        />
      ) : null}
      {(texts ?? []).map((line, i) => {
        const p = place(line.box);
        return (
          <button
            key={`${i} ${line.text}`}
            type="button"
            aria-label={t('pictureText.change', { text: line.text })}
            disabled={tool.busy}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => void tool.pick(line)}
            className="absolute cursor-text rounded-sm outline-1 outline-offset-2 outline-ink/40 outline-dashed hover:bg-ink/10 hover:outline-2 hover:outline-ink focus-visible:outline-2 focus-visible:outline-ink"
            style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, height: `${p.h}%` }}
          />
        );
      })}
      {editing ? (
        <InlineText
          key={`${editing.target.ink.x} ${editing.target.ink.y}`}
          place={place(editing.target.ink)}
          value={editing.style.text}
          maxLength={MAX_TEXT}
          busy={tool.busy}
          onChange={(text) => tool.restyle({ text })}
          onDone={() => void tool.save()}
          onCancel={tool.cancel}
        />
      ) : null}
    </>
  );
}

/** Beside the picture: how the new text looks. */
export function PictureTextSection(props: {
  tool: PictureText;
  doc: Y.Doc;
  demoId: string;
  steps: DraftStep[];
  images: Map<string, SignedImage>;
  onImage: (image: SignedImage) => void;
  onNotice: (notice: Notice) => void;
}) {
  const t = useT();
  const { tool, steps } = props;
  const [elsewhere, setElsewhere] = useState<Change | null>(null);
  const style = tool.editing?.style;
  const others = steps.filter((s) => hasPictureText(s) && s.id !== tool.change?.step);
  return (
    <Section title={t('pictureText.title')}>
      {!tool.on ? (
        <>
          <p className="text-sm text-muted">{t('pictureText.intro')}</p>
          <div>
            <Button variant="secondary" size="sm" onClick={() => tool.start()}>
              <EditTextIcon />
              {t('pictureText.start')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm" role="status">
            {tool.texts === null
              ? t('pictureText.reading')
              : tool.failed
                ? t('pictureText.failed')
                : style
                  ? t('pictureText.typing')
                  : t('pictureText.found', { count: tool.texts.length })}
          </p>
          {style ? (
            <>
              <div className="grid grid-cols-2 items-end gap-3">
                <Field label={t('pictureText.size')}>
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={4}
                      max={400}
                      step={0.5}
                      value={style.size}
                      onChange={(e) => {
                        const size = e.target.valueAsNumber;
                        if (size >= 4 && size <= 400) tool.restyle({ size });
                      }}
                    />
                  )}
                </Field>
                <Field label={t('pictureText.colour')}>
                  {(p) => (
                    <Input
                      {...p}
                      type="color"
                      className="p-1"
                      value={style.colour}
                      onChange={(e) => tool.restyle({ colour: e.target.value })}
                    />
                  )}
                </Field>
                <Field label={t('pictureText.font')}>
                  {(p) => (
                    <Select
                      {...p}
                      value={style.font}
                      onChange={(e) => tool.restyle({ font: e.target.value as FontName })}
                    >
                      {fontNames.map((name) => (
                        <option key={name} value={name}>
                          {t(`pictureText.fonts.${name}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={t('pictureText.align')}>
                  {(p) => (
                    <Select
                      {...p}
                      value={style.align}
                      onChange={(e) =>
                        tool.restyle({ align: e.target.value as TextStyle['align'] })
                      }
                    >
                      {aligns.map((name) => (
                        <option key={name} value={name}>
                          {t(`pictureText.aligns.${name}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={style.bold}
                  onChange={(e) => tool.restyle({ bold: e.target.checked })}
                />
                {t('pictureText.bold')}
              </label>
            </>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {tool.change && others.length ? (
              <Button size="sm" onClick={() => setElsewhere(tool.change)}>
                {t('elsewhere.open')}
              </Button>
            ) : null}
            <Button variant="secondary" size="sm" disabled={tool.busy} onClick={tool.stop}>
              {t('pictureText.done')}
            </Button>
          </div>
          <p className="text-sm text-muted">{t('pictureText.privacy')}</p>
        </>
      )}
      {elsewhere ? (
        <PicturesElsewhere {...props} change={elsewhere} onClose={() => setElsewhere(null)} />
      ) : null}
    </Section>
  );
}

/** Finds the same text in the pictures of the other steps. */
function PicturesElsewhere(props: {
  change: Change;
  doc: Y.Doc;
  demoId: string;
  steps: DraftStep[];
  images: Map<string, SignedImage>;
  onImage: (image: SignedImage) => void;
  onNotice: (notice: Notice) => void;
  onClose: () => void;
}) {
  const { change, doc, demoId, images } = props;
  // As they were when it was opened: applying changes them.
  const [steps] = useState(props.steps);
  const [found, setFound] = useState<(Match & { asset: string; line: FoundText })[] | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [incomplete, setIncomplete] = useState(false);

  useEffect(() => {
    let live = true;
    const wanted = steps.flatMap((s, i) =>
      hasPictureText(s) && s.id !== change.step ? [{ asset: s.assetId!, n: i + 1 }] : [],
    );
    const assets = [...new Set(wanted.map((w) => w.asset))];
    void (async () => {
      const matches: NonNullable<typeof found> = [];
      for (const [i, asset] of assets.entries()) {
        if (!live) return;
        setProgress({ done: i + 1, total: assets.length });
        try {
          const image = images.get(asset);
          if (!image) throw new Error('no link');
          const lines = (await textsIn(image)).filter((l) => sameText(l.text, change.old));
          if (!lines.length) continue;
          const picture = await pictureOf(image);
          for (const w of wanted.filter((x) => x.asset === asset))
            for (const [j, line] of lines.entries())
              matches.push({
                id: `${w.n} ${j}`,
                step: w.n,
                before: line.text,
                after: change.text,
                piece: pieceOf(picture, line.box),
                asset,
                line,
              });
        } catch {
          if (live) setIncomplete(true);
        }
      }
      if (live) setFound(matches.sort((a, b) => a.step - b.step));
    })();
    return () => {
      live = false;
    };
    // Once: it looks at the steps as they were when it was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function apply(ids: string[]) {
    const chosen = found!.filter((m) => ids.includes(m.id));
    const next: { step: string; asset: string }[] = [];
    for (const n of new Set(chosen.map((m) => m.step))) {
      const mine = chosen.filter((m) => m.step === n);
      let image = images.get(mine[0]!.asset)!;
      for (const { line } of mine) {
        const picture = await pictureOf(image);
        const target = targetFor(picture, line);
        const { blob } = await changedPicture(picture, target, {
          ...target.style,
          ...change.style,
          text: change.text,
        });
        image = await uploadImage(demoId, blob, image.id);
        props.onImage(image);
      }
      next.push({ step: steps[n - 1]!.id, asset: image.id });
    }
    // One change, so one undo brings everything back.
    doc.transact(() => {
      for (const { step, asset } of next) setStepImage(doc, step, asset);
    });
    props.onNotice({ tone: 'success', key: 'elsewhere.done', vars: { count: chosen.length } });
    return true;
  }

  return (
    <ElsewhereDialog
      open
      onOpenChange={(open) => !open && props.onClose()}
      matches={found}
      progress={progress}
      incomplete={incomplete}
      onApply={apply}
    />
  );
}
