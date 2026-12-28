import { describe, expect, it } from 'vitest';
import {
  cleanPage,
  editPage,
  filesOf,
  PageError,
  recleanPage,
  textsOf,
  type CapturedNode,
  type PageElement,
  type PageNode,
} from './index';
import { attributesInCss, cleanCss, fontName, onlyFonts } from './css';
import { addressesInCss } from './files';
import { fillSheets } from './prepare';

let id = 0;
type Child = CapturedNode | string;
const el = (
  tagName: string,
  attributes: Record<string, unknown> = {},
  ...children: Child[]
): CapturedNode => ({
  type: 2,
  id: ++id,
  tagName,
  attributes,
  childNodes: children.map((c) =>
    typeof c === 'string' ? { type: 3, id: ++id, textContent: c } : c,
  ),
});
const doc = (...body: Child[]): CapturedNode => ({
  type: 0,
  id: ++id,
  childNodes: [el('html', {}, el('head'), el('body', {}, ...body))],
});
const FILE = 'https://site.example/a.png';
const clean = (page: CapturedNode) =>
  cleanPage(page, {
    width: 1200,
    height: 800,
    scroll: [0, 0],
    file: (url) => (url === FILE ? 'file:abc' : null),
  }).page;
const all = (node: PageNode): PageElement[] =>
  typeof node === 'string'
    ? []
    : [
        node,
        ...(node.children ?? []).flatMap(all),
        ...(node.shadow ?? []).flatMap(all),
        ...(node.frame ? all(node.frame) : []),
      ];
const find = (page: { root: PageElement }, tag: string) =>
  all(page.root).find((n) => n.tag === tag);

