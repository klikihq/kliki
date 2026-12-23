import { expect, test } from '@playwright/test';
import type { Recording, SavedSession } from '@kliki/autopilot';
import { planOf, record, start, type World } from './harness';

let world: World;
test.beforeEach(async () => {
  world = await start();
});
test.afterEach(() => world.close());

/** Where a field or button is, in percent, read from the AI-free live view of the page. */
async function press(recording: Recording, x: number, y: number) {
  await recording.input({ type: 'click', x, y });
}

test('the person signs in, and the AI never sees it', async () => {
  let saved: SavedSession | null = null;
  const signIn = async (recording: Recording) => {
    expect(recording.mode).toBe('takeover');
    await recording.input({ type: 'key', key: 'Tab' });
    for (let i = 0; i < 6; i++) await recording.input({ type: 'key', key: 'Tab' });
    await recording.input({ type: 'text', text: 'maya@work.example' });
    await recording.input({ type: 'key', key: 'Tab' });
    await recording.input({ type: 'text', text: 'harbour-demo' });
    await recording.input({ type: 'key', key: 'Enter' });
    await new Promise((resolve) => setTimeout(resolve, 800));
    saved = await recording.session();
  };
  const steps = planOf([
    ['click', 'Press Show rewards'],
    ['show', 'Show the points'],
  ]);
  const first = await record(world, {
    start: '/members',
    steps,
    onAsk: async (ask, recording) => {
      expect(ask).toEqual({ kind: 'sign_in' });
      await signIn(recording);
      return { do: 'continue' };
    },
  });
  expect(first.end).toBe('finished');
  expect(first.lastScreen).toContain('You have 120 points');
  expect(first.asks).toHaveLength(1);
  // No picture and no question to the AI while the sign-in page was open.
  expect(first.shots).toHaveLength(2);
  const everything = JSON.stringify([world.fake.seen, first.log, first.shots.map((s) => s.step)]);
  expect(everything).not.toMatch(/harbour-demo|maya@work/);

  // The saved sign-in works for the next recording.
  const session = saved as unknown as SavedSession;
  expect(session.cookies.map((c) => c.name)).toEqual(['member']);
  const second = await record(world, { start: '/members', steps, session });
  expect(second.asks).toEqual([]);
  expect(second.end).toBe('finished');
});

test('when stuck it retries once, then the person corrects the step', async () => {
  const result = await record(world, {
    start: '/campaigns',
    steps: planOf([['click', 'Press Export to spreadsheet']]),
    onAsk: () => ({ do: 'retry', text: 'Open Autumn sale' }),
  });
  expect(result.log.filter((l) => l.code === 'retrying')).toHaveLength(1);
  expect(result.asks).toEqual([
    {
      kind: 'stuck',
      step: 'Press Export to spreadsheet',
      expected: 'Press Export to spreadsheet',
      found: 'Nothing on the page has that name.',
    },
  ]);
  expect(result.end).toBe('finished');
  expect(result.lastScreen).toContain('Our autumn sale is on');
});

test('the person does a step by hand, and it is recorded like the others', async () => {
  const result = await record(world, {
    start: '/reports',
    steps: planOf([
      ['click', 'Press the secret button'],
      ['show', 'Show it'],
    ]),
    onAsk: async (_ask, recording) => {
      recording.takeOver();
      expect(recording.mode).toBe('takeover');
      // The Revenue tab.
      await press(recording, 27.5, 21.5);
      return { do: 'continue' };
    },
  });
  expect(result.end).toBe('finished');
  expect(result.lastScreen).toContain('Revenue this month');
  expect(result.shots[0]!.step).toMatchObject({ action: 'click', label: 'Revenue', role: 'tab' });
  expect(result.shots[0]!.planKey).toBe('s1.0');
});

test('pause, resume and stop; finished steps are kept', async () => {
  let paused = false;
  const result = await record(world, {
    start: '/inbox',
    steps: planOf([
      ['click', 'Open the Reports page'],
      ['click', 'Open the Revenue tab'],
      ['click', 'Open the Contacts page'],
    ]),
    onStep: (shot, recording) => {
      if (shot.planKey === 's1.0') {
        recording.pause();
        setTimeout(() => {
          paused = recording.mode === 'paused';
          recording.resume();
        }, 2500);
      }
      if (shot.planKey === 's2.0') recording.stop();
    },
  });
  expect(paused).toBe(true);
  expect(result.end).toBe('stopped');
  expect(result.shots.map((s) => s.planKey)).toEqual(['s1.0', 's2.0']);
});

test('limits end a recording and keep what is done', async () => {
  const steps = planOf([
    ['click', 'Open the Reports page'],
    ['click', 'Open the Revenue tab'],
  ]);
  const time = await record(world, { start: '/inbox', steps, limits: { activeMs: 1 } });
  expect(time.end).toBe('time_limit');
  const waiting = await record(world, {
    start: '/inbox',
    steps: planOf([['click', 'Press Send reply']]),
    onAsk: () => null,
    limits: { waitMs: 300 },
  });
  expect(waiting.end).toBe('waited_too_long');
  expect(await world.effects()).toEqual([]);
});
