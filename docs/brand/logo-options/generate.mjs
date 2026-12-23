// Generates the Kliki logo options (A–F) as SVG files.
// Usage: node docs/brand/logo-options/generate.mjs docs/brand/logo-options
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('outDir required');
mkdirSync(out, { recursive: true });

const INK = '#17161C';
const ACC = '#FF5A1F';
const WHITE = '#FFFFFF';

const svg = (viewBox, body, label = 'Kliki') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}">${body}</svg>\n`;

// ---------- Wordmark: "kliki" in round-capped strokes ----------
const letters = (c) =>
  `<g fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M6.5 9.5V38.5M6.5 31L21.5 21.5M11.5 27.8L21.5 38.5"/>` +
  `<path d="M33.5 9.5V38.5"/>` +
  `<path d="M46.5 21.5V38.5"/>` +
  `<path d="M59.5 9.5V38.5M59.5 31L74.5 21.5M64.5 27.8L74.5 38.5"/>` +
  `<path d="M87.5 21.5V38.5"/>` +
  `</g><circle cx="46.5" cy="9" r="4.5" fill="${c}"/>`;

const hotspot = {
  // A: solid dot with a ripple ring
  a: ({ ink, acc, mono }) =>
    `<circle class="hs-ring" cx="87.5" cy="9" r="8" fill="none" stroke="${acc}" stroke-width="${mono ? 1.6 : 2}"${mono ? '' : ' opacity=".4"'}/>` +
    `<circle class="hs-dot" cx="87.5" cy="9" r="4.5" fill="${acc}"/>`,
  // B: a push button: dot over a hard offset shadow
  b: ({ ink, acc, mono, id }) =>
    (mono
      ? `<mask id="${id}"><rect x="0" y="-2" width="100" height="50" fill="#fff"/><circle cx="87.5" cy="9" r="5.9" fill="#000"/></mask>` +
        `<circle cx="89.7" cy="11.2" r="4.5" fill="${ink}" mask="url(#${id})"/>`
      : `<circle cx="89.7" cy="11.2" r="4.5" fill="${ink}"/>`) +
    `<circle class="hs-dot" cx="87.5" cy="9" r="4.5" fill="${acc}"/>`,
  // C: capture brackets around the dot
  c: ({ ink, acc }) =>
    `<path class="hs-frame" d="M81 4.7V1.5H84.2M90.8 1.5H94V4.7M94 11.3V14.5H90.8M84.2 14.5H81V11.3" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle class="hs-dot" cx="87.5" cy="8" r="3.5" fill="${acc}"/>`,
};

const wordmark = (opt, { ink, acc, mono = false }) =>
  svg('0 -2 100 50', letters(ink) + hotspot[opt]({ ink, acc, mono, id: `kk-${opt}-wm` }));

// ---------- Icons, 32x32 ----------
const stem = (x1, y1, y2, w, c) =>
  `<path d="M${x1} ${y1}V${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const sq = (fill, extra = '') => `<rect width="32" height="32" rx="8" fill="${fill}"${extra}/>`;
const brackets = (a, b, arm, w, c, cls = '') =>
  `<path${cls ? ` class="${cls}"` : ''} d="M${a} ${a + arm}V${a}H${a + arm}M${b - arm} ${a}H${b}V${a + arm}M${b} ${b - arm}V${b}H${b - arm}M${a + arm} ${b}H${a}V${b - arm}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const glyph = {
  a: (c, acc, small) =>
    small
      ? stem(16, 18, 25, 6, c) + `<circle class="hs-dot" cx="16" cy="9.5" r="4" fill="${acc}"/>`
      : stem(16, 19, 25.5, 5, c) +
        `<circle class="hs-ring" cx="16" cy="9" r="5.6" fill="none" stroke="${acc}" stroke-width="1.2"${acc === '#000' ? '' : ' opacity=".7"'}/>` +
        `<circle class="hs-dot" cx="16" cy="9" r="3.1" fill="${acc}"/>`,
  b: (c, acc, small, shadow) =>
    stem(16, 18.5, 25.5, small ? 5.5 : 5, c) +
    `<circle cx="${small ? 18 : 17.7}" cy="${small ? 11 : 10.7}" r="4.2" fill="${shadow}"/>` +
    `<circle class="hs-dot" cx="16" cy="9" r="4.2" fill="${acc}"/>`,
  c: (c, acc, small) =>
    small
      ? brackets(5, 27, 5.5, 3, c) +
        stem(16, 18, 22.5, 5, c) +
        `<circle class="hs-dot" cx="16" cy="10.5" r="3.6" fill="${acc}"/>`
      : brackets(6, 26, 5, 2.4, c, 'hs-frame') +
        stem(16, 18, 22.5, 4.5, c) +
        `<circle class="hs-dot" cx="16" cy="11" r="3.2" fill="${acc}"/>`,
};

