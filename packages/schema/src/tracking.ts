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

/** Tools that get messages in their own form. `webhook` is any other tool. */
export const connectionKinds = [
  'webhook',
  'slack',
  'sheets',
  'hubspot',
  'zanoo',
  'whatsapp',
] as const;
export type ConnectionKind = (typeof connectionKinds)[number];
/** HubSpot and Zanoo keep people, so they only get what says who someone is. */
export const personEvents: readonly WebhookEvent[] = ['form.submitted', 'assistant.contact'];

const events = WebhookInput.shape.events;
const Token = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(1000, 'validation.tooLong')
  .regex(/^[\x21-\x7e]+$/, 'connections.badToken');
const address = (host: RegExp, path: RegExp, message: string) =>
  z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(1000, 'validation.tooLong')
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        host.test(url.host) &&
        path.test(url.pathname) &&
        !url.username &&
        !url.password
      );
    }, message);

const PhoneNumber = z
  .string()
  .transform((v) => v.replace(/[\s().-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'connections.badNumber'));

export const ConnectionInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('slack'),
    events,
    // Addresses of Slack workflows (/triggers/) want other messages.
    url: address(/^hooks\.slack(-gov)?\.com$/, /^\/services\/./, 'connections.badSlack'),
  }),
  z.object({
    kind: z.literal('sheets'),
    events,
    url: address(/^script\.google\.com$/, /^\/.+\/exec$/, 'connections.badSheets'),
    key: z.string().regex(/^[A-Za-z0-9_-]{32}$/),
  }),
  z.object({
    kind: z.literal('hubspot'),
    events: events.refine((list) => list.every((e) => personEvents.includes(e)), {
      error: 'connections.personOnly',
    }),
    token: Token,
  }),
  z.object({
    kind: z.literal('whatsapp'),
    events,
    token: Token,
    phoneId: z
      .string()
      .trim()
      .regex(/^\d{5,30}$/, 'connections.badPhoneId'),
    to: PhoneNumber,
    template: z
      .string()
      .trim()
      .regex(/^[a-z0-9_]{1,512}$/, 'connections.badTemplate'),
    language: z
      .string()
      .trim()
      .regex(/^[a-z]{2,3}(_[A-Za-z]{2,4})?$/, 'connections.badLanguage'),
  }),
]);
export type ConnectionInput = z.infer<typeof ConnectionInput>;
export type WhatsappConfig = Omit<
  Extract<ConnectionInput, { kind: 'whatsapp' }>,
  'kind' | 'events' | 'token'
>;

/** What to do in Zanoo with each message. Zanoo is connected by signing in there first. */
export const ZanooInput = z
  .object({
    leads: z.boolean(),
    alert: z
      .object({
        to: PhoneNumber,
        /** Which of the workspace's WhatsApp numbers sends. */
        from: z.string().regex(/^\d{5,25}$/, 'zanoo.pickNumber'),
        template: z.string().regex(/^[a-z0-9_]{1,512}$/, 'zanoo.pickTemplate'),
        language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, 'zanoo.pickTemplate'),
      })
      .nullable(),
  })
  .refine((v) => v.leads || v.alert, { path: ['leads'], error: 'zanoo.pickOne' });
export type ZanooInput = z.infer<typeof ZanooInput>;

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
