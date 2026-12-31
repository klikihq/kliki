import { randomUUID } from 'node:crypto';
import { db } from '@kliki/db';
import {
  captionText,
  docFromUpdate,
  readSteps,
  setHotspot,
  setPageEdits,
  updateText,
  Y,
} from '@kliki/doc';
import { textsOf, type CapturedNode } from '@kliki/page';
import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import type { RecordedStep } from '@kliki/schema';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import * as env from '@/env';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import {
  aiFor,
  AiSettingsInput,
  aiSummary,
  getAiSettings,
  OverBudget,
  removeAiSettings,
  saveAiSettings,
} from './ai';
import { applyDocUpdate, readDocState } from './demos';
import { pageOf } from './page-assets';
import {
  answerQuestions,
  applyRun,
  approveRun,
  cleanRuns,
  compareRun,
  createRun,
  deleteSession,
  discardRun,
  exploreAgain,
  getRun,
  listOpenRuns,
  listSessions,
  makeDemo,
  runState,
  startAgain,
} from './prompt-recording';
import { addRecordedPage, addRecordedStep, startRecording } from './recorder';
import { seal } from './secrets';
import { createWorkspace, removeMember } from './workspaces';

/** What the stand-in for a browser finds. The real one is tested in e2e/recording. */
const site = vi.hoisted(() => ({
  end: 'finished',
  signedIn: false,
  /** The options of every browser that was started. */
  started: [] as { plan: unknown; session: unknown; sites?: string[] }[],
}));
vi.mock('@kliki/autopilot', async (original) => ({
  ...(await original<object>()),
  openBrowser: () => Promise.resolve({ close: () => Promise.resolve() }),
  sharedProxy: () => Promise.resolve({ port: 1 }),
  Recording: class {
    seen = {
      pages: [{ path: '/reports', title: 'Reports', via: 'the start page', text: 'tab "Revenue"' }],
      notes: [],
    };
    kept = site.signedIn ? { cookies: [], origins: [] } : null;
    signedIn = site.signedIn;
    allowedSites = ['127.0.0.1:4300', 'app.example.com'];
    constructor(options: (typeof site.started)[number]) {
      site.started.push(options);
    }
    run = () => Promise.resolve(site.end);
    stop = () => undefined;
  },
}));

setupTempStorage();
const fake = await startFakeAi();
afterAll(() => fake.close());
beforeEach(async () => {
  Object.assign(site, { end: 'finished', signedIn: false, started: [] });
  await resetDatabase();
  vi.spyOn(env, 'getEnv').mockReturnValue({ ...env.readEnv(), ALLOW_PRIVATE_NETWORK: true });
});

const settings = {
  provider: 'openai' as const,
  baseUrl: fake.url,
  model: 'stand-in',
  key: FAKE_KEY,
  inputPrice: 4,
  outputPrice: 20,
  monthlyLimit: 10,
  recordingLimit: 1,
};
const request = {
  url: 'http://127.0.0.1:4300/inbox',
  prompt: 'Show where to find the revenue for this month in the reports.',
  audience: '',
  language: 'English',
  screen: 'desktop' as const,
  maxSteps: 10,
  signIn: false,
  hideWords: [],
};

async function setup() {
  const owner = await makeUser('Owner');
  const editor = await makeUser('Editor');
  const { id } = await createWorkspace(owner.id, 'Team');
  await db.member.create({ data: { workspaceId: id, userId: editor.id, role: 'editor' } });
  await saveAiSettings(owner.id, id, settings);
  return { owner, editor, id };
}

/** Looks around and waits for what comes of it. */
async function planned(...input: Parameters<typeof createRun>) {
  const runId = await createRun(...input);
  await lookedAround(runId);
  return runId;
}
const lookedAround = (runId: string) =>
  vi.waitFor(async () =>
    expect((await db.recordingRun.findUniqueOrThrow({ where: { id: runId } })).status).not.toBe(
      'exploring',
    ),
  );

