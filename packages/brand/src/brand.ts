/**
 * The one place for the product's name, words, colours and logo.
 *
 * The name is awaiting a trademark check. To rename the product:
 *   1. Change `name`, `pronunciation` and the text below.
 *   2. Redraw `wordmarkLetters` if the letters change (or swap in your own SVG).
 *   3. Run `pnpm --filter @kliki/brand assets` to rebuild every logo file.
 * Nothing else in the repo spells the name out: interface text uses {brand}.
 * The `@kliki/*` package scope is the one exception; see docs/brand.md.
 */

export const brand = {
  name: 'Kliki',
  pronunciation: 'KLIK-ee',
  tagline: 'Click by click, they get it.',
  description: 'Open-source interactive product demos.',
  demoFileExtension: '.kliki.html',
  /** Where the code is, and what "Made with" links to. */
  source: 'https://github.com/klikihq/kliki',
  /** Where the desktop recorder's installers are. */
  releases: 'https://github.com/klikihq/kliki/releases',
  /** How systems tell the desktop recorder from other programs. Never change it after a release. */
  desktopId: 'in.kliki.recorder',
  colors: {
    /** Text and dark surfaces. */
    ink: '#17161C',
    /** The hotspot colour. Never used for body text. */
    accent: '#FF5A1F',
    /** Text on accent surfaces. */
    onAccent: '#17161C',
    paper: '#FFFFFF',
    /** Secondary text. 6.6:1 on paper. */
    muted: '#5B5A66',
    line: '#E4E4E9',
    surface: '#F7F7F9',
  },
} as const;

export type Brand = typeof brand;

// ---------------------------------------------------------------------------
// Logo: "Frame". The dot of the last i is a hotspot inside capture brackets.
// Geometry is in SVG user units. All strokes have round caps and joins.
// ---------------------------------------------------------------------------

/** Wordmark letters ("kliki"), drawn as 7-unit strokes. viewBox 0 -2 100 50. */
const wordmarkLetters = [
  'M6.5 9.5V38.5M6.5 31L21.5 21.5M11.5 27.8L21.5 38.5', // k
  'M33.5 9.5V38.5', // l
  'M46.5 21.5V38.5', // i
  'M59.5 9.5V38.5M59.5 31L74.5 21.5M64.5 27.8L74.5 38.5', // k
  'M87.5 21.5V38.5', // i
];

export type LogoColors = { ink: string; accent: string };

const svgOpen = (viewBox: string, label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}">`;

/** The wordmark. `accent` colours the hotspot dot. */
export function wordmarkSvg({ ink, accent }: LogoColors): string {
  return (
    svgOpen('0 -2 100 50', brand.name) +
    `<g fill="none" stroke="${ink}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">` +
    wordmarkLetters.map((d) => `<path d="${d}"/>`).join('') +
    `</g><circle cx="46.5" cy="9" r="4.5" fill="${ink}"/>` +
    `<path class="hs-frame" d="M81 4.7V1.5H84.2M90.8 1.5H94V4.7M94 11.3V14.5H90.8M84.2 14.5H81V11.3" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle class="hs-dot" cx="87.5" cy="8" r="3.5" fill="${accent}"/>` +
    `</svg>\n`
  );
}

type IconParts = { tile: string; glyph: string; dot: string };

function iconGlyph(small: boolean, glyph: string, dot: string): string {
  return small
    ? `<path d="M5 10.5V5H10.5M21.5 5H27V10.5M27 21.5V27H21.5M10.5 27H5V21.5" fill="none" stroke="${glyph}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M16 18V22.5" stroke="${glyph}" stroke-width="5" stroke-linecap="round"/>` +
        `<circle class="hs-dot" cx="16" cy="10.5" r="3.6" fill="${dot}"/>`
    : `<path class="hs-frame" d="M6 11V6H11M21 6H26V11M26 21V26H21M11 26H6V21" fill="none" stroke="${glyph}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M16 18V22.5" stroke="${glyph}" stroke-width="4.5" stroke-linecap="round"/>` +
        `<circle class="hs-dot" cx="16" cy="11" r="3.2" fill="${dot}"/>`;
}

/**
 * The app icon: a rounded tile with the framed i.
 * `small` is a heavier drawing for 16–24 px (favicon, toolbar).
 */
export function iconSvg(
  { small = false }: { small?: boolean } = {},
  colors: IconParts = {
    tile: brand.colors.ink,
    glyph: brand.colors.paper,
    dot: brand.colors.accent,
  },
): string {
  return (
    svgOpen('0 0 32 32', `${brand.name} icon`) +
    `<rect width="32" height="32" rx="8" fill="${colors.tile}"/>` +
    iconGlyph(small, colors.glyph, colors.dot) +
    `</svg>\n`
  );
}

/** One-colour icon: a solid tile with the framed i cut out. */
export function iconMonoSvg(color: string, { small = false }: { small?: boolean } = {}): string {
  const id = `mono-${small ? 's' : 'l'}`;
  return (
    svgOpen('0 0 32 32', `${brand.name} icon`) +
    `<mask id="${id}"><rect width="32" height="32" rx="8" fill="#fff"/>${iconGlyph(small, '#000', '#000')}</mask>` +
    `<rect width="32" height="32" rx="8" fill="${color}" mask="url(#${id})"/>` +
    `</svg>\n`
  );
}
