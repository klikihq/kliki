/** Sample screens in the shape Kliki saves pages in. Names and numbers are made up. */
import type { PageElement, PageNode, SavedPage } from '../../packages/page/src/types';

let k = 0;
const el = (tag: string, attrs: Record<string, string>, ...children: PageNode[]): PageElement => ({
  k: ++k,
  tag,
  attrs,
  children,
});
const div = (cls: string, ...children: PageNode[]) => el('div', { class: cls }, ...children);
const part = (name: string, cls: string, ...children: PageNode[]) =>
  el('div', { class: cls, 'data-p': name }, ...children);
const svg = (tag: string, attrs: Record<string, string>, ...children: PageNode[]): PageElement => ({
  ...el(tag, attrs, ...children),
  svg: true,
});
const icon = (d: string) => svg('svg', { viewBox: '0 0 24 24', class: 'i' }, svg('path', { d }));
const icons = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  tests: 'M8 4h8v3H8zM6 6H5v14h14V6h-1M9 12h6M9 16h4',
  bank: 'M4 6l2 2 3-3M4 13l2 2 3-3M12 7h8M12 14h8M12 20h8M4 20h3',
  roles: 'M4 8h16v11H4zM9 8V5h6v3',
  people:
    'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-4 3-6 6-6s6 2 6 6M16 6a3 3 0 010 5M17 14c3 0 4 3 4 6',
  results: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  sql: 'M4 6c0-4 16-4 16 0v12c0 4-16 4-16 0zM4 6c0 4 16 4 16 0M4 12c0 4 16 4 16 0',
  api: 'M7 8a4 4 0 100 8c4 0 6-8 10-8a4 4 0 110 8c-4 0-6-8-10-8z',
  written: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
};

const css = (fonts: string) => `${fonts}
*{box-sizing:border-box;margin:0}body{font:500 15px Manrope;color:#17201b;background:#f3f4ee;width:1280px;height:800px;overflow:hidden}
.side{position:absolute;left:0;top:0;width:236px;height:800px;padding:26px 14px;border-right:1px solid #e0e2d9;background:#f3f4ee}
.brand{display:flex;gap:10px;align-items:center;font:700 23px 'Bricolage Grotesque';letter-spacing:-.02em;padding:0 10px 26px}
.brand svg{width:30px;height:30px}.i{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.nav{display:flex;gap:11px;align-items:center;padding:11px 12px;border-radius:9px;color:#4d5851;margin-bottom:3px}
.nav.on{background:#fff;color:#17201b;font-weight:700;border:1px solid #e0e2d9;padding:10px 11px}.nav.on .i{color:#176b47}
.main{position:absolute;left:236px;top:0;width:1044px;height:800px;padding:40px 44px}
h1{font:700 34px 'Bricolage Grotesque';letter-spacing:-.025em}.sub{color:#66716a;margin-top:5px}
.btn{position:absolute;right:44px;top:44px;height:46px;padding:0 20px;border-radius:10px;background:#176b47;color:#fff;font-weight:700;display:flex;align-items:center;gap:9px}
.tabs{display:flex;gap:28px;margin-top:26px;border-bottom:1px solid #dcdfd5;color:#66716a}.tabs span{padding-bottom:12px}.tabs .on{color:#17201b;font-weight:700;border-bottom:2.5px solid #176b47}
.tools{display:flex;gap:12px;margin-top:20px}.box{height:44px;border:1px solid #dcdfd5;border-radius:9px;background:#fff;padding:0 15px;display:flex;align-items:center;color:#8a938d;width:330px}
.sel{width:196px;color:#17201b;font-weight:600;justify-content:space-between}
.head,.row{display:grid;grid-template-columns:1fr 170px 130px 70px;align-items:center;padding:0 18px}.head{margin-top:20px;height:36px;font-size:13px;color:#7c867f}
.row{height:62px;background:#fff;border:1px solid #e3e5dc;border-radius:11px;margin-bottom:7px}.row b{font-weight:700}.row i{font-style:normal;color:#66716a}
.lv{justify-self:start;padding:5px 11px;border-radius:7px;font-size:13px;font-weight:700}.Easy{background:#e3f1e7;color:#176b47}.Medium{background:#fdf0d3;color:#8a5800}.Hard{background:#fbe3dc;color:#a23a1d}
.menu{position:absolute;left:386px;top:243px;width:196px;border:1px solid #dcdfd5;border-radius:11px;background:#fff;padding:6px}.menu div{padding:10px 11px;border-radius:7px;font-weight:600}
label{display:block;font-weight:700;margin:24px 0 8px}.field{height:50px;border:1.5px solid #cfd4c9;border-radius:10px;background:#fff;width:100%}.area{height:128px}
.types{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:26px}.type{background:#fff;border:1.5px solid #e0e2d9;border-radius:14px;padding:17px;height:138px}.type .i{width:28px;height:28px;color:#176b47}.type b{display:block;font:700 19px 'Bricolage Grotesque';margin-top:12px}.type span{font-size:13px;color:#66716a}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:30px}.card{background:#fff;border:1px solid #e0e2d9;border-radius:14px;padding:22px}.card b{display:block;font:700 44px 'Bricolage Grotesque'}
.bar{height:12px;border-radius:6px;background:#e5e8de;overflow:hidden;width:260px}.bar div{height:12px;background:#176b47;border-radius:6px}
.logo-ink{fill:none;stroke:#176b47;stroke-width:4;stroke-linecap:round}.logo-tick{fill:none;stroke:#111;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}`;

