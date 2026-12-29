import { randomUUID } from 'node:crypto';
import { db } from '@kliki/db';
import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import { plainStep, type DemoContent } from '@kliki/schema';
import { defaultLook, newScene, type Board } from '@kliki/studio/board';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import * as env from '@/env';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { saveAiSettings } from './ai';
import { createImageAsset } from './assets';
import { runFileCleanup, UNUSED_GRACE_HOURS } from './cleanup';
import { createDemoFromContent } from './demos';
import { getStorage } from './storage';
import {
  boardFrom,
  changedBoard,
  changeVideo,
  directVideo,
  savedVideos,
  saveVideo,
  videoSound,
} from './storyboard';
import { createWorkspace } from './workspaces';

const sameLook = {
  shape: 'same',
  ground: 'same',
  pace: 'same',
  track: 'same',
  feel: 'same',
} as const;
const fake = await startFakeAi();
setupTempStorage();
beforeEach(async () => {
  await resetDatabase();
  vi.spyOn(env, 'getEnv').mockReturnValue({ ...env.readEnv(), ALLOW_PRIVATE_NETWORK: true });
});
afterAll(() => fake.close());

async function setup() {
  const owner = await makeUser('Owner');
  const { id: workspaceId } = await createWorkspace(owner.id, 'Team');
  const assetId = (await createImageAsset(owner.id, workspaceId, await makePng())).id;
  const hotspot = { x: 10, y: 10, w: 20, h: 10, style: null, side: 'auto' as const };
  const content: DemoContent = {
    title: 'Tour',
    steps: [
      { ...plainStep, id: 'a', assetId, caption: 'See 1,200 orders', hotspot },
      { ...plainStep, id: 'b', assetId, caption: 'Export them' },
    ],
    end: { message: 'Bye', button: null, form: null },
    settings: { autoplay: false, autoplaySeconds: 5, frame: 'none' },
    variables: [],
    language: 'en',
    translations: [],
  };
  const demo = await createDemoFromContent(owner.id, workspaceId, content);
  return { owner, workspaceId, demoId: demo.id, content };
}

/** A recording that nothing else uses. */
async function sound(workspaceId: string, more: object = {}) {
  const id = randomUUID();
  const key = `${workspaceId}/audio/${id}.wav`;
  await getStorage().put(key, Buffer.from('RIFF'), { contentType: 'audio/wav' });
  await db.asset.create({
    data: {
      id,
      workspaceId,
      key,
      kind: 'audio',
      mime: 'audio/wav',
      bytes: 4,
      width: 0,
      height: 0,
      ...more,
    },
  });
  return id;
}
const board = (assetId: string | null = null): Board => ({
  v: 1,
  style: 'walkthrough',
  look: defaultLook,
  scenes: [newScene('title', { text: 'Hi', voice: { text: 'Hi', assetId, seconds: 1, from: '' } })],
});

it('keeps one storyboard for each language, and notices when somebody else saved', async () => {
  const { owner, demoId } = await setup();
  expect(await saveVideo(owner.id, demoId, { language: '', version: 0, board: board() })).toEqual({
    version: 1,
  });
  await saveVideo(owner.id, demoId, { language: 'de', version: 0, board: board() });
  expect(await saveVideo(owner.id, demoId, { language: '', version: 1, board: board() })).toEqual({
    version: 2,
  });
  for (const version of [0, 1])
    await expect(
      saveVideo(owner.id, demoId, { language: '', version, board: board() }),
    ).rejects.toMatchObject({ key: 'video.errors.changed' });
  const { videos } = await savedVideos(owner.id, demoId);
  expect(Object.entries(videos).map(([l, v]) => [l, v.version])).toEqual(
    expect.arrayContaining([
      ['', 2],
      ['de', 1],
    ]),
  );
});

it('is only for people who may edit the demo', async () => {
  const { owner, demoId, workspaceId } = await setup();
  const stranger = await makeUser('Stranger');
  const viewer = await makeUser('Viewer');
  await db.member.create({ data: { userId: viewer.id, workspaceId, role: 'viewer' } });
  const id = await sound(workspaceId);
  for (const person of [stranger, viewer]) {
    await expect(savedVideos(person.id, demoId)).rejects.toThrow();
    await expect(
      saveVideo(person.id, demoId, { language: '', version: 0, board: board() }),
    ).rejects.toThrow();
    await expect(videoSound(person.id, demoId, id)).rejects.toThrow();
    await expect(directVideo(person.id, demoId, {})).rejects.toThrow();
  }
  expect((await videoSound(owner.id, demoId, id)).toString()).toBe('RIFF');
});

