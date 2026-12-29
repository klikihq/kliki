import { describe, expect, it } from 'vitest';
import {
  Board,
  defaultLook,
  fillText,
  fitBoard,
  newScene,
  personal,
  possibleShots,
  spread,
  walkthrough,
  type Scene,
  type StepAbout,
} from './board';
import { check } from './check';
import { changeOf, settle, type Found, type Row } from './places';
import { pieces, srt, subtitles, vtt } from './subtitles';
import { fromTemplate, templateOf } from './template';
import { colorsFrom, contrast, fromLch, rgbOf, toLch } from './colors';
import { countAt, countOf } from './layout';
import { beatOfTrack, effect, findBeat, mixdown, music, RATE, type Stereo } from './sound';
import { plan, TURN, type Entry, type Facts } from './timing';
import { rhythm, typedIn, written } from './typing';
import { balanced, together, wordsOf, wrap } from './words';

const step = (id: string, more: Partial<StepAbout> = {}): StepAbout => ({
  id,
  screen: true,
  chapter: false,
  heading: '',
  caption: `Caption of ${id}`,
  spot: true,
  clicked: true,
  page: false,
  ...more,
});
const facts = (more: Partial<Facts> = {}): Facts => ({
  screen: () => ({ width: 1280, height: 800, spot: { x: 0.1, y: 0.1, w: 0.1, h: 0.05 }, clip: 0 }),
  same: () => false,
  entry: () => undefined,
  ...more,
});
const button = { x: 0.6, y: 0.5, w: 0.05, h: 0.04 };
const entry = (to: string, more: Partial<Entry> = {}): Entry => ({
  to,
  field: { x: 0.2, y: 0.4, w: 0.4, h: 0.08 },
  k: 7,
  letters: 12,
  send: button,
  ...more,
});
const demo = (steps: StepAbout[]) => ({
  title: 'Orders',
  end: 'That is all',
  button: 'Try it',
  steps,
});

describe('storyboard', () => {
  it('is made from a whole demo', () => {
    const board = walkthrough(
      demo([
        step('c', { chapter: true, screen: false, heading: 'Welcome', caption: 'In two minutes' }),
        step('a'),
        step('b', { clicked: false }),
        step('n', { spot: false }),
      ]),
    );
    expect(Board.parse(board)).toEqual(board);
    expect(board.scenes.map((s) => [s.kind, s.step, s.shot, s.text])).toEqual([
      ['title', 'a', 'whole', 'Welcome'],
      ['screen', 'a', 'click', 'Caption of a'],
      ['screen', 'b', 'lift', 'Caption of b'],
      ['screen', 'n', 'whole', 'Caption of n'],
      ['end', null, 'whole', 'That is all'],
    ]);
    expect(board.scenes[0]!.note).toBe('In two minutes');
  });

  it('forgets steps that are gone and shots that are no longer possible', () => {
    const board = walkthrough(demo([step('a'), step('b')]));
    const now = fitBoard(board, [step('b', { spot: false })]);
    expect(now.scenes.map((s) => [s.kind, s.step, s.shot])).toEqual([
      ['title', null, 'whole'],
      // A place can still be chosen for it. Until then the whole window is shown.
      ['screen', 'b', 'click'],
      ['end', null, 'whole'],
    ]);
    expect(
      plan(now, facts({ screen: () => ({ width: 1280, height: 800, spot: null, clip: 0 }) }))
        .parts[1]!.shot,
    ).toBe('whole');
    expect(possibleShots(step('x', { spot: false, page: true }))).toEqual(['whole', 'build']);
  });

  it('puts in names, and leaves out what nobody knows', () => {
    expect(fillText('Hi {{name}}, look', { name: 'Ana' })).toBe('Hi Ana, look');
    expect(fillText('Hi {{name}}, look', {})).toBe('Hi, look');
    expect(fillText('{{ name }}, look at this', {})).toBe('look at this');
    const board = {
      ...walkthrough(demo([])),
      scenes: [newScene('title', { text: 'For {{company}}', note: 'Hello {{name}}' })],
    };
    expect(personal(board, { company: 'Acme' }).scenes[0]).toMatchObject({
      text: 'For Acme',
      note: '',
    });
  });
});

