'use client';

import { captionText, headingText, setPageEdits, updateText, type Y } from '@kliki/doc';
import { textsOf, type PageText } from '@kliki/page';
import { DEMO_LIMITS, editKey, PAGE_EDIT_LIMITS, type PageEdit } from '@kliki/schema';
import { Alert, Button, Dialog, DialogContent, Field, Input } from '@kliki/ui';
import { useEffect, useId, useMemo, useState } from 'react';
import { useT } from '@/components/i18n';
import type { Notice } from './editor';
import type { DemoDoc } from './use-demo-doc';
import { loadPage } from './web-page';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds words in every step, in captions and saved web pages, and replaces them. */
export function ReplaceDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: Y.Doc;
  demo: DemoDoc;
  workspaceId: string;
  onNotice: (notice: Notice) => void;
}) {
  const t = useT();
  const { open, doc, demo, workspaceId } = props;
  const { steps } = demo;
  const id = useId();
  const [find, setFind] = useState('');
  const [put, setPut] = useState('');
  const [exact, setExact] = useState(false);
  const [pages, setPages] = useState(new Map<string, PageText[]>());
  const [failed, setFailed] = useState(false);

  const wanted = [...new Set(steps.flatMap((s) => (s.page ? [s.page.assetId] : [])))].join(',');
  useEffect(() => {
    if (!open || !wanted) return;
    let live = true;
    void (async () => {
      const next = new Map<string, PageText[]>();
      let missing = false;
      for (const asset of wanted.split(',')) {
        const page = await loadPage(workspaceId, asset).catch(() => null);
        if (!live) return;
        if (page) next.set(asset, textsOf(page.page));
        else missing = true;
      }
      setFailed(missing);
      setPages(next);
    })();
    return () => {
      live = false;
    };
  }, [open, wanted, workspaceId]);
  const loading = !failed && wanted.split(',').some((a) => a && !pages.has(a));

  const plan = useMemo(() => {
    if (!open || !find) return [];
    const pattern = () => new RegExp(escaped(find), exact ? 'g' : 'gi');
    // A function, so "$1" in the new words stays as it is.
    const swap = (text: string) => text.replace(pattern(), () => put);
    const has = (text: string) => pattern().test(text);
    return steps.flatMap((step, index) => {
      const edits: PageEdit[] = [];
      const old = new Map((step.page?.edits ?? []).map((e) => [editKey(e), e]));
      for (const x of (step.page && pages.get(step.page.assetId)) || []) {
        const blank =
          x.type === 'text'
            ? { type: 'text' as const, k: x.k, n: x.n, text: '' }
            : { type: 'label' as const, k: x.k, name: x.name, text: '' };
        const edit = old.get(editKey(blank));
        const text = edit && 'text' in edit ? edit.text : x.text;
        if (has(text)) edits.push({ ...blank, text: swap(text).slice(0, PAGE_EDIT_LIMITS.text) });
      }
      const caption = has(step.caption) ? swap(step.caption) : null;
      const heading = has(step.heading) ? swap(step.heading) : null;
      const count = edits.length + (caption === null ? 0 : 1) + (heading === null ? 0 : 1);
      const tooMany = (step.page?.edits.length ?? 0) + edits.length > PAGE_EDIT_LIMITS.edits;
      return count ? [{ id: step.id, index, count, edits, caption, heading, tooMany }] : [];
    });
  }, [open, find, put, exact, steps, pages]);
  const total = plan.reduce((sum, p) => sum + p.count, 0);
  const tooMany = plan.some((p) => p.tooMany);

  function replaceAll() {
    // One change, so one undo brings everything back.
    doc.transact(() => {
      for (const p of plan) {
        if (p.edits.length) setPageEdits(doc, p.id, p.edits);
        const caption = captionText(doc, p.id);
        if (caption && p.caption !== null) updateText(caption, p.caption, DEMO_LIMITS.caption);
        const heading = headingText(doc, p.id);
        if (heading && p.heading !== null) updateText(heading, p.heading, DEMO_LIMITS.heading);
      }
    });
    props.onNotice({ tone: 'success', key: 'replace.done', vars: { count: total } });
    props.onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent title={t('replace.title')} closeLabel={t('common.close')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (total && !loading && !tooMany) replaceAll();
          }}
        >
          <p className="text-sm text-muted">{t('replace.intro')}</p>
          <Field label={t('replace.find')}>
            {(p) => <Input {...p} value={find} onChange={(e) => setFind(e.target.value)} />}
          </Field>
          <Field label={t('replace.with')}>
            {(p) => <Input {...p} value={put} onChange={(e) => setPut(e.target.value)} />}
          </Field>
          <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-exact`}>
            <input
              id={`${id}-exact`}
              type="checkbox"
              className="size-4"
              checked={exact}
              onChange={(e) => setExact(e.target.checked)}
            />
            {t('replace.exact')}
          </label>
          {failed ? <Alert tone="error">{t('replace.failed')}</Alert> : null}
          {tooMany ? <Alert tone="error">{t('replace.tooMany')}</Alert> : null}
          <div role="status" className="text-sm">
            {loading
              ? t('replace.loading')
              : !find
                ? null
                : total
                  ? t('replace.found', { count: total, steps: plan.length })
                  : t('replace.none')}
          </div>
          {plan.length ? (
            <ul className="max-h-40 overflow-y-auto text-sm text-muted">
              {plan.map((p) => (
                <li key={p.id}>{t('replace.inStep', { n: p.index + 1, count: p.count })}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => props.onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={!total || loading || tooMany}>
              {t('replace.all')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
