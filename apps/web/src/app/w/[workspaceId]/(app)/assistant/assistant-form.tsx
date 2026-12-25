'use client';

import {
  Alert,
  Button,
  buttonVariants,
  Field,
  Input,
  PlusIcon,
  Section,
  Textarea,
  TrashIcon,
} from '@kliki/ui';
import { useId, useState, useTransition } from 'react';
import { saveAssistantAction } from '@/actions/assistant';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import type { Fact, getAssistant } from '@/lib/assistant';

type Settings = Awaited<ReturnType<typeof getAssistant>>;

export function AssistantForm({
  workspaceId,
  appUrl,
  assistant,
  demos,
  recipient,
}: Settings & { workspaceId: string; appUrl: string }) {
  const t = useT();
  const id = useId();
  const [enabled, setEnabled] = useState(assistant?.enabled ?? false);
  const [title, setTitle] = useState(assistant?.title ?? t('assistant.nameDefault'));
  const [greeting, setGreeting] = useState(assistant?.greeting ?? '');
  const [demoIds, setDemoIds] = useState<string[]>(assistant?.demoIds ?? []);
  const [facts, setFacts] = useState<Fact[]>(assistant?.facts ?? []);
  const [dailyLimit, setDailyLimit] = useState(String(assistant?.dailyLimit ?? 200));
  const [state, setState] = useState<ActionState>({});
  const [saving, start] = useTransition();
  const error = (name: string) => {
    const key = state.fields?.[name];
    return key ? t(key as Parameters<typeof t>[0]) : undefined;
  };
  // Demos that were deleted or taken offline since don't stop it from being saved.
  const known = new Set(demos.map((d) => d.id));
  const changeFact = (at: number, part: Partial<Fact>) =>
    setFacts(facts.map((f, i) => (i === at ? { ...f, ...part } : f)));

  function save() {
    start(async () => {
      try {
        setState(
          await saveAssistantAction(workspaceId, {
            enabled,
            title,
            greeting,
            demoIds: demoIds.filter((d) => known.has(d)),
            facts,
            dailyLimit: Number(dailyLimit) || 0,
          }),
        );
      } catch {
        setState({ error: 'common.errorOffline' });
      }
    });
  }

  const address = assistant ? `${appUrl}/a/${assistant.publicId}` : null;
  const share =
    address && assistant ? (
      <Section title={t('assistant.share')}>
        <div className="flex flex-col gap-4 text-sm">
          <div>
            <p className="font-mono text-[13px] break-all">{address}</p>
            {assistant.enabled ? (
              <a
                href={address}
                target="_blank"
                rel="noopener"
                className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'mt-2' })}
              >
                {t('assistant.open')}
              </a>
            ) : (
              <p className="mt-1 text-muted">{t('assistant.notOn')}</p>
            )}
          </div>
          <div>
            <p className="font-medium">{t('assistant.embed')}</p>
            <pre className="mt-1 overflow-x-auto rounded-lg bg-surface p-3 text-xs" tabIndex={0}>
              {`<iframe src="${appUrl}/embed/a/${assistant.publicId}" title="${title.replaceAll('"', '&quot;')}" style="width:100%;height:640px;border:0"></iframe>`}
            </pre>
          </div>
        </div>
      </Section>
    ) : null;
  return (
    <form
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex min-w-0 flex-col gap-6">
        <Section title={t('assistant.page')}>
          <div className="flex flex-col gap-4">
            <label htmlFor={`${id}-on`} className="flex items-center gap-2 text-sm font-medium">
              <input
                id={`${id}-on`}
                type="checkbox"
                className="size-4"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              {t('assistant.on')}
            </label>
            <Field label={t('assistant.name')} error={error('title')}>
              {(p) => (
                <Input
                  {...p}
                  value={title}
                  maxLength={120}
                  onChange={(e) => setTitle(e.target.value)}
                />
              )}
            </Field>
            <Field label={t('assistant.greeting')} error={error('greeting')}>
              {(p) => (
                <Textarea
                  {...p}
                  rows={2}
                  value={greeting}
                  maxLength={500}
                  onChange={(e) => setGreeting(e.target.value)}
                />
              )}
            </Field>
          </div>
        </Section>
        <Section title={t('assistant.sources')}>
          <div className="flex flex-col gap-6">
            <fieldset className="flex flex-col gap-2 text-sm">
              <legend className="font-medium">{t('assistant.demos')}</legend>
              <p className="text-muted">{t('assistant.demosHint')}</p>
              {demos.length ? (
                <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                  {demos.map((d) => (
                    <label key={d.id} className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0"
                        checked={demoIds.includes(d.id)}
                        onChange={(e) =>
                          setDemoIds(
                            e.target.checked
                              ? [...demoIds, d.id]
                              : demoIds.filter((x) => x !== d.id),
                          )
                        }
                      />
                      <span className="min-w-0 break-words">
                        {d.title || t('editor.untitled')}
                        {d.usable ? null : (
                          <span className="text-muted"> ({t('assistant.notUsed')})</span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p>{t('assistant.noDemos')}</p>
              )}
            </fieldset>
            <fieldset className="flex flex-col gap-3 text-sm">
              <legend className="font-medium">{t('assistant.facts')}</legend>
              <p className="text-muted">{t('assistant.factsHint')}</p>
              {facts.map((fact, i) => (
                <div key={fact.id} className="flex flex-col gap-3 rounded-lg bg-surface p-4">
                  <Field label={t('assistant.factQuestion')}>
                    {(p) => (
                      <Input
                        {...p}
                        value={fact.question}
                        maxLength={300}
                        required
                        onChange={(e) => changeFact(i, { question: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label={t('assistant.factAnswer')}>
                    {(p) => (
                      <Textarea
                        {...p}
                        rows={2}
                        value={fact.answer}
                        maxLength={2000}
                        required
                        onChange={(e) => changeFact(i, { answer: e.target.value })}
                      />
                    )}
                  </Field>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => setFacts(facts.filter((_, x) => x !== i))}
                  >
                    <TrashIcon />
                    {t('assistant.removeFact')}
                  </Button>
                </div>
              ))}
              {facts.length < 100 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={() =>
                    setFacts([
                      ...facts,
                      { id: Math.random().toString(36).slice(2, 12), question: '', answer: '' },
                    ])
                  }
                >
                  <PlusIcon />
                  {t('assistant.addFact')}
                </Button>
              ) : null}
            </fieldset>
          </div>
        </Section>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        {share}
        <Section title={t('assistant.limit')}>
          <div className="flex flex-col gap-4">
            <Field
              label={t('assistant.dailyLimit')}
              hint={t('assistant.dailyLimitHint')}
              error={error('dailyLimit')}
            >
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  max={100000}
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(e.target.value)}
                />
              )}
            </Field>
            <div className="flex flex-col gap-2 text-[13px] text-muted">
              <p>
                {recipient ? t('assistant.aiNote', { recipient }) : t('assistant.errors.notSetUp')}
              </p>
              <p>{t('assistant.limits')}</p>
            </div>
            {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
            {state.success ? <Alert tone="success">{t(state.success)}</Alert> : null}
            <div>
              <Button type="submit" disabled={saving}>
                {t('assistant.save')}
              </Button>
            </div>
          </div>
        </Section>
      </div>
    </form>
  );
}