describe('timing', () => {
  const board = walkthrough(demo([step('a'), step('b'), step('c')]), {
    ...defaultLook,
    wall: false,
  });

  it('has no gaps, and clicks before it goes on', () => {
    const film = plan(board, facts());
    film.parts.forEach((p, i) => {
      const next = film.parts[i + 1];
      expect((next?.from ?? film.seconds) - p.from).toBeCloseTo(p.length);
      if (p.click !== null) expect(p.click).toBeLessThan(p.length);
      if (p.move !== null) expect(p.words[1]).toBeLessThanOrEqual(p.move);
    });
    expect(film.parts.map((p) => p.turn)).toEqual(['start', 'stay', 'grow', 'grow', 'slide']);
    expect(film.sounds.filter((s) => s.kind === 'click')).toHaveLength(3);
  });

  it('stays in the window while the page is the same', () => {
    const film = plan(
      board,
      facts({ same: () => true, entry: (a) => (a === 'a' ? entry('b') : undefined) }),
    );
    expect(film.parts[2]).toMatchObject({ turn: 'stay', card: true, move: null });
    expect(film.parts[1]!.typing![1]).toBeLessThan(film.parts[1]!.length);
    expect(film.parts[2]!.side).toBe(film.parts[1]!.side);
  });

  it('waits for a clip and for the voice', () => {
    const spoken = structuredClone(board);
    spoken.scenes[2]!.voice = { text: 'x', assetId: crypto.randomUUID(), seconds: 9, from: '' };
    const film = plan(
      spoken,
      facts({ screen: () => ({ width: 1280, height: 800, spot: null, clip: 7 }) }),
    );
    expect(film.parts[1]!.length).toBeGreaterThan(7.7);
    expect(film.parts[2]!.length).toBeGreaterThanOrEqual(9.5);
    expect(film.voices[0]!.at).toBeCloseTo(film.parts[2]!.from + 0.25);
  });

  it('cuts on the beat', () => {
    const beat = { seconds: 0.5, first: 0.1 };
    for (const p of plan(board, facts(), { beat }).parts.slice(1)) {
      const off = ((p.from - beat.first) / beat.seconds) % 1;
      expect(Math.min(off, 1 - off)).toBeLessThan(1e-6);
    }
  });

  it('takes the seconds somebody asked for', () => {
    const fixed = structuredClone(board);
    fixed.scenes[2]!.seconds = 12;
    expect(plan(fixed, facts()).parts[2]!.length).toBeCloseTo(12);
    // But never so few that nothing can be seen.
    fixed.scenes[2]!.seconds = 1;
    expect(plan(fixed, facts()).parts[2]!.length).toBeGreaterThan(1.5);
  });

  it('ends a loop where it began', () => {
    const spoken = structuredClone(board);
    const voice = { text: 'x', assetId: crypto.randomUUID(), seconds: 9, from: '' };
    for (const scene of spoken.scenes) scene.voice = voice;
    const film = plan(spoken, facts(), { loop: true });
    // It is silent, so nothing waits for a voice.
    expect(film.voices).toEqual([]);
    expect(film.seconds).toBe(plan(board, facts(), { loop: true }).seconds);
    const [first, last] = [film.parts[0]!, film.parts.at(-1)!];
    expect(film.parts.every((p) => p.scene.kind === 'screen')).toBe(true);
    expect(last.scene).toBe(first.scene);
    expect(film.from).toBe(TURN);
    expect(last.from).toBeCloseTo(film.seconds);
    expect(first.turn).not.toBe('start');
  });

  it('spreads', () => expect(spread([1, 2, 3, 4, 5, 6, 7], 4)).toEqual([1, 3, 5, 7]));
});

describe('words', () => {
  const measure = (s: string) => s.length * 10;
  const lines = (text: string, width: number) =>
    wrap(wordsOf(text), width, measure, 10).map((l) =>
      l
        .map((w) => (w.glue ? '' : ' ') + w.text)
        .join('')
        .trim(),
    );

  it('colors what stands between stars', () => {
    expect(
      wordsOf('It *takes hours*, or 2 * 3')[0]!.map((w) => [w.text, w.accent, w.glue]),
    ).toEqual([
      ['It', false, false],
      ['takes', true, false],
      ['hours', true, false],
      [',', false, true],
      ['or', false, false],
      ['2', false, false],
      ['*', false, false],
      ['3', false, false],
    ]);
  });
  it('breaks lines, and languages without spaces anywhere', () => {
    expect(lines('one two three', 80)).toEqual(['one two', 'three']);
    expect(lines('一二三四五', 30)).toEqual(['一二三', '四五']);
  });
  it('keeps names of another direction in order', () => {
    expect(together(wordsOf('مع Kliki Pro الآن'))[0]!.map((w) => w.text)).toEqual([
      'مع',
      'Kliki Pro',
      'الآن',
    ]);
  });
});

