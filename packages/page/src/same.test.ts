import { describe, expect, it } from 'vitest';
import { fieldAt, writeIn, writtenIn } from './edit';
import { sameEdits, sameElement } from './same';
import type { PageElement, PageNode, SavedPage } from './types';

let k = 0;
const el = (tag: string, attrs: Record<string, string>, ...children: PageNode[]): PageElement => ({
  k: ++k,
  tag,
  attrs,
  children,
});
const page = (...body: PageNode[]): SavedPage => ({
  v: 1,
  width: 1000,
  height: 600,
  scroll: [0, 0],
  quirks: false,
  root: el('html', {}, el('body', {}, ...body)),
  problems: [],
});
const find = (p: SavedPage, test: (e: PageElement) => boolean): PageElement => {
  const look = (e: PageElement): PageElement[] => [
    ...(test(e) ? [e] : []),
    ...(e.children ?? []).flatMap((c) => (typeof c === 'string' ? [] : look(c))),
  ];
  return look(p.root)[0]!;
};
const says = (p: SavedPage, text: string) => find(p, (e) => !!e.children?.includes(text)).k;

const card = (name: string, date: string) =>
  el('li', {}, el('b', {}, name), el('i', {}, date), el('button', {}, 'Call'));
const one = page(
  el('header', {}, el('a', { class: 'logo' }, 'Harbour'), el('span', {}, 'Dana Kowalski')),
  el('ul', {}, card('Noor', 'Monday'), card('Sam', 'Tuesday')),
  el('footer', {}, el('a', { class: 'logo' }, 'Harbour')),
);
/** A notice above, another date, and one more card. */
const two = page(
  el('p', { role: 'status' }, 'Saved'),
  el('header', {}, el('a', { class: 'logo' }, 'Harbour'), el('span', {}, 'Dana Kowalski')),
  el('ul', {}, card('Noor', 'Friday'), card('Sam', 'Tuesday'), card('Lee', 'Tuesday')),
  el('footer', {}, el('a', { class: 'logo' }, 'Harbour')),
);

describe('the same element in another page', () => {
  it('is found by its words, and by its place if the words stand there twice', () => {
    expect(sameElement(one, says(one, 'Dana Kowalski'), two)).toBe(says(two, 'Dana Kowalski'));
    const footer = (p: SavedPage) =>
      (find(p, (e) => e.tag === 'footer').children![0] as PageElement).k;
    expect(sameElement(one, footer(one), two)).toBe(footer(two));
    expect(sameElement(one, says(one, 'Harbour'), two)).toBe(says(two, 'Harbour'));
    const second = (p: SavedPage) =>
      (find(p, (e) => e.tag === 'ul').children![1] as PageElement).children![2] as PageElement;
    expect(sameElement(one, second(one).k, two)).toBe(second(two).k);
  });

  it('is not guessed', () => {
    const plain = page(el('div', {}, el('span', {}, 'Nothing alike')));
    expect(sameElement(one, says(one, 'Dana Kowalski'), plain)).toBeNull();
    expect(sameElement(one, 999_999, two)).toBeNull();
    const twice = page(
      el('section', {}, el('span', {}, 'Dana Kowalski')),
      el('section', {}, el('span', {}, 'Dana Kowalski')),
    );
    expect(sameElement(one, says(one, 'Dana Kowalski'), twice)).toBeNull();
  });

  it('gets the same changes, but a text only where it said the same', () => {
    const edits = sameEdits(
      one,
      [
        { type: 'text', k: says(one, 'Dana Kowalski'), n: 0, text: 'Sam Sample' },
        { type: 'text', k: says(one, 'Monday'), n: 0, text: 'Sunday' },
        { type: 'hide', k: says(one, 'Dana Kowalski') },
      ],
      two,
    );
    const there = says(two, 'Dana Kowalski');
    expect(edits).toEqual([
      { type: 'text', k: there, n: 0, text: 'Sam Sample' },
      { type: 'hide', k: there },
    ]);
  });
});

it('finds the field somebody writes in, and writes in it', () => {
  const box = page(
    el('label', {}, el('span', {}, 'Name'), el('input', { value: 'Dana' })),
    el('div', {}, el('textarea', {}), el('input', { type: 'search' })),
    el('input', { type: 'checkbox' }),
  );
  const field = fieldAt(box, says(box, 'Name') - 1) ?? fieldAt(box, says(box, 'Name') + 1);
  expect(writtenIn(box, field!)).toBe('Dana');
  expect(writtenIn(writeIn(box, field!, 'Sam'), field!)).toBe('Sam');
  expect(fieldAt(box, says(box, 'Name'))).toBeNull();
});
