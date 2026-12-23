/**
 * Forms and variables in demos.
 *
 * Drafts may be unfinished (a field without a label, a variable without a
 * fallback); `formProblem` and PublishableContent say what is missing.
 */
import { z } from 'zod';

export const FORM_LIMITS = {
  fields: 10,
  label: 300,
  title: 120,
  options: 20,
  option: 100,
  answer: 500,
  variables: 50,
  fallback: 200,
} as const;

const VARIABLE = /^[a-z][a-z0-9_]{0,39}$/;
const IN_TEXT = /\{\{\s*([a-z][a-z0-9_]{0,39})\s*\}\}/g;

export const VariableName = z.string().regex(VARIABLE, 'demo.badVariable');

export const Variable = z.object({
  name: VariableName,
  /** Shown when neither the link nor a form gave a value. Needed before publishing. */
  fallback: z.string().max(FORM_LIMITS.fallback, 'validation.tooLong'),
});
export type Variable = z.infer<typeof Variable>;

export const formFieldTypes = ['text', 'email', 'phone', 'choice', 'consent'] as const;
export const FormFieldType = z.enum(formFieldTypes);
export type FormFieldType = z.infer<typeof FormFieldType>;

export const FormField = z.object({
  id: z.string().min(1).max(64),
  type: FormFieldType,
  label: z.string().max(FORM_LIMITS.label, 'validation.tooLong'),
  required: z.boolean(),
  /** Only for `choice`. */
  options: z.array(z.string().max(FORM_LIMITS.option)).max(FORM_LIMITS.options),
  /** The answer replaces {{variable}} in later steps. */
  variable: VariableName.nullable(),
});
export type FormField = z.infer<typeof FormField>;

export const DemoForm = z
  .object({
    title: z.string().max(FORM_LIMITS.title, 'validation.tooLong'),
    /** Text of the send button. null = the default wording. */
    submitText: z.string().max(40, 'validation.tooLong').nullable(),
    /** The viewer can't go on without sending it. */
    required: z.boolean(),
    fields: z.array(FormField).max(FORM_LIMITS.fields),
  })
  .refine((f) => new Set(f.fields.map((x) => x.id)).size === f.fields.length, 'demo.duplicateStep');
export type DemoForm = z.infer<typeof DemoForm>;

/** What keeps a form from being published, or null. */
export function formProblem(form: DemoForm): 'no_fields' | 'label' | 'options' | null {
  if (!form.fields.length) return 'no_fields';
  for (const field of form.fields) {
    if (!field.label.trim()) return 'label';
    if (field.type === 'choice') {
      const options = field.options.map((o) => o.trim());
      if (options.length < 2 || options.some((o) => !o) || new Set(options).size !== options.length)
        return 'options';
    }
  }
  return null;
}

/** Variable names used in some texts, in order, without repeats. */
export function variablesIn(texts: (string | null | undefined)[]): string[] {
  const names = new Set<string>();
  for (const text of texts)
    for (const match of (text ?? '').matchAll(IN_TEXT)) names.add(match[1]!);
  return [...names];
}

export function fillVariables(text: string, values: Record<string, string>): string {
  return text.replace(IN_TEXT, (whole, name: string) =>
    Object.hasOwn(values, name) ? values[name]! : whole,
  );
}

export type FormAnswer = {
  id: string;
  type: FormFieldType;
  /** The question as it was asked, kept with the answer. */
  label: string;
  value: string | boolean;
};
export type AnswerProblem = 'required' | 'email' | 'phone' | 'choice' | 'tooLong';

const Email = z.email();

/** Checks answers against the form. The player checks too, but only this decides. */
export function checkAnswers(
  form: DemoForm,
  given: Record<string, unknown>,
): { answers: FormAnswer[] } | { problems: Record<string, AnswerProblem> } {
  const problems: Record<string, AnswerProblem> = {};
  const answers: FormAnswer[] = [];
  for (const { id, type, label, required, options } of form.fields) {
    const raw = Object.hasOwn(given, id) ? given[id] : undefined;
    if (type === 'consent') {
      if (required && raw !== true) problems[id] = 'required';
      answers.push({ id, type, label, value: raw === true });
      continue;
    }
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      if (required) problems[id] = 'required';
      continue;
    }
    if (value.length > FORM_LIMITS.answer) problems[id] = 'tooLong';
    else if (type === 'email' && !Email.safeParse(value).success) problems[id] = 'email';
    else if (
      type === 'phone' &&
      !(/^[+(\d][\d\s().-]*$/.test(value) && value.replace(/\D/g, '').length >= 5)
    )
      problems[id] = 'phone';
    else if (type === 'choice' && !options.includes(value)) problems[id] = 'choice';
    answers.push({ id, type, label, value });
  }
  return Object.keys(problems).length ? { problems } : { answers };
}
