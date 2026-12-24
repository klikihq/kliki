/**
 * Pages that show several demos.
 *
 * - A showcase lists demos in sections. The same page works as a demo hub: a
 *   widget inside someone's own app, with search.
 * - A routing page asks one to three questions and shows the demos that fit.
 *
 * Demos are named by their database id. Ones that are deleted or not
 * published are left out when the page is shown.
 */
import { z } from 'zod';

export const PAGE_LIMITS = {
  title: 120,
  intro: 500,
  sections: 20,
  demos: 100,
  questions: 3,
  options: 8,
  rules: 30,
} as const;

const Id = z.string().min(1).max(64);
const Text = (max: number) => z.string().trim().max(max, 'validation.tooLong');
const Demos = z.array(z.uuid()).max(PAGE_LIMITS.demos);

export const pageKinds = ['showcase', 'routing'] as const;
export type PageKind = (typeof pageKinds)[number];

export const ShowcaseContent = z.object({
  intro: Text(PAGE_LIMITS.intro),
  sections: z
    .array(z.object({ id: Id, title: Text(PAGE_LIMITS.title), demos: Demos }))
    .max(PAGE_LIMITS.sections),
});
export type ShowcaseContent = z.infer<typeof ShowcaseContent>;

export const RoutingContent = z.object({
  intro: Text(PAGE_LIMITS.intro),
  questions: z
    .array(
      z.object({
        id: Id,
        text: Text(200),
        options: z.array(z.object({ id: Id, text: Text(100) })).max(PAGE_LIMITS.options),
      }),
    )
    .max(PAGE_LIMITS.questions),
  /** Every rule whose answers all match adds its demos, from top to bottom. */
  rules: z.array(z.object({ id: Id, when: z.record(Id, Id), demos: Demos })).max(PAGE_LIMITS.rules),
  /** Shown when no rule matches. */
  otherwise: Demos,
});
export type RoutingContent = z.infer<typeof RoutingContent>;

export const PageInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('showcase'),
    title: Text(PAGE_LIMITS.title).min(1, 'validation.required'),
    content: ShowcaseContent,
  }),
  z.object({
    kind: z.literal('routing'),
    title: Text(PAGE_LIMITS.title).min(1, 'validation.required'),
    content: RoutingContent,
  }),
]);
export type PageInput = z.infer<typeof PageInput>;

export type PageProblem =
  'no_demos' | 'no_questions' | 'question_text' | 'few_options' | 'option_text' | 'no_rules';

/** What keeps a page from being switched on, or null. */
export function pageProblem(page: Pick<PageInput, 'kind' | 'content'>): PageProblem | null {
  if (page.kind === 'showcase') {
    const { sections } = page.content as ShowcaseContent;
    return sections.some((s) => s.demos.length) ? null : 'no_demos';
  }
  const { questions, rules, otherwise } = page.content as RoutingContent;
  if (!questions.length) return 'no_questions';
  for (const q of questions) {
    if (!q.text) return 'question_text';
    if (q.options.length < 2) return 'few_options';
    if (q.options.some((o) => !o.text)) return 'option_text';
  }
  if (!rules.some((r) => r.demos.length)) return 'no_rules';
  return otherwise.length ? null : 'no_demos';
}

/** The conditions of a rule that still make sense: questions and options may have been deleted. */
export function ruleConditions(content: RoutingContent, when: Record<string, string>) {
  return content.questions.flatMap((question) => {
    const option = question.options.find((o) => o.id === when[question.id]);
    return option ? [{ question, option }] : [];
  });
}

/** The demos for some answers, in order, without repeats. */
export function matchDemos(
  content: RoutingContent,
  answers: Record<string, string>,
): { demos: string[]; matched: boolean } {
  const demos = content.rules.flatMap((rule) => {
    // A condition on something that was deleted can never be met.
    const conditions = ruleConditions(content, rule.when);
    const all = conditions.length === Object.keys(rule.when).length;
    return all && conditions.every((c) => answers[c.question.id] === c.option.id) ? rule.demos : [];
  });
  return demos.length
    ? { demos: [...new Set(demos)], matched: true }
    : { demos: [...new Set(content.otherwise)], matched: false };
}

export const COMMENT_MAX = 2000;
export const CommentInput = z.object({
  demoId: z.uuid(),
  /** The step's id, or "end". */
  place: z.string().min(1).max(64),
  body: z.string().trim().min(1, 'validation.required').max(COMMENT_MAX, 'validation.tooLong'),
});
export type CommentInput = z.infer<typeof CommentInput>;