describe('numbers', () => {
  it.each([
    ['1,242', '1,242', '621'],
    ['$4.8k', '$4.8k', '$2.4k'],
    ['98 %', '98 %', '49 %'],
    ['1.234,50', '1.234,50', '617,25'],
    ['12,000+', '12,000+', '6,000+'],
  ])('%s counts up to itself', (text, all, half) => {
    expect(countAt(countOf(text)!, 1)).toBe(all);
    expect(countAt(countOf(text)!, 0.5)).toBe(half);
  });
  it('leaves other numbers alone', () => {
    expect(countOf('0044 12')).toBeNull();
    expect(countOf('none')).toBeNull();
  });
});

describe('colors', () => {
  it('goes there and back', () => {
    const [l, c, h] = toLch(rgbOf('#176b47'));
    fromLch(l, c, h).forEach((v, i) => expect(v).toBeCloseTo(rgbOf('#176b47')[i]!, 2));
  });
  it.each(['#ff5a1f', '#176b47', '#000000', '#ffffff', '#ffe600', '#1a1aff', '#777777'])(
    'can be read with %s',
    (hex) => {
      for (const kind of ['dark', 'light', 'brand'] as const) {
        const c = colorsFrom(hex, kind);
        expect(contrast(c.text, c.ground), kind).toBeGreaterThan(7);
        expect(contrast(c.accent, c.ground), kind).toBeGreaterThan(4.4);
        expect(contrast(c.onMain, c.main), kind).toBeGreaterThan(3);
      }
    },
  );
});

describe('sound', () => {
  const peak = (s: Float32Array) => s.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  const power = ([l]: Stereo, a: number, b: number) =>
    Math.sqrt(l.slice(a * RATE, b * RATE).reduce((n, v) => n + v * v, 0) / ((b - a) * RATE));

  it.each(['click', 'whoosh', 'type', 'rise', 'count', 'chime'] as const)(
    '%s can be heard, and not too loud',
    (kind) => {
      const wave = effect({ kind, at: 0, seconds: 1 });
      expect(wave.every(Number.isFinite)).toBe(true);
      expect(peak(wave)).toBeGreaterThan(0.08);
      expect(peak(wave)).toBeLessThan(0.75);
      // Nothing clicks at the end.
      expect(Math.abs(wave.at(-1)!)).toBeLessThan(0.02);
    },
  );

  it.each(['calm', 'bright', 'drive'] as const)('%s music has the beat it says', (track) => {
    const made = music(track, 16, 13);
    expect(peak(made[0])).toBeLessThan(1);
    expect(power(made, 6, 8)).toBeGreaterThan(0.02);
    expect(Math.abs(made[0].at(-1)!)).toBeLessThan(0.01);
    if (track === 'calm') return;
    const found = findBeat(made)!;
    const ratio = found.seconds / beatOfTrack(track)!.seconds;
    expect(Math.min(...[0.5, 1, 2].map((r) => Math.abs(ratio - r)))).toBeLessThan(0.02);
  });

  it('finds no beat in silence', () => {
    expect(findBeat([new Float32Array(RATE * 10), new Float32Array(RATE * 10)])).toBeNull();
  });

  it('makes room for the voice', () => {
    const tone = (seconds: number, f: number) =>
      Float32Array.from(
        { length: seconds * RATE },
        (_, i) => Math.sin((i / RATE) * f * 6.283) * 0.2,
      );
    const bed: Stereo = [tone(10, 200), tone(10, 200)];
    const silent: Stereo = [new Float32Array(RATE * 3), new Float32Array(RATE * 3)];
    const out = mixdown({
      seconds: 10,
      effects: [],
      voices: [{ at: 4, sound: silent }],
      clips: [],
      music: bed,
      root: 60,
    });
    expect(power(out, 5, 6)).toBeLessThan(power(out, 2, 3) * 0.4);
    expect(power(out, 9, 10)).toBeGreaterThan(power(out, 2, 3) * 0.8);
  });
});

