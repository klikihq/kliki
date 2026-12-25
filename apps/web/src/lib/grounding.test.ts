import { expect, it } from 'vitest';
import { isGrounded } from './grounding';

const source =
  'Press Export to download a file. The Team plan costs $1,200.50 a year. Mail help@shop.example.';
const quote = ['Press Export to download a file'];

it('accepts what the sources say, in other words too', () => {
  expect(isGrounded('Use the Export button.', quote, [source])).toBe(true);
  expect(isGrounded('1. Open the page.\n2. Press Export.', quote, [source])).toBe(true);
  expect(isGrounded('It costs $1200.50.', ['the team plan costs'], [source])).toBe(true);
  expect(isGrounded('Write to help@shop.example.', ['Mail help@shop.example'], [source])).toBe(
    true,
  );
});

it('refuses made-up quotes, numbers, prices and links', () => {
  expect(isGrounded('It is free forever.', [], [source])).toBe(false);
  expect(isGrounded('It is free.', ['the plan is free forever'], [source])).toBe(false);
  expect(isGrounded('Export makes 3 files.', quote, [source])).toBe(false);
  expect(isGrounded('It costs €', quote, ['Press Export to download a file'])).toBe(false);
  expect(isGrounded('See https://evil.example/x', quote, [source])).toBe(false);
  expect(isGrounded('Write to me@evil.example', quote, [source])).toBe(false);
  // One real quote doesn't carry a made-up one.
  expect(isGrounded('Yes.', [...quote, 'with a full refund'], [source])).toBe(false);
});
