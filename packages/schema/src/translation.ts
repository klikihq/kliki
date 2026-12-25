/**
 * Demos in several languages. Each translation keeps a fingerprint of the
 * text it was made from, so it can be marked outdated when that text changes.
 *
 * Every text has a key, such as "title" or "s.<step id>.caption". The player
 * knows the same keys (packages/player/src/language.ts).
 */
import { z } from 'zod';
import type { DemoContent } from './demo';
import type { DemoForm } from './forms';

export const TRANSLATION_LIMITS = { languages: 20, text: 2000 } as const;

export const LanguageCode = z
  .string()
  .max(20)
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/);

/** Offered in the editor. The format takes any language code. */
export const languages = [
  'ar',
  'bg',
  'bn',
  'cs',
  'da',
  'de',
  'el',
  'en',
  'es',
  'et',
  'fa',
  'fi',
  'fr',
  'gu',
  'he',
  'hi',
  'hr',
  'hu',
  'id',
  'it',
  'ja',
  'kn',
  'ko',
  'lt',
  'lv',
  'ml',
  'mr',
  'ms',
  'nl',
  'no',
  'pa',
  'pl',
  'pt',
  'pt-BR',
  'ro',
  'ru',
  'sk',
  'sl',
  'sv',
  'sw',
  'ta',
  'te',
  'th',
  'tr',
  'uk',
  'ur',
  'vi',
  'zh-CN',
  'zh-TW',
] as const;

/** The language's name in that language itself, such as "Deutsch". */
export function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
  } catch {
    return code;
  }
}

export const Translation = z.object({
  text: z.string().max(TRANSLATION_LIMITS.text, 'validation.tooLong'),
  /** Fingerprint of the original text this was made from. */
  from: z.string().max(16),
});
export type Translation = z.infer<typeof Translation>;

export const DemoLanguage = z.object({
  lang: LanguageCode,
  texts: z.record(z.string().max(200), Translation),
});
export type DemoLanguage = z.infer<typeof DemoLanguage>;

/** Not for security: only tells whether a text changed. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The player's own words that viewers read, so a translated demo is translated throughout. */
export const playerWords = ['next', 'back', 'restart', 'endTitle', 'send', 'skip'] as const;
export type PlayerWord = (typeof playerWords)[number];

export type TextField = {
  key: string;
  text: string;
  /** Which step it belongs to, 'end', 'demo' or 'player'. */
  place: string;
  kind:
    'title' | 'heading' | 'caption' | 'button' | 'choice' | 'voice' | 'form' | 'message' | 'word';
};

type Texts = Pick<DemoContent, 'title' | 'steps' | 'end'>;

/** Every text in a demo that can be translated, in the order viewers meet them. */
export function textFields(content: Texts, words?: Record<PlayerWord, string>): TextField[] {
  const fields: TextField[] = [];
  const add = (
    key: string,
    text: string | null | undefined,
    place: string,
    kind: TextField['kind'],
  ) => {
    if (text?.trim()) fields.push({ key, text, place, kind });
  };
  const addForm = (prefix: string, form: DemoForm | null, place: string) => {
    if (!form) return;
    add(`${prefix}.f.title`, form.title, place, 'form');
    for (const field of form.fields) {
      add(`${prefix}.f.${field.id}`, field.label, place, 'form');
      if (field.type === 'choice')
        field.options.forEach((o, i) => add(`${prefix}.f.${field.id}.${i}`, o, place, 'form'));
    }
    add(`${prefix}.f.submit`, form.submitText, place, 'form');
  };
  add('title', content.title, 'demo', 'title');
  for (const step of content.steps) {
    const prefix = `s.${step.id}`;
    add(`${prefix}.heading`, step.heading, step.id, 'heading');
    add(`${prefix}.caption`, step.caption, step.id, 'caption');
    add(`${prefix}.button`, step.buttonText, step.id, 'button');
    for (const choice of step.choices)
      add(`${prefix}.c.${choice.id}`, choice.text, step.id, 'choice');
    add(`${prefix}.voice`, step.voice?.text, step.id, 'voice');
    add(`${prefix}.video`, step.video?.text, step.id, 'voice');
    addForm(prefix, step.form, step.id);
  }
  add('end.message', content.end.message, 'end', 'message');
  add('end.button', content.end.button?.text, 'end', 'button');
  addForm('end', content.end.form, 'end');
  if (words) for (const word of playerWords) add(`ui.${word}`, words[word], 'player', 'word');
  return fields;
}

export type TranslationState = 'missing' | 'outdated' | 'done';

export function translationState(
  field: Pick<TextField, 'text'>,
  translation: Translation | undefined,
): TranslationState {
  if (!translation?.text.trim()) return 'missing';
  return translation.from === fingerprint(field.text) ? 'done' : 'outdated';
}