const card = (name: string, x: number) => ({ k: 1, x, y: 0.2, w: 0.2, h: 0.1, name });
const boardOf = (...scenes: Parameters<typeof newScene>[1][]) => ({
  v: 1 as const,
  style: 'launch' as const,
  look: defaultLook,
  scenes: scenes.map((s) => newScene('screen', s)),
});

describe('cards that step out', () => {
  const cards = [card('Code', 0.1), card('SQL', 0.4), card('API', 0.7)];
  it('come one after the other, the ones that were found or the ones somebody chose', () => {
    const board = boardOf({ step: 'a', shot: 'cards', text: 'Three kinds' });
    const found = plan(board, facts({ cards: () => cards })).parts[0]!;
    expect(found.shot).toBe('cards');
    expect(found.cards!.list).toEqual(cards);
    const { at } = found.cards!;
    expect(at[0]! < at[1]! && at[1]! < at[2]! && at[2]! + 0.95 < found.length).toBe(true);
    const own = boardOf({ step: 'a', shot: 'cards', cards: cards.slice(1) });
    expect(plan(own, facts({ cards: () => cards })).parts[0]!.cards!.list).toHaveLength(2);
    // One card alone is no row.
    const one = boardOf({ step: 'a', shot: 'cards', cards: cards.slice(1, 2) });
    expect(plan(one, facts()).parts[0]!.shot).toBe('whole');
  });

  it('come when the voice says their names, and on the beat of the music', () => {
    const voice = {
      text: 'You can test Code, then SQL, and API.',
      assetId: 'v',
      seconds: 6,
      from: '',
    };
    const spoken = plan(boardOf({ step: 'a', shot: 'cards', cards, voice }), facts()).parts[0]!;
    const { at } = spoken.cards!;
    expect(at[1]! - at[0]!).toBeCloseTo((11 / voice.text.length) * 6, 1);
    const beat = { seconds: 0.5, first: 0.1 };
    const film = plan(boardOf({ step: 'a', shot: 'cards', cards }, { step: 'b' }), facts(), {
      beat,
    });
    for (const p of film.sounds.filter((s) => s.kind === 'pop' || s.kind === 'click')) {
      const beats = (p.at - 0.1) / 0.25;
      expect(Math.abs(beats - Math.round(beats))).toBeLessThan(0.01);
    }
  });

  it('are kept in old storyboards that know nothing of them', () => {
    const { focus: _, cards: __, ...old } = newScene('screen', { step: 'a' });
    const read = Board.parse({ v: 1, style: 'launch', look: defaultLook, scenes: [old] });
    expect(read.scenes[0]).toMatchObject({ focus: null, cards: [] });
  });
});

it('goes to the place somebody chose instead of the hotspot', () => {
  const focus = { k: null, x: 0.5, y: 0.5, w: 0.1, h: 0.1 };
  const none = facts({ screen: () => ({ width: 1280, height: 800, spot: null, clip: 0 }) });
  const film = plan(boardOf({ step: 'a', shot: 'click', focus }, { step: 'b' }), none);
  expect(film.parts[0]).toMatchObject({ shot: 'click', spot: focus });
  // What was clicked grows into the next screen, wherever it was.
  expect(film.parts[1]!.turn).toBe('grow');
});

describe('lists that change', () => {
  const row = (key: string, n: number): Row => ({
    k: n,
    key,
    box: { x: 0, y: n * 50, w: 900, h: 44 },
  });
  it('tells what goes, stays and comes', () => {
    const before = [['a', 'b', 'c', 'd'].map(row)];
    const after = [['b', 'd', 'e'].map(row)];
    const change = changeOf(before, after)!;
    expect(change.going.map((b) => b.y)).toEqual([0, 100]);
    expect(change.staying.map((s) => [s.from.y, s.to.y])).toEqual([
      [50, 0],
      [150, 50],
    ]);
    expect(change.coming.map((b) => b.y)).toEqual([100]);
    expect(changeOf(before, before)).toBeNull();
    expect(changeOf(before, [['x', 'y', 'z'].map(row)])).toBeNull();
  });
});

