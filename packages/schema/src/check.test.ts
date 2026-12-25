import { describe, expect, it } from 'vitest';
import type { DemoContent } from './demo';
import { checkDemo, personalData } from './check';
import { plainStep } from './flow';

const what = (text: string) => personalData(text).map((f) => f.detail);

describe('personal data in texts', () => {
  it('finds addresses, phone and card numbers', () => {
    expect(what('Write to dana.k@northwind.com now')).toEqual(['dana.k@northwind.com']);
    expect(what('Call +49 171 234 5678.')).toEqual(['+49 171 234 5678']);
    expect(what('Office (030) 1234 5678')).toEqual(['(030) 1234 5678']);
    expect(personalData('4242 4242 4242 4242')).toEqual([
      { code: 'card', detail: '4242 4242 4242 4242' },
    ]);
  });
  it('leaves examples, dates, amounts and order numbers alone', () => {
    for (const text of [
      'sam@example.com and x@shop.test',
      'On 01.02.2026 and 2026-12-25',
      '1.234.567,00 EUR, 12 000 000 users',
      'Order 1234567890123',
      '0000 0000 0000 0000',
      'v0.123.456',
    ])
      expect(what(text)).toEqual([]);
  });
  it('stays fast on hostile text', () => {
    const start = Date.now();
    for (const unit of ['a.', '0 ', '1-', 'a@a.', '+1(']) personalData(unit.repeat(50_000));
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('checking a demo', () => {
  const step = (id: string, more = {}) => ({
    ...plainStep,
    id,
    assetId: null,
    caption: 'Hi',
    ...more,
  });
  const demo = (steps: ReturnType<typeof step>[], title = 'Tour') =>
    ({ title, steps, end: { message: '', button: null, form: null } }) as Pick<
      DemoContent,
      'title' | 'steps' | 'end'
    >;
  it('has nothing to say about a good one', () => {
    expect(checkDemo(demo([step('a'), step('b')]))).toEqual([]);
  });
  it('names each thing with its place', () => {
    const found = checkDemo(
      demo(
        [
          step('a', { caption: '' }),
          step('b', { caption: 'x'.repeat(300) }),
          step('c', { kind: 'chapter' as const }),
          step('d', { next: { to: 'step', step: 'gone' } }),
        ],
        ' ',
      ),
      new Map([['b', ['Paid by eva@northwind.com', 'eva@northwind.com']]]),
    ).map((f) => `${f.code} ${f.place}`);
    expect(found).toEqual([
      'no_title demo',
      'path d',
      'no_caption a',
      'no_way_on a',
      'long_caption b',
      'email b',
      'no_heading c',
    ]);
  });
  it('asks for chapters in a long one', () => {
    const many = Array.from({ length: 16 }, (_, i) => step(`s${i}`));
    expect(checkDemo(demo(many))).toEqual([{ code: 'many_steps', place: 'demo', detail: '16' }]);
  });
});

it('stays quick on texts made to slow it down', () => {
  const texts = [
    '@' + '.?'.repeat(1e5),
    'a@' + '.a'.repeat(1e5),
    'a@'.repeat(1e5),
    '0 '.repeat(1e5),
    'a'.repeat(2e5),
  ];
  const start = performance.now();
  for (const text of texts) personalData(text);
  expect(performance.now() - start).toBeLessThan(3000);
});
