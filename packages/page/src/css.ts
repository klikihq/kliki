/** Finds the addresses in a style sheet, so that only files we saved are ever loaded. */
// Every part either matches or fails at once: whatever starts a string or an import is
// always taken, also when it isn't closed. Trying again further on would take hours
// for a style sheet made for that.
const ADDRESS =
  /\/\*[\s\S]*?(?:\*\/|$)|url\(\s*(?!\s)(?:"((?:[^"\\\n\r\f]|\\[\s\S])*)"|'((?:[^'\\\n\r\f]|\\[\s\S])*)'|((?:[^\s"'()\\]|\\[\s\S])*))\s*\)|@import(?:url\(\s*[^\s"')][^)]*\)?|"(?:[^"\\\n\r\f]|\\[\s\S])*"?|'(?:[^'\\\n\r\f]|\\[\s\S])*'?|[^;{}"'])*;?|"(?:[^"\\\n\r\f]|\\[\s\S])*"?|'(?:[^'\\\n\r\f]|\\[\s\S])*'?/gi;

const unescape = (text: string) =>
  text.replace(/\\(?:([0-9a-f]{1,6})\s?|([\s\S]))/gi, (_, hex: string, other: string) => {
    if (!hex) return other === '\n' ? '' : other;
    const code = parseInt(hex, 16);
    return code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

/**
 * Cleans a style sheet. `file` gives the new address for each one in it, or null
 * to leave it out. Comments and imports go.
 */
export function cleanCss(css: string, file: (url: string) => string | null): string {
  return (
    css
      .replace(ADDRESS, (whole, a?: string, b?: string, c?: string) => {
        if (whole.startsWith('/*') || whole.startsWith('@')) return '';
        const address = a ?? b ?? c;
        if (address === undefined) return whole;
        const plain = unescape(address).trim();
        // A place in the same page, such as an SVG filter.
        if (plain.startsWith('#')) return whole;
        const next = file(plain);
        return next ? `url("${next.replace(/["\\\n\r]/g, encodeURIComponent)}")` : 'url("")';
      })
      // Custom elements are never defined in a saved page. Many pages hide them until they are.
      .replace(/:defined\b/g, ':is(*)')
      // Nothing in a style element may end it.
      .replace(/<(?=[/!])/g, '\\3c ')
  );
}

const IMPORT =
  /^@import\s*(?:url\(\s*)?(?:"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'|([^\s"')]+))\s*\)?([\s\S]*)$/i;
/** Takes the style sheets it loads out of a style sheet. Their addresses may hold a ";". */
export function withoutImports(css: string) {
  const imports: { address: string; media: string }[] = [];
  const rest = css.replace(ADDRESS, (whole) => {
    if (!whole.startsWith('@')) return whole;
    const found = IMPORT.exec(whole);
    const address = found && (found[1] ?? found[2] ?? found[3]);
    if (address)
      imports.push({
        address: unescape(address).trim(),
        media: found[4]!.replace(/;$/, '').trim(),
      });
    return '';
  });
  return { rest, imports };
}

/** Names of attributes that style sheets look at. Others hold data nobody sees. */
export function attributesInCss(css: string): Set<string> {
  return new Set([...css.matchAll(/\[\s*([a-z][\w-]*)/gi)].map((m) => m[1]!.toLowerCase()));
}

const word = (text: string) =>
  text
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
/** The characters a font has: "U+00??" and "U+0-FF" are the same ones. */
function characters(range: string): string {
  const parts = range
    .split(',')
    .map((part): [number, number] => {
      const [from = '', to] = part.trim().replace(/^u\+/i, '').split('-');
      const hex = (text: string, fill: string) => parseInt(text.replace(/\?/g, fill), 16);
      return [hex(from, '0'), hex(to ?? from, 'f')];
    })
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of parts) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged.map((r) => r.join('-')).join();
}
/** One name for a font and its characters, however they are written. */
export const fontName = (family: string, range: string) =>
  `${word(family)}|${characters(range || 'U+0-10FFFF')}`;

/** Leaves out fonts the page never loaded. Large fonts come in a hundred parts. */
export function onlyFonts(css: string, loaded: ReadonlySet<string>): string {
  return css.replace(/@font-face\s*\{[^{}]*\}/gi, (rule) => {
    const get = (name: string) =>
      new RegExp(`[{;\\s]${name}\\s*:\\s*([^;}]+)`, 'i').exec(rule)?.[1] ?? '';
    return loaded.has(fontName(get('font-family'), get('unicode-range'))) ? rule : '';
  });
}

/** Makes the addresses in a style sheet whole, seen from where the sheet is. */
export const absolute = (css: string, base: string) =>
  cleanCss(css, (u) => {
    try {
      return new URL(u, base).href;
    } catch {
      return null;
    }
  });

/** Browsers leave out values they can't work out: "border-top-color: ;". */
export const INCOMPLETE = /:\s*;/;