describe('the check before a video is made', () => {
  const steps = [step('a', { cards: ['One', 'Two'] })];
  const look = (board: Board, words = '') =>
    check(board, plan(board, facts()), { steps, facts: facts(), words: () => words });
  it('finds what somebody would regret, and can put most of it right', () => {
    const board = boardOf({
      step: 'a',
      text: 'Many words that nobody reads in a second',
      seconds: 1,
    });
    const upright = { ...board, look: { ...defaultLook, shape: 'tall' as const } };
    const found = look(upright, 'Write to eva@firma.de\nNo results found');
    expect(found.map((p) => p.kind)).toEqual(['short', 'small', 'private', 'empty', 'noEnd']);
    expect(found[0]!.fix!.scenes[0]!.seconds).toBeNull();
    expect(found[1]!.fix!.scenes[0]!.shot).toBe('lift');
    expect(found[2]!.found).toBe('eva@firma.de');
  });
  it('is quiet about a good one', () => {
    const board = boardOf({ step: 'a', text: 'Fine', shot: 'click' });
    board.scenes.push(newScene('end', { text: 'Try it', button: 'Start' }));
    expect(look(board, 'Write to eva@example.com')).toEqual([]);
  });
});

const voice = (text: string, seconds: number) => ({
  text,
  assetId: '00000000-0000-4000-8000-000000000001',
  seconds,
  from: 'x',
});

describe('subtitles', () => {
  it('are cut at sentences, and never in a word', () => {
    expect(pieces('All orders in one place. Nothing gets lost, ever again.', 30)).toEqual([
      'All orders in one place.',
      'Nothing gets lost, ever again.',
    ]);
    for (const p of pieces('word '.repeat(60), 40)) expect(p.length).toBeLessThanOrEqual(40);
  });
  it('last as long as the voice, and never overlap', () => {
    const board = {
      ...walkthrough(demo([step('a')])),
      scenes: [
        newScene('title', { text: 'A', voice: voice('First this. Then that happens.', 4) }),
        newScene('end', { text: 'B', voice: voice('Bye.', 1) }),
      ],
    };
    const film = plan(board, facts());
    const list = subtitles(film, 20);
    expect(list.map((s) => s.text)).toEqual(['First this.', 'Then that happens.', 'Bye.']);
    expect(list[0]!.from).toBeCloseTo(film.voices[0]!.at);
    expect(list[1]!.to).toBeCloseTo(film.voices[0]!.at + 4);
    expect(list[2]!.from).toBeGreaterThanOrEqual(list[1]!.to);
    expect(srt(list)).toMatch(/^1\n00:00:00,250 --> 00:00:\d\d,\d{3}\nFirst this\.\n/);
    expect(vtt([{ from: 61.5, to: 62, text: 'a --> b' }])).toBe(
      'WEBVTT\n\n00:01:01.500 --> 00:01:02.000\na → b\n',
    );
  });
});

describe('templates', () => {
  it('carry the style and the order, but nothing of the demo', () => {
    const mine = walkthrough(demo([step('a'), step('b')]));
    const logos = newScene('logos', {
      text: 'They use it',
      images: ['00000000-0000-4000-8000-000000000002'],
    });
    const kept = templateOf({
      ...mine,
      look: { ...mine.look, feel: 'bold' },
      samples: {},
      filmed: { a: 'x' },
      scenes: [
        mine.scenes[0]!,
        { ...mine.scenes[1]!, shot: 'build', seconds: 4, voice: voice('Hi', 1) },
        logos,
        mine.scenes.at(-1)!,
      ],
    });
    expect(Board.parse(kept)).toEqual(kept);
    expect(JSON.stringify(kept)).not.toMatch(/Caption of|"a"|filmed|Hi/);
    expect(kept.scenes[2]!.images).toHaveLength(1);

    const other = walkthrough(demo([step('x'), step('y'), step('z')]));
    const made = fromTemplate(kept, other);
    expect(made.look.feel).toBe('bold');
    // Its own words and screens, in the order of the template; what is left comes before the end.
    expect(made.scenes.map((s) => [s.kind, s.step])).toEqual([
      ['title', 'x'],
      ['screen', 'x'],
      ['logos', null],
      ['screen', 'y'],
      ['screen', 'z'],
      ['end', null],
    ]);
    expect(made.scenes[1]).toMatchObject({ text: 'Caption of x', shot: 'build', seconds: 4 });
    expect(new Set(made.scenes.map((s) => s.id)).size).toBe(6);
  });
});