const icon = (opt, small = false) => {
  if (opt === 'b') return svg('0 0 32 32', sq(ACC) + glyph.b(INK, WHITE, small, INK), 'Kliki icon');
  return svg('0 0 32 32', sq(INK) + glyph[opt](WHITE, ACC, small), 'Kliki icon');
};

// One-colour icon: a solid square with the glyph cut out.
const iconMono = (opt, color) => {
  const id = `kk-${opt}-mono`;
  let cut;
  if (opt === 'b') {
    cut =
      stem(16, 18.5, 25.5, 5, '#000') +
      `<circle cx="17.7" cy="10.7" r="4.2" fill="#000"/>` +
      `<circle cx="16" cy="9" r="4.2" fill="#fff" stroke="#000" stroke-width="1.4"/>`;
  } else {
    cut = glyph[opt]('#000', '#000', false);
  }
  return svg(
    '0 0 32 32',
    `<mask id="${id}">${sq('#fff')}${cut}</mask>${sq(color, ` mask="url(#${id})"`)}`,
    'Kliki icon',
  );
};

// ================= Round 2: options D, E, F =================
const LIP = '#B8380C'; // darker orange, used only by option F's key edge

const lettersCapK = (c) =>
  `<g fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M6.5 9.5V38.5M21.5 9.5L6.5 26M11.5 20.5L22 38.5"/>` +
  `<path d="M33.5 9.5V38.5"/>` +
  `<path d="M46.5 21.5V38.5"/>` +
  `<path d="M59.5 9.5V38.5M59.5 31L74.5 21.5M64.5 27.8L74.5 38.5"/>` +
  `<path d="M87.5 21.5V38.5"/>` +
  `</g><circle cx="46.5" cy="9" r="4.5" fill="${c}"/>`;

const rays = (cx, cy, r1, r2, angles) =>
  angles
    .map((deg) => {
      const a = (deg * Math.PI) / 180;
      const p = (r) =>
        `${+(cx + r * Math.cos(a)).toFixed(2)} ${+(cy + r * Math.sin(a)).toFixed(2)}`;
      return `M${p(r1)}L${p(r2)}`;
    })
    .join('');
const SPARK = [-150, -90, -30];
const op = (mono, v) => (mono ? '' : ` opacity="${v}"`);

