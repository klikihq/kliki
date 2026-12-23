/**
 * Sort keys for steps. Each step stores a string key; the step list is the
 * steps sorted by key (then id, to break ties). Moving a step only changes its
 * key, so two people can move and edit steps at the same time without a step
 * being lost or duplicated.
 *
 * Keys are base-62 fractions: "V" sits halfway between "" and "z".
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function digit(key: string, i: number): number {
  const d = DIGITS.indexOf(key[i] ?? '0');
  if (d < 0) throw new Error(`Bad order key: ${key}`);
  return d;
}

/** A key strictly between `before` and `after` (either may be null for open ends). */
export function keyBetween(before: string | null, after: string | null): string {
  const a = before ?? '';
  if (after !== null && !(a < after)) throw new Error(`Keys out of order: ${a} >= ${after}`);
  let upper: string | null = after;
  let out = '';
  for (let i = 0; ; i++) {
    const lo = i < a.length ? digit(a, i) : 0;
    const hi = upper !== null && i < upper.length ? digit(upper, i) : BASE;
    if (lo === hi) {
      out += DIGITS[lo];
      continue;
    }
    const mid = Math.floor((lo + hi) / 2);
    if (mid > lo) return out + DIGITS[mid];
    // hi is lo + 1: keep lo here and look for room in the next digit, now unbounded above.
    out += DIGITS[lo];
    upper = null;
  }
}

/** `count` increasing keys between two neighbours, spread out so they stay short. */
export function keysBetween(before: string | null, after: string | null, count: number): string[] {
  if (count <= 0) return [];
  const middle = keyBetween(before, after);
  const left = Math.floor((count - 1) / 2);
  return [
    ...keysBetween(before, middle, left),
    middle,
    ...keysBetween(middle, after, count - 1 - left),
  ];
}

export function compareOrder(
  a: { order: string; id: string },
  b: { order: string; id: string },
): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