describe('after a screen was recorded again', () => {
  const card = (k: number | null, name: string, x: number) => ({
    k,
    name,
    x,
    y: 0,
    w: 0.2,
    h: 0.2,
  });
  const board = (cards: ReturnType<typeof card>[]) => ({
    ...walkthrough(demo([step('a')])),
    scenes: [newScene('screen', { step: 'a', shot: 'cards', cards, focus: card(5, '', 0.5) })],
  });
  const now = (groups: ReturnType<typeof card>[][]): Found => ({ groups, places: [] });
  it('cards are found again by their name', () => {
    const before = board([card(1, 'Code', 0), card(2, 'SQL', 0.3)]);
    const [scene] = settle(before, () =>
      now([[card(11, 'SQL', 0.1), card(12, 'API', 0.4)]]),
    ).scenes;
    // One that is gone is shown as the place where it was.
    expect(scene!.cards.map((c) => [c.k, c.x])).toEqual([
      [null, 0],
      [11, 0.1],
    ]);
    expect(scene!.focus!.k).toBeNull();
  });
  it('nothing changes where nothing changed', () => {
    const before = { ...board([card(1, 'Code', 0)]) };
    before.scenes[0]!.focus = null;
    expect(settle(before, () => now([[card(1, 'Code', 0.001)]]))).toBe(before);
    expect(settle(before, () => undefined)).toBe(before);
  });
});

describe('scenes without a window', () => {
  it('wait until both screens are chosen, and give every feature time', () => {
    const base = walkthrough(demo([step('a'), step('b')]));
    const features = newScene('features', {
      text: 'Why',
      items: ['One', 'Two', 'Three'].map((name) => ({ name, text: 'Some words about it' })),
    });
    const film = plan(
      {
        ...base,
        scenes: [
          newScene('compare', { step: 'a', other: null }),
          newScene('compare', { step: 'a', other: 'b' }),
          features,
        ],
      },
      facts(),
    );
    expect(film.parts.map((p) => p.scene.kind)).toEqual(['compare', 'features']);
    expect(film.parts[0]!.pair).toEqual(['a', 'b']);
    expect(film.parts[1]!.items).toHaveLength(3);
    expect(film.parts[1]!.length).toBeGreaterThan(film.parts[1]!.items[2]! + 1);
  });
});

it('no word stands alone in the last line of a headline', () => {
  const lines = (make: typeof wrap, text: string, width: number) =>
    make(wordsOf(text), width, (s) => s.length * 10, 10).map((l) => l.map((w) => w.text).join(' '));
  const text = 'WhatsApp templates written by AI';
  expect(lines(wrap, text, 290)).toEqual(['WhatsApp templates written by', 'AI']);
  expect(lines(balanced, text, 290)).toEqual(['WhatsApp templates', 'written by AI']);
  // What fits, or can only be broken, stays as it is.
  expect(lines(balanced, 'All here', 290)).toEqual(['All here']);
  expect(lines(balanced, 'aaaaaaaaaa', 40)).toEqual(lines(wrap, 'aaaaaaaaaa', 40));
});