const more = {
  // D: Spark, three short click lines burst from the dot
  d: {
    viewBox: '0 -8 104 56',
    letters,
    hot: ({ acc }) =>
      `<path class="hs-spark" d="${rays(87.5, 9, 7, 11, SPARK)}" fill="none" stroke="${acc}" stroke-width="2.2" stroke-linecap="round"/>` +
      `<circle class="hs-dot" cx="87.5" cy="9" r="4.5" fill="${acc}"/>`,
    glyph: (c, acc, small) =>
      stem(16, 19, 25.5, small ? 5.5 : 5, c) +
      // At 16 px the spark lines blur into the dot, so the small icon leaves them out.
      (small
        ? ''
        : `<path class="hs-spark" d="${rays(16, 10.5, 5.4, 8.2, SPARK)}" fill="none" stroke="${acc}" stroke-width="1.8" stroke-linecap="round"/>`) +
      `<circle class="hs-dot" cx="16" cy="${small ? 10 : 10.5}" r="${small ? 4 : 3.2}" fill="${acc}"/>`,
  },
  // E: Trail, capital K, two fading dots show the path of earlier clicks
  e: {
    viewBox: '0 -2 100 50',
    letters: lettersCapK,
    hot: ({ acc, mono }) =>
      `<circle class="hs-t1" cx="75.5" cy="8.5" r="1.7" fill="${acc}"${op(mono, '.4')}/>` +
      `<circle class="hs-t2" cx="80.9" cy="5.6" r="2.5" fill="${acc}"${op(mono, '.7')}/>` +
      `<circle class="hs-dot" cx="87.5" cy="9" r="4.5" fill="${acc}"/>`,
    glyph: (c, acc, small, mono = false) =>
      small
        ? stem(19, 19, 25.5, 5.5, c) +
          `<circle cx="11" cy="8" r="2.2" fill="${acc}"/>` +
          `<circle class="hs-dot" cx="19" cy="10" r="3.8" fill="${acc}"/>`
        : stem(20, 19, 25.5, 5, c) +
          `<circle class="hs-t1" cx="10" cy="10.5" r="1.4" fill="${acc}"/>` +
          `<circle class="hs-t2" cx="14.1" cy="6.8" r="2.1" fill="${acc}"/>` +
          `<circle class="hs-dot" cx="20" cy="10" r="3.4" fill="${acc}"/>`,
  },
  // F: Key, the dot is a small key with a darker edge that presses down
  f: {
    viewBox: '0 -2 100 50',
    letters,
    hot: ({ acc, mono }) =>
      (mono ? '' : `<rect x="83" y="6" width="9" height="9" rx="2.4" fill="${LIP}"/>`) +
      `<rect class="hs-dot" x="83" y="4.5" width="9" height="9" rx="2.4" fill="${acc}"/>`,
    glyph: (c, acc, small, mono = false) =>
      small
        ? stem(16, 19.5, 25.5, 5.5, c) +
          (mono ? '' : `<rect x="11.5" y="6.5" width="9" height="9" rx="2.4" fill="${LIP}"/>`) +
          `<rect class="hs-dot" x="11.5" y="5" width="9" height="9" rx="2.4" fill="${acc}"/>`
        : stem(16, 19, 25.5, 5, c) +
          (mono ? '' : `<rect x="12" y="7.2" width="8" height="8" rx="2.2" fill="${LIP}"/>`) +
          `<rect class="hs-dot" x="12" y="5.8" width="8" height="8" rx="2.2" fill="${acc}"/>`,
  },
};

for (const [opt, o] of Object.entries(more)) {
  const wm = (ink, acc, mono = false) => svg(o.viewBox, o.letters(ink) + o.hot({ ink, acc, mono }));
  const ic = (small) => svg('0 0 32 32', sq(INK) + o.glyph(WHITE, ACC, small), 'Kliki icon');
  const icMono = (color) => {
    const id = `kk-${opt}-mono`;
    return svg(
      '0 0 32 32',
      `<mask id="${id}">${sq('#fff')}${o.glyph('#000', '#000', false, true)}</mask>${sq(color, ` mask="url(#${id})"`)}`,
      'Kliki icon',
    );
  };
  const files = {
    [`${opt}-wordmark.svg`]: wm(INK, ACC),
    [`${opt}-wordmark-on-dark.svg`]: wm(WHITE, ACC),
    [`${opt}-wordmark-black.svg`]: wm(INK, INK, true),
    [`${opt}-wordmark-white.svg`]: wm(WHITE, WHITE, true),
    [`${opt}-icon.svg`]: ic(false),
    [`${opt}-icon-16.svg`]: ic(true),
    [`${opt}-icon-black.svg`]: icMono(INK),
    [`${opt}-icon-white.svg`]: icMono(WHITE),
  };
  for (const [name, body] of Object.entries(files)) writeFileSync(join(out, name), body);
}

for (const opt of ['a', 'b', 'c']) {
  const files = {
    [`${opt}-wordmark.svg`]: wordmark(opt, { ink: INK, acc: ACC }),
    [`${opt}-wordmark-on-dark.svg`]: wordmark(opt, { ink: WHITE, acc: ACC }),
    [`${opt}-wordmark-black.svg`]: wordmark(opt, { ink: INK, acc: INK, mono: true }),
    [`${opt}-wordmark-white.svg`]: wordmark(opt, { ink: WHITE, acc: WHITE, mono: true }),
    [`${opt}-icon.svg`]: icon(opt),
    [`${opt}-icon-16.svg`]: icon(opt, true),
    [`${opt}-icon-black.svg`]: iconMono(opt, INK),
    [`${opt}-icon-white.svg`]: iconMono(opt, WHITE),
  };
  for (const [name, body] of Object.entries(files)) writeFileSync(join(out, name), body);
}
console.log('written to', out);
