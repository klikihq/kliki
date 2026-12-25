'use client';

import { applyChanges, readDemo, textLimit, type Change, type Y } from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import {
  languageName,
  playerWords,
  textFields,
  translationState,
  type PlayerWord,
} from '@kliki/schema';
import { Alert, Button, buttonVariants, Dialog, DialogContent, Field, Select } from '@kliki/ui';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import type { Notice } from './editor';
import type { DemoDoc } from './use-demo-doc';

export type AiInfo = { recipient: string; spent: number; monthlyLimit: number; priced: boolean };

const tasks = [
  'captions',
  'improve',
  'shorten',
  'tone',
  'outline',
  'translate',
  'instruction',
] as const;
export type WritingTask = (typeof tasks)[number];
const tones = ['friendly', 'formal', 'simple', 'lively'] as const;
/** As much as the server takes in one request. */
const PICTURES = 6;
const TEXTS = 40;

const chunks = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: Y.Doc;
  demo: DemoDoc;
  demoId: string;
  workspaceId: string;
  ai: AiInfo | null;
  canManageAi: boolean;
  /** Steps chosen in the list. */
  selected: string[];
  start: { task: WritingTask; lang?: string };
  onNotice: (notice: Notice) => void;
};

/** Asks AI for better texts, and shows each one before anything changes. */
export function WritingDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        title={t('writing.title')}
        closeLabel={t('common.close')}
        className="max-w-3xl"
      >
        {props.ai ? (
          <Writing {...props} ai={props.ai} />
        ) : (
          <div className="flex flex-col items-start gap-4">
            <p className="text-sm">{t('recordings.notSetUp')}</p>
            {props.canManageAi ? (
              <Link href={`/w/${props.workspaceId}/settings#ai`} className={buttonVariants()}>
                {t('recordings.setUp')}
              </Link>
            ) : (
              <p className="text-sm text-muted">{t('recordings.askAdmin')}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Writing(props: Props & { ai: AiInfo }) {
  const t = useT();
  const { doc, demo, ai } = props;
  const id = useId();
  const [task, setTask] = useState<WritingTask>(props.start.task);
  const [tone, setTone] = useState<(typeof tones)[number]>('friendly');
  const [lang, setLang] = useState(props.start.lang ?? '');
  const [instruction, setInstruction] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [found, setFound] = useState<{ changes: Change[]; cannot: string[] } | null>(null);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const content = readDemo(doc);
  const numbers = new Map(content.steps.map((s, i) => [s.id, i + 1]));
  const languages = content.translations.map((l) => l.lang);
  const to = languages.includes(lang) ? lang : (languages[0] ?? '');
  const canChoose = task !== 'outline' && task !== 'instruction';
  const chosen = props.selected.filter((s) => numbers.has(s));
  const within = canChoose && onlySelected && chosen.length ? new Set(chosen) : null;

  /** What to ask, cut into parts the server takes. */
  function requests(): object[] {
    const words = Object.fromEntries(playerWords.map((w) => [w, t(`player.${w}`)])) as Record<
      PlayerWord,
      string
    >;
    if (task === 'outline') return content.steps.length ? [{ task }] : [];
    if (task === 'instruction') return [{ task, instruction }];
    if (task === 'captions')
      return chunks(
        content.steps
          .filter((s) => s.kind === 'image' && (!within || within.has(s.id)))
          .map((s) => s.id),
        PICTURES,
      ).map((steps) => ({ task, steps }));
    if (task === 'translate') {
      const own = content.translations.find((l) => l.lang === to)?.texts ?? {};
      const keys = textFields(content, words)
        .filter((f) => !within || within.has(f.place))
        .filter((f) => translationState(f, own[f.key]) !== 'done')
        .map((f) => f.key);
      return chunks(keys, TEXTS).map((part) => ({ task, lang: to, words, keys: part }));
    }
    const keys = textFields(content)
      .filter((f) => textLimit(f.key) !== null && (!within || within.has(f.place)))
      .map((f) => f.key);
    return chunks(keys, TEXTS).map((part) => ({
      task,
      keys: part,
      ...(task === 'tone' ? { tone } : {}),
    }));
  }

  async function ask() {
    const list = requests();
    setError(null);
    if (!list.length) {
      setFound({ changes: [], cannot: [] });
      return;
    }
    const stop = new AbortController();
    running.current = stop;
    const changes: Change[] = [];
    const cannot: string[] = [];
    setProgress({ done: 0, total: list.length });
    // The server reads the saved demo, so what was just typed has to be there first.
    let problem: MessageKey | null = (await props.demo.saver.flush())
      ? null
      : 'common.errorOffline';
    for (const [index, body] of list.entries()) {
      if (problem || stop.signal.aborted) break;
      try {
        const response = await fetch(`/api/demos/${props.demoId}/writing`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: stop.signal,
        });
        const answer = (await response.json()) as {
          changes: Change[];
          cannot: string;
          message?: MessageKey;
        };
        if (!response.ok) {
          problem = answer.message ?? 'common.errorGeneric';
          break;
        }
        changes.push(...answer.changes);
        if (answer.cannot) cannot.push(answer.cannot);
      } catch {
        if (!stop.signal.aborted) problem = 'common.errorGeneric';
        break;
      }
      setProgress({ done: index + 1, total: list.length });
    }
    running.current = null;
    setProgress(null);
    setError(problem);
    // What came before a problem was paid for, so it can still be used.
    if (changes.length || cannot.length || (!problem && !stop.signal.aborted)) {
      setOff(new Set());
      setFound({ changes, cannot });
    }
  }

  function apply() {
    const wanted = found!.changes.filter((_, i) => !off.has(i));
    const { applied, skipped } = applyChanges(doc, wanted);
    props.onNotice(
      skipped
        ? { tone: 'info', key: 'writing.doneSome', vars: { count: applied, skipped } }
        : { tone: 'success', key: 'writing.done', vars: { count: applied } },
    );
    props.onOpenChange(false);
  }

  if (progress)
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm">
          {t('writing.working', { done: progress.done, total: progress.total })}
        </p>
        <progress
          className="h-2 w-full"
          value={progress.done}
          max={progress.total}
          aria-label={t('writing.title')}
        />
        <Button variant="secondary" className="self-end" onClick={() => running.current?.abort()}>
          {t('writing.stop')}
        </Button>
      </div>
    );

  if (found) {
    const count = found.changes.length - off.size;
    const placeOf = (key: string) => {
      const step = /^s\.([^.]+)/.exec(key)?.[1];
      if (step) return t('flow.stepN', { n: numbers.get(step) ?? 0 });
      if (key.startsWith('end')) return t('editor.endScreen');
      return t(key.startsWith('ui.') ? 'translate.player' : 'translate.demo');
    };
    return (
      <div className="flex flex-col gap-4">
        {error ? <Alert tone="error">{t(error)}</Alert> : null}
        {found.cannot.map((text, i) => (
          <Alert key={i} tone="info">
            {text}
          </Alert>
        ))}
        <p className="text-sm text-muted">
          {t(found.changes.length ? 'writing.review' : 'writing.nothing')}
        </p>
        {found.changes.length ? (
          <ul className="flex max-h-[50vh] flex-col divide-y divide-line overflow-y-auto">
            {found.changes.map((change, i) => {
              const name =
                change.type === 'remove'
                  ? t('writing.remove', { n: numbers.get(change.step) ?? 0 })
                  : change.type === 'chapter'
                    ? t('writing.chapter', { n: numbers.get(change.before) ?? 0 })
                    : placeOf(change.key);
              return (
                <li key={i} className="flex gap-3 py-3">
                  <input
                    id={`${id}-${i}`}
                    type="checkbox"
                    className="mt-1 size-4 shrink-0"
                    checked={!off.has(i)}
                    onChange={() => {
                      const next = new Set(off);
                      if (!next.delete(i)) next.add(i);
                      setOff(next);
                    }}
                  />
                  <label htmlFor={`${id}-${i}`} className="min-w-0 flex-1 text-sm">
                    <span className="font-medium">{name}</span>
                    {change.type === 'remove' ? (
                      <span className="mt-1 block break-words text-muted">
                        {content.steps.find((s) => s.id === change.step)?.caption}
                      </span>
                    ) : change.type === 'chapter' ? (
                      <span className="mt-1 block break-words">
                        {change.heading}
                        {change.text ? (
                          <span className="block text-muted">{change.text}</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="mt-1 grid gap-2 sm:grid-cols-2">
                        <span className="break-words whitespace-pre-wrap text-muted">
                          <span className="sr-only">{t('writing.before')} </span>
                          {(change.type === 'translation' ? change.source : change.before) ||
                            t('writing.empty')}
                        </span>
                        <span
                          className="break-words whitespace-pre-wrap"
                          dir="auto"
                          lang={change.type === 'translation' ? change.lang : undefined}
                        >
                          <span className="sr-only">{t('writing.after')} </span>
                          {change.text}
                        </span>
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setFound(null)}>
            {t('writing.back')}
          </Button>
          {found.changes.length ? (
            <Button onClick={apply} disabled={!count}>
              {t('writing.apply', { count })}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const ready =
    (task !== 'instruction' || instruction.trim().length >= 3) && (task !== 'translate' || !!to);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void ask();
      }}
    >
      <p className="text-sm text-muted">{t('writing.intro')}</p>
      <Field label={t('writing.task')}>
        {(p) => (
          <Select {...p} value={task} onChange={(e) => setTask(tasks[e.target.selectedIndex]!)}>
            {tasks.map((x) => (
              <option key={x} value={x}>
                {t(`writing.tasks.${x}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {task === 'tone' ? (
        <Field label={t('writing.tone')}>
          {(p) => (
            <Select {...p} value={tone} onChange={(e) => setTone(tones[e.target.selectedIndex]!)}>
              {tones.map((x) => (
                <option key={x} value={x}>
                  {t(`writing.tones.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      {task === 'translate' ? (
        to ? (
          <Field label={t('translate.language')}>
            {(p) => (
              <Select {...p} value={to} onChange={(e) => setLang(e.target.value)}>
                {languages.map((l) => (
                  <option key={l} value={l} lang={l}>
                    {languageName(l)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : (
          <Alert tone="info">{t('writing.addLanguage')}</Alert>
        )
      ) : null}
      {task === 'instruction' ? (
        <Field label={t('writing.instruction')} hint={t('writing.instructionHint')}>
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={1000}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
            />
          )}
        </Field>
      ) : null}
      {canChoose && chosen.length && demo.steps.length > 1 ? (
        <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-selected`}>
          <input
            id={`${id}-selected`}
            type="checkbox"
            className="size-4"
            checked={onlySelected}
            onChange={(e) => setOnlySelected(e.target.checked)}
          />
          {t('writing.onlySelected', { count: chosen.length })}
        </label>
      ) : null}
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
      <p className="text-sm text-muted">
        {t(task === 'captions' ? 'writing.sendsPictures' : 'writing.sendsTexts', {
          recipient: ai.recipient,
        })}{' '}
        {ai.priced
          ? t('ai.spent', {
              spent: `$${ai.spent.toFixed(2)}`,
              limit: `$${ai.monthlyLimit.toFixed(2)}`,
            })
          : null}
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => props.onOpenChange(false)}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={!ready || !demo.steps.length}>
          {t('writing.ask')}
        </Button>
      </div>
    </form>
  );
}
