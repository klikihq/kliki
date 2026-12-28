'use client';

import {
  bakePage,
  bringPageBack,
  putPageAside,
  removePageEdits,
  setHotspot,
  setPageEdits,
  setPageGuide,
  setPageLink,
  type DraftStep,
  type Y,
} from '@kliki/doc';
import { elementOf, placeOfText, sameEdits, textsOf, type PageText } from '@kliki/page';
import { editKey, PAGE_EDIT_LIMITS, type HotspotStyle, type PageEdit } from '@kliki/schema';
import {
  Alert,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  Field,
  Input,
  Textarea,
} from '@kliki/ui';
import { useEffect, useId, useMemo, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { Notice } from './editor';
import { ElsewhereDialog, type Match } from './elsewhere-dialog';
import { TargetPicker, type LinkableDemo } from './flow-section';
import { Section } from './inspector';
import { uploadImage, UploadError } from './upload';
import type { DemoDoc, SignedImage } from './use-demo-doc';
import { loadPage, type LoadedPage, type Spot } from './web-page';

type Props = {
  doc: Y.Doc;
  demo: DemoDoc;
  demoId: string;
  step: DraftStep;
  loaded: LoadedPage;
  chosen: number | null;
  onChoose: (k: number | null) => void;
  /** Where an element is on screen, if it is in view. */
  placeOf: (k: number) => Spot | undefined;
  onImage: (image: SignedImage) => void;
  onNotice: (notice: Notice) => void;
  linkable: LinkableDemo[];
  workspaceId: string;
};

/** Long pages have thousands of texts; a search finds the right one. */
const SHOWN = 30;

const asEdit = (from: PageText, text: string): PageEdit =>
  from.type === 'text'
    ? { type: 'text', k: from.k, n: from.n, text }
    : { type: 'label', k: from.k, name: from.name, text };

/** The way back while a step shows its picture instead of the page it was saved with. */
export function PageAsideSection({ doc, step }: { doc: Y.Doc; step: DraftStep }) {
  const t = useT();
  return (
    <Section title={t('webPage.title')}>
      <p className="text-sm text-muted">{t('webPage.aside')}</p>
      <div>
        <Button variant="secondary" size="sm" onClick={() => bringPageBack(doc, step.id)}>
          {t('webPage.usePage')}
        </Button>
      </div>
    </Section>
  );
}

export function PageSection(props: Props) {
  const t = useT();
  const { doc, step, loaded, chosen, onChoose } = props;
  const saved = step.page!;
  const [search, setSearch] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const texts = useMemo(() => textsOf(loaded.page), [loaded]);
  const edits = useMemo(() => new Map(saved.edits.map((e) => [editKey(e), e])), [saved.edits]);
  const now = (from: PageText) => {
    const edit = edits.get(editKey(asEdit(from, '')));
    return edit && 'text' in edit ? edit.text : from.text;
  };
  const words = search.trim().toLowerCase();
  const found = words ? texts.filter((x) => now(x).toLowerCase().includes(words)) : [];

  async function makePermanent() {
    setBusy(true);
    setError(null);
    try {
      if (!(await props.demo.saver.flush())) throw new Error('offline');
      const response = await fetch(`/api/demos/${props.demoId}/bake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: step.id }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        assetId?: string;
        keys?: string[];
        error?: string;
      };
      if (!response.ok || !body.assetId) {
        setError(t(apiErrorMessage(body.error)));
        return;
      }
      bakePage(doc, step.id, body.assetId, body.keys ?? []);
      // Going back would bring back what was to be gone.
      props.demo.undo.clear();
      setConfirm(false);
      props.onNotice({ tone: 'success', key: 'webPage.permanentDone' });
    } catch {
      setError(t('common.errorOffline'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Section title={t('webPage.element')}>
        {chosen === null ? (
          <p className="text-sm text-muted">{t('webPage.nothingChosen')}</p>
        ) : (
          <ElementPanel key={chosen} {...props} chosen={chosen} texts={texts} now={now} />
        )}
      </Section>
      <Section title={t('webPage.title')}>
        <Field label={t('webPage.find')} hint={t('webPage.findHint')}>
          {(p) => (
            <Input
              {...p}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
        </Field>
        {words ? (
          <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto" aria-live="polite">
            {found.slice(0, SHOWN).map((x) => (
              <li key={editKey(asEdit(x, ''))}>
                <button
                  type="button"
                  className="min-h-9 w-full truncate rounded-lg px-2 text-left text-sm hover:bg-surface"
                  aria-current={x.k === chosen || undefined}
                  onClick={() => onChoose(x.k)}
                >
                  {now(x).trim()}
                </button>
              </li>
            ))}
            {found.length ? null : (
              <li className="text-sm text-muted">{t('webPage.foundNothing')}</li>
            )}
            {found.length > SHOWN ? (
              <li className="text-sm text-muted">
                {t('webPage.foundMore', { count: found.length - SHOWN })}
              </li>
            ) : null}
          </ul>
        ) : null}
        <label className="flex items-start gap-2 text-sm" htmlFor={`${id}-guide`}>
          <input
            id={`${id}-guide`}
            type="checkbox"
            className="mt-0.5 size-4"
            checked={saved.guide}
            onChange={(e) => setPageGuide(doc, step.id, e.target.checked)}
          />
          {t('webPage.guide')}
        </label>
        {saved.guide ? null : (
          <p className="text-sm text-muted">
            {t(saved.links.length ? 'webPage.explore' : 'webPage.exploreNoLinks')}
          </p>
        )}
        {loaded.page.problems.length ? (
          <Alert tone="info">
            {t('webPage.problems')}
            <ul className="mt-1 list-disc pl-4">
              {loaded.page.problems.map((p) => (
                <li key={p}>{t(`webPage.problem.${p}`)}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        <p className="text-sm text-muted">
          {saved.edits.length
            ? t('webPage.changes', { count: saved.edits.length })
            : t('webPage.privacy')}
        </p>
        <div className="flex flex-wrap gap-2">
          {saved.edits.length ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirm(true)}>
              {t('webPage.permanent')}
            </Button>
          ) : null}
          {step.assetId ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onChoose(null);
                putPageAside(doc, step.id);
              }}
            >
              {t('webPage.usePicture')}
            </Button>
          ) : null}
        </div>
      </Section>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent title={t('webPage.permanentTitle')} closeLabel={t('common.close')}>
          <p>{t('webPage.permanentBody')}</p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void makePermanent()}>
              {t('webPage.permanent')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ElementPanel({
  chosen,
  texts,
  now,
  ...props
}: Props & { chosen: number; texts: PageText[]; now: (from: PageText) => string }) {
  const t = useT();
  const { doc, step, loaded, onChoose } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [elsewhere, setElsewhere] = useState<PageEdit[] | null>(null);
  const saved = step.page!;
  const found = elementOf(loaded.page, chosen);
  const inside = new Set(found?.inside);
  if (!found) return <p className="text-sm text-muted">{t('webPage.nothingChosen')}</p>;

  const own = texts.filter((x) => x.k === chosen);
  const shown = (own.length ? own : texts.filter((x) => inside.has(x.k))).slice(0, 8);
  const mine = saved.edits.filter((e) => inside.has(e.k));
  const hidden = saved.edits.some((e) => e.type === 'hide' && e.k === chosen);
  const link = saved.links.find((l) => l.k === chosen);
  const isSpot = step.hotspot?.k === chosen;
  const isLight = step.hotspot?.style === 'spotlight';
  const point = (style: HotspotStyle | null) =>
    setHotspot(doc, step.id, {
      side: step.hotspot?.side ?? 'auto',
      style,
      // For where the page itself can't be asked.
      ...(props.placeOf(chosen) ?? { x: 44, y: 46, w: 12, h: 8 }),
      k: chosen,
    });

  const change = (from: PageText, text: string) => {
    const edit = asEdit(from, text);
    if (text === from.text) removePageEdits(doc, step.id, [editKey(edit)]);
    else setPageEdits(doc, step.id, [edit]);
  };
  async function replace(file: File) {
    setBusy(true);
    setError(null);
    try {
      const image = await uploadImage(props.demoId, file);
      props.onImage(image);
      setPageEdits(doc, step.id, [{ type: 'image', k: chosen, assetId: image.id }]);
    } catch (e) {
      setError(t(e instanceof UploadError ? e.key : 'common.errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="truncate text-sm">
        <code className="rounded bg-surface px-1">{found.tag}</code>{' '}
        <span className="text-muted">{placeOfText(found.element)}</span>
      </p>
      {shown.map((x) => {
        const value = now(x);
        const label = x.type === 'text' ? t('webPage.text') : t(`webPage.label.${x.name}`);
        return (
          <Field key={editKey(asEdit(x, ''))} label={label}>
            {(p) =>
              value.length > 60 ? (
                <Textarea
                  {...p}
                  value={value}
                  maxLength={PAGE_EDIT_LIMITS.text}
                  disabled={hidden}
                  onChange={(e) => change(x, e.target.value)}
                />
              ) : (
                <Input
                  {...p}
                  value={value}
                  maxLength={PAGE_EDIT_LIMITS.text}
                  disabled={hidden}
                  onChange={(e) => change(x, e.target.value)}
                />
              )
            }
          </Field>
        );
      })}
      {found.tag === 'img' ? (
        <label
          className={buttonVariants({
            variant: 'secondary',
            size: 'sm',
            className: 'cursor-pointer self-start focus-within:outline-2',
          })}
        >
          {busy ? t('webPage.uploading') : t('webPage.replacePicture')}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void replace(file);
            }}
          />
        </label>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={isSpot && !isLight}
          onClick={() => point(isLight ? null : (step.hotspot?.style ?? null))}
        >
          {t(isSpot && !isLight ? 'webPage.isSpot' : 'webPage.pointHere')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={isSpot && isLight}
          onClick={() => point('spotlight')}
        >
          {t(isSpot && isLight ? 'webPage.isLight' : 'webPage.lightHere')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            hidden
              ? removePageEdits(doc, step.id, [editKey({ type: 'hide', k: chosen })])
              : setPageEdits(doc, step.id, [{ type: 'hide', k: chosen }])
          }
        >
          {t(hidden ? 'webPage.show' : 'webPage.hide')}
        </Button>
        {found.parent !== null ? (
          <Button variant="secondary" size="sm" onClick={() => onChoose(found.parent)}>
            {t('webPage.around')}
          </Button>
        ) : null}
        {mine.length ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => removePageEdits(doc, step.id, mine.map(editKey))}
          >
            {t('webPage.reset')}
          </Button>
        ) : null}
        {mine.length && props.demo.steps.some((s) => s.page && s.id !== step.id) ? (
          <Button variant="secondary" size="sm" onClick={() => setElsewhere(mine)}>
            {t('elsewhere.open')}
          </Button>
        ) : null}
      </div>
      {elsewhere ? (
        <PagesElsewhere
          {...props}
          edits={elsewhere}
          texts={texts}
          onClose={() => setElsewhere(null)}
        />
      ) : null}
      {link || linking ? (
        <TargetPicker
          label={t('webPage.leadsTo')}
          none={t('webPage.nowhere')}
          value={link?.target ?? null}
          onChange={(target) => setPageLink(doc, step.id, chosen, target)}
          steps={props.demo.steps}
          demos={props.linkable}
        />
      ) : (
        <div>
          <Button variant="secondary" size="sm" onClick={() => setLinking(true)}>
            {t('webPage.addLink')}
          </Button>
        </div>
      )}
    </>
  );
}

/** Finds the same element in the pages of the other steps. */
function PagesElsewhere(
  props: Omit<Props, 'chosen'> & { edits: PageEdit[]; texts: PageText[]; onClose: () => void },
) {
  const t = useT();
  const { doc, demo, step, loaded, texts, workspaceId } = props;
  const [edits] = useState(props.edits);
  const [steps] = useState(demo.steps);
  const [found, setFound] = useState<(Match & { to: string; edits: PageEdit[] })[] | null>(null);
  const [incomplete, setIncomplete] = useState(false);

  useEffect(() => {
    let live = true;
    const say = (e: PageEdit) => {
      if (e.type === 'hide') return t('elsewhere.hide');
      if (e.type === 'image') return t('elsewhere.picture');
      const old = texts.find((x) => editKey(asEdit(x, '')) === editKey(e))?.text ?? '';
      return t('elsewhere.change', { before: old.trim(), after: e.text.trim() });
    };
    void (async () => {
      const matches: NonNullable<typeof found> = [];
      for (const [index, other] of steps.entries()) {
        if (!other.page || other.id === step.id) continue;
        const page = await loadPage(workspaceId, other.page.assetId).catch(() => null);
        if (!live) return;
        if (!page) {
          setIncomplete(true);
          continue;
        }
        const same = edits.flatMap((e) =>
          sameEdits(loaded.page, [e], page.page).map((there) => ({ from: e, there })),
        );
        // What is that way already needs no change.
        const has = new Set(other.page.edits.map((e) => JSON.stringify(e)));
        const left = same.filter(({ there }) => !has.has(JSON.stringify(there)));
        if (left.length)
          matches.push({
            id: other.id,
            step: index + 1,
            before: left.map(({ from }) => say(from)).join('; '),
            after: null,
            to: other.id,
            edits: left.map(({ there }) => there),
          });
      }
      setFound(matches);
    })();
    return () => {
      live = false;
    };
    // Once: it looks at the steps as they were when it was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ElsewhereDialog
      open
      onOpenChange={(open) => !open && props.onClose()}
      matches={found}
      incomplete={incomplete}
      onApply={async (ids) => {
        const chosen = found!.filter((m) => ids.includes(m.id));
        const now = new Map(demo.steps.map((s) => [s.id, s.page?.edits.length ?? 0]));
        if (chosen.some((m) => now.get(m.to)! + m.edits.length > PAGE_EDIT_LIMITS.edits))
          return false;
        // One change, so one undo brings everything back.
        doc.transact(() => {
          for (const m of chosen) setPageEdits(doc, m.to, m.edits);
        });
        props.onNotice({ tone: 'success', key: 'elsewhere.done', vars: { count: chosen.length } });
        return true;
      }}
    />
  );
}