const logo = () =>
  svg(
    'svg',
    { viewBox: '0 0 48 48' },
    svg(
      'mask',
      { id: 'cut', maskUnits: 'userSpaceOnUse', x: '0', y: '0', width: '48', height: '48' },
      svg('rect', { width: '48', height: '48', fill: '#fff' }),
      svg('circle', { cx: '37', cy: '37', r: '10.5', fill: '#000' }),
    ),
    svg(
      'g',
      { class: 'logo-ink', mask: 'url(#cut)' },
      svg('circle', { cx: '22', cy: '22', r: '18' }),
      svg('path', { d: 'M17 11v20M17 24.5a6 6 0 0 1 12 0V31' }),
    ),
    svg('circle', { cx: '37', cy: '37', r: '7.5', fill: '#f5a524' }),
    svg('path', { class: 'logo-tick', d: 'M33.6 37.2l2.3 2.3 4.5-4.7' }),
  );

const side = (on: string) =>
  part(
    'side',
    'side',
    div('brand', logo(), 'hirentic'),
    ...(
      [
        ['Home', 'home'],
        ['Tests', 'tests'],
        ['Question bank', 'bank'],
        ['Open roles', 'roles'],
        ['Candidates', 'people'],
        ['Results', 'results'],
      ] as const
    ).map(([name, i]) => div(`nav${name === on ? ' on' : ''}`, icon(icons[i]), name)),
  );

const page = (fonts: string, on: string, ...main: PageNode[]): SavedPage => ({
  v: 1,
  width: 1280,
  height: 800,
  scroll: [0, 0],
  quirks: false,
  problems: [],
  root: el(
    'html',
    {},
    el('head', {}, el('style', {}, css(fonts))),
    el('body', {}, side(on), div('main', ...main)),
  ),
});

type Row = [
  id: string,
  title: string,
  type: string,
  level: 'Easy' | 'Medium' | 'Hard',
  points: string,
];
const all: Row[] = [
  ['loop', 'Find the broken loop', 'Coding', 'Easy', '10'],
  ['query', 'Speed up a slow query', 'SQL', 'Medium', '20'],
  ['print', 'What does this print?', 'Multiple choice', 'Easy', '2'],
  ['limit', 'Build a rate limiter', 'Coding', 'Hard', '40'],
  ['page', 'Page through an API', 'API', 'Medium', '25'],
  ['bug', 'Explain this bug report', 'Written', 'Easy', '5'],
  ['cache', 'Fix a stale cache', 'Coding', 'Medium', '20'],
];
const medium: Row[] = [
  all[1]!,
  all[4]!,
  all[6]!,
  ['join', 'Join orders to customers', 'SQL', 'Medium', '20'],
  ['retry', 'Retry a failed request', 'API', 'Medium', '20'],
  ['review', 'Review a pull request', 'Written', 'Medium', '15'],
  ['csv', 'Clean up a messy CSV', 'Coding', 'Medium', '25'],
];
export const rowsAll = all.map((r) => r[0]);
export const rowsMedium = medium.map((r) => r[0]);

