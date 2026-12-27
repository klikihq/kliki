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
  type StepAbout,
} from './board';
import { colorsFrom, contrast, fromLch, rgbOf, toLch } from './colors';
import { countAt, countOf } from './layout';
import { beatOfTrack, effect, findBeat, mixdown, music, RATE, type Stereo } from './sound';
import { plan, TURN, type Facts } from './timing';
import { together, wordsOf, wrap } from './words';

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
  typed: () => 0,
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
      ['screen', 'b', 'whole'],
      ['end', null, 'whole'],
    ]);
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
    const film = plan(board, facts({ same: () => true, typed: (a) => (a === 'a' ? 12 : 0) }));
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
