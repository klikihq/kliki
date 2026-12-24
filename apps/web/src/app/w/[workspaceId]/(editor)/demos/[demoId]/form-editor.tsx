'use client';

import { setFallback, setForm, type Y } from '@kliki/doc';
import {
  FORM_LIMITS,
  formFieldTypes,
  formProblem,
  VariableName,
  type DemoForm,
  type FormField,
  type FormFieldType,
  type Variable,
} from '@kliki/schema';
import { Button, Field, Input, PlusIcon, Select, TrashIcon } from '@kliki/ui';
import { useState } from 'react';
import { useT } from '@/components/i18n';
import { Textarea } from '@/components/textarea';
import { Section } from './inspector';

const newField = (type: FormFieldType, label: string): FormField => ({
  id: crypto.getRandomValues(new Uint32Array(2)).join('-'),
  type,
  label,
  required: true,
  options: [],
  variable: null,
});

/** The form on a step, or on the end screen. */
export function FormSection({
  doc,
  place,
  form,
}: {
  doc: Y.Doc;
  place: string;
  form: DemoForm | null;
}) {
  const t = useT();
  const save = (next: DemoForm | null) => setForm(doc, place, next);

  if (!form)
    return (
      <Section title={t('forms.title')}>
        <p className="text-sm text-muted">{t('forms.intro')}</p>
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              save({
                title: '',
                submitText: null,
                required: false,
                fields: [newField('email', t('forms.labelPlaceholder'))],
              })
            }
          >
            <PlusIcon />
            {t('forms.add')}
          </Button>
        </div>
      </Section>
    );

  const problem = formProblem(form);
  const change = (id: string, values: Partial<FormField>) =>
    save({ ...form, fields: form.fields.map((f) => (f.id === id ? { ...f, ...values } : f)) });

  return (
    <Section title={t('forms.title')}>
      <Field label={t('forms.heading')}>
        {(p) => (
          <Input
            {...p}
            value={form.title}
            maxLength={FORM_LIMITS.title}
            placeholder={t('forms.headingPlaceholder')}
            onChange={(e) => save({ ...form, title: e.target.value })}
          />
        )}
      </Field>
      <ol className="flex flex-col gap-4" aria-label={t('forms.questions')}>
        {form.fields.map((field, i) => (
          <li key={field.id}>
            <QuestionEditor
              field={field}
              number={i + 1}
              onChange={(values) => change(field.id, values)}
              onRemove={() =>
                save({ ...form, fields: form.fields.filter((f) => f.id !== field.id) })
              }
              onUp={
                i === 0
                  ? null
                  : () => {
                      const fields = [...form.fields];
                      fields.splice(i - 1, 0, ...fields.splice(i, 1));
                      save({ ...form, fields });
                    }
              }
            />
          </li>
        ))}
      </ol>
      {problem ? (
        <p role="status" className="text-sm text-danger">
          {t(`forms.problems.${problem}`)}
        </p>
      ) : null}
      {form.fields.length < FORM_LIMITS.fields ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => save({ ...form, fields: [...form.fields, newField('text', '')] })}
          >
            <PlusIcon />
            {t('forms.addQuestion')}
          </Button>
        </div>
      ) : null}
      <Field label={t('forms.submit')}>
        {(p) => (
          <Input
            {...p}
            value={form.submitText ?? ''}
            maxLength={40}
            placeholder={t('player.send')}
            onChange={(e) => save({ ...form, submitText: e.target.value || null })}
          />
        )}
      </Field>
      {/* Nothing comes after the end screen, so there is nothing to hold back there. */}
      {place === 'end' ? null : (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={form.required}
            onChange={(e) => save({ ...form, required: e.target.checked })}
          />
          {t('forms.required')}
        </label>
      )}
      <div>
        <Button variant="secondary" size="sm" className="text-danger" onClick={() => save(null)}>
          <TrashIcon />
          {t('forms.remove')}
        </Button>
      </div>
    </Section>
  );
}

function QuestionEditor({
  field,
  number,
  onChange,
  onRemove,
  onUp,
}: {
  field: FormField;
  number: number;
  onChange: (values: Partial<FormField>) => void;
  onRemove: () => void;
  onUp: (() => void) | null;
}) {
  const t = useT();
  // Kept here while typing, because half a name isn't a valid one yet.
  const [variable, setVariable] = useState(field.variable ?? '');
  const badVariable = variable !== '' && !VariableName.safeParse(variable).success;
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-medium">{t('forms.question', { n: number })}</legend>
      <Field label={t('forms.type')}>
        {(p) => (
          <Select
            {...p}
            value={field.type}
            onChange={(e) => {
              const type = e.target.value as FormFieldType;
              onChange({ type, ...(type === 'consent' ? { variable: null } : {}) });
              if (type === 'consent') setVariable('');
            }}
          >
            {formFieldTypes.map((type) => (
              <option key={type} value={type}>
                {t(`forms.types.${type}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label={t('forms.label')}
        hint={field.type === 'consent' ? t('forms.consentHint') : undefined}
      >
        {(p) => (
          <Input
            {...p}
            value={field.label}
            maxLength={FORM_LIMITS.label}
            onChange={(e) => onChange({ label: e.target.value })}
          />
        )}
      </Field>
      {field.type === 'choice' ? (
        <Field label={t('forms.options')}>
          {(p) => (
            <Textarea
              {...p}
              value={field.options.join('\n')}
              onChange={(e) =>
                onChange({
                  options: e.target.value
                    ? e.target.value
                        .split('\n')
                        .slice(0, FORM_LIMITS.options)
                        .map((o) => o.slice(0, FORM_LIMITS.option))
                    : [],
                })
              }
            />
          )}
        </Field>
      ) : null}
      {field.type === 'consent' ? null : (
        <Field
          label={t('forms.variable')}
          hint={t('forms.variableHint', { example: '{{first_name}}' })}
          error={badVariable ? t('forms.badVariable') : undefined}
        >
          {(p) => (
            <Input
              {...p}
              value={variable}
              maxLength={40}
              placeholder="first_name"
              onChange={(e) => {
                const value = e.target.value.trim();
                setVariable(value);
                if (!value || VariableName.safeParse(value).success)
                  onChange({ variable: value || null });
              }}
            />
          )}
        </Field>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={field.required}
          onChange={(e) => onChange({ required: e.target.checked })}
        />
        {t('forms.fieldRequired')}
      </label>
      <div className="flex gap-2">
        {onUp ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onUp}
            aria-label={t('forms.moveUp', { n: number })}
          >
            {t('editor.moveUp')}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={onRemove}
          aria-label={t('forms.removeQuestion', { n: number })}
        >
          <TrashIcon />
        </Button>
      </div>
    </fieldset>
  );
}

/** Every variable used anywhere in the demo, with its fallback. */
export function VariablesSection({ doc, variables }: { doc: Y.Doc; variables: Variable[] }) {
  const t = useT();
  if (!variables.length) return null;
  return (
    <Section title={t('variables.title')}>
      <p className="text-sm text-muted">{t('variables.intro')}</p>
      {variables.map((v) => (
        <Field
          key={v.name}
          label={t('variables.fallback', { name: `{{${v.name}}}` })}
          error={v.fallback.trim() ? undefined : t('variables.needed')}
        >
          {(p) => (
            <Input
              {...p}
              value={v.fallback}
              maxLength={FORM_LIMITS.fallback}
              onChange={(e) => setFallback(doc, v.name, e.target.value)}
            />
          )}
        </Field>
      ))}
    </Section>
  );
}
