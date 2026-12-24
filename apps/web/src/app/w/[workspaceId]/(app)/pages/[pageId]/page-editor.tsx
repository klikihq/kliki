'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  PAGE_LIMITS,
  pageProblem,
  type PageInput,
  type RoutingContent,
  type ShowcaseContent,
} from '@kliki/schema';
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  PlusIcon,
  Select,
  TrashIcon,
} from '@kliki/ui';
import { useActionState, useEffect, useState } from 'react';
import { deletePageAction, savePageAction, setPageLiveAction } from '@/actions/storytelling';
import { CopyField } from '@/components/copy-field';
import { FormMessage, SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import { pageProblemMessages } from '@/lib/page-problems';

type DemoOption = { id: string; title: string; published: boolean };

const newId = () => crypto.getRandomValues(new Uint32Array(2)).join('-');

export function PageEditor(props: {
  id: string;
  initial: PageInput;
  live: boolean;
  demos: DemoOption[];
  address: string;
  hubAddress: string;
  scriptAddress: string;
  canPublish: boolean;
  canDelete: boolean;
}) {
  const t = useT();
  const [page, setPage] = useState(props.initial);
  const [saved, setSaved] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; key: MessageKey } | null>(
    null,
  );
  const dirty = JSON.stringify(page) !== JSON.stringify(saved);
  const problem = pageProblem(page);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function change(next: PageInput) {
    setMessage(null);
    setPage(next);
  }

  async function run(work: () => Promise<MessageKey>) {
    setBusy(true);
    try {
      setMessage({ tone: 'success', key: await work() });
    } catch (e) {
      setMessage({
        tone: 'error',
        key: e instanceof Refused ? e.key : 'common.errorOffline',
      });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const result = await savePageAction(props.id, page);
    if (!result.ok) throw new Refused(result.error);
    setSaved(page);
  }

  async function setLive(live: boolean) {
    if (live && dirty) await save();
    const result = await setPageLiveAction(props.id, live);
    if (!result.ok) throw new Refused(result.error);
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto min-w-0 text-3xl font-semibold tracking-tight break-words">
          {saved.title}
        </h1>
        {dirty ? <p className="text-sm text-muted">{t('pages.unsaved')}</p> : null}
        <Button
          variant={props.live ? 'primary' : 'secondary'}
          disabled={busy || !dirty}
          onClick={() =>
            void run(async () => {
              await save();
              return props.live ? 'pages.savedLive' : 'pages.saved';
            })
          }
        >
          {t('pages.save')}
        </Button>
        {props.live || !props.canPublish ? null : (
          <Button
            disabled={busy || !!problem}
            onClick={() =>
              void run(async () => {
                await setLive(true);
                return 'pages.nowLive';
              })
            }
          >
            {t('pages.goLive')}
          </Button>
        )}
      </div>
      {message ? <Alert tone={message.tone}>{t(message.key)}</Alert> : null}
      <p className="text-sm text-muted">
        {t(props.live ? 'pages.isLive' : 'pages.isOff')}
        {!props.live && problem ? ` ${t(pageProblemMessages[problem])}` : ''}
      </p>

      {props.live ? (
        <Card className="flex flex-col gap-5">
          <div className="flex flex-col gap-3">
            <CopyField label={t('pages.link')} value={props.address} />
            <div className="flex flex-wrap gap-2">
              <a
                href={props.address}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                {t('pages.open')}
              </a>
              {props.canPublish ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await setLive(false);
                      return 'pages.nowOff';
                    })
                  }
                >
                  {t('pages.goOff')}
                </Button>
              ) : null}
            </div>
          </div>
          {page.kind === 'showcase' ? (
            <div className="flex flex-col gap-2 border-t border-line pt-5">
              <h2 className="font-semibold">{t('pages.hubTitle')}</h2>
              <p className="text-sm text-muted">{t('pages.hubBody')}</p>
              <CopyField
                label={t('pages.code')}
                multiline
                value={`<script src="${props.scriptAddress}" async></script>\n<div data-demo-popup="${props.hubAddress}" data-label="${t('pages.hubLabel')}"></div>`}
              />
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="flex flex-col gap-5">
        <Field label={t('pages.titleLabel')}>
          {(p) => (
            <Input
              {...p}
              value={page.title}
              maxLength={PAGE_LIMITS.title}
              onChange={(e) => change({ ...page, title: e.target.value })}
            />
          )}
        </Field>
        <Field label={t('pages.introLabel')} hint={t('pages.introHint')}>
          {(p) => (
            <Textarea
              {...p}
              value={page.content.intro}
              maxLength={PAGE_LIMITS.intro}
              onChange={(e) =>
                change({
                  ...page,
                  content: { ...page.content, intro: e.target.value },
                } as PageInput)
              }
            />
          )}
        </Field>
      </div>

      {page.kind === 'showcase' ? (
        <Sections
          content={page.content}
          demos={props.demos}
          onChange={(content) => change({ ...page, content })}
        />
      ) : (
        <Routing
          content={page.content}
          demos={props.demos}
          onChange={(content) => change({ ...page, content })}
        />
      )}
      {props.canDelete ? <DeletePage id={props.id} /> : null}
    </div>
  );
}

class Refused extends Error {
  constructor(public readonly key: MessageKey) {
    super(key);
  }
}

function DeletePage({ id }: { id: string }) {
  const t = useT();
  const [state, action] = useActionState(deletePageAction, {});
  return (
    <div className="border-t border-line pt-6">
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="ghost">
            <TrashIcon />
            {t('pages.delete')}
          </Button>
        </DialogTrigger>
        <DialogContent
          title={t('pages.delete')}
          description={t('pages.deleteBody')}
          closeLabel={t('common.close')}
        >
          <form action={action} className="flex flex-col gap-4">
            <input type="hidden" name="pageId" value={id} />
            <FormMessage state={state} />
            <div className="flex flex-wrap gap-2">
              <SubmitButton variant="danger">{t('pages.deleteConfirm')}</SubmitButton>
              <DialogClose asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </DialogClose>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** An ordered list of demos: add, remove, move up. */
function DemoPicker({
  value,
  demos,
  label,
  onChange,
}: {
  value: string[];
  demos: DemoOption[];
  label: string;
  onChange: (value: string[]) => void;
}) {
  const t = useT();
  const byId = new Map(demos.map((d) => [d.id, d]));
  const title = (id: string) => byId.get(id)?.title || t('editor.untitled');
  const move = (from: number, to: number) => {
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  const rest = demos.filter((d) => !value.includes(d.id));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{label}</p>
      {value.length ? (
        <ol aria-label={label} className="divide-y divide-line rounded-xl border border-line">
          {value.map((id, i) => (
            <li key={id} className="flex items-center gap-1 py-1 pr-1 pl-3 text-sm">
              <span className="min-w-0 flex-1 break-words">
                {title(id)}
                {byId.get(id)?.published ? null : (
                  <span className="text-muted"> ({t('pages.notPublished')})</span>
                )}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={i === 0}
                aria-label={t('pages.up', { title: title(id) })}
                onClick={() => move(i, i - 1)}
              >
                <span aria-hidden="true">↑</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={i === value.length - 1}
                aria-label={t('pages.down', { title: title(id) })}
                onClick={() => move(i, i + 1)}
              >
                <span aria-hidden="true">↓</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('pages.removeDemo', { title: title(id) })}
                onClick={() => onChange(value.filter((v) => v !== id))}
              >
                <TrashIcon />
              </Button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">{t('pages.noDemos')}</p>
      )}
      {rest.length && value.length < PAGE_LIMITS.demos ? (
        <Select
          aria-label={`${t('pages.addDemo')}: ${label}`}
          className="max-w-sm"
          value=""
          onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        >
          <option value="">{t('pages.addDemo')}</option>
          {rest.map((d) => (
            <option key={d.id} value={d.id}>
              {`${d.title || t('editor.untitled')}${d.published ? '' : ` (${t('pages.notPublished')})`}`}
            </option>
          ))}
        </Select>
      ) : null}
    </div>
  );
}

function Sections({
  content,
  demos,
  onChange,
}: {
  content: ShowcaseContent;
  demos: DemoOption[];
  onChange: (content: ShowcaseContent) => void;
}) {
  const t = useT();
  const { sections } = content;
  const set = (next: ShowcaseContent['sections']) => onChange({ ...content, sections: next });
  const change = (id: string, values: Partial<ShowcaseContent['sections'][number]>) =>
    set(sections.map((s) => (s.id === id ? { ...s, ...values } : s)));
  return (
    <section className="flex flex-col gap-4" aria-labelledby="sections-title">
      <h2 id="sections-title" className="text-xl font-semibold">
        {t('pages.sections')}
      </h2>
      {sections.map((section, i) => (
        <fieldset key={section.id} className="rounded-2xl border border-line p-5">
          <legend className="sr-only">{t('pages.section', { n: i + 1 })}</legend>
          <div className="flex flex-col gap-5">
            <div className="flex items-end gap-2">
              <Field
                label={t('pages.sectionTitle')}
                hint={t('pages.sectionTitleHint')}
                className="min-w-0 flex-1"
              >
                {(p) => (
                  <Input
                    {...p}
                    value={section.title}
                    maxLength={PAGE_LIMITS.title}
                    onChange={(e) => change(section.id, { title: e.target.value })}
                  />
                )}
              </Field>
              {sections.length > 1 ? (
                <Button
                  variant="ghost"
                  className="mb-6.5"
                  aria-label={t('pages.removeSection', { n: i + 1 })}
                  onClick={() => set(sections.filter((s) => s.id !== section.id))}
                >
                  <TrashIcon />
                </Button>
              ) : null}
            </div>
            <DemoPicker
              label={t('pages.demos')}
              value={section.demos}
              demos={demos}
              onChange={(value) => change(section.id, { demos: value })}
            />
          </div>
        </fieldset>
      ))}
      {sections.length < PAGE_LIMITS.sections ? (
        <div>
          <Button
            variant="secondary"
            onClick={() => set([...sections, { id: newId(), title: '', demos: [] }])}
          >
            <PlusIcon />
            {t('pages.addSection')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function Routing({
  content,
  demos,
  onChange,
}: {
  content: RoutingContent;
  demos: DemoOption[];
  onChange: (content: RoutingContent) => void;
}) {
  const t = useT();
  const { questions, rules } = content;
  type Question = RoutingContent['questions'][number];

  /** Rules forget what no longer exists, so a rule always means what it shows. */
  const setQuestions = (next: Question[]) =>
    onChange({
      ...content,
      questions: next,
      rules: rules.map((r) => ({
        ...r,
        when: Object.fromEntries(
          Object.entries(r.when).filter(([q, o]) =>
            next.some((n) => n.id === q && n.options.some((x) => x.id === o)),
          ),
        ),
      })),
    });
  const changeQuestion = (id: string, values: Partial<Question>) =>
    setQuestions(questions.map((q) => (q.id === id ? { ...q, ...values } : q)));
  const setRules = (next: RoutingContent['rules']) => onChange({ ...content, rules: next });
  const changeRule = (id: string, values: Partial<RoutingContent['rules'][number]>) =>
    setRules(rules.map((r) => (r.id === id ? { ...r, ...values } : r)));

  return (
    <>
      <section className="flex flex-col gap-4" aria-labelledby="questions-title">
        <div>
          <h2 id="questions-title" className="text-xl font-semibold">
            {t('pages.questions')}
          </h2>
          <p className="text-sm text-muted">{t('pages.questionsHint')}</p>
        </div>
        {questions.map((question, i) => (
          <fieldset key={question.id} className="rounded-2xl border border-line p-5">
            <legend className="sr-only">{t('pages.question', { n: i + 1 })}</legend>
            <div className="flex flex-col gap-4">
              <div className="flex items-end gap-2">
                <Field label={t('pages.question', { n: i + 1 })} className="min-w-0 flex-1">
                  {(p) => (
                    <Input
                      {...p}
                      value={question.text}
                      maxLength={200}
                      onChange={(e) => changeQuestion(question.id, { text: e.target.value })}
                    />
                  )}
                </Field>
                <Button
                  variant="ghost"
                  aria-label={t('pages.removeQuestion', { n: i + 1 })}
                  onClick={() => setQuestions(questions.filter((q) => q.id !== question.id))}
                >
                  <TrashIcon />
                </Button>
              </div>
              <ol className="flex flex-col gap-2" aria-label={t('pages.options')}>
                {question.options.map((option, n) => (
                  <li key={option.id} className="flex gap-2">
                    <Input
                      aria-label={t('pages.option', { n: n + 1 })}
                      placeholder={t('pages.option', { n: n + 1 })}
                      value={option.text}
                      maxLength={100}
                      onChange={(e) =>
                        changeQuestion(question.id, {
                          options: question.options.map((o) =>
                            o.id === option.id ? { ...o, text: e.target.value } : o,
                          ),
                        })
                      }
                    />
                    {question.options.length > 2 ? (
                      <Button
                        variant="ghost"
                        aria-label={t('pages.removeOption', { n: n + 1 })}
                        onClick={() =>
                          changeQuestion(question.id, {
                            options: question.options.filter((o) => o.id !== option.id),
                          })
                        }
                      >
                        <TrashIcon />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ol>
              {question.options.length < PAGE_LIMITS.options ? (
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      changeQuestion(question.id, {
                        options: [...question.options, { id: newId(), text: '' }],
                      })
                    }
                  >
                    <PlusIcon />
                    {t('pages.addOption')}
                  </Button>
                </div>
              ) : null}
            </div>
          </fieldset>
        ))}
        {questions.length < PAGE_LIMITS.questions ? (
          <div>
            <Button
              variant="secondary"
              onClick={() =>
                setQuestions([
                  ...questions,
                  {
                    id: newId(),
                    text: '',
                    options: [
                      { id: newId(), text: '' },
                      { id: newId(), text: '' },
                    ],
                  },
                ])
              }
            >
              <PlusIcon />
              {t('pages.addQuestion')}
            </Button>
          </div>
        ) : null}
      </section>

      {questions.length ? (
        <section className="flex flex-col gap-4" aria-labelledby="rules-title">
          <div>
            <h2 id="rules-title" className="text-xl font-semibold">
              {t('pages.rules')}
            </h2>
            <p className="text-sm text-muted">{t('pages.rulesHint')}</p>
          </div>
          {rules.map((rule, i) => (
            <fieldset key={rule.id} className="rounded-2xl border border-line p-5">
              <legend className="sr-only">{t('pages.rule', { n: i + 1 })}</legend>
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">{t('pages.rule', { n: i + 1 })}</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('pages.removeRule', { n: i + 1 })}
                    onClick={() => setRules(rules.filter((r) => r.id !== rule.id))}
                  >
                    <TrashIcon />
                  </Button>
                </div>
                {questions.map((q, n) => (
                  <Field
                    key={q.id}
                    label={t('pages.when', {
                      question: q.text || t('pages.question', { n: n + 1 }),
                    })}
                    className="max-w-sm"
                  >
                    {(p) => (
                      <Select
                        {...p}
                        value={rule.when[q.id] ?? ''}
                        onChange={(e) => {
                          const when = { ...rule.when };
                          if (e.target.value) when[q.id] = e.target.value;
                          else delete when[q.id];
                          changeRule(rule.id, { when });
                        }}
                      >
                        <option value="">{t('pages.any')}</option>
                        {q.options.map((o, k) => (
                          <option key={o.id} value={o.id}>
                            {o.text || t('pages.option', { n: k + 1 })}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                ))}
                <DemoPicker
                  label={t('pages.show')}
                  value={rule.demos}
                  demos={demos}
                  onChange={(value) => changeRule(rule.id, { demos: value })}
                />
              </div>
            </fieldset>
          ))}
          {rules.length < PAGE_LIMITS.rules ? (
            <div>
              <Button
                variant="secondary"
                onClick={() => setRules([...rules, { id: newId(), when: {}, demos: [] }])}
              >
                <PlusIcon />
                {t('pages.addRule')}
              </Button>
            </div>
          ) : null}
          <div className="rounded-2xl border border-line p-5">
            <DemoPicker
              label={t('pages.otherwise')}
              value={content.otherwise}
              demos={demos}
              onChange={(value) => onChange({ ...content, otherwise: value })}
            />
            <p className="mt-2 text-sm text-muted">{t('pages.otherwiseHint')}</p>
          </div>
        </section>
      ) : null}
    </>
  );
}
