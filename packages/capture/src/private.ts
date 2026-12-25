/**
 * Finds private details in text. In doubt it hides, but dates, amounts, ids and scales
 * are told apart from phone and card numbers.
 */

export type Span = { start: number; end: number };
export const MASK = '•••';

export type PrivateOptions = {
  contacts: boolean;
  typed?: readonly string[];
  whole?: boolean;
};

const NOT_LOCAL = /[^\p{L}\p{N}._%+'-]/gu;
const DOMAIN = /@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/uy;
/** Not a file such as logo@2.0, or a version such as react@19.2.0. */
const REAL_DOMAIN = /\.[\p{L}\p{N}-]*\p{L}[\p{L}\p{N}-]*$/u;
// A run of digits with the usual separators. Checked further in isPhone.
const DIGITS = /(?<![\p{L}\p{N}])\+?\(?\d(?:[\s().-]{0,2}\d){6,16}(?![\p{L}\p{N}])/gu;
const DATE_FIRST =
  /^(?:19|20)\d\d[-./ ](?:0?[1-9]|1[0-2])[-./ ](?:0?[1-9]|[12]\d|3[01])(?!\d)|^\d{1,2}[-./]\d{1,2}[-./](?:19|20)\d\d(?!\d)|^\d{1,2}[-./]\d{1,2}[-./]\d\d$/;
const TIMES = /^\d{1,2}\.\d\d ?- ?\d{1,2}\.\d\d$/;
/** 1.234.567, 12 345 678.90 or 1234567.89: an amount. */
const AMOUNT =
  /^\d{1,2}(?:[ .\u00a0\u202f]\d{3}){2,}(?:\.\d\d?)?$|^\d{1,3}(?: \d{3})+\.\d\d?$|^\d+\.\d\d?$/;
const IP = /^(?:\d{1,3}\.){3}\d{1,3}$/;
/** Part of a code such as INV-2026-00123 or /orders/2026-00123, or an amount after a currency. */
const CODE_BEFORE = /[\p{L}\p{N}][-_/.]$|[#$€£¥₹№=/_]\s?$/u;
const CHAT_LINK = /(?:wa\.me|t\.me|tel:|phone=)\/{0,2}$/i;
const CARD_RUN = /(?<!\d)(?:\d[ -]?){13,40}/g;

function isPhone(text: string, before: string): boolean {
  const found = text.trim();
  const digits = found.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (CHAT_LINK.test(before)) return true;
  if (found.startsWith('+')) return true;
  if (CODE_BEFORE.test(before)) return false;
  if (DATE_FIRST.test(found) || TIMES.test(found) || AMOUNT.test(found) || IP.test(found))
    return false;
  const groups = found.match(/\d+/g) ?? [];
  // Without spaces: 7 to 9 digits are more often order numbers, and longer ones ids or times.
  if (groups.length === 1 && !/[()]/.test(found))
    return digits.length >= 10 && digits.length <= 12 && !/^1[5-9]\d{8}$/.test(digits);
  // "1 2 3 4 5 6 7", versions and lists of single numbers.
  if (groups.slice(1).some((g) => g.length === 1)) return false;
  // 2024 2025 2026, 2025-2026, 100 200 300: a scale or a range, not a number to call.
  const years = groups.every((g) => /^(?:19|20)\d\d$/.test(g));
  const step = Number(groups[1]) - Number(groups[0]);
  const scale =
    groups.length > 2 &&
    !found.startsWith('0') &&
    /^(?:1|2|5|25)0*$/.test(String(step)) &&
    groups.every((g, i) => !i || Number(g) - Number(groups[i - 1]) === step);
  return !years && !scale;
}

/** The lengths and first digits that card numbers have. Other long numbers are ids. */
const CARD_KIND =
  /^(?:4\d{15}|4\d{18}|5[1-5]\d{14}|2[2-7]\d{14}|3[47]\d{13}|3[0689]\d{12}|35\d{14}|6\d{15,18})$/;

/** Card numbers also pass the Luhn check. */
function isCard(digits: string): boolean {
  if (!CARD_KIND.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** Card numbers, also right beside another number, such as "4111 1111 1111 1111 12/27". */
function cards(text: string): Span[] {
  const spans: Span[] = [];
  for (const run of text.matchAll(CARD_RUN)) {
    const groups = [...run[0].matchAll(/\d+/g)];
    next: for (let i = 0; i < groups.length; i++) {
      let digits = '';
      for (let j = i; j < groups.length && digits.length < 19; j++) {
        digits += groups[j]![0];
        if (!isCard(digits)) continue;
        const end = groups[j]!.index + groups[j]![0].length;
        spans.push({ start: run.index + groups[i]!.index, end: run.index + end });
        i = j;
        continue next;
      }
    }
  }
  return spans;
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
    if (domain && REAL_DOMAIN.test(domain[0])) {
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

/** Scripts that put spaces between words. In the others a word has no visible edge. */
const SPACED =
  /[\p{N}\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Gujarati}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}]/u;

function isWhole(text: string, start: number, end: number): boolean {
  const joined = (a: string | undefined, b: string | undefined) =>
    !!a && !!b && SPACED.test(a) && SPACED.test(b);
  return !joined(text[start - 1], text[start]) && !joined(text[end - 1], text[end]);
}

/**
 * Where `text` holds something private. Card numbers always count; emails and
 * phone numbers when `contacts` is on; `typed` holds words to hide. With `whole`,
 * short ones only count as whole words: "art" doesn't hide the middle of "start".
 */
export function findPrivate(text: string, options: PrivateOptions): Span[] {
  const spans: Span[] = [];
  if (/\d{2}/.test(text)) spans.push(...cards(text));
  if (options.contacts) {
    for (const span of emails(text)) spans.push(span);
    if (/\d/.test(text))
      for (const m of text.matchAll(DIGITS))
        if (isPhone(m[0], text.slice(Math.max(0, m.index - 20), m.index)))
          spans.push({ start: m.index, end: m.index + m[0].length });
  }
  if (options.typed?.length) {
    const lower = text.toLowerCase();
    for (const value of options.typed) {
      const needle = value.trim().toLowerCase();
      // One or two letters would hide half the page.
      if (needle.length < 3) continue;
      for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length))
        if (!options.whole || needle.length >= 8 || isWhole(lower, at, at + needle.length))
          spans.push({ start: at, end: at + needle.length });
    }
  }
  return merge(spans);
}

/** The text with private parts replaced. */
export function scrub(text: string, options: PrivateOptions): string {
  let out = '';
  let at = 0;
  for (const span of findPrivate(text, options)) {
    out += text.slice(at, span.start) + MASK;
    at = span.end;
  }
  return out + text.slice(at);
}
