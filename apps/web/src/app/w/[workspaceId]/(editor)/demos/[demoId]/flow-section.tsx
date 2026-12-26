'use client';

import { setChoices, setNext, type DraftStep, type Y } from '@kliki/doc';
import { DEMO_LIMITS, isAllowedLink, type Choice, type Target } from '@kliki/schema';
import { Button, Field, Input, PlusIcon, Select, TrashIcon } from '@kliki/ui';
import { useT } from '@/components/i18n';
import { Section } from './inspector';

export type LinkableDemo = { publicId: string; title: string };

type PickerProps = {
  label: string;
  value: Target | null;
  onChange: (target: Target | null) => void;
  steps: DraftStep[];
  demos: LinkableDemo[];
  /** What it says when nothing is chosen. */
  none?: string;
};

/** Chooses where a button leads: the next step, any step, the end, another demo or an address. */
export function TargetPicker({ label, value, onChange, steps, demos, none }: PickerProps) {
  const t = useT();
  const choose = (kind: string) => {
    if (kind === 'step') onChange({ to: 'step', step: steps[0]?.id ?? '' });
    else if (kind === 'end') onChange({ to: 'end' });
    else if (kind === 'demo') onChange({ to: 'demo', demo: '' });
    else if (kind === 'url') onChange({ to: 'url', url: '' });
    else onChange(null);
  };
  return (
    <>
      <Field label={label}>
        {(p) => (
          <Select {...p} value={value?.to ?? ''} onChange={(e) => choose(e.target.value)}>
            <option value="">{none ?? t('flow.below')}</option>
            {(['step', 'end', 'demo', 'url'] as const).map((k) => (
              <option key={k} value={k}>
                {t(`flow.${k}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {value?.to === 'step' ? (
        <Field label={t('flow.whichStep')}>
          {(p) => (
            <Select
              {...p}
              value={value.step}
              onChange={(e) => onChange({ to: 'step', step: e.target.value })}
            >
              {steps.some((s) => s.id === value.step) ? null : (
                <option value={value.step}>{t('flow.goneStep')}</option>
              )}
              {steps.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {`${i + 1}. ${(s.heading || s.caption || t('player.untitledStep')).slice(0, 60)}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : value?.to === 'demo' ? (
        <Field
          label={t('flow.whichDemo')}
          hint={demos.length ? undefined : t('flow.noDemos')}
          error={
            value.demo && !demos.some((d) => d.publicId === value.demo)
              ? t('flow.goneDemo')
              : undefined
          }
        >
          {(p) => (
            <Select
              {...p}
              value={value.demo}
              onChange={(e) => onChange({ to: 'demo', demo: e.target.value })}
            >
              <option value="">{t('flow.chooseDemo')}</option>
              {value.demo && !demos.some((d) => d.publicId === value.demo) ? (
                <option value={value.demo}>{t('flow.goneDemo')}</option>
              ) : null}
              {demos.map((d) => (
                <option key={d.publicId} value={d.publicId}>
                  {d.title || t('editor.untitled')}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : value?.to === 'url' ? (
        <Field
          label={t('flow.url')}
          error={
            value.url.trim() && !isAllowedLink(value.url.trim())
              ? t('validation.badLink')
              : undefined
          }
        >
          {(p) => (
            <Input
              {...p}
              type="url"
              inputMode="url"
              value={value.url}
              maxLength={DEMO_LIMITS.url}
              placeholder="https://"
              onChange={(e) => onChange({ to: 'url', url: e.target.value.trim() })}
            />
          )}
        </Field>
      ) : null}
    </>
  );
}

/** Where a step leads: one way on, or choices for the viewer. */
export function FlowSection({
  doc,
  step,
  steps,
  demos,
}: {
  doc: Y.Doc;
  step: DraftStep;
  steps: DraftStep[];
  demos: LinkableDemo[];
}) {
  const t = useT();
  const { choices } = step;
  const change = (id: string, values: Partial<Choice>) =>
    setChoices(
      doc,
      step.id,
      choices.map((c) => (c.id === id ? { ...c, ...values } : c)),
    );
  const add = () =>
    setChoices(doc, step.id, [
      ...choices,
      { id: crypto.getRandomValues(new Uint32Array(2)).join('-'), text: '', target: null },
    ]);

  return (
    <Section title={t('flow.next')}>
      {!choices.length || (step.hotspot && step.hotspot.style !== 'spotlight') ? (
        <TargetPicker
          label={t(choices.length ? 'flow.hotspot' : 'flow.button')}
          value={step.next}
          onChange={(target) => setNext(doc, step.id, target)}
          steps={steps}
          demos={demos}
        />
      ) : null}
      {choices.length ? (
        <ol className="flex flex-col gap-3" aria-label={t('flow.choices')}>
          {choices.map((choice, i) => (
            <li key={choice.id}>
              <fieldset className="flex flex-col gap-3 rounded-lg bg-surface p-3">
                <legend className="sr-only">{t('flow.choiceN', { n: i + 1 })}</legend>
                <div className="flex items-end gap-2">
                  <Field label={t('flow.choiceText')} className="min-w-0 flex-1">
                    {(p) => (
                      <Input
                        {...p}
                        value={choice.text}
                        maxLength={80}
                        onChange={(e) => change(choice.id, { text: e.target.value })}
                      />
                    )}
                  </Field>
                  <Button
                    variant="ghost"
                    aria-label={t('flow.removeChoice', { n: i + 1 })}
                    className="px-3"
                    onClick={() =>
                      setChoices(
                        doc,
                        step.id,
                        choices.filter((c) => c.id !== choice.id),
                      )
                    }
                  >
                    <TrashIcon />
                  </Button>
                </div>
                <TargetPicker
                  label={t('flow.choiceLeads')}
                  value={choice.target}
                  onChange={(target) => change(choice.id, { target })}
                  steps={steps}
                  demos={demos}
                />
              </fieldset>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">{t('flow.choicesHint')}</p>
      )}
      {choices.length < DEMO_LIMITS.choices ? (
        <div>
          <Button variant="secondary" size="sm" onClick={add}>
            <PlusIcon />
            {t('flow.addChoice')}
          </Button>
        </div>
      ) : null}
    </Section>
  );
}
