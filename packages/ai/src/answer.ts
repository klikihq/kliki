import type { z } from 'zod';
import { AiError, type Answer, type Usage } from './types';

/** Checks an answer against the shape we asked for. Providers don't all enforce it. */
export function readAnswer<T>(text: string, schema: z.ZodType<T>, usage: Usage): Answer<T> {
  // Some local models wrap their answer in a code block.
  const json = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new AiError('unreadable', usage);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new AiError('unreadable', usage);
  return { value: parsed.data, usage };
}

/** Half an emoji, left over where a text was cut. Providers refuse the whole question for it. */
export const sendable = (text: string) => text.replace(/\p{Surrogate}/gu, '\uFFFD');

/** The provider's words for the log, without anything that looks like a key. */
export const providerSaid = (error: { message: string }) =>
  error.message
    .replace(/\b(?:sk|xai|gsk|AIza)[\w*.-]{6,}/g, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
