/**
 * Changes someone proposed (an AI, or a program using the API) and a person looks over.
 * Each carries what it was made from, so one that no longer fits is left out instead of
 * writing over newer work.
 */
import {
  DEMO_LIMITS,
  FORM_LIMITS,
  textFields,
  TRANSLATION_LIMITS,
  type DemoForm,
} from '@kliki/schema';
import type * as Y from 'yjs';
import {
  addSteps,
  captionText,
  deleteSteps,
  endMessageText,
  headingText,
  readDemo,
  setButtonText,
  setChoices,
  setEndButton,
  setForm,
  setTranslation,
  stepsMap,
  titleText,
  updateText,
} from './index';

export type Change =
  /** A text of the demo, by its key in textFields(). An empty caption can be written too. */
  | { type: 'text'; key: string; before: string; text: string }
  | { type: 'translation'; lang: string; key: string; before: string; text: string; source: string }
  /** A title screen before a step. */
  | { type: 'chapter'; before: string; heading: string; text: string }
  | { type: 'remove'; step: string };

/** The most a text may hold, or null for texts that can't be changed like this. */
export function textLimit(key: string): number | null {
  if (key === 'title') return DEMO_LIMITS.title;
  if (key === 'end.message') return DEMO_LIMITS.endMessage;
  if (key === 'end.button') return DEMO_LIMITS.buttonText;
  const own = /^(?:end|s\.[^.]+)\.(.+)$/.exec(key)?.[1];
  if (!own) return null;
  if (own === 'heading') return DEMO_LIMITS.heading;
  if (own === 'caption') return DEMO_LIMITS.caption;
  if (own === 'button') return DEMO_LIMITS.buttonText;
  if (own.startsWith('c.')) return 80;
  if (own === 'f.title') return FORM_LIMITS.title;
  if (own === 'f.submit') return 40;
  // The words of a recording say what is heard, and an answer of a list is stored with
  // answers that were already given.
  if (/^f\.[^.]+$/.test(own)) return FORM_LIMITS.label;
  return null;
}

function currentTexts(doc: Y.Doc): Map<string, string> {
  const demo = readDemo(doc);
  const texts = new Map(textFields(demo).map((f) => [f.key, f.text]));
  for (const key of ['title', 'end.message']) if (!texts.has(key)) texts.set(key, '');
  for (const step of demo.steps)
    for (const key of [`s.${step.id}.caption`, `s.${step.id}.heading`])
      if (!texts.has(key)) texts.set(key, '');
  return texts;
}

const formWith = (form: DemoForm, part: string, text: string): DemoForm =>
  part === 'title'
    ? { ...form, title: text }
    : part === 'submit'
      ? { ...form, submitText: text }
      : { ...form, fields: form.fields.map((f) => (f.id === part ? { ...f, label: text } : f)) };

function setText(doc: Y.Doc, key: string, text: string): boolean {
  if (key === 'title') return (updateText(titleText(doc), text), true);
  if (key === 'end.message') return (updateText(endMessageText(doc), text), true);
  if (key === 'end.button') return (setEndButton(doc, { text }), true);
  const [, place, own] = /^(end|s\.[^.]+)\.(.+)$/.exec(key) ?? [];
  if (!place || !own) return false;
  const demo = readDemo(doc);
  const id = place === 'end' ? 'end' : place.slice(2);
  const step = demo.steps.find((s) => s.id === id);
  if (own.startsWith('f.')) {
    const form = id === 'end' ? demo.end.form : step?.form;
    if (!form) return false;
    setForm(doc, id, formWith(form, own.slice(2), text));
    return true;
  }
  if (!step) return false;
  if (own === 'heading') updateText(headingText(doc, id)!, text);
  else if (own === 'caption') updateText(captionText(doc, id)!, text);
  else if (own === 'button') setButtonText(doc, id, text);
  else if (own.startsWith('c.'))
    setChoices(
      doc,
      id,
      step.choices.map((c) => (c.id === own.slice(2) ? { ...c, text } : c)),
    );
  else return false;
  return true;
}

/** Applies them as one step that one undo takes back. Says how many no longer fitted. */
export function applyChanges(
  doc: Y.Doc,
  changes: Change[],
  newId?: () => string,
): { applied: number; skipped: number } {
  let applied = 0;
  doc.transact(() => {
    const texts = currentTexts(doc);
    for (const change of changes) {
      if (change.type === 'text') {
        const limit = textLimit(change.key);
        if (limit === null || texts.get(change.key) !== change.before) continue;
        if (setText(doc, change.key, change.text.slice(0, limit))) applied += 1;
      } else if (change.type === 'translation') {
        const demo = readDemo(doc);
        const own = demo.translations.find((l) => l.lang === change.lang);
        if (!own || (own.texts[change.key]?.text ?? '') !== change.before) continue;
        // The player's own words aren't in the demo, so their source can't have changed here.
        if (!change.key.startsWith('ui.') && texts.get(change.key) !== change.source) continue;
        const text = change.text.slice(0, TRANSLATION_LIMITS.text);
        setTranslation(doc, change.lang, { key: change.key, text: change.source }, text);
        applied += 1;
      } else if (change.type === 'chapter') {
        const steps = readDemo(doc).steps;
        const at = steps.findIndex((s) => s.id === change.before);
        if (at < 0 || steps.length >= DEMO_LIMITS.steps) continue;
        const chapter = {
          kind: 'chapter' as const,
          assetId: null,
          heading: change.heading,
          caption: change.text,
        };
        addSteps(doc, [chapter], steps[at - 1]?.id ?? null, newId);
        applied += 1;
      } else if (stepsMap(doc).has(change.step)) {
        deleteSteps(doc, [change.step]);
        applied += 1;
      }
    }
  });
  return { applied, skipped: changes.length - applied };
}