describe('cleaning a captured page', () => {
  it('keeps nothing that runs, and no address', () => {
    const page = clean(
      doc(
        el('script', {}, 'alert(1)'),
        el('noscript', {}, 'x'),
        el('object', { data: 'https://evil.example' }),
        el(
          'a',
          { href: 'javascript:alert(1)', onclick: 'alert(1)', ping: 'https://evil.example' },
          'go',
        ),
        el('form', { action: 'https://evil.example' }, el('button', { formaction: 'x' }, 'Send')),
        el('img', {
          src: 'https://evil.example/t.gif',
          srcset: 'https://evil.example/2x',
          onerror: 'x',
        }),
        el('div', { style: 'background:url(https://evil.example/b.png)' }),
        el('iframe', { src: 'https://evil.example', srcdoc: '<script>1</script>' }),
        el('meta', { 'http-equiv': 'refresh', content: '0;url=https://evil.example' }),
        el('base', { href: 'https://evil.example' }),
        el(
          'svg',
          {},
          el('use', { 'xlink:href': 'https://evil.example/i.svg#a' }),
          el('set', { onbegin: 'x' }),
        ),
        el('img', { src: 'data:text/html,<script>1</script>' }),
      ),
    );
    const text = JSON.stringify(page);
    for (const bad of [
      'evil.example',
      'alert',
      'script',
      'onerror',
      'onclick',
      'onbegin',
      'refresh',
    ])
      expect(text).not.toContain(bad);
    expect(page.problems.sort()).toEqual(['files', 'frames', 'media']);
  });

  it('keeps nothing a person typed', () => {
    const text = JSON.stringify(
      clean(
        doc(
          el('input', { type: 'text', value: 'secret-1', placeholder: 'Name' }),
          el('input', { type: 'hidden', name: 'csrf', value: 'secret-2' }),
          el('input', { type: 'submit', value: 'Save' }),
          el('textarea', { value: 'secret-3' }, 'secret-4'),
          el('div', { 'data-token': 'secret-5', 'data-theme': 'x' }),
        ),
      ),
    );
    expect(text).not.toContain('secret');
    expect(text).toContain('Name');
    expect(text).toContain('Save');
  });

  it('keeps attributes the style sheets look at', () => {
    const page = doc(
      el('style', {}, '[data-state="open"]{color:red}'),
      el('p', { 'data-state': 'open', 'data-other': '1' }),
    );
    expect(find(clean(page), 'p')!.attrs).toEqual({ 'data-state': 'open' });
  });

  it('names saved files, in pictures and in styles', () => {
    const page = clean(
      doc(
        el('img', { src: FILE }),
        el('style', {}, `a{background:url(${FILE})} @import "x.css"; b{color:red}`),
      ),
    );
    expect(find(page, 'img')!.attrs).toEqual({ src: 'file:abc' });
    expect(find(page, 'style')!.children).toEqual(['a{background:url("file:abc")}  b{color:red}']);
    expect(filesOf(page)).toEqual(['abc']);
  });

  it('knows which style sheets are only for paper, and which are off', () => {
    const page = clean(
      doc(
        el('link', { rel: 'stylesheet', media: 'print', _cssText: 'p{display:none}' }),
        el('link', { rel: 'alternate stylesheet', _cssText: 'p{color:red}' }),
        el('link', { rel: 'stylesheet', href: 'https://cdn.example/x.css' }),
      ),
    );
    const styles = all(page.root).filter((n) => n.tag === 'style');
    expect(styles.map((s) => s.attrs)).toEqual([{ media: 'print' }]);
    expect(page.problems).toEqual(['styles']);
  });

  it('keeps shadow roots and embedded pages apart', () => {
    const shadow = { ...el('span', {}, 'inside'), isShadow: true };
    const page = clean(
      doc(el('my-card', {}, 'slotted', shadow), {
        ...el('iframe'),
        frame: doc(el('p', {}, 'framed')),
      }),
    );
    const card = find(page, 'my-card')!;
    expect(card.children).toEqual(['slotted']);
    expect(card.shadow).toMatchObject([{ tag: 'span', children: ['inside'] }]);
    expect(JSON.stringify(find(page, 'iframe')!.frame)).toContain('framed');
    const numbers = all(page.root).map((n) => n.k);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('comes out the same when it is cleaned again', () => {
    const shadow = { ...el('span', {}, 'inside'), isShadow: true };
    const page = clean(
      doc(
        el('style', { media: 'print' }, `a{background:url(${FILE})}`),
        el('my-card', { class: 'x' }, 'slotted', shadow),
        el('img', { src: FILE }),
        el('canvas', { rr_dataURL: 'data:image/png;base64,AAAA' }),
        el('svg', { viewBox: '0 0 1 1' }, el('linearGradient', { gradientUnits: 'x' })),
        { ...el('iframe'), frame: doc(el('p', {}, 'framed')) },
        el('dialog', { rr_top: 'modal', open: '', rr_scrollTop: 20 }, 'Hi'),
      ),
    );
    expect(recleanPage(page, (id) => id)).toEqual(page);
    expect(filesOf(recleanPage(page, () => 'other'))).toEqual(['other']);
    const twice = JSON.parse(JSON.stringify(page).replace(/"k":\d+/g, '"k":1')) as typeof page;
    expect(() => recleanPage(twice, (id) => id)).toThrow('invalid');
  });

  it('refuses what is too deep, too large or not a page', () => {
    let deep: CapturedNode = el('div');
    for (let i = 0; i < 500; i++) deep = el('div', {}, deep);
    expect(() => clean(doc(deep))).toThrow(PageError);
    expect(() => clean(doc(...Array.from({ length: 60_001 }, () => el('b'))))).toThrow('too_large');
    expect(() => clean({ type: 0, id: 1, childNodes: 'x' as never })).toThrow('invalid');
    expect(() => clean({ type: 0, id: 1 })).toThrow('invalid');
  });
});

describe('style sheets', () => {
  const none = () => null;
  it('drops addresses however they are written', () => {
    for (const css of [
      'a{b:url( "https://evil.example" )}',
      "a{b:url('https://evil.example')}",
      'a{b:url(https://evil.example)}',
      'a{b:URL(\\68ttps://evil.example)}',
      '@import url(https://evil.example);a{}',
      '@import "https://evil.example";a{}',
    ])
      expect(cleanCss(css, none)).not.toMatch(/evil/);
  });
  it('leaves text and places in the same page alone', () => {
    expect(cleanCss('a{content:"url(x)";fill:url(#g)}', none)).toBe(
      'a{content:"url(x)";fill:url(#g)}',
    );
  });
  it('cannot end its element', () => {
    expect(cleanCss('a{content:"</style><script>"}', none)).not.toContain('</');
  });
});

describe('changing a page', () => {
  const page = clean(
    doc(
      el('p', { title: 'Tip' }, 'Hello ', el('b', {}, 'Ada'), ', welcome'),
      el('img', { src: FILE }),
      el('div', { class: 'secret' }, 'Hidden words', el('i', {}, 'more')),
    ),
  );
  const [p, img, div] = ['p', 'img', 'div'].map((t) => find(page, t)!.k) as [
    number,
    number,
    number,
  ];

  it('changes texts, labels and pictures, and leaves the original', () => {
    const before = JSON.stringify(page);
    const next = editPage(page, [
      { type: 'text', k: p, n: 1, text: ', hi' },
      { type: 'label', k: p, name: 'title', text: 'New' },
      { type: 'image', k: img, assetId: 'new' },
    ]);
    expect(find(next, 'p')).toMatchObject({ attrs: { title: 'New' } });
    expect(find(next, 'p')!.children!.filter((c) => typeof c === 'string')).toEqual([
      'Hello ',
      ', hi',
    ]);
    expect(filesOf(next)).toEqual(['new']);
    expect(JSON.stringify(page)).toBe(before);
  });

  it('leaves nothing of what is hidden', () => {
    const text = JSON.stringify(editPage(page, [{ type: 'hide', k: div }]));
    for (const word of ['Hidden words', 'more', 'secret']) expect(text).not.toContain(word);
    expect(text).toContain('Ada');
  });

  it('lists every text, by the name its change has', () => {
    const texts = textsOf(page);
    expect(texts.map((t) => t.text)).toEqual([
      'Hello ',
      'Ada',
      ', welcome',
      'Tip',
      'Hidden words',
      'more',
    ]);
    const edits = texts.map((t) => ({ ...t, text: t.text.toUpperCase() }));
    expect(textsOf(editPage(page, edits)).map((t) => t.text)).toEqual(edits.map((t) => t.text));
  });
});

describe('fonts', () => {
  const face = (range: string) =>
    `@font-face{font-family:"Inter";src:url(a.woff2);${range && `unicode-range:${range}`}}`;
  it('keeps those the page used, however their characters are written', () => {
    const loaded = new Set([fontName('Inter', 'U+0-FF, U+131, U+152-153')]);
    for (const same of ['U+00??,u+0131,U+0152-0153', 'U+0152,U+0153,U+0-7F,U+80-FF,U+131'])
      expect(onlyFonts(face(same), loaded)).toContain('Inter');
    for (const other of ['', 'U+400-45F']) expect(onlyFonts(face(other), loaded)).toBe('');
    expect(onlyFonts(face(''), new Set([fontName('inter', '')]))).toContain('Inter');
  });
});

describe('hostile or private leftovers', () => {
  const none = () => null;
  it('takes no longer than its size for style sheets made to be slow', () => {
    const n = 200_000;
    for (const css of [
      '\\"'.repeat(n),
      "\\'".repeat(n),
      '@import '.repeat(n) + '{',
      '@import url('.repeat(n),
      '@import url(' + ' '.repeat(n) + '"',
      `@import ${'"a'.repeat(n)}`,
      `url(${' '.repeat(n)}x`,
      'url("'.repeat(n),
      '/*'.repeat(n),
      '['.repeat(n),
      `a{b:${' '.repeat(n)}`,
      '@font-face{'.repeat(n),
    ]) {
      const start = performance.now();
      cleanCss(css, none);
      attributesInCss(css);
      onlyFonts(css, new Set());
      expect(performance.now() - start, css.slice(0, 12)).toBeLessThan(1500);
    }
  });
  it('keeps no words that nobody would find', () => {
    const page = clean({
      type: 0,
      id: 1,
      childNodes: [
        el(
          'html',
          {},
          el('head', {}, el('title', {}, 'Dana – Orders')),
          el(
            'body',
            {},
            el('p', { 'aria-description': 'Dana', 'data-owner': 'Dana' }, 'Hi'),
            el('select', {}, el('optgroup', { label: 'Team Dana' }, el('option', {}, 'One'))),
            { ...el('svg', {}, { ...el('title', {}, 'Chart'), isSVG: true }), isSVG: true },
          ),
        ),
      ],
    });
    expect(textsOf(page).map((t) => t.text)).toEqual(['Hi', 'One', 'Team Dana', 'Chart']);
    expect(JSON.stringify(page).match(/Dana/g)).toHaveLength(1);
  });
  it('refuses pages nested without end', () => {
    let root: PageElement = { k: 1, tag: 'div' };
    for (let k = 2; k < 5000; k += 1) root = { k, tag: 'div', children: [root] };
    const page = { ...clean(doc('a')), root };
    expect(() => recleanPage(page, () => null)).toThrow(PageError);
  });
  it('sees addresses after a string that was never closed', () => {
    expect(
      cleanCss('a{content:"x\n}b{background:url(https://evil.example/a)}', none),
    ).not.toContain('evil');
  });
});

describe('style sheets that load others', () => {
  const font = 'https://fonts.example/css2?family=M:ital,wght@0,100..900;1,100..900&display=swap';
  const rules = '*,:after{--a: ;color:red}\n/*! reset\n*/*,:after{border:0 solid}.b{color:blue}';

  it('keeps the rules after an address with a semicolon in it', () => {
    for (const address of [`url("${font}")`, `url('${font}')`, `url(${font})`, `"${font}"`])
      expect(cleanCss(`@import ${address} screen;${rules}`, () => null)).toBe(
        rules.replace('/*! reset\n*/', ''),
      );
  });

  it('repairs pages that were saved with what was left of such an address', () => {
    const show = (css: string) => addressesInCss(css, (id) => id);
    const left = '1,100..900&display=swap");';
    expect(show(left + rules)).toBe(rules);
    expect(show(`a{b:c}\n${left}0,9')screen;${rules}`)).toBe(`a{b:c}\n${rules}`);
    const fine = 'a:is(b){c:d}\n.e:not(.f),g{h:url("x;y)")}@media (min-width:1px){i{j:k}}';
    expect(show(fine)).toBe(fine);
    const start = performance.now();
    for (const slow of ['a', ';', '}', '\n', ');', '")', '\n;']) show(slow.repeat(200_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('fetches them by their whole address', async () => {
    const link = {
      type: 2,
      tagName: 'link',
      attributes: { rel: 'stylesheet', href: 'https://a.example/css/x.css' },
    } as unknown as CapturedNode;
    const asked: string[] = [];
    await fillSheets(link, (url) => {
      asked.push(url);
      return Promise.resolve(
        url.endsWith('x.css')
          ? `/* @import "no.css"; */@import url("${font}");@import 'more.css' print;${rules}`
          : `.from{order:${asked.length}}`,
      );
    });
    expect(asked).toEqual(['https://a.example/css/x.css', font, 'https://a.example/css/more.css']);
    const css = String(link.attributes?._cssText);
    expect(css).toContain('.from{order:2}\n@media print{.from{order:3}}\n');
    expect(css).toContain('*,:after{border:0 solid}');
  });
});
