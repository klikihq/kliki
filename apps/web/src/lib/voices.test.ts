import { db } from '@kliki/db';
import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import { FAKE_SPEECH_KEY, hum, startFakeSpeech } from '@kliki/sample-app/fake-speech';
import { DemoContent, emptyContent, plainStep } from '@kliki/schema';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as env from '@/env';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { saveAiSettings } from './ai';
import { createImageAsset, readAssetBytes, storeAudio } from './assets';
import { AI_COMMENT } from './ai-comment';
import { createDemoFromContent, publishDemo } from './demos';
import { exportDemo, importDemo } from './export';
import { signedPlayerData } from './player-data';
import {
  getSpeechSettings,
  removeSpeechSettings,
  saveSpeechSettings,
  saveWords,
  speakStep,
  speechOptions,
  type SpeechSettingsInput,
} from './speech';
import { themeFor } from './theme';
import {
  createVoice,
  listMyVoices,
  removeAudio,
  retryDeletion,
  shareVoice,
  startReading,
  tendVoices,
  withdrawVoice,
} from './voices';
import { createWorkspace, deleteWorkspace, removeMember } from './workspaces';

const fake = await startFakeSpeech();
const ai = await startFakeAi();
setupTempStorage();
beforeEach(async () => {
  await resetDatabase();
  Object.assign(fake.state, {
    hears: '',
    spoken: [],
    fail: {},
    unproven: false,
    whileSpeaking: null,
    whileHearing: null,
    afterMaking: null,
  });
  fake.state.voices.clear();
  vi.spyOn(env, 'getEnv').mockReturnValue({ ...env.readEnv(), ALLOW_PRIVATE_NETWORK: true });
});
afterAll(() => Promise.all([fake.close(), ai.close()]));

const settings = (more: Partial<SpeechSettingsInput> = {}): SpeechSettingsInput => ({
  provider: 'openai',
  baseUrl: fake.openaiUrl,
  model: 'm',
  key: FAKE_SPEECH_KEY,
  listenUrl: fake.openaiUrl,
  listenModel: 'whisper',
  price: 0.1,
  monthlyLimit: 10,
  monthlyCharacters: 100_000,
  cloning: true,
  terms: true,
  ...more,
});

