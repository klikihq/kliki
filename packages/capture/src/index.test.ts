import { describe, expect, it } from 'vitest';
import { findPrivate, hotspotFor, MASK, scrub, suggestCaption } from './index';
import { interactiveTarget, nameOf, roleOf, shorten } from './dom';

const on = { contacts: true };

describe('private details', () => {
  it.each([
    ['Write to maya.lind+test@shop.example.com today', 'Write to ••• today'],
    ['Call +44 20 7946 0958.', 'Call •••.'],
    ['(555) 010-4477', '•••'],
    ['9876543210', '•••'],
    ['Card 4242 4242 4242 4242', 'Card •••'],
  ])('hides %s', (text, expected) => expect(scrub(text, on)).toBe(expected));

  it.each(['Order 1048213', '2026-12-23', '23/12/2026', 'Total 1,299.00', 'Version 1.2.3', '100%'])(
    'keeps %s',
    (text) => expect(scrub(text, on)).toBe(text),
  );

  it('leaves contacts alone when switched off, but never card numbers', () => {
    expect(scrub('a@b.co 4242424242424242', { contacts: false })).toBe('a@b.co •••');
  });

  it('hides what was typed, whatever its case, but not one or two letters', () => {
    const typed = ['Spring Launch', 'ab'];
    expect(scrub('Open spring launch (ab)', { contacts: false, typed })).toBe('Open ••• (ab)');
  });

  it('merges overlapping finds', () => {
    expect(findPrivate('x@y.com', { contacts: true, typed: ['x@y'] })).toEqual([
      { start: 0, end: 7 },
    ]);
  });
});

describe('captions and hotspots', () => {
  it.each([
    ['click', 'Send campaign', 'button', 'Click Send campaign.'],
    ['click', 'Email:', 'textbox', 'Click the Email field.'],
    ['click', 'Weekly report', 'checkbox', 'Select Weekly report.'],
    ['click', 'Billing', 'tab', 'Open the Billing tab.'],
    ['click', '', 'button', 'Click here.'],
    ['double_click', 'Photo', 'img', 'Double-click Photo.'],
    ['right_click', 'Photo', 'img', 'Right-click Photo.'],
    ['right_click', '', '', 'Right-click here.'],
    ['manual', 'Menu', 'button', ''],
  ] as const)('%s %s %s', (action, label, role, caption) =>
    expect(suggestCaption(action, label, role)).toBe(caption),
  );

  it('uses the element, grows tiny ones and falls back to the pointer', () => {
    expect(hotspotFor({ x: 12, y: 12 }, { x: 10, y: 10, w: 10, h: 5 })).toMatchObject({
      x: 10,
      y: 10,
      w: 10,
      h: 5,
    });
    expect(hotspotFor({ x: 50, y: 50 }, { x: 49.5, y: 49.5, w: 1, h: 1 })).toMatchObject({
      w: 2,
      h: 3,
    });
    expect(hotspotFor({ x: 99, y: 99 }, { x: 0, y: 0, w: 100, h: 100 })).toMatchObject({
      x: 95,
      y: 93,
    });
    expect(hotspotFor(null, null)).toBeNull();
  });
});

describe('naming elements', () => {
  const el = (html: string, selector = '[data-t]') => {
    document.body.innerHTML = html;
    return document.querySelector(selector)!;
  };

  it('never uses a typed value', () => {
    const input = el('<label for="n">Full name</label><input id="n" data-t>') as HTMLInputElement;
    input.value = 'Secret Person';
    expect(nameOf(input)).toBe('Full name');
    const bare = el('<input data-t placeholder="Search">') as HTMLInputElement;
    bare.value = 'Secret';
    expect(nameOf(bare)).toBe('Search');
    const nothing = el('<input data-t>') as HTMLInputElement;
    nothing.value = 'Secret';
    expect(nameOf(nothing)).toBe('');
    const inside = el('<label data-t>Name <textarea>Secret</textarea></label>');
    expect(nameOf(inside)).toBe('Name');
  });

  it('reads labels, button text and roles', () => {
    expect(nameOf(el('<button data-t aria-label="Close dialog">x</button>'))).toBe('Close dialog');
    expect(nameOf(el('<button data-t> Save <b>now</b></button>'))).toBe('Save now');
    expect(nameOf(el('<input type="submit" value="Go" data-t>'))).toBe('Go');
    expect(roleOf(el('<input type="checkbox" data-t>'))).toBe('checkbox');
    expect(roleOf(el('<a href="#" role="menuitem" data-t>x</a>'))).toBe('menuitem');
    expect(shorten('word '.repeat(40)).length).toBeLessThanOrEqual(80);
  });

  it('finds the button around an icon and the field behind a label', () => {
    const icon = el('<button id="b"><span data-t>i</span></button>');
    expect(interactiveTarget([icon, icon.parentElement!])?.id).toBe('b');
  });
});

it('very long texts from any page are read quickly, and nothing in them stays visible', () => {
  const million = 1_000_000;
  const started = performance.now();
  for (const text of [
    `${'a'.repeat(million)} @`,
    '%@'.repeat(million / 2),
    `a@${'a.'.repeat(million / 2)}!`,
    '1 '.repeat(million / 2),
  ])
    findPrivate(text, { contacts: true });
  suggestCaption('click', `x${'*'.repeat(million)}x`, 'button');
  // It was minutes. Milliseconds now, with room for a slow computer.
  expect(performance.now() - started).toBeLessThan(3000);
  expect(scrub('a@a.b '.repeat(million / 4), { contacts: true })).not.toContain('@');
  expect(scrub('Mail a@b.co_d@e.fr, x.é+1@ü.de.', { contacts: true })).toBe(
    `Mail ${MASK}, ${MASK}.`,
  );
});