describe('typing', () => {
  const scene = (step: string, shot: Scene['shot'], more: Partial<Scene> = {}) =>
    newScene('screen', { step, shot, text: 'Say it', ...more });
  const board = (...scenes: Scene[]): Board => ({
    v: 1,
    style: 'launch',
    look: defaultLook,
    scenes,
  });
  const known = facts({ entry: (id) => (id === 'a' ? entry('b') : undefined) });

  it('types and sends in one scene, and what was sent opens the next', () => {
    const film = plan(board(scene('a', 'type'), scene('c', 'whole')), known);
    const [first, second] = film.parts;
    expect(first).toMatchObject({ shot: 'type', last: 'b', pressed: button });
    expect(first!.click).toBeLessThan(first!.typing![0]);
    expect(first!.typing![1]).toBeLessThan(first!.send!.from);
    expect(first!.send!.click).toBeLessThan(first!.length);
    expect(second!.turn).toBe('grow');
    expect(film.sounds.filter((s) => s.kind === 'click')).toHaveLength(2);
  });
  it('leaves the button to the next scene where that clicks it', () => {
    const film = plan(board(scene('a', 'type'), scene('b', 'click')), known);
    expect(film.parts[0]).toMatchObject({ send: null, last: 'b' });
    expect(film.parts[1]!.turn).toBe('stay');
  });
  it('never opens a screen out of a text box', () => {
    const film = plan(board(scene('a', 'click'), scene('c', 'whole')), known);
    expect(film.parts[0]).toMatchObject({ typing: null, pressed: null, last: 'a' });
    expect(film.parts[1]!.turn).toBe('grow');
  });
  it('is quick with long texts, and types what somebody wrote instead', () => {
    const many = facts({ entry: () => entry('b', { letters: 900 }) });
    const [a, b] = plan(board(scene('a', 'type')), many).parts[0]!.typing!;
    expect(b - a).toBeLessThanOrEqual(3);
    const none = facts({ entry: () => entry('b', { letters: 0 }) });
    expect(plan(board(scene('a', 'type')), none).parts[0]!.typing).toBeNull();
    const own = plan(board(scene('a', 'type', { typed: 'Hello' })), none);
    expect(own.parts[0]!.typing).not.toBeNull();
  });
  it('is one scene of a whole demo, unless somebody speaks about the button', () => {
    const types = { to: 'b', known: true };
    const all = (more: Partial<StepAbout> = {}) =>
      walkthrough(demo([step('a', { types }), step('b', more), step('c')]))
        .scenes.filter((s) => s.kind === 'screen')
        .map((s) => [s.step, s.shot]);
    expect(all()).toEqual([
      ['a', 'type'],
      ['c', 'click'],
    ]);
    const voice = { text: 'Send it', assetId: null, seconds: 0, from: '' };
    expect(all({ voice })).toHaveLength(3);
  });
  it('is pointed out where it was left out', () => {
    const left = board(scene('a', 'click'), scene('c', 'whole'), newScene('end', { button: 'x' }));
    const about = { steps: [], facts: known, words: () => '' };
    const found = check(left, plan(left, known), about);
    expect(found.map((p) => p.kind)).toEqual(['typing']);
    const fixed = found[0]!.fix!;
    expect(fixed.scenes[0]!.shot).toBe('type');
    expect(check(fixed, plan(fixed, known), about)).toEqual([]);
  });

  /** A field with blocks for letters. */
  const field = (words: number[][], more?: (x: number, y: number) => boolean) => {
    const [width, height] = [300, 80];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const dot = (x: number, y: number) => data.set([20, 20, 30, 255], (y * width + x) * 4);
    words.forEach((starts, line) => {
      for (const x of starts)
        for (let dy = 0; dy < 14; dy++)
          for (let dx = 0; dx < 3; dx++) dot(x + dx, 16 + line * 24 + dy);
    });
    if (more)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (more(x, y)) dot(x, y);
    return { data, width, height };
  };
  it('finds the lines and letters of what was typed in two pictures', () => {
    const icon = (x: number, y: number) => x > 270 && x < 280 && y > 16 && y < 30;
    const after = field(
      [
        [20, 28, 36, 50, 58],
        [20, 28, 36],
      ],
      icon,
    );
    const found = typedIn(field([], icon), after)!;
    expect(found.lines.map((l) => l.stops.length)).toEqual([5, 3]);
    expect(found.lines[0]!.start).toBe(19);
    const [one, two] = found.lines;
    expect(one!.y + one!.h).toBeLessThanOrEqual(two!.y);
    expect(typedIn(after, after)).toBeNull();
    // A button that is filled now, and words in the middle.
    expect(
      typedIn(
        field([]),
        field([], () => true),
      ),
    ).toBeNull();
    expect(typedIn(field([]), field([[140, 148, 156]]))).toBeNull();
  });
  it('writes line by line', () => {
    const lines = [
      { y: 0, h: 10, start: 5, stops: [10, 20, 30] },
      { y: 12, h: 10, start: 5, stops: [10, 20] },
    ];
    expect(written(lines, 0)).toMatchObject({ shown: [], caret: { x: 5, y: 5 } });
    expect(written(lines, 2).caret.x).toBe(20);
    expect(written(lines, 4)).toMatchObject({
      shown: [{ w: 25 }, { w: 5 }],
      caret: { x: 10, y: 17 },
    });
    const times = rhythm(40);
    expect([times[0], times.at(-1)]).toEqual([0, 1]);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});
