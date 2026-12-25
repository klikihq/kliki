/**
 * Checks that what an AI says stands in the texts it was given. Pure text work, so it can't be
 * talked out of it.
 */

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Numbers without their separators: "1,200.50" and "1200.50" are the same. */
const numbersIn = (text: string) =>
  [...text.normalize('NFKC').matchAll(/\d[\d.,\u00a0 ']*\d|\d/g)].map((m) =>
    m[0].replace(/[\s,.'\u00a0]/g, ''),
  );

const LINK =
  /(?:https?:\/\/|www\.)[^\s<>()"']{1,2000}|[\p{L}\p{N}._%+-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,5}\p{L}{2,24}/giu;
const CURRENCY = /[$€£¥₹₽₩₺₴₫₪]|\b(?:usd|eur|gbp|inr|chf|jpy)\b/iu;

/** Whether an answer has real quotes behind it and brings in no number, price or link of its own. */
export function isGrounded(answer: string, quotes: string[], sources: string[]): boolean {
  const texts = sources.map(plain);
  const real = quotes.map(plain).filter((q) => q.length >= 8 || q.split(' ').length >= 2);
  if (!real.length || !real.every((q) => texts.some((s) => s.includes(q)))) return false;
  const all = sources.join('\n');
  // Numbers at the start of a line only count a list.
  const known = new Set(numbersIn(all));
  if (!numbersIn(answer.replace(/^\s*\d{1,2}[.)]\s/gm, '')).every((n) => known.has(n)))
    return false;
  if (CURRENCY.test(answer) && !CURRENCY.test(all)) return false;
  const lower = all.toLowerCase();
  return [...answer.matchAll(LINK)].every(([l]) =>
    lower.includes(l.toLowerCase().replace(/[.,;:!?]+$/, '')),
  );
}
