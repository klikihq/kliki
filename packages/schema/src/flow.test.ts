import { describe, expect, it } from 'vitest';
import {
  defaultTheme,
  emptyContent,
  flowMap,
  flowProblems,
  Hotspot,
  plainStep,
  PublishableContent,
  readDemoFile,
  Theme,
  waysOn,
  type Choice,
  type Step,
  type Target,
} from './index';

const asset = '3f0c1a52-6f0e-4a35-9d0e-3b1f0a4f2c11';
const step = (id: string, more: Partial<Step> = {}): Step => ({
  ...plainStep,
  id,
  assetId: asset,
  ...more,
});
const to = (id: string): Target => ({ to: 'step', step: id });
const choice = (id: string, target: Target | null, text = id): Choice => ({ id, text, target });
const problems = (...steps: Step[]) => flowProblems({ steps }).map((p) => `${p.stepId}:${p.code}`);

describe('the way through a demo', () => {
  it('has nothing to say about steps that follow each other', () => {
    expect(problems()).toEqual([]);
    expect(problems(step('a'), step('b'))).toEqual([]);
  });

  it('allows loops that can be left', () => {
    expect(
      problems(step('a'), step('b', { choices: [choice('again', to('a')), choice('on', null)] })),
    ).toEqual([]);
  });

  it('finds steps nobody can reach', () => {
    expect(problems(step('a', { next: to('c') }), step('b'), step('c'))).toEqual(['b:unreachable']);
  });

  it('finds steps from which the end cannot be reached', () => {
    expect(
      problems(
        step('a', { choices: [choice('x', to('b')), choice('y', to('c'))] }),
        step('b', { next: to('b') }),
        step('c'),
      ),
    ).toEqual(['b:dead_end']);
    expect(problems(step('a'), step('b', { next: to('a') }))).toEqual(['a:dead_end', 'b:dead_end']);
  });

  it('counts a hotspot beside choices as a way on', () => {
    const hotspot = { x: 1, y: 1, w: 5, h: 5, style: null, side: 'auto' as const };
    const choices = [choice('x', { to: 'end' })];
    expect(problems(step('a', { choices }), step('b'))).toEqual(['b:unreachable']);
    expect(problems(step('a', { choices, hotspot }), step('b'))).toEqual([]);
  });

  it('refuses to publish what is broken, and only that', () => {
    const content = (...steps: Step[]) => ({ ...emptyContent('t'), steps });
    const ok = (...steps: Step[]) => PublishableContent.safeParse(content(...steps)).success;
    expect(ok(step('a', { next: to('gone') }))).toBe(false);
    expect(ok(step('a', { choices: [choice('x', null, ' ')] }))).toBe(false);
    expect(ok(step('a', { next: { to: 'url', url: 'http://example.com' } }))).toBe(false);
    expect(ok(step('a', { next: { to: 'demo', demo: '' } }))).toBe(false);
    expect(ok(step('a', { next: { to: 'url', url: 'https://example.com' } }))).toBe(true);
    // A warning only.
    expect(ok(step('a', { next: { to: 'end' } }), step('b'))).toBe(true);
  });

  it('needs a picture for every step except a chapter', () => {
    const content = (s: Step) => ({ ...emptyContent('t'), steps: [s] });
    expect(PublishableContent.safeParse(content(step('a', { assetId: null }))).success).toBe(false);
    expect(
      PublishableContent.safeParse(content(step('a', { assetId: null, kind: 'chapter' }))).success,
    ).toBe(true);
  });

  it('still reads files made before branches existed', () => {
    const file = readDemoFile({
      kind: 'interactive-demo',
      version: 2,
      exportedAt: '2026-12-24T00:00:00.000Z',
      demo: {
        title: 'Old',
        steps: [
          {
            id: 'a',
            kind: 'image',
            assetId: asset,
            caption: 'Hi',
            hotspot: null,
            buttonText: null,
          },
        ],
        end: { message: '', button: null },
        settings: { autoplay: false, autoplaySeconds: 5 },
      },
      theme: { color: '#ff5a1f', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
      images: { [asset]: { type: 'image/png', width: 10, height: 10, data: 'AAAA' } },
    });
    expect(file.demo.steps[0]).toMatchObject({ next: null, choices: [], heading: '' });
  });

  it('still reads voiceovers made before text could be spoken', () => {
    const file = readDemoFile({
      kind: 'interactive-demo',
      version: 5,
      exportedAt: '2026-12-24T00:00:00.000Z',
      demo: {
        ...emptyContent('Old'),
        steps: [step('a', { voice: { assetId: asset, seconds: 2, text: 'Hi' } as Step['voice'] })],
      },
      theme: { color: '#ff5a1f', font: 'system', radius: 12, hotspotStyle: 'pulse', logo: null },
      images: { [asset]: { type: 'image/png', width: 10, height: 10, data: 'AAAA' } },
      audio: { [asset]: { type: 'audio/wav', seconds: 2, data: 'AAAA' } },
    });
    expect(file.demo.steps[0]!.voice).toEqual({
      assetId: asset,
      seconds: 2,
      text: 'Hi',
      cues: [],
      from: null,
      langs: {},
    });
  });
});

describe('spotlight', () => {
  const light = { x: 1, y: 1, w: 9, h: 9, style: 'spotlight', side: 'auto' } as const;
  it('is no way on beside choices, unlike a hotspot', () => {
    const ways = (hotspot: Step['hotspot']) =>
      waysOn(step('a', { hotspot, choices: [choice('x', to('b'))] })).length;
    expect(ways({ ...light, style: null })).toBe(ways(light) + 1);
    expect(ways(light)).toBe(ways(null));
  });

  it('is for single steps, never the style of a whole workspace', () => {
    expect(Hotspot.safeParse(light).success).toBe(true);
    expect(Theme.safeParse({ ...defaultTheme, hotspotStyle: 'spotlight' }).success).toBe(false);
  });
});

describe('the map', () => {
  it('joins ordinary steps into one box and draws branches from it', () => {
    const map = flowMap({
      steps: [
        step('a'),
        step('b'),
        step('c', {
          choices: [
            choice('sales', to('f')),
            choice('support', null),
            choice('site', { to: 'url', url: 'https://example.com' }),
          ],
        }),
        step('d'),
        step('e', { next: { to: 'end' } }),
        step('f'),
        step('g', { next: to('g') }),
        step('h'),
      ],
    });
    expect(map.nodes.map((n) => [n.id, n.steps.length, n.column, n.unreachable])).toEqual([
      ['a', 3, 0, false],
      ['d', 2, 1, false],
      ['f', 1, 1, false],
      ['g', 1, 2, false],
      ['h', 1, 0, true],
      ['away:0', 0, 1, false],
      ['end', 0, 2, false],
    ]);
    expect(map.edges).toContainEqual({ from: 'a', to: 'f', choices: ['sales'] });
    expect(map.edges).toContainEqual({ from: 'g', to: 'g', choices: [] });
    // No two boxes in one place.
    expect(new Set(map.nodes.map((n) => `${n.column},${n.row}`)).size).toBe(map.nodes.length);
  });

  it('is empty for an empty demo and quick for the largest', () => {
    expect(flowMap({ steps: [] }).nodes).toEqual([]);
    const steps = Array.from({ length: 300 }, (_, i) =>
      step(`s${i}`, { choices: [choice('x', to(`s${(i * 7) % 300}`)), choice('y', null)] }),
    );
    const start = performance.now();
    expect(flowMap({ steps }).nodes.length).toBeGreaterThan(200);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
