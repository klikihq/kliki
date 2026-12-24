import type { MessageKey } from '@kliki/i18n';
import type { PageProblem } from '@kliki/schema';

/** What keeps a page from being switched on, in words. */
export const pageProblemMessages: Record<PageProblem, MessageKey> = {
  no_demos: 'pages.problems.noDemos',
  no_questions: 'pages.problems.noQuestions',
  question_text: 'pages.problems.questionText',
  few_options: 'pages.problems.fewOptions',
  option_text: 'pages.problems.optionText',
  no_rules: 'pages.problems.noRules',
};
