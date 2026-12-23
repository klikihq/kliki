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
