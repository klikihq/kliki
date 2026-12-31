/** The plan a person approves before anything runs. Safe in the browser. */
import { DEMO_LIMITS } from '@kliki/schema';
import { z } from 'zod';

/** Things that reach other people, cost money or are hard to undo. */
export const risks = [
  'send',
  'buy',
  'pay',
  'delete',
  'invite',
  'publish',
  'settings',
  /** We can't tell what it does. */
  'unclear',
] as const;
export const Risk = z.enum(risks);
export type Risk = z.infer<typeof Risk>;

export const PLAN_LIMITS = {
  prompt: 2000,
  steps: 40,
  text: 300,
  value: 1000,
  audience: 200,
  language: 40,
  hideWords: 20,
  minutes: 20,
  /** A recording waiting for its person gives up after this long. */
  waitMinutes: 30,
} as const;

/** Looking around before the plan is made. */
/** The start of a text. An emoji at the end stays whole or is left out. */
export const start = (text: string, max: number) =>
  text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

export const EXPLORE_LIMITS = {
  /** Questions to the AI, one for each page or menu. */
  looks: 14,
  minutes: 8,
  /** Letters kept of one page, for the plan. */
  pageText: 4000,
} as const;

/** What the plan is made from: the pages as they were, private details covered. */
export const SeenPage = z.object({
  path: z.string(),
  title: z.string(),
  /** How it was reached, such as: pressed link "Campaigns". */
  via: z.string(),
  text: z.string(),
});
export const Exploration = z.object({
  pages: z.array(SeenPage),
  /** What the AI noted for the plan. */
  notes: z.array(z.string()),
});
export type Exploration = z.infer<typeof Exploration>;

export const planKinds = ['click', 'type', 'choose', 'show'] as const;

export const PlanStep = z.object({
  id: z.string().min(1).max(40),
  /** What to do, in plain words. */
  text: z.string().trim().min(1).max(PLAN_LIMITS.text),
  kind: z.enum(planKinds),
  /** The exact text to type, or the option to choose. Nothing else is ever typed. */
  value: z.string().max(PLAN_LIMITS.value).nullable(),
  /** What the step would do beyond the screen, if anything. */
  risk: Risk.nullable(),
  /** The person ticked "allow this" for that risk. */
  allowed: z.boolean(),
});
export type PlanStep = z.infer<typeof PlanStep>;

export const RecordingPlan = z.object({
  title: z.string().trim().max(DEMO_LIMITS.title),
  steps: z.array(PlanStep).min(1).max(PLAN_LIMITS.steps),
  endText: z.string().trim().max(500),
});
export type RecordingPlan = z.infer<typeof RecordingPlan>;

export const screens = {
  desktop: { width: 1280, height: 800, mobile: false },
  large: { width: 1440, height: 900, mobile: false },
  phone: { width: 390, height: 844, mobile: true },
} as const;
export const ScreenName = z.enum(['desktop', 'large', 'phone']);

export const RecordingRequest = z.object({
  url: z.string().trim().min(1).max(2000),
  prompt: z.string().trim().min(10).max(PLAN_LIMITS.prompt),
  audience: z.string().trim().max(PLAN_LIMITS.audience),
  language: z.string().trim().max(PLAN_LIMITS.language),
  screen: ScreenName,
  maxSteps: z.number().int().min(1).max(PLAN_LIMITS.steps),
  /** The person signs in themselves before the first step. */
  signIn: z.boolean(),
  /** Emails and phone numbers are always hidden; these are extra words, such as names. */
  hideWords: z.array(z.string().trim().min(3).max(100)).max(PLAN_LIMITS.hideWords),
});
export type RecordingRequest = z.infer<typeof RecordingRequest>;

/** Rough size of the questions asked while recording, for the estimate. */
const PER_STEP = { input: 14_000, output: 1200 };
export const estimateTokens = (steps: number) => ({
  input: steps * PER_STEP.input,
  output: steps * PER_STEP.output,
});
