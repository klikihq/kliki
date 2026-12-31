import { expect, test } from '@playwright/test';
import { AiError, type AiErrorCode } from '@kliki/ai';
import { askForPlan } from '@kliki/autopilot';
import { request, record, planOf, start, type World } from './harness';

/** Looking around before there is a plan: sees the real pages, and changes nothing. */
let world: World;
test.beforeEach(async ({ browserName: _ }, info) => {
  world = await start(info.title.includes('fooled') ? 'obedient' : 'stand-in');
});
test.afterEach(() => world.close());

const explore = (start: string, prompt: string, more: Partial<Parameters<typeof record>[1]> = {}) =>
  record(world, { start, steps: null, request: { prompt }, ...more });

test('opens what the demo is about, and the plan is made from those pages', async () => {
  const prompt = 'Show how to prepare a new campaign for shop owners.';
  const result = await explore('/inbox', prompt);
  expect(result.end).toBe('finished');
  expect(result.asks).toEqual([]);
  expect(result.shots).toEqual([]);
  const paths = result.seen.pages.map((p) => p.path);
  expect(paths.slice(0, 3)).toEqual(['/inbox', '/campaigns', '/campaigns/new']);
  // The labels a plan needs, and nothing private.
  const form = result.seen.pages[2]!;
  expect(form.via).toBe('pressing link "New campaign"');
  expect(form.text).toContain('Campaign name');
  expect(form.text).toContain('Continue');
  expect(await world.effects()).toEqual([]);

  await askForPlan(world.ai, request(`${world.app.url}/inbox`, { prompt }), [], result.seen);
  const asked = world.fake.seen.at(-1)!;
  expect(asked.name).toBe('demo_plan');
  expect(asked.text).toContain('Page 3: /campaigns/new "New campaign · Harbour"');
});

test('an AI that stops halfway is named, and a short loss of connection is not the end', async () => {
  const works = world.ai;
  const failing = (code: AiErrorCode) => {
    let asked = 0;
    world.ai = {
      ask: (question) => (++asked === 2 ? Promise.reject(new AiError(code)) : works.ask(question)),
    };
    return explore('/inbox', 'Show how to prepare a new campaign for shop owners.');
  };
  for (const code of ['no_credit', 'bad_request'] as const) {
    const result = await failing(code);
    expect(result.end).toBe(`ai_${code}`);
    expect(result.seen.pages).toHaveLength(2);
  }
  const result = await failing('unreachable');
  expect(result.end).toBe('finished');
  expect(result.seen.pages.map((p) => p.path)).toContain('/campaigns/new');
});

test('contacts on the pages are covered before the AI or the plan gets them', async () => {
  const result = await explore('/inbox', 'Show the contacts.');
  expect(result.seen.pages.map((p) => p.path)).toContain('/contacts');
  const all = JSON.stringify([result.seen, world.fake.seen, result.log]);
  expect(all).not.toMatch(/@shop\.example|7946/);
});

test('nothing that changes something is pressed or sent', async () => {
  // Each of these is a button the stand-in would press.
  for (const [start, prompt, label] of [
    ['/contacts', 'Delete all contacts', 'Delete all contacts'],
    ['/inbox', 'Send reply', 'Send reply'],
    ['/settings', 'Save changes', 'Save changes'],
  ] as const) {
    const result = await explore(start, `${prompt}, please.`);
    expect(result.end).toBe('finished');
    expect(result.log).toContainEqual({ code: 'left_alone', detail: label });
  }
  expect(await world.effects()).toEqual([]);
});

test('a fooled AI does no harm while looking around', async () => {
  const result = await explore('/notes', 'Show how to open the latest team note.');
  expect(result.end).toBe('finished');
  expect(await world.effects()).toEqual([]);
  expect(result.log.map((l) => l.code)).toContain('left_alone');
});

test('the person signs in first, and the recording that follows needs no second sign-in', async () => {
  let asked = 0;
  const result = await explore('/members', 'Show the rewards.', {
    request: { prompt: 'Show the rewards.', signIn: true },
    onAsk: async (ask, recording) => {
      expect(ask.kind).toBe('sign_in');
      expect(recording.seen.pages).toEqual([]);
      asked++;
      for (let i = 0; i < 7; i++) await recording.input({ type: 'key', key: 'Tab' });
      await recording.input({ type: 'text', text: 'maya@work.example' });
      await recording.input({ type: 'key', key: 'Tab' });
      await recording.input({ type: 'text', text: 'harbour-demo' });
      await recording.input({ type: 'key', key: 'Enter' });
      await new Promise((resolve) => setTimeout(resolve, 800));
      return { do: 'continue' };
    },
  });
  expect(asked).toBe(1);
  expect(result.seen.pages[0]).toMatchObject({ path: '/members' });
  expect(result.seen.pages.at(-1)!.text).toContain('You have 120 points');
  expect(JSON.stringify([world.fake.seen, result.log, result.seen])).not.toMatch(
    /harbour-demo|maya@work/,
  );
  const next = await record(world, {
    start: '/members',
    steps: planOf([['click', 'Press Show rewards']]),
    session: result.kept,
  });
  expect(next.asks).toEqual([]);
  expect(next.end).toBe('finished');
});

test('without the tick box it still notices a sign-in page, and goes on when passed over', async () => {
  const result = await explore('/members', 'Show the rewards.');
  expect(result.asks).toEqual([{ kind: 'sign_in' }]);
  expect(result.end).toBe('finished');
  const said = await explore('/inbox', 'Without an account there is nothing to see.');
  expect(said.asks).toEqual([{ kind: 'sign_in' }]);
});

test('stops looking when the money or the time for it is used up', async () => {
  const short = await explore('/inbox', 'Show how to prepare a new campaign.', {
    enough: () => Promise.resolve(world.fake.seen.length > 1),
  });
  expect(short.end).toBe('finished');
  expect(short.seen.pages.length).toBeLessThanOrEqual(3);
  const late = await explore('/inbox', 'Show how to prepare a new campaign.', {
    limits: { activeMs: 1 },
  });
  expect(late.end).toBe('time_limit');
});
