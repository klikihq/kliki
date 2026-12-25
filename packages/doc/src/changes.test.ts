import { describe, expect, it } from 'vitest';
import { plainStep, type DemoContent } from '@kliki/schema';
import { applyChanges, createUndoManager, docFromUpdate, encodeNewDemo, readDemo } from './index';

const asset = '11111111-1111-4111-8111-111111111111';
const step = (id: string, more = {}) => ({
  ...plainStep,
  id,
  assetId: asset,
  caption: `Old ${id}`,
  ...more,
});
const start = () => {
  let n = 0;
  const doc = docFromUpdate(
    encodeNewDemo(
      {
        title: 'Tour',
        steps: [
          step('x', { choices: [{ id: 'c1', text: 'Yes', target: null }] }),
          step('y', { caption: '' }),
        ],
        end: { message: '', button: null, form: null },
        settings: { autoplay: false, autoplaySeconds: 5, frame: 'none' },
        variables: [],
        language: 'en',
        translations: [{ lang: 'de', texts: {} }],
      } as unknown as DemoContent,
      () => `id${n++}`,
    ),
  );
  const [a, b] = readDemo(doc).steps.map((s) => s.id) as [string, string];
  return { doc, a, b };
};

describe('proposed changes', () => {
  it('changes texts, also empty ones, and one undo brings all back', () => {
    const { doc, a, b } = start();
    const undo = createUndoManager(doc);
    const choice = readDemo(doc).steps[0]!.choices[0]!.id;
    const result = applyChanges(doc, [
      { type: 'text', key: 'title', before: 'Tour', text: 'Short tour' },
      { type: 'text', key: `s.${a}.caption`, before: 'Old x', text: 'New x' },
      { type: 'text', key: `s.${b}.caption`, before: '', text: 'Written' },
      { type: 'text', key: `s.${a}.c.${choice}`, before: 'Yes', text: 'Sure' },
      { type: 'chapter', before: a, heading: 'Start', text: 'What this is about.' },
      {
        type: 'translation',
        lang: 'de',
        key: `s.${a}.c.${choice}`,
        before: '',
        text: 'Klar',
        source: 'Sure',
      },
    ]);
    expect(result).toEqual({ applied: 5, skipped: 1 });
    const demo = readDemo(doc);
    expect(demo.title).toBe('Short tour');
    expect(demo.steps.map((s) => s.heading || s.caption)).toEqual(['Start', 'New x', 'Written']);
    expect(demo.steps[1]!.choices[0]!.text).toBe('Sure');
    undo.undo();
    expect(readDemo(doc).steps.map((s) => s.caption)).toEqual(['Old x', '']);
  });
  it('leaves out what someone changed meanwhile, or what is gone', () => {
    const { doc, a } = start();
    expect(
      applyChanges(doc, [
        { type: 'text', key: `s.${a}.caption`, before: 'Older', text: 'New' },
        { type: 'text', key: 's.gone.caption', before: 'x', text: 'New' },
        { type: 'text', key: `s.${a}.voice`, before: '', text: 'New' },
        { type: 'remove', step: 'gone' },
        {
          type: 'translation',
          lang: 'fr',
          key: 'title',
          before: '',
          text: 'Visite',
          source: 'Tour',
        },
      ]),
    ).toEqual({ applied: 0, skipped: 5 });
    expect(applyChanges(doc, [{ type: 'remove', step: a }]).applied).toBe(1);
    expect(readDemo(doc).steps).toHaveLength(1);
  });
});