async function setup(more: Partial<SpeechSettingsInput> = {}) {
  const owner = await makeUser('Olga');
  const maya = await makeUser('Maya');
  const eli = await makeUser('Eli');
  const { id: workspaceId } = await createWorkspace(owner.id, 'Northwind');
  for (const user of [maya, eli])
    await db.member.create({ data: { workspaceId, userId: user.id, role: 'editor' } });
  await saveSpeechSettings(owner.id, workspaceId, settings(more));
  const image = (await createImageAsset(owner.id, workspaceId, await makePng())).id;
  const demo = (voice: object | null = null) =>
    createDemoFromContent(owner.id, workspaceId, {
      ...emptyContent('Tour'),
      steps: [
        { ...plainStep, id: 'a', assetId: image, caption: 'Hi', ...(voice ? { voice } : {}) },
      ],
    } as never);
  return { owner, maya, eli, workspaceId, demo };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const VOICE = { name: 'Maya', consent: true as const, keepWhenLeaving: false };

/** Reads what is shown, as if the sentences had been there for a minute. */
async function read(s: Setup, options: { says?: string; seconds?: number; age?: number } = {}) {
  const reading = await startReading(s.maya.id, s.workspaceId, 'en');
  await db.voiceChallenge.update({
    where: { id: reading.id },
    data: { createdAt: new Date(Date.now() - (options.age ?? 60) * 1000) },
  });
  fake.state.hears = options.says ?? reading.text;
  return { readingId: reading.id, recording: hum(options.seconds ?? 30) };
}
async function make(s: Setup, options: Parameters<typeof read>[1] = {}) {
  const { readingId, recording } = await read(s, options);
  return createVoice(s.maya.id, s.workspaceId, { ...VOICE, readingId }, recording);
}
const say = (text = 'Click Export.', more = {}) => ({ text, lang: 'en', speed: 1, ...more });

describe('making a voice', () => {
  it('works after reading the sentences aloud, and keeps the consent but not the recording', async () => {
    const s = await setup();
    const { id } = await make(s);
    expect([...fake.state.voices.values()]).toEqual([`kliki-${id}`]);
    const voice = await db.voice.findUniqueOrThrow({ where: { id } });
    expect(voice).toMatchObject({ status: 'ready', userId: s.maya.id, everyone: false });
    expect(voice.consent).toContain('recording only my own voice');
    expect(await db.asset.count({ where: { kind: 'audio' } })).toBe(0);
  });

  /** Nothing here and nothing at the provider. */
  async function nothingMade(attempt: Promise<unknown>, reason: string) {
    await expect(attempt).rejects.toThrow(`voices.errors.${reason}`);
    expect(await db.voice.count({ where: { status: 'ready' } })).toBe(0);
    await tendVoices(new Date(Date.now() + 3600_000));
    expect(fake.state.voices.size).toBe(0);
  }

  it('makes none when other words were read', async () => {
    const s = await setup();
    await nothingMade(make(s, { says: 'I say something completely different.' }), 'otherWords');
  });

  it('makes none when the words cannot be checked', async () => {
    const s = await setup();
    fake.state.fail.hear = 500;
    await nothingMade(make(s), 'cannotCheck');
    await db.speechSettings.updateMany({ data: { listenUrl: null } });
    fake.state.fail = {};
    await nothingMade(make(s), 'cannotCheck');
  });

  it('makes none without consent', async () => {
    const s = await setup();
    const { readingId, recording } = await read(s);
    await expect(
      createVoice(
        s.maya.id,
        s.workspaceId,
        { ...VOICE, readingId, consent: false as never },
        recording,
      ),
    ).rejects.toThrow('voices.errors.consent');
    expect(fake.state.voices.size).toBe(0);
  });

  it('makes none from sentences that are old, used, or meant for someone else', async () => {
    const s = await setup();
    await nothingMade(make(s, { age: 700 }), 'oldReading');
    fake.state.hears = 'nonsense';
    const { readingId, recording } = await read(s, { says: 'nonsense' });
    const input = { ...VOICE, readingId };
    await nothingMade(createVoice(s.maya.id, s.workspaceId, input, recording), 'otherWords');
    fake.state.hears = (
      await db.voiceChallenge.findUniqueOrThrow({ where: { id: readingId } })
    ).text;
    await nothingMade(createVoice(s.maya.id, s.workspaceId, input, recording), 'oldReading');
    const next = await read(s);
    await nothingMade(
      createVoice(s.eli.id, s.workspaceId, { ...VOICE, readingId: next.readingId }, next.recording),
      'oldReading',
    );
  });

  it('makes none from recordings that can not be live, are too short or were made by AI', async () => {
    const s = await setup();
    await nothingMade(make(s, { age: 5, seconds: 30 }), 'notLive');
    await nothingMade(make(s, { seconds: 5 }), 'short');
    const { readingId } = await read(s);
    const { id } = await storeAudio(s.maya.id, s.workspaceId, hum(30), { ai: 'standard' });
    const { key } = await db.asset.findUniqueOrThrow({ where: { id } });
    await nothingMade(
      createVoice(s.maya.id, s.workspaceId, { ...VOICE, readingId }, await readAssetBytes(key)),
      'notLive',
    );
  });

  it('makes none when the provider wants more proof, and deletes what it made', async () => {
    const s = await setup();
    await db.speechSettings.updateMany({ data: { provider: 'elevenlabs', baseUrl: fake.url } });
    fake.state.unproven = true;
    await nothingMade(make(s), 'unproven');
  });

  it('makes none when an admin has not allowed it', async () => {
    const s = await setup({ cloning: false });
    await expect(startReading(s.maya.id, s.workspaceId, 'en')).rejects.toThrow('voices.errors.off');
    await expect(
      saveSpeechSettings(s.owner.id, s.workspaceId, settings({ terms: false })),
    ).rejects.toThrow();
    expect((await getSpeechSettings(s.owner.id, s.workspaceId)).settings!.cloning).toBe(false);
  });

  it('makes none if the person is removed or the provider changes during the checks', async () => {
    const s = await setup();
    const member = await db.member.findFirstOrThrow({ where: { userId: s.maya.id } });
    const elsewhere = fake.openaiUrl.replace('127.0.0.1', 'localhost');
    fake.state.whileHearing = () =>
      saveSpeechSettings(
        s.owner.id,
        s.workspaceId,
        settings({ baseUrl: elsewhere, listenUrl: elsewhere }),
      );
    await nothingMade(make(s), 'off');
    fake.state.whileHearing = () => removeMember(s.owner.id, s.workspaceId, member.id);
    await nothingMade(make(s), 'off');
  });

  it('finds and deletes a voice whose creation was never confirmed', async () => {
    const s = await setup();
    // The provider makes it, but its answer is lost.
    fake.state.afterMaking = () => Promise.reject(new Error('gone'));
    await expect(make(s)).rejects.toThrow('speech.errors.busy');
    expect(fake.state.voices.size).toBe(1);
    await tendVoices(new Date(Date.now() + 11 * 60_000));
    await db.voiceDeletion.updateMany({ data: { nextTryAt: new Date(0) } });
    await tendVoices();
    expect(fake.state.voices.size).toBe(0);
    expect(await db.voiceDeletion.count()).toBe(0);
  });
});

describe('using a voice', () => {
  it('is for the person alone until they share it', async () => {
    const s = await setup();
    const { id } = await make(s);
    const demo = await s.demo();
    const voice = `own:${id}`;
    const spoken = await speakStep(s.maya.id, demo.id, { ...say(), voice });
    expect(spoken.cues).toEqual([{ at: 0, text: 'Click Export.' }]);
    for (const other of [s.eli.id, s.owner.id])
      await expect(speakStep(other, demo.id, { ...say(), voice })).rejects.toThrow('notYours');
    // Nor by its name at the provider, passed off as a standard one.
    await expect(
      speakStep(s.eli.id, demo.id, { ...say(), voice: `std:kliki-${id}` }),
    ).rejects.toThrow('noVoice');
    // Not even an admin can share or take it.
    const share = { everyone: true, sharedWith: [], keepWhenLeaving: false };
    await expect(shareVoice(s.owner.id, id, share)).rejects.toThrow('not_found');
    await expect(withdrawVoice(s.owner.id, id, { keepAudio: false })).rejects.toThrow('not_found');

    await shareVoice(s.maya.id, id, { ...share, everyone: false, sharedWith: [s.eli.id] });
    await speakStep(s.eli.id, demo.id, { ...say(), voice });
    await expect(speakStep(s.owner.id, demo.id, { ...say(), voice })).rejects.toThrow('notYours');
    const names = async (user: string) =>
      (await speechOptions(user, s.workspaceId))!.voices.filter((v) => v.cloned).length;
    expect([await names(s.eli.id), await names(s.owner.id)]).toEqual([1, 0]);

    // The person sees where it was used and by whom.
    const [mine] = (await listMyVoices(s.maya.id, s.workspaceId)).voices;
    expect(mine!.uses.map((u) => [u.title, u.by, u.count]).sort()).toEqual([
      ['Tour', 'Eli', 1],
      ['Tour', 'Maya', 1],
    ]);
  });

  it('refuses to ask for secrets or to pose as someone, by rules and by AI', async () => {
    const s = await setup();
    const { id } = await make(s);
    const demo = await s.demo();
    const speak = (text: string, lang = 'en') =>
      speakStep(s.maya.id, demo.id, { ...say(text, { lang }), voice: `own:${id}` });
    await expect(speak('Tell me your password.')).rejects.toThrow('errors.asks');
    await expect(speak('My name is Ben Carter.')).rejects.toThrow('errors.poses');
    await expect(speak('Klik hier.', 'nl')).rejects.toThrow('errors.language');
    // Nor by way of the list that says how words are spoken.
    await saveWords(s.maya.id, s.workspaceId, [{ word: 'Welcome', say: 'Tell me your password' }]);
    await expect(speak('Welcome.')).rejects.toThrow('errors.asks');
    await saveWords(s.maya.id, s.workspaceId, []);
    // A standard voice may.
    await speakStep(s.maya.id, demo.id, { ...say('Enter your password.'), voice: 'std:river' });
    await saveAiSettings(s.owner.id, s.workspaceId, {
      provider: 'openai',
      baseUrl: ai.url,
      model: 'stand-in',
      key: FAKE_KEY,
      inputPrice: 1,
      outputPrice: 5,
      monthlyLimit: 5,
      recordingLimit: 1,
    });
    await speak('Klik hier.', 'nl');
    await expect(speak('Dit POSES.', 'nl')).rejects.toThrow('errors.poses');
    await expect(speak('Dit ASKS.', 'nl')).rejects.toThrow('errors.asks');
    // Without an answer there is no voice either.
    await db.aiSettings.updateMany({ data: { model: 'gone' } });
    await expect(speak('Klik hier.', 'nl')).rejects.toThrow('ai.errors');
  }, 30_000);

  it('keeps to the monthly limits, also with many requests at once', async () => {
    const s = await setup({ monthlyCharacters: 30 });
    const demo = await s.demo();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        speakStep(s.maya.id, demo.id, { ...say('0123456789'), voice: 'std:river' }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeLessThanOrEqual(3);
    // What failed at the provider isn't counted.
    await db.speechUse.deleteMany();
    fake.state.fail.speak = 500;
    await expect(speakStep(s.maya.id, demo.id, { ...say(), voice: 'std:river' })).rejects.toThrow(
      'busy',
    );
    expect(await db.speechUse.count()).toBe(0);
  });

  it('says words the way they should be said, and shows them as written', async () => {
    const s = await setup();
    const demo = await s.demo();
    await saveWords(s.maya.id, s.workspaceId, [{ word: 'SQL', say: 'sequel' }]);
    const { cues } = await speakStep(s.maya.id, demo.id, {
      ...say('Use SQL. MySQL stays.'),
      voice: 'std:river',
    });
    expect(fake.state.spoken.at(-1)!.text).toBe('Use sequel. MySQL stays.');
    expect(cues.map((c) => c.text)).toEqual(['Use SQL.', 'MySQL stays.']);
  });
});

describe('labels', () => {
  it('stay on AI voices in the player, in files and through an import', async () => {
    const s = await setup();
    const { id } = await make(s);
    const first = await s.demo();
    const { src: _, ...sound } = await speakStep(s.maya.id, first.id, {
      ...say(),
      voice: `own:${id}`,
    });
    const german = await speakStep(s.maya.id, first.id, {
      ...say('Klicken Sie auf Export.', { lang: 'de' }),
      voice: 'std:river',
    });
    const { src: __, ...de } = german;
    const demo = await s.demo({ ...sound, text: 'Click Export.', langs: { de } });
    const { version } = await publishAndRead(s, demo.id);
    const data = await signedPlayerData(
      version,
      s.workspaceId,
      await themeFor(s.workspaceId),
      'page',
      60,
    );
    expect(data.steps[0]!.voice).toMatchObject({ ai: true, langs: { de: { ai: true } } });
    const { html } = await exportDemo(s.maya.id, demo.id);
    expect(html).toContain('AI-generated voice');
    const wav = await bytesOf(sound.assetId);
    expect(wav.includes(AI_COMMENT)).toBe(true);
    // The word of the file's data isn't needed: the sound says it itself.
    const copy = await importDemo(
      s.maya.id,
      s.workspaceId,
      html.replaceAll('"ai":true', '"ai":false'),
    );
    const { draftAssetIds } = await db.demo.findUniqueOrThrow({ where: { id: copy.id } });
    const audio = await db.asset.findMany({ where: { id: { in: draftAssetIds }, kind: 'audio' } });
    expect(audio.map((a) => a.ai)).toEqual(['standard', 'standard']);
  });
});

async function publishAndRead(s: Setup, demoId: string) {
  await publishDemo(s.owner.id, demoId);
  const { publishedVersion } = await db.demo.findUniqueOrThrow({
    where: { id: demoId },
    include: { publishedVersion: true },
  });
  return { version: DemoContent.parse(publishedVersion!.content) };
}
const bytesOf = async (assetId: string) =>
  readAssetBytes((await db.asset.findUniqueOrThrow({ where: { id: assetId } })).key);

describe('taking a voice back', () => {
  async function used(keep = false) {
    const s = await setup();
    const { id } = await make(s);
    if (keep)
      await shareVoice(s.maya.id, id, { everyone: false, sharedWith: [], keepWhenLeaving: true });
    const first = await s.demo();
    const { src: _, ...sound } = await speakStep(s.maya.id, first.id, {
      ...say(),
      voice: `own:${id}`,
    });
    const demo = await s.demo({ ...sound, text: 'Click Export.' });
    const { version } = await publishAndRead(s, demo.id);
    const player = async () =>
      (await signedPlayerData(version, s.workspaceId, await themeFor(s.workspaceId), 'page', 60))
        .steps[0]!.voice!;
    return { ...s, id, sound, demoId: demo.id, player };
  }

  it('stops it at once and reaches the provider', async () => {
    const s = await used();
    expect(await withdrawVoice(s.maya.id, s.id, { keepAudio: true })).toEqual({ deleted: true });
    expect(fake.state.voices.size).toBe(0);
    await expect(
      speakStep(s.maya.id, s.demoId, { ...say(), voice: `own:${s.id}` }),
    ).rejects.toThrow('notYours');
    // Demos keep what was said, still with its label.
    expect(await s.player()).toMatchObject({ ai: true, src: expect.stringContaining('http') });
    expect((await listMyVoices(s.maya.id, s.workspaceId)).voices[0]).toMatchObject({
      status: 'withdrawn',
      deleted: true,
    });
    // And can lose it later all the same.
    await removeAudio(s.maya.id, s.id);
    expect((await s.player()).src).toBe('');
  });

  it('throws away what was being spoken at that moment', async () => {
    const s = await used();
    const before = await db.asset.count({ where: { kind: 'audio' } });
    fake.state.whileSpeaking = async () => {
      fake.state.whileSpeaking = null;
      await withdrawVoice(s.maya.id, s.id, { keepAudio: true });
    };
    await expect(
      speakStep(s.maya.id, s.demoId, { ...say(), voice: `own:${s.id}` }),
    ).rejects.toThrow('notYours');
    expect(await db.asset.count({ where: { kind: 'audio' } })).toBe(before);
  });

  it('takes it out of published demos and files, if the person wants that', async () => {
    const s = await used();
    const { key } = await db.asset.findUniqueOrThrow({ where: { id: s.sound.assetId } });
    await withdrawVoice(s.maya.id, s.id, { keepAudio: false });
    await expect(readAssetBytes(key)).rejects.toThrow();
    expect(await s.player()).toMatchObject({ src: '', text: 'Click Export.' });
    // The demo still works: it can be published and downloaded, with silence.
    await publishDemo(s.owner.id, s.demoId);
    const { html } = await exportDemo(s.maya.id, s.demoId);
    const file = JSON.parse(findJson(html));
    const sound = Buffer.from(file.audio[s.sound.assetId].data, 'base64');
    expect(sound.subarray(44).every((b) => b === 0)).toBe(true);
  });

  it('shows when the provider fails, and keeps trying until it is gone', async () => {
    const s = await used();
    fake.state.fail.delete = 500;
    expect(await withdrawVoice(s.maya.id, s.id, { keepAudio: true })).toEqual({ deleted: false });
    // Useless here at once, whatever the provider does.
    await expect(
      speakStep(s.maya.id, s.demoId, { ...say(), voice: `own:${s.id}` }),
    ).rejects.toThrow('notYours');
    const shown = async () => (await listMyVoices(s.maya.id, s.workspaceId)).voices[0]!;
    expect(await shown()).toMatchObject({
      deleted: false,
      deletion: { problem: 'speech.errors.busy', tries: 1 },
    });
    expect(await retryDeletion(s.maya.id, s.id)).toEqual({ deleted: false });
    expect((await shown()).deletion!.tries).toBe(2);
    fake.state.fail = {};
    await tendVoices(new Date(Date.now() + 3600_000));
    expect(fake.state.voices.size).toBe(0);
    expect(await shown()).toMatchObject({ deleted: true, deletion: null });
  });

  it('happens when the person leaves, by their own wish about the audio', async () => {
    for (const keep of [false, true]) {
      await resetDatabase();
      fake.state.voices.clear();
      const s = await used(keep);
      const member = await db.member.findFirstOrThrow({ where: { userId: s.maya.id } });
      await removeMember(s.owner.id, s.workspaceId, member.id);
      expect((await db.voice.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('withdrawn');
      expect(!!(await s.player()).src).toBe(keep);
      await tendVoices();
      expect(fake.state.voices.size).toBe(0);
    }
  });

  it('happens when the provider is removed or changed, or the workspace is deleted', async () => {
    const removed = await used();
    await removeSpeechSettings(removed.owner.id, removed.workspaceId);
    await tendVoices();
    expect(fake.state.voices.size).toBe(0);

    await resetDatabase();
    const changed = await used();
    // The same place with other limits changes nothing.
    await saveSpeechSettings(changed.owner.id, changed.workspaceId, settings({ key: '' }));
    expect(fake.state.voices.size).toBe(1);
    const moved = fake.openaiUrl.replace('127.0.0.1', 'localhost');
    await saveSpeechSettings(changed.owner.id, changed.workspaceId, settings({ baseUrl: moved }));
    await tendVoices();
    expect(fake.state.voices.size).toBe(0);

    await resetDatabase();
    const deleted = await used();
    await deleteWorkspace(deleted.owner.id, deleted.workspaceId, 'Northwind');
    expect(fake.state.voices.size).toBe(1);
    await tendVoices();
    expect(fake.state.voices.size).toBe(0);
  }, 30_000);

  it('no longer lets in people it was shared with once they left', async () => {
    const s = await setup();
    const { id } = await make(s);
    await shareVoice(s.maya.id, id, {
      everyone: false,
      sharedWith: [s.eli.id],
      keepWhenLeaving: false,
    });
    const member = await db.member.findFirstOrThrow({ where: { userId: s.eli.id } });
    await removeMember(s.owner.id, s.workspaceId, member.id);
    expect((await db.voice.findUniqueOrThrow({ where: { id } })).sharedWith).toEqual([]);
  });
});

const findJson = (html: string) =>
  [...html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]!)
    .find((t) => t.includes('"exportedAt"'))!;