export const library = (fonts: string, only: boolean) => ({
  ...page(
    fonts,
    'Question bank',
    part(
      'title',
      '',
      el('h1', {}, 'Question bank'),
      div('sub', 'The questions your tests are built from.'),
    ),
    part('new', 'btn', '+  New question'),
    part(
      'tabs',
      'tabs',
      el('span', {}, 'All'),
      el('span', {}, 'Your questions'),
      el('span', { class: 'on' }, 'Hirentic library  242'),
    ),
    div(
      'tools',
      part('search', 'box', 'Search by title'),
      part('filter', 'box sel', only ? 'Medium' : 'Any difficulty', icon('M7 10l5 5 5-5')),
    ),
    part(
      'head',
      'head',
      ...['Question', 'Type', 'Difficulty', 'Points'].map((h) => el('span', {}, h)),
    ),
    ...(only ? medium : all).map(([id, title, type, level, points]) =>
      part(
        id,
        'row',
        el('b', {}, title),
        el('i', {}, type),
        el('span', { class: `lv ${level}` }, level),
        el('i', {}, points),
      ),
    ),
    ...(only
      ? []
      : [
          part(
            'menu',
            'menu',
            el('div', {}, 'Any difficulty'),
            el('div', {}, 'Easy'),
            part('medium', 'on', 'Medium'),
            el('div', {}, 'Hard'),
          ),
        ]),
  ),
});

export const types = ['code', 'sql', 'api', 'written'] as const;
export const form = (fonts: string) =>
  page(
    fonts,
    'Question bank',
    part('title', '', el('h1', {}, 'New question'), div('sub', 'Private to your team.')),
    part('save', 'btn', 'Save question'),
    div(
      'types',
      ...(
        [
          ['code', 'Code', 'Runs against tests'],
          ['sql', 'SQL', 'On a real database'],
          ['api', 'API', 'Checks each call'],
          ['written', 'Written', 'Graded for you'],
        ] as const
      ).map(([id, name, about]) =>
        part(id, 'type', icon(icons[id]), el('b', {}, name), el('span', {}, about)),
      ),
    ),
    part('l1', '', el('label', {}, 'Title'), part('field', 'field')),
    part('l2', '', el('label', {}, 'Description'), part('area', 'field area')),
  );

export const home = (fonts: string) =>
  page(
    fonts,
    'Home',
    el('h1', {}, 'Good morning'),
    div('sub', 'Here is where hiring stands today.'),
    div(
      'cards',
      ...[
        ['24', 'invited'],
        ['17', 'finished'],
        ['5', 'ready to meet'],
      ].map(([n, what]) => div('card', el('b', {}, n!), div('sub', what!))),
    ),
    ...['Backend engineer', 'Data analyst', 'Mobile developer', 'Support engineer'].map((r, i) =>
      el(
        'div',
        { class: 'row', style: i ? '' : 'margin-top:26px' },
        el('b', {}, r),
        el('i', {}, 'Open'),
        el('span', { class: 'lv Easy' }, `${8 - i} new`),
        el('i', {}, 'View'),
      ),
    ),
  );

export const results = (fonts: string) =>
  page(
    fonts,
    'Results',
    el('h1', {}, 'Results'),
    div('sub', 'Backend engineer, best first.'),
    ...[
      'Candidate A',
      'Candidate B',
      'Candidate C',
      'Candidate D',
      'Candidate E',
      'Candidate F',
    ].map((r, i) =>
      el(
        'div',
        {
          class: 'row',
          style: `grid-template-columns:1fr 300px 70px;height:78px${i ? '' : ';margin-top:30px'}`,
        },
        el('b', {}, r),
        div('bar', el('div', { style: `width:${94 - i * 9}%` })),
        el('b', {}, `${94 - i * 9}%`),
      ),
    ),
  );
