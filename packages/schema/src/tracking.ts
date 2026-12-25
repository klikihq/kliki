/** What the player sends while a demo is watched, and the settings around it. */
import { z } from 'zod';
import { FORM_LIMITS, VariableName } from './forms';

export const TRACKING_LIMITS = {
  /** Events in one request. */
  batch: 50,
  /** Events kept per visit. A normal visit has a few per step. */
  perVisit: 2000,
  linkName: 100,
  links: 1000,
} as const;

export const viewEventTypes = [
  'view',
  'step_seen',
  'step_completed',
  'choice_made',
  'button_clicked',
  'finished',
] as const;
export const ViewEventType = z.enum(viewEventTypes);
export type ViewEventType = z.infer<typeof ViewEventType>;

const Milliseconds = z
  .number()
  .int()
  .min(0)
  .max(7 * 86_400_000);

export const TrackInput = z.object({
  token: z.string().max(1000),
  /** Random, made by the browser and kept there. */
  visitor: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  /** All times count from when the page opened. */
  now: Milliseconds,
  /** Time the demo was on screen so far. */
  active: Milliseconds,
  touch: z.boolean(),
  events: z
    .array(
      z.object({
        /** Counts up within the visit, so a repeated event is stored once. */
        n: z.number().int().min(1).max(TRACKING_LIMITS.perVisit),
        t: ViewEventType,
        at: Milliseconds,
        step: z.string().max(64).optional(),
        choice: z.string().max(64).optional(),
      }),
    )
    .max(TRACKING_LIMITS.batch),
});
export type TrackInput = z.infer<typeof TrackInput>;

export const FormInput = z.object({
  /** Made by the player, so sending twice stores one answer. */
  id: z.uuid(),
  token: z.string().max(1000),
  /** The step's id, or "end". */
  place: z.string().min(1).max(64),
  answers: z.record(z.string().max(64), z.union([z.string().max(2000), z.boolean()])),
});
export type FormInput = z.infer<typeof FormInput>;

export const ShareLinkInput = z.object({
  demoId: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(TRACKING_LIMITS.linkName, 'validation.tooLong'),
  values: z.record(VariableName, z.string().trim().max(FORM_LIMITS.fallback, 'validation.tooLong')),
});
export type ShareLinkInput = z.infer<typeof ShareLinkInput>;

export const keepVisitsDays = [30, 90, 180, 365, 730] as const;
export const keepLeadsDays = [90, 180, 365, 730] as const;
const Days = (values: readonly number[]) =>
  z
    .number()
    .refine((n) => values.includes(n), 'validation.required')
    .nullable();

export const PrivacyInput = z.object({
  askFirst: z.boolean(),
  /** null = until deleted by hand. */
  keepVisitsDays: Days(keepVisitsDays),
  keepLeadsDays: Days(keepLeadsDays),
});
export type PrivacyInput = z.infer<typeof PrivacyInput>;

export const webhookEvents = [
  'demo.viewed',
  'demo.finished',
  'form.submitted',
  'assistant.contact',
] as const;
export const WebhookEvent = z.enum(webhookEvents);
export type WebhookEvent = z.infer<typeof WebhookEvent>;

export const WebhookInput = z.object({
  url: z.string().trim().min(1, 'validation.required').max(2000, 'validation.tooLong'),
  events: z.array(WebhookEvent).min(1, 'webhooks.pickEvent'),
});

/** An address, or everyone at a domain written as @example.com. */
export const AllowedEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => z.email().safeParse(v.startsWith('@') ? `x${v}` : v).success, 'validation.email');
export const AllowedEmails = z.array(AllowedEmail).max(500);

export function emailAllowed(list: string[], email: string): boolean {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf('@');
  return at > 0 && (list.includes(value) || list.includes(value.slice(at)));
}
