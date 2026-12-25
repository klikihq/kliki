import { FAKE_SPEECH_KEY, hum, startFakeSpeech } from '@kliki/sample-app/fake-speech';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { cuesFrom, elevenLabs, estimateCues, openaiSpeech, sentences } from './index';

const fake = await startFakeSpeech();
afterAll(() => fake.close());
beforeEach(() => {
  fake.state.fail = {};
  fake.state.voices.clear();
  Object.assign(fake.state, { defaults: true, library: false, refusal: 'made_to_fail' });
});

const eleven = (key = FAKE_SPEECH_KEY) =>
  elevenLabs({ key, model: 'eleven_v4', baseUrl: fake.url, allowPrivate: true });
const own = (transcription = true, allowPrivate = true) =>
  openaiSpeech({
    key: FAKE_SPEECH_KEY,
    model: 'm',
    baseUrl: fake.openaiUrl,
    transcription: transcription ? { baseUrl: fake.openaiUrl, model: 'whisper' } : null,
    allowPrivate,
  });
const name = 'kliki-0b0e7e0e-5d1c-4f3a-9d53-0123456789ab';

describe.each([
  ['ElevenLabs', eleven],
  ['an own server', () => own()],
])('%s', (_, make) => {
  it('speaks, listens, and lists standard voices only', async () => {
    const provider = make();
    await provider.createVoice({ name, wav: hum(12), lang: 'en' });
    const voices = await provider.voices();
    expect(voices.length).toBeGreaterThan(0);
    expect(voices.map((v) => v.name)).not.toContain(name);
    const spoken = await provider.speak({
      voice: voices[0]!.id,
      text: 'Open the page.',
      lang: 'pt-BR',
      speed: 1.2,
    });
    expect(spoken.wav.toString('latin1', 0, 4)).toBe('RIFF');
    expect(fake.state.spoken.at(-1)).toMatchObject({ speed: 1.2, lang: 'pt' });
    fake.state.hears = 'hello there';
    expect(await provider.transcribe(hum(1), 'en')).toBe('hello there');
  });

  it('makes, finds and deletes a voice; deleting twice is fine', async () => {
    const provider = make();
    const { id, unproven } = await provider.createVoice({ name, wav: hum(12), lang: 'en' });
    expect(unproven).toBe(false);
    expect(await provider.findVoice(name)).toBe(id);
    await provider.deleteVoice(id);
    expect(await provider.findVoice(name)).toBeNull();
    await provider.deleteVoice(id);
  });

  it('says what went wrong', async () => {
    const provider = make();
    const speak = { voice: 'nobody', text: 'Hi', lang: 'en', speed: 1 };
    await expect(provider.speak(speak)).rejects.toMatchObject({ code: 'no_voice' });
    for (const [status, code] of [
      [402, 'no_credit'],
      [403, 'no_permission'],
      [429, 'busy'],
      [500, 'busy'],
      [422, 'bad_request'],
    ] as const) {
      fake.state.fail = { speak: status, delete: status };
      await expect(provider.speak(speak)).rejects.toMatchObject({ code });
      await expect(provider.deleteVoice('x')).rejects.toMatchObject({ code });
    }
  });
});

it('knows why ElevenLabs refuses a key that is right', async () => {
  // All of these come with the status of a wrong key.
  for (const [refusal, code] of [
    ['missing_permissions', 'no_permission'],
    ['quota_exceeded', 'no_credit'],
    ['detected_unusual_activity', 'blocked'],
    ['invalid_api_key', 'bad_key'],
  ] as const) {
    Object.assign(fake.state, { refusal, fail: { list: 401 } });
    await expect(eleven().voices()).rejects.toMatchObject({ code });
  }
});

it('uses library voices when ElevenLabs has no default ones, but never a clone', async () => {
  const provider = eleven();
  await provider.createVoice({ name, wav: hum(12), lang: 'en' });
  fake.state.library = true;
  expect((await provider.voices()).map((v) => v.id)).toEqual(['anna', 'ben', 'iris']);
  fake.state.defaults = false;
  expect((await provider.voices()).map((v) => v.id)).toEqual(['iris']);
  fake.state.library = false;
  expect(await provider.voices()).toEqual([]);
});

it('recognises a wrong key and unreachable or forbidden addresses', async () => {
  await expect(eleven('wrong').voices()).rejects.toMatchObject({ code: 'bad_key' });
  await expect(own(true, false).voices()).rejects.toMatchObject({ name: 'BlockedAddress' });
  const gone = elevenLabs({
    key: 'k',
    model: 'm',
    baseUrl: 'http://127.0.0.1:1',
    allowPrivate: true,
  });
  await expect(gone.voices()).rejects.toMatchObject({ code: 'unreachable' });
  await expect(own(false).transcribe(hum(1), 'en')).rejects.toMatchObject({ code: 'unsupported' });
});

describe('captions', () => {
  it('cuts texts into sentences without losing a letter', () => {
    const text =
      'Welcome to Harbour. It costs $3.50, e.g. for tea! "Really?" Yes.\nनमस्ते। 你好。再见。';
    expect(sentences(text).join('')).toBe(text);
    expect(sentences('One here. Two here? Three here')).toEqual([
      'One here. ',
      'Two here? ',
      'Three here',
    ]);
    expect(sentences('It costs 3.50 today. Fine by me.')).toHaveLength(2);
    expect(sentences('')).toEqual([]);
  });

  it('starts each sentence when it is said', () => {
    const text = 'Hi 👋 there. Second one.';
    const letters = [...text];
    const cues = cuesFrom(
      text,
      letters,
      letters.map((_, i) => i / 10),
    );
    expect(cues).toEqual([
      { at: 0, text: 'Hi 👋 there.' },
      { at: 1.2, text: 'Second one.' },
    ]);
    expect(cuesFrom(text, ['x'], [0])).toBeNull();
    expect(estimateCues('Aaaaaaaaa. Bbbbbbbbbb.', 10).map((c) => c.at)).toEqual([0, 5]);
  });
});
