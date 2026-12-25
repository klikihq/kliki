/** Puts a translation into a demo. The keys are those of textFields in @kliki/schema. */
import type { PlayerData, PlayerForm, PlayerLanguage } from './types';

const RIGHT_TO_LEFT = ['ar', 'fa', 'he', 'ur'];
const words = ['next', 'back', 'restart', 'endTitle', 'send', 'skip'] as const;

/** Text without a translation stays as it was written. */
export function localise(data: PlayerData, language: PlayerLanguage | undefined): PlayerData {
  if (!language) return data;
  const { texts } = language;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(texts, key);
  const tr = <T extends string | null | undefined>(key: string, text: T) =>
    text && has(key) ? texts[key]! : text;
  const form = (prefix: string, f: PlayerForm | null | undefined) =>
    f && {
      ...f,
      title: tr(`${prefix}.f.title`, f.title),
      submitText: tr(`${prefix}.f.submit`, f.submitText),
      fields: f.fields.map((x) => ({
        ...x,
        label: tr(`${prefix}.f.${x.id}`, x.label),
        // Answers are sent in the original wording, so they can be compared.
        values: x.options,
        options: x.options.map((o, i) => tr(`${prefix}.f.${x.id}.${i}`, o)),
      })),
    };
  const labels = { ...data.labels };
  for (const word of words) labels[word] = tr(`ui.${word}`, labels[word]);
  return {
    ...data,
    title: tr('title', data.title),
    labels,
    steps: data.steps.map((s) => {
      const key = `s.${s.id}`;
      return {
        ...s,
        heading: tr(`${key}.heading`, s.heading),
        caption: tr(`${key}.caption`, s.caption),
        buttonText: tr(`${key}.button`, s.buttonText),
        choices: s.choices?.map((c) => ({ ...c, text: tr(`${key}.c.${c.id}`, c.text) })),
        // Without audio in this language the original is played, with its words translated.
        voice: s.voice && {
          ...s.voice,
          // Whether AI made it is told for the sound that is played.
          ...((s.voice.langs?.[language.code] && {
            cues: [],
            ai: false,
            ...s.voice.langs[language.code],
          }) || {
            cues: has(`${key}.voice`) ? undefined : s.voice.cues,
          }),
          text: tr(`${key}.voice`, s.voice.text),
        },
        video: s.video && { ...s.video, text: tr(`${key}.video`, s.video.text) },
        form: form(key, s.form),
      };
    }),
    end: {
      ...data.end,
      message: tr('end.message', data.end.message),
      button: data.end.button && {
        ...data.end.button,
        text: tr('end.button', data.end.button.text),
      },
      form: form('end', data.end.form),
    },
  };
}

export const direction = (code: string) =>
  RIGHT_TO_LEFT.includes(code.split('-')[0]!) ? 'rtl' : 'ltr';

/** What the address asks for, else the viewer's own languages, else the original. */
export function pickLanguage(
  codes: string[],
  asked: string | null,
  preferred: readonly string[],
): string {
  for (const want of [...(asked ? [asked] : []), ...preferred]) {
    const exact = codes.find((c) => c.toLowerCase() === want.toLowerCase());
    const close = codes.find((c) => c.split('-')[0] === want.toLowerCase().split('-')[0]);
    if (exact || close) return (exact || close)!;
  }
  return codes[0]!;
}
