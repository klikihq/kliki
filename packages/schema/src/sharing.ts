/** Inputs for sharing a published demo. */
import { z } from 'zod';
import { AllowedEmails } from './tracking';

export const DEMO_PASSWORD_MIN = 4;
export const DEMO_PASSWORD_MAX = 128;

export const visibilities = ['unlisted', 'public'] as const;
export const Visibility = z.enum(visibilities);
export type Visibility = z.infer<typeof Visibility>;

export const SharingInput = z.object({
  demoId: z.uuid(),
  visibility: Visibility,
  /** Empty = keep the current password. */
  password: z
    .string()
    .max(DEMO_PASSWORD_MAX, 'validation.tooLong')
    .refine((v) => v === '' || v.length >= DEMO_PASSWORD_MIN, 'share.passwordShort'),
  removePassword: z.boolean(),
  /** yyyy-mm-dd in the editor's time zone, already turned into an ISO time by the form; empty = never. */
  expiresAt: z.union([z.literal(''), z.iso.datetime({ offset: true })]),
  /** Left out = keep the current list. Empty = anyone. */
  allowedEmails: AllowedEmails.optional(),
});
export type SharingInput = z.infer<typeof SharingInput>;

/** A domain allowed to embed demos, such as example.com or app.example.com. */
export const EmbedDomain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
  .pipe(
    z
      .string()
      .min(1, 'validation.required')
      .max(253, 'validation.tooLong')
      .regex(
        /^(\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$|^localhost(:\d{1,5})?$/,
        'embed.badDomain',
      ),
  );
