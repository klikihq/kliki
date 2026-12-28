import { expect, it } from 'vitest';
import { editPage } from './edit';
import { addSamples } from './samples';
import { textsOf } from './edit';
import type { SavedPage } from './types';

const page: SavedPage = {
  v: 1,
  width: 800,
  height: 600,
  scroll: [0, 0],
  quirks: false,
  problems: [],
  root: {
    k: 1,
    tag: 'html',
    children: [
      { k: 2, tag: 'b', children: ['0'] },
      { k: 3, tag: 'p', children: ['No orders yet'] },
    ],
  },
};
const sample = { k: 3, columns: ['Name'], rows: [['Maya <b>']], bars: [] };

it('puts a table where nothing was, and leaves the page itself alone', () => {
  const before = structuredClone(page);
  const made = addSamples(
    editPage(page, [{ type: 'text', k: 2, n: 0, text: '12' }]),
    [sample],
    '#f60',
  );
  expect(textsOf(made).map((t) => t.text)).toEqual(['12', 'Name', 'Maya <b>']);
  expect(page).toEqual(before);
  // Every element still has a number of its own.
  const numbers: number[] = [];
  const walk = (n: (typeof made)['root']) => {
    numbers.push(n.k);
    for (const c of n.children ?? []) if (typeof c !== 'string') walk(c);
  };
  walk(made.root);
  expect(new Set(numbers).size).toBe(numbers.length);
});
it('draws bars as high as their values', () => {
  const bars = [
    { name: 'Mon', value: 50 },
    { name: 'Tue', value: 100 },
  ];
  const made = JSON.stringify(addSamples(page, [{ ...sample, rows: [], bars }], '#f60'));
  expect(made).toContain('height:40%');
  expect(made).toContain('height:80%');
});
it('ignores places that are not there', () => {
  expect(addSamples(page, [{ ...sample, k: 99 }], '#f60')).toEqual(page);
});