it('uses only recordings of the workspace that were not taken back', async () => {
  const { owner, demoId, workspaceId } = await setup();
  const other = await createWorkspace(owner.id, 'Other');
  const foreign = await sound(other.id);
  await expect(
    saveVideo(owner.id, demoId, { language: '', version: 0, board: board(foreign) }),
  ).rejects.toMatchObject({ key: 'demoErrors.foreignAsset' });
  await expect(videoSound(owner.id, demoId, foreign)).rejects.toThrow();
  const silenced = await sound(workspaceId, { silencedAt: new Date() });
  await expect(videoSound(owner.id, demoId, silenced)).rejects.toThrow();
  await saveVideo(owner.id, demoId, { language: '', version: 0, board: board(silenced) });
  expect((await savedVideos(owner.id, demoId)).sounds).toEqual({});
});

it('keeps the recordings of a video when unused files are removed', async () => {
  const { owner, demoId, workspaceId } = await setup();
  const [used, unused] = [await sound(workspaceId), await sound(workspaceId)];
  await saveVideo(owner.id, demoId, { language: '', version: 0, board: board(used) });
  const now = Date.now();
  await runFileCleanup(new Date(now));
  await runFileCleanup(new Date(now + (UNUSED_GRACE_HOURS + 1) * 3_600_000));
  expect(await db.asset.count({ where: { id: used } })).toBe(1);
  expect(await db.asset.count({ where: { id: unused } })).toBe(0);
});

it('asks AI for a storyboard and records what it cost', async () => {
  const { owner, demoId, workspaceId } = await setup();
  await saveAiSettings(owner.id, workspaceId, {
    provider: 'openai',
    baseUrl: fake.url,
    model: 'stand-in',
    key: FAKE_KEY,
    inputPrice: 1,
    outputPrice: 5,
    monthlyLimit: 5,
    recordingLimit: 1,
  });
  const { board: made } = await directVideo(owner.id, demoId, {
    language: '',
    seconds: 25,
    instruction: 'For shops',
    look: { ...defaultLook, shape: 'tall' },
  });
  expect(made).toMatchObject({ style: 'launch', look: { shape: 'tall' } });
  expect(made.scenes.map((s) => s.kind)).toEqual(['title', 'screen', 'screen', 'end']);
  expect(fake.seen.at(-1)).toMatchObject({ name: 'storyboard', images: 2 });
  expect(fake.seen.at(-1)!.text).toContain('For shops');
  const { board: shorter } = await changeVideo(owner.id, demoId, {
    language: '',
    instruction: 'Remove the second scene',
    board: made,
    scene: null,
  });
  expect(shorter.scenes.map((s) => s.id)).toEqual([0, 2, 3].map((i) => made.scenes[i]!.id));
  const usage = await db.aiUsage.findMany({ where: { workspaceId } });
  expect(usage.map((u) => u.purpose)).toEqual(['video', 'video']);
  // Nothing is saved until a person does.
  expect((await savedVideos(owner.id, demoId)).videos).toEqual({});
});

it('drops what AI made up', async () => {
  const { content } = await setup();
  const about = { screen: true, chapter: false, heading: '', caption: '', page: false };
  const tile = (name: string) => ({ k: 1, x: 0, y: 0, w: 0.1, h: 0.1, name });
  const group = [tile('Code'), tile('SQL'), tile('API')];
  const seen = content.steps.map((step, i) => ({
    groups: i ? [group] : [],
    parts: [],
    step,
    number: i + 1,
    words: '',
    about: { ...about, id: step.id, spot: i === 0, clicked: i === 0 },
  }));
  const scene = {
    kind: 'screen' as const,
    step: 1,
    other: 0,
    shot: 'click' as const,
    parts: [],
    text: 'Fine',
    number: '',
    items: [],
    voice: '',
  };
  const {
    board: made,
    openings,
    missing,
  } = boardFrom(
    {
      look: { ...sameLook, feel: 'bold' },
      openings: [
        { text: 'Save 90% of your time', voice: '*Loved* by 500 teams' },
        { text: 'Orders, sorted', voice: '*Loved* by 500 teams' },
      ],
      scenes: [
        { ...scene, number: '1,200', text: 'orders at a glance' },
        // Twice the same, a step that isn't there, and a shot that isn't possible.
        scene,
        { ...scene, step: 9 },
        {
          ...scene,
          step: 2,
          shot: 'cards',
          number: '1,300',
          text: 'Hi {{name}}',
          parts: ['sql', 'Code', 'Java'],
        },
        { ...scene, kind: 'compare', other: 2, items: [{ name: 'Before', text: '' }] },
        { ...scene, kind: 'features', items: [{ name: 'One', text: '99% faster' }] },
      ],
      missing: [' Pipeline '],
      end: { text: 'x'.repeat(200), voice: 'Try *it*.' },
    },
    content,
    seen,
    defaultLook,
  );
  expect(made.scenes).toMatchObject([
    { text: 'Orders, sorted', voice: null },
    { step: 'a', number: '1,200', text: 'orders at a glance', shot: 'click' },
    {
      step: 'b',
      number: '',
      text: 'Export them',
      shot: 'cards',
      cards: [{ name: 'SQL' }, { name: 'Code' }],
    },
    { kind: 'compare', step: 'a', other: 'b', items: [{ name: 'Before' }] },
    { text: 'Tour', voice: { text: 'Try it.', assetId: null } },
  ]);
  expect(made.look.feel).toBe('bold');
  expect(openings).toHaveLength(1);
  expect(missing).toEqual(['Java', 'Pipeline']);

  // Typing takes the next step along, so that one isn't shown again.
  const typing = seen.map((x, i) => ({
    ...x,
    about: { ...x.about, ...(i ? {} : { types: { to: 'b', known: true } }) },
  }));
  const plain = { ...scene, text: 'Say it' };
  const answer = {
    look: sameLook,
    openings: [],
    scenes: [
      { ...plain, shot: 'type' as const },
      { ...plain, step: 2, shot: 'whole' as const },
    ],
    missing: [],
    end: { text: 'Go', voice: '' },
  };
  const shots = (list: typeof seen) =>
    boardFrom(answer, content, list, defaultLook).board.scenes.flatMap((s) =>
      s.kind === 'screen' ? [[s.step, s.shot]] : [],
    );
  expect(shots(typing)).toEqual([['a', 'type']]);
  expect(shots(seen)).toHaveLength(2);
});

