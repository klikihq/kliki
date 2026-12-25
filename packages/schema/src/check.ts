/**
 * What is worth another look before a demo is shown to people. Only advice: what stops
 * publishing is decided by PublishableContent. Nothing here needs an AI.
 */
import type { DemoContent } from './demo';
import { flowProblems } from './flow';
import { textFields, type TextField } from './translation';

export type Finding = {
  code:
    | 'long_caption'
    | 'no_caption'
    | 'no_way_on'
    | 'no_heading'
    | 'no_title'
    | 'many_steps'
    | 'no_words'
    | 'path'
    | 'email'
    | 'phone'
    | 'card';
  /** A step's id, 'end' or 'demo'. */
  place: string;
  /** What was found, such as the address itself. */
  detail?: string;
};

/** Words a viewer reads at a glance. */
export const LONG_CAPTION = 220;
export const MANY_STEPS = 15;

const EMAIL = /[\p{L}\p{N}._%+-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,5}\p{L}{2,24}/gu;
/** Addresses set aside for examples belong to nobody. */
function isExample(address: string): boolean {
  const parts = address
    .slice(address.lastIndexOf('@') + 1)
    .toLowerCase()
    .split('.');
  const last = parts.at(-1)!;
  return (
    ['example', 'test', 'invalid'].includes(last) ||
    (parts.at(-2) === 'example' && ['com', 'org', 'net'].includes(last))
  );
}
const PHONE = /(?<![\p{L}\p{N}.,/#-])(?:\+|00|\(?0)[\d][\d ()/.-]{6,18}\d(?![\p{L}\p{N}])/gu;
const CARD = /(?<![\p{L}\p{N}])\d(?:[ -]?\d){12,18}(?![\p{L}\p{N}])/gu;

function isCardNumber(digits: string): boolean {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  });
  return sum % 10 === 0 && !/^(\d)\1+$/.test(digits);
}

/** Details in a text that could belong to a real person. */
export function personalData(text: string): { code: 'email' | 'phone' | 'card'; detail: string }[] {
  const found: { code: 'email' | 'phone' | 'card'; detail: string }[] = [];
  for (const [detail] of text.matchAll(EMAIL))
    if (!isExample(detail)) found.push({ code: 'email', detail });
  for (const [detail] of text.matchAll(CARD))
    if (isCardNumber(detail.replace(/\D/g, ''))) found.push({ code: 'card', detail });
  for (const [detail] of text.matchAll(PHONE)) {
    const digits = detail.replace(/\D/g, '');
    // Dates such as 01.02.2026 begin with 0 too.
    if (digits.length < 9 || digits.length > 15 || /^\d{2}[./-]\d{2}[./-]\d{4}/.test(detail))
      continue;
    if (!found.some((f) => f.detail.includes(detail))) found.push({ code: 'phone', detail });
  }
  return found;
}

/** `pages`: the texts in each step's saved web page, by step. */
export function checkDemo(
  content: Pick<DemoContent, 'title' | 'steps' | 'end'>,
  pages: ReadonlyMap<string, string[]> = new Map(),
): Finding[] {
  const out: Finding[] = [];
  const { steps } = content;
  if (!content.title.trim()) out.push({ code: 'no_title', place: 'demo' });
  const chapters = steps.filter((s) => s.kind === 'chapter').length;
  if (steps.length - chapters > MANY_STEPS && !chapters)
    out.push({ code: 'many_steps', place: 'demo', detail: String(steps.length) });
  // One broken link makes every step before it a dead end too: name the cause alone.
  const problems = flowProblems(content);
  const causes = problems.filter((p) => p.stops);
  for (const place of new Set((causes.length ? causes : problems).map((p) => p.stepId)))
    out.push({ code: 'path', place });

  const fields = new Map<string, TextField[]>();
  for (const field of textFields(content))
    fields.set(field.place, [...(fields.get(field.place) ?? []), field]);
  const personal = (place: string, texts: string[]) => {
    const seen = new Set<string>();
    for (const text of texts)
      for (const found of personalData(text))
        if (!seen.has(found.detail)) {
          seen.add(found.detail);
          out.push({ ...found, place });
        }
  };
  personal(
    'demo',
    (fields.get('demo') ?? []).map((f) => f.text),
  );
  for (const step of steps) {
    const place = step.id;
    if (step.kind === 'chapter') {
      if (!step.heading.trim()) out.push({ code: 'no_heading', place });
    } else {
      if (!step.caption.trim()) out.push({ code: 'no_caption', place });
      if (!step.hotspot && !step.caption.trim() && !step.choices.length && !step.page?.links.length)
        out.push({ code: 'no_way_on', place });
    }
    if (step.caption.length > LONG_CAPTION)
      out.push({ code: 'long_caption', place, detail: String(step.caption.length) });
    if (
      (step.voice && !step.voice.text.trim()) ||
      (step.video?.sound && !step.voice && !step.video.text.trim())
    )
      out.push({ code: 'no_words', place });
    personal(place, [...(fields.get(place) ?? []).map((f) => f.text), ...(pages.get(place) ?? [])]);
  }
  personal(
    'end',
    (fields.get('end') ?? []).map((f) => f.text),
  );
  return out;
}