/** As if a browser had recorded these. */
async function recorded(
  userId: string,
  workspaceId: string,
  runId: string,
  keys: string[],
  more: (key: string) => Partial<RecordedStep> = () => ({}),
) {
  const actor = { userId, deviceId: null };
  await startRecording(actor, { id: runId, workspaceId, title: 'Tour' });
  for (const [index, key] of keys.entries())
    await addRecordedStep(
      actor,
      runId,
      {
        id: randomUUID(),
        index,
        action: 'click',
        click: { x: 50, y: 50 },
        box: { x: 40 + index, y: 40, w: 20, h: 10 },
        label: 'Go',
        role: 'button',
        pageTitle: '',
        viewport: { width: 1280, height: 800, scale: 2 },
        caption: `Step ${key}`,
        uncertain: false,
        ...more(key),
      },
      await makePng(),
      key,
    );
  await db.recordingRun.update({
    where: { id: runId },
    data: { status: 'ended', endReason: 'stopped', approvedAt: new Date() },
  });
}

describe('AI settings', () => {
  it('checks them first, encrypts the key and never gives it back', async () => {
    const { owner, id } = await setup();
    const row = await db.aiSettings.findUniqueOrThrow({ where: { workspaceId: id } });
    expect(row.key).not.toContain(FAKE_KEY);
    expect(JSON.stringify(await getAiSettings(owner.id, id))).not.toContain(FAKE_KEY);
    expect(row.keyHint).toBe('-key');

    await expect(saveAiSettings(owner.id, id, { ...settings, key: 'wrong' })).rejects.toThrow(
      'ai.errors.badKey',
    );
    await expect(saveAiSettings(owner.id, id, { ...settings, model: 'x' })).rejects.toThrow(
      'ai.errors.badModel',
    );
    // An empty field keeps the saved key.
    await saveAiSettings(owner.id, id, { ...settings, key: '', monthlyLimit: 5 });
    expect((await aiSummary(id))?.monthlyLimit).toBe(5);
    const log = await db.auditLog.findMany({ where: { action: 'ai.update' } });
    expect(JSON.stringify(log)).not.toContain(FAKE_KEY);
  });

  it('refuses prices that would make the limits count too little', () => {
    const wrong = (values: object) =>
      AiSettingsInput.safeParse({ ...settings, ...values }).error?.issues.map((i) => i.path[0]);
    expect(wrong({})).toBeUndefined();
    expect(wrong({ inputPrice: '0' })).toEqual(['inputPrice']);
    expect(wrong({ inputPrice: '' })).toEqual(['inputPrice']);
    expect(wrong({ outputPrice: 0 })).toEqual(['outputPrice']);
    // Your own server may be free. Anthropic never is.
    const free = { inputPrice: 0, outputPrice: 0 };
    expect(wrong(free)).toBeUndefined();
    for (const paid of [
      { provider: 'anthropic', baseUrl: '' },
      { provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
    ])
      expect(wrong({ ...free, ...paid })).toEqual(['inputPrice', 'outputPrice']);
  });

  it('names the provider pages are sent to, and wants a key for it', async () => {
    const { owner, id } = await setup();
    const at = (baseUrl: string) =>
      db.aiSettings.update({ where: { workspaceId: id }, data: { baseUrl } });
    await at('https://generativelanguage.googleapis.com/v1beta/openai');
    expect((await aiSummary(id))?.recipient).toBe('Google (Gemini)');
    await at('https://ai.example.com/v1');
    expect((await aiSummary(id))?.recipient).toBe('ai.example.com');
    await expect(
      saveAiSettings(owner.id, id, { ...settings, key: '', baseUrl: 'https://api.mistral.ai/v1' }),
    ).rejects.toThrow('ai.errors.keyMissing');
  });

  it('never sends a saved key to another address', async () => {
    const { owner, id } = await setup();
    const other = await startFakeAi();
    try {
      await expect(
        saveAiSettings(owner.id, id, { ...settings, key: '', baseUrl: other.url }),
      ).rejects.toThrow('ai.errors.badKey');
    } finally {
      await other.close();
    }
  });

  it('is for admins only', async () => {
    const { editor, id } = await setup();
    await expect(saveAiSettings(editor.id, id, settings)).rejects.toThrow('forbidden');
    await expect(getAiSettings(editor.id, id)).rejects.toThrow('forbidden');
    await expect(removeAiSettings(editor.id, id)).rejects.toThrow('forbidden');
  });

  it('refuses private addresses unless the server allows them', async () => {
    const { owner, id } = await setup();
    vi.spyOn(env, 'getEnv').mockReturnValue({ ...env.readEnv(), ALLOW_PRIVATE_NETWORK: false });
    await expect(saveAiSettings(owner.id, id, settings)).rejects.toThrow('ai.errors.badAddress');
    await expect(createRun(owner.id, id, request)).rejects.toThrow('recordings.errors.badAddress');
  });

  it('stops asking when the month or the recording is used up', async () => {
    const { owner, id } = await setup();
    const question = {
      name: 'x',
      system: '',
      parts: [{ type: 'text' as const, text: 'x' }],
      schema: z.object({ ok: z.boolean() }),
    };
    const runId = randomUUID();
    const ai = await aiFor(id, { userId: owner.id, purpose: 'record', runId });
    await ai.ask(question);
    const [usage] = await db.aiUsage.findMany();
    // 1000 tokens in at $4 and 100 out at $20 per million.
    expect(usage?.costMicros).toBe(6000n);
    await db.aiSettings.update({ where: { workspaceId: id }, data: { recordingLimit: 0.005 } });
    await expect(ai.ask(question)).rejects.toMatchObject({ which: 'recording' });
    await db.aiSettings.update({ where: { workspaceId: id }, data: { monthlyLimit: 0.005 } });
    const failed = await ai.ask(question).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(OverBudget);
    expect(failed).toMatchObject({ which: 'month' });
    expect(await db.aiUsage.count()).toBe(1);
  });
});

describe('plans', () => {
  it('makes a plan that only its author can see', async () => {
    const { owner, editor, id } = await setup();
    const runId = await planned(editor.id, id, request);
    const run = await getRun(editor.id, runId);
    expect(run.status).toBe('review');
    expect(run.plan?.steps.map((s) => s.kind)).toEqual(['click', 'click', 'show']);
    expect(run.plan?.steps.every((s) => !s.allowed)).toBe(true);
    // Not even the workspace's owner.
    for (const work of [getRun, runState, discardRun, makeDemo])
      await expect(work(owner.id, runId)).rejects.toThrow('not_found');
    await expect(approveRun(owner.id, runId, run.plan!)).rejects.toThrow('not_found');
    expect(await listOpenRuns(owner.id, id)).toEqual([]);
    expect(await listOpenRuns(editor.id, id)).toHaveLength(1);
  });

  it('is refused to viewers, and to editors who were removed', async () => {
    const { owner, editor, id } = await setup();
    const runId = await planned(editor.id, id, request);
    const member = await db.member.findFirstOrThrow({ where: { userId: editor.id } });
    await db.member.update({ where: { id: member.id }, data: { role: 'viewer' } });
    await expect(createRun(editor.id, id, request)).rejects.toThrow('forbidden');
    await expect(runState(editor.id, runId)).rejects.toThrow('forbidden');
    await removeMember(owner.id, id, member.id);
    await expect(runState(editor.id, runId)).rejects.toThrow('not_found');
  });

  it('asks at most two questions, then plans', async () => {
    const { editor, id } = await setup();
    const runId = await planned(editor.id, id, { ...request, prompt: 'Show me something' });
    expect((await getRun(editor.id, runId)).questions).toHaveLength(2);
    await answerQuestions(editor.id, runId, ['Reports', '']);
    const run = await getRun(editor.id, runId);
    expect(run.status).toBe('review');
    expect(run.plan?.steps.length).toBeGreaterThan(0);
    expect(fake.seen.at(-1)?.text).toContain('Answer: Decide for me.');
  });
});

describe('looking around first', () => {
  it('makes the plan from the pages that were seen', async () => {
    const { editor, id } = await setup();
    const runId = await planned(editor.id, id, request);
    expect(site.started).toMatchObject([{ plan: null }]);
    const asked = fake.seen.at(-1)!;
    expect(asked.name).toBe('demo_plan');
    expect(asked.text).toContain('Page 1: /reports "Reports"');
    expect(asked.text).toContain('tab "Revenue"');
    expect((await getRun(editor.id, runId)).seen).toEqual([{ path: '/reports', title: 'Reports' }]);
  });

  it('keeps a sign-in for the recording, in memory only', async () => {
    const { editor, id } = await setup();
    site.signedIn = true;
    const runId = await planned(editor.id, id, request);
    const run = await getRun(editor.id, runId);
    expect(run).toMatchObject({ staysSignedIn: true, hasSession: false });
    // Known from now on, so "Record again" asks for it at the start.
    expect(run.request.signIn).toBe(true);
    expect(await db.browserSession.count()).toBe(0);
    await approveRun(editor.id, runId, run.plan!);
    expect(site.started.at(-1)).toMatchObject({
      session: { cookies: [] },
      sites: ['127.0.0.1:4300', 'app.example.com'],
    });
    await vi.waitFor(async () =>
      expect((await getRun(editor.id, runId)).staysSignedIn).toBe(false),
    );
  });

  it('says why there is no plan, and can try again', async () => {
    const { editor, id } = await setup();
    site.end = 'cant_open';
    const runId = await planned(editor.id, id, request);
    expect(await runState(editor.id, runId)).toMatchObject({
      status: 'ended',
      endReason: 'cant_open',
    });
    site.end = 'finished';
    await exploreAgain(editor.id, runId);
    await lookedAround(runId);
    expect((await getRun(editor.id, runId)).status).toBe('review');
  });

  it('names the reason when the AI refuses to make the plan', async () => {
    const { editor, id } = await setup();
    const real = await db.aiSettings.findUniqueOrThrow({ where: { workspaceId: id } });
    await db.aiSettings.update({ where: { workspaceId: id }, data: { key: null } });
    const runId = await planned(editor.id, id, request);
    expect(await runState(editor.id, runId)).toMatchObject({
      status: 'ended',
      endReason: 'ai_bad_key',
    });
    await db.aiSettings.update({ where: { workspaceId: id }, data: { key: real.key } });
  });

  it('is over when its server stopped', async () => {
    const { editor, id } = await setup();
    const runId = await planned(editor.id, id, request);
    await db.recordingRun.update({
      where: { id: runId },
      data: { status: 'exploring', heartbeatAt: new Date(Date.now() - 120_000) },
    });
    expect((await runState(editor.id, runId)).status).toBe('ended');
  });
});

describe('after a recording', () => {
  it('keeps the steps when the server stopped, and makes a draft when asked', async () => {
    const { editor, id } = await setup();
    const runId = await planned(editor.id, id, request);
    await recorded(editor.id, id, runId, ['s1.0', 's2.0']);
    await db.recordingRun.update({
      where: { id: runId },
      data: { status: 'active', heartbeatAt: new Date(Date.now() - 120_000), endReason: null },
    });
    const state = await runState(editor.id, runId);
    expect(state).toMatchObject({ status: 'ended', endReason: 'server_stopped', recorded: 2 });
    const demoId = await makeDemo(editor.id, runId);
    expect(await makeDemo(editor.id, runId)).toBe(demoId);
    const demo = await db.demo.findUniqueOrThrow({ where: { id: demoId } });
    expect(demo).toMatchObject({ stepCount: 2, publishedVersionId: null });
    await expect(discardRun(editor.id, runId)).rejects.toThrow('not_found');
  });

  it('replaces saved pages too, and keeps the changes made in them', async () => {
    const { owner, id } = await setup();
    const actor = { userId: owner.id, deviceId: null };
    const addPage = async (runId: string, name: string, note: string) => {
      let n = 10;
      const el = (tagName: string, ...childNodes: CapturedNode[]): CapturedNode => ({
        type: 2,
        id: ++n,
        tagName,
        attributes: {},
        childNodes,
      });
      const text = (textContent: string): CapturedNode => ({ type: 3, id: ++n, textContent });
      const body = el(
        'body',
        ...(note ? [el('p', text(note))] : []),
        el('h1', text('Hello Dana')),
        el('button', text(name)),
      );
      const { id: stepId } = await db.recordingStep.findFirstOrThrow({
        where: { recordingId: runId },
      });
      await addRecordedPage(actor, runId, stepId, {
        page: { type: 0, id: 1, childNodes: [el('html', body)] },
        width: 1280,
        height: 800,
        scroll: [0, 0],
        quirks: false,
        clicked: body.childNodes!.at(-1)!.id,
        files: {},
      });
    };
    const steps = async (demoId: string) =>
      readSteps(docFromUpdate(await readDocState(owner.id, demoId)));

    const first = await planned(owner.id, id, request);
    await recorded(owner.id, id, first, ['s1.0']);
    await addPage(first, 'Go', '');
    const demoId = await makeDemo(owner.id, first);
    const [step] = await steps(demoId);
    const texts = textsOf(await pageOf(id, step!.page!.assetId));
    const of = (words: string) => texts.find((t) => t.text === words)!.k;
    expect(step!.hotspot?.k).toBe(of('Go'));
    const doc = docFromUpdate(await readDocState(owner.id, demoId));
    const state = Y.encodeStateVector(doc);
    setPageEdits(doc, step!.id, [
      { type: 'text', k: of('Hello Dana'), n: 0, text: 'Hello Sam' },
      { type: 'text', k: of('Go'), n: 0, text: 'Start' },
    ]);
    await applyDocUpdate(owner.id, demoId, Y.encodeStateAsUpdate(doc, state), null);

    // The page has a new line above, and the button says something else now.
    const { runId } = await startAgain(owner.id, demoId);
    await recorded(owner.id, id, runId, ['s1.0']);
    await addPage(runId, 'Continue', 'News');
    expect((await compareRun(owner.id, runId)).steps[0]).toMatchObject({ edited: true });
    await applyRun(owner.id, runId, [step!.id]);
    const [after] = await steps(demoId);
    expect(after!.page!.assetId).not.toBe(step!.page!.assetId);
    const fresh = textsOf(await pageOf(id, after!.page!.assetId));
    expect(after!.page!.edits).toEqual([
      { type: 'text', k: fresh.find((t) => t.text === 'Hello Dana')!.k, n: 0, text: 'Hello Sam' },
    ]);
    expect(after!.hotspot?.k).toBe(fresh.find((t) => t.text === 'Continue')!.k);
  });

  it('adds highlights to steps that pointed at nothing, but never over what people did', async () => {
    const { owner, id } = await setup();
    const steps = async (demoId: string) =>
      readSteps(docFromUpdate(await readDocState(owner.id, demoId)));
    const shown = (box: RecordedStep['box'], caption: string) => () =>
      ({ action: 'manual', click: null, box, caption }) as const;
    const keys = ['s1.0', 's2.0', 's3.0'];
    const first = await planned(owner.id, id, request);
    await recorded(owner.id, id, first, keys, shown(null, ''));
    const demoId = await makeDemo(owner.id, first);
    const before = await steps(demoId);
    expect(before.map((s) => s.hotspot)).toEqual([null, null, null]);
    // Someone wrote a caption for step 2.
    const doc = docFromUpdate(await readDocState(owner.id, demoId));
    const state = Y.encodeStateVector(doc);
    updateText(captionText(doc, before[1]!.id)!, 'My own words');
    await applyDocUpdate(owner.id, demoId, Y.encodeStateAsUpdate(doc, state), null);

    const box = { x: 20, y: 30, w: 40, h: 50 };
    const { runId } = await startAgain(owner.id, demoId);
    await recorded(owner.id, id, runId, keys, shown(box, 'Hot leads stand out'));
    expect((await compareRun(owner.id, runId)).steps.map((s) => s.highlight)).toEqual([
      { caption: 'Hot leads stand out' },
      { caption: null },
      { caption: 'Hot leads stand out' },
    ]);
    await applyRun(owner.id, runId, [before[0]!.id, before[1]!.id]);
    const after = await steps(demoId);
    expect(after.map((s) => s.hotspot?.style)).toEqual(['spotlight', 'spotlight', undefined]);
    expect(after[0]!.hotspot).toMatchObject(box);
    expect(after.map((s) => s.caption)).toEqual(['Hot leads stand out', 'My own words', '']);

    // Taken away by hand, it stays away the next time.
    const now = docFromUpdate(await readDocState(owner.id, demoId));
    const then = Y.encodeStateVector(now);
    setHotspot(now, before[0]!.id, null);
    await applyDocUpdate(owner.id, demoId, Y.encodeStateAsUpdate(now, then), null);
    const again = await startAgain(owner.id, demoId);
    await recorded(owner.id, id, again.runId, keys, shown(box, 'Other words'));
    expect((await compareRun(owner.id, again.runId)).steps[0]!.highlight).toBeNull();
    await applyRun(owner.id, again.runId, [before[0]!.id]);
    expect((await steps(demoId))[0]).toMatchObject({
      hotspot: null,
      caption: 'Hot leads stand out',
    });
  });

  it('replaces only the chosen pictures and leaves the rest of the demo alone', async () => {
    const { owner, editor, id } = await setup();
    const first = await planned(editor.id, id, request);
    await recorded(editor.id, id, first, ['s1.0', 's2.0', 's3.0']);
    const demoId = await makeDemo(editor.id, first);
    const before = readSteps(docFromUpdate(await readDocState(editor.id, demoId)));
    // Another editor can do it too: the plan belongs to the demo.
    const { runId } = await startAgain(owner.id, demoId);
    expect((await getRun(owner.id, runId)).plan?.steps).toHaveLength(3);
    await recorded(owner.id, id, runId, ['s2.0', 's1.0']);

    const compared = await compareRun(owner.id, runId);
    expect(compared.steps.map((s) => !!s.after)).toEqual([true, true, false]);
    expect(compared.steps.some((s) => s.edited)).toBe(false);
    expect(await applyRun(owner.id, runId, [before[1]!.id, before[2]!.id])).toEqual({
      demoId,
      count: 1,
    });
    const after = readSteps(docFromUpdate(await readDocState(editor.id, demoId)));
    expect(after.map((s) => s.caption)).toEqual(before.map((s) => s.caption));
    expect(after.map((s, i) => s.assetId === before[i]!.assetId)).toEqual([true, false, true]);
    expect(after[1]!.hotspot?.x).not.toBe(before[1]!.hotspot?.x);
    expect(await db.recordingRun.count({ where: { id: runId } })).toBe(0);
    // Next time that picture doesn't count as changed by hand.
    const again = await startAgain(owner.id, demoId);
    await recorded(owner.id, id, again.runId, ['s2.0']);
    expect((await compareRun(owner.id, again.runId)).steps[1]).toMatchObject({ edited: false });
  });
});

describe('saved sign-ins', () => {
  it('belong to one person and go when they expire or leave', async () => {
    const { owner, editor, id } = await setup();
    const save = (site: string, days: number) =>
      db.browserSession.create({
        data: {
          workspaceId: id,
          userId: editor.id,
          site,
          state: seal('browser-session', '{"cookies":[]}'),
          expiresAt: new Date(Date.now() + days * 86_400_000),
        },
      });
    const row = await save('app.example.com', 1);
    await save('old.example.com', -1);
    expect(row.state).not.toContain('cookies');
    expect(await listSessions(owner.id, id)).toEqual([]);
    expect((await listSessions(editor.id, id)).map((s) => s.site)).toEqual(['app.example.com']);
    await expect(deleteSession(owner.id, row.id)).rejects.toThrow('not_found');
    await cleanRuns();
    expect(await db.browserSession.count()).toBe(1);
    const member = await db.member.findFirstOrThrow({ where: { userId: editor.id } });
    await removeMember(owner.id, id, member.id);
    expect(await db.browserSession.count()).toBe(0);
  });
});