it('changes only what was asked for', async () => {
  const { content } = await setup();
  const seen = content.steps.map((step, i) => ({
    step,
    number: i + 1,
    words: '',
    groups: [],
    parts: [{ k: 4, x: 0.1, y: 0.2, w: 0.1, h: 0.1, name: 'Export button' }],
    about: {
      id: step.id,
      screen: true,
      chapter: false,
      heading: '',
      caption: '',
      page: false,
      spot: i === 0,
      clicked: i === 0,
    },
  }));
  const spoken = { text: 'All orders.', assetId: randomUUID(), seconds: 2, from: 'x' };
  const now: Board = {
    v: 1,
    style: 'launch',
    look: defaultLook,
    scenes: [
      newScene('title', { id: 't', text: 'Saves 40 hours', note: 'For {{name}}' }),
      newScene('screen', { id: 'one', step: 'a', shot: 'click', text: 'Orders', voice: spoken }),
      newScene('quote', { id: 'q', text: 'Great', images: [randomUUID()] }),
      newScene('end', { id: 'e', text: 'Bye', button: 'Go' }),
    ],
  };
  const wish = {
    keep: false,
    kind: 'screen' as const,
    step: 0,
    other: 0,
    shot: 'whole' as const,
    parts: [],
    text: '',
    number: '',
    items: [],
    note: '',
    button: '',
    seconds: 0,
    voice: '',
  };
  const answer = {
    look: { ...sameLook, pace: 'quick' as const },
    scenes: [
      { ...wish, id: 't', kind: 'title' as const, text: '40 hours back', note: 'For {{name}}' },
      {
        ...wish,
        id: 'one',
        step: 2,
        shot: 'lift' as const,
        parts: ['Export'],
        text: 'Out in 9000 ways',
        voice: 'All orders.',
      },
      { ...wish, id: 'q', kind: 'quote' as const, text: 'Really great' },
      { ...wish, id: 'e', keep: true },
      // Nobody said this.
      { ...wish, id: '', kind: 'quote' as const, text: 'Best tool ever' },
    ],
    missing: [],
  };
  const { board: all } = changedBoard(answer, now, content, seen, null);
  expect(all.look.pace).toBe('quick');
  expect(all.scenes).toHaveLength(4);
  expect(all.scenes).toMatchObject([
    { id: 't', text: '40 hours back', note: 'For {{name}}' },
    // A number from nowhere, so the old words stay. The recording of the same words does too.
    { id: 'one', step: 'b', shot: 'lift', focus: { k: 4 }, text: 'Orders', voice: spoken },
    // What a customer said isn't rewritten.
    { id: 'q', kind: 'quote', text: 'Great', images: now.scenes[2]!.images },
    now.scenes[3]!,
  ]);
  const { board: single } = changedBoard(answer, now, content, seen, 'one');
  expect(single.look).toEqual(now.look);
  expect(
    single.scenes
      .filter((s, i) => JSON.stringify(s) !== JSON.stringify(now.scenes[i]))
      .map((s) => s.id),
  ).toEqual(['one']);
});
