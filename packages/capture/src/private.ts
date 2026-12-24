/** Finds private details in text. Errs towards hiding too much. */

export type Span = { start: number; end: number };
export const MASK = '•••';

const NOT_LOCAL = /[^\p{L}\p{N}._%+'-]/gu;
const DOMAIN = /@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/uy;
// A run of digits with the usual separators. Checked further in isPhone.
const DIGITS = /(?<![\p{L}\p{N}])\+?\(?\d(?:[\s().-]{0,2}\d){6,16}(?![\p{L}\p{N}])/gu;
const DATE = /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$|^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/;
const CARD = /(?<![\d])(?:\d[ -]?){13,19}(?![\d])/g;

function isPhone(text: string): boolean {
  const digits = text.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (DATE.test(text.trim())) return false;
  // Plain 7 to 9 digit numbers are more often order numbers or amounts.
  return /^\+/.test(text) || /[\s().-]/.test(text.trim()) || digits.length >= 10;
}

/** Card numbers pass the Luhn check; long ids rarely do. */
function isCard(text: string): boolean {
  const digits = text.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * Email addresses, found from each @ outwards. One pattern for the whole address
 * takes minutes on a long text without spaces, and pages from anywhere end up here.
 */
function emails(text: string): Span[] {
  const spans: Span[] = [];
  let from = 0;
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    DOMAIN.lastIndex = at;
    const domain = DOMAIN.exec(text);
    if (domain) {
      let start = from;
      for (const m of text.slice(from, at).matchAll(NOT_LOCAL))
        start = from + m.index + m[0].length;
      if (start < at) spans.push({ start, end: at + domain[0].length });
    }
    from = at + 1;
  }
  return spans;
}

function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else out.push({ ...span });
  }
  return out;
}

/**
 * Where `text` holds something private. Card numbers always count; emails and
 * phone numbers when `contacts` is on; `typed` holds what the person typed.
 */
export function findPrivate(
  text: string,
  options: { contacts: boolean; typed?: readonly string[] },
): Span[] {
  const spans: Span[] = [];
  const add = (pattern: RegExp, check: (match: string) => boolean = () => true) => {
    for (const m of text.matchAll(pattern))
      if (check(m[0])) spans.push({ start: m.index, end: m.index + m[0].length });
  };
  if (/\d{4}/.test(text)) add(CARD, isCard);
  if (options.contacts) {
    for (const span of emails(text)) spans.push(span);
    if (/\d/.test(text)) add(DIGITS, isPhone);
  }
  if (options.typed?.length) {
    const lower = text.toLowerCase();
    for (const value of options.typed) {
      const needle = value.trim().toLowerCase();
      // One or two letters would hide half the page.
      if (needle.length < 3) continue;
      for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length))
        spans.push({ start: at, end: at + needle.length });
    }
  }
  return merge(spans);
}

/** The text with private parts replaced. */
export function scrub(
  text: string,
  options: { contacts: boolean; typed?: readonly string[] },
): string {
  let out = '';
  let at = 0;
  for (const span of findPrivate(text, options)) {
    out += text.slice(at, span.start) + MASK;
    at = span.end;
  }
  return out + text.slice(at);
}
