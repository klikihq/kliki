'use client';

import { readDemo, type Y } from '@kliki/doc';
import { editPage, textsOf } from '@kliki/page';
import { checkDemo, type Finding } from '@kliki/schema';
import { Alert, Button, Dialog, DialogContent } from '@kliki/ui';
import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n';
import { loadPage } from './web-page';

/** Things worth another look before the demo is shown to people. */
export function CheckDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: Y.Doc;
  workspaceId: string;
  onOpenStep: (place: string, code: string) => void;
}) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        title={t('check.title')}
        description={t('check.intro')}
        closeLabel={t('common.close')}
      >
        <Findings {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Findings({
  doc,
  workspaceId,
  onOpenStep,
}: {
  doc: Y.Doc;
  workspaceId: string;
  onOpenStep: (place: string, code: string) => void;
}) {
  const t = useT();
  const [result, setResult] = useState<{ findings: Finding[]; unread: boolean } | null>(null);
  const demo = readDemo(doc);
  const numbers = new Map(demo.steps.map((s, i) => [s.id, i + 1]));

  useEffect(() => {
    let live = true;
    void (async () => {
      const content = readDemo(doc);
      const pages = new Map<string, string[]>();
      let unread = false;
      for (const step of content.steps) {
        if (!step.page) continue;
        const loaded = await loadPage(workspaceId, step.page.assetId).catch(() => null);
        if (!live) return;
        if (!loaded) unread = true;
        else
          pages.set(
            step.id,
            textsOf(editPage(loaded.page, step.page.edits)).map((x) => x.text),
          );
      }
      setResult({ findings: checkDemo(content, pages), unread });
    })();
    return () => {
      live = false;
    };
  }, [doc, workspaceId]);

  if (!result)
    return (
      <p role="status" className="text-sm">
        {t('check.working')}
      </p>
    );
  const { findings, unread } = result;
  const pictures = demo.steps.some((s) => s.kind === 'image' && !s.page);
  return (
    <div className="flex flex-col gap-4">
      {unread ? <Alert tone="error">{t('check.unread')}</Alert> : null}
      <p role="status" className="text-sm font-medium">
        {t(findings.length ? 'check.found' : 'check.good', { count: findings.length })}
      </p>
      {findings.length ? (
        <ul className="flex max-h-[50vh] flex-col divide-y divide-line overflow-y-auto">
          {findings.map((f, i) => {
            const n = numbers.get(f.place);
            return (
              <li key={i} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  {t(`check.codes.${f.code}`, { detail: f.detail ?? '' })}
                </span>
                {f.place === 'demo' ? null : (
                  <Button size="sm" variant="secondary" onClick={() => onOpenStep(f.place, f.code)}>
                    {n ? t('flow.stepN', { n }) : t('editor.endScreen')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {pictures ? <p className="text-sm text-muted">{t('check.pictures')}</p> : null}
    </div>
  );
}
