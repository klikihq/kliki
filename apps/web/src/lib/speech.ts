import 'server-only';
import { db } from '@kliki/db';
import { BlockedAddress, checkUrl } from '@kliki/netguard';
import type { MessageKey } from '@kliki/i18n';
import { DEMO_LIMITS, fingerprint, LanguageCode, type Sound } from '@kliki/schema';
import {
  elevenLabs,
  estimateCues,
  openaiSpeech,
  sentences,
  SpeechError,
  type Cue,
  type SpeechErrorCode,
  type SpeechProvider,
} from '@kliki/speech';
import { z } from 'zod';
import { getEnv } from '@/env';
import { EDITOR_LINK_SECONDS, signMedia, storeAudio } from './assets';
import { audit } from './audit';
import { AudioError } from './audio';
import { demoFor } from './demos';
import { RuleError } from './rule-error';
import { seal, unseal } from './secrets';
import { withdrawAll } from './voice-withdrawal';
import { allowVoice, stillAllowed } from './voices';
import { requireAccess } from './workspaces';

/** Turns the words of a step into sound, and what a workspace has set up for that. */

const Amount = z.preprocess(
  (value) => (typeof value === 'string' && !value.trim() ? undefined : value),
  z.coerce
    .number({ error: 'validation.number' })
    .min(0, 'validation.number')
    .max(100_000_000, 'validation.number'),
);

export const SpeechSettingsInput = z
  .object({
    provider: z.enum(['elevenlabs', 'openai']),
    baseUrl: z.string().trim().max(500),
    model: z.string().trim().min(1, 'validation.required').max(120),
    /** Empty: keep the saved one. */
    key: z.string().trim().max(500),
    listenUrl: z.string().trim().max(500),
    listenModel: z.string().trim().max(120),
    price: Amount,
    monthlyLimit: Amount,
    monthlyCharacters: Amount,
    cloning: z.boolean(),
    /** The admin has read and accepts the provider's terms. */
    terms: z.boolean(),
  })
  .superRefine((s, ctx) => {
    const problem = (name: string, message: MessageKey) =>
      ctx.addIssue({ code: 'custom', path: [name], message });
    if (s.provider === 'openai' && !s.baseUrl) problem('baseUrl', 'validation.required');
    // Only your own server is free.
    if (s.provider === 'elevenlabs' && s.price === 0) problem('price', 'validation.price');
    if (s.cloning && !s.terms) problem('terms', 'speech.errors.terms');
    if (s.cloning && s.provider === 'openai' && !(s.listenUrl && s.listenModel))
      problem('listenUrl', 'speech.errors.listen');
  });
export type SpeechSettingsInput = z.infer<typeof SpeechSettingsInput>;

export const speechMessages: Record<SpeechErrorCode, MessageKey> = {
  bad_key: 'speech.errors.badKey',
  no_permission: 'speech.errors.noPermission',
  no_credit: 'speech.errors.noCredit',
  no_voice: 'speech.errors.noVoice',
  no_voices: 'speech.errors.noVoices',
  blocked: 'speech.errors.blocked',
  bad_request: 'speech.errors.badRequest',
  busy: 'speech.errors.busy',
  unreadable: 'speech.errors.unreadable',
  unreachable: 'speech.errors.unreachable',
  unsupported: 'speech.errors.unsupported',
};

/** Turns what a provider says into something a person can act on. */
export function asRule(error: unknown): never {
  if (error instanceof SpeechError) throw new RuleError(speechMessages[error.code]);
  if (error instanceof BlockedAddress) throw new RuleError('speech.errors.badAddress');
  throw error;
}

type Connection = {
  provider: string;
  baseUrl: string | null;
  model: string;
  key: string | null;
  listenUrl: string | null;
  listenModel: string | null;
};

export function connectSpeech(row: Connection): SpeechProvider {
  const allowPrivate = getEnv().ALLOW_PRIVATE_NETWORK;
  if (row.provider === 'elevenlabs')
    return elevenLabs({
      key: row.key ?? '',
      model: row.model,
      allowPrivate,
      // Only set by tests: the settings refuse an address for this provider.
      ...(row.baseUrl ? { baseUrl: row.baseUrl } : {}),
    });
  return openaiSpeech({
    key: row.key,
    model: row.model,
    baseUrl: row.baseUrl ?? '',
    transcription:
      row.listenUrl && row.listenModel ? { baseUrl: row.listenUrl, model: row.listenModel } : null,
    allowPrivate,
  });
}

export const withKey = <T extends { key: string | null }>(row: T): T => ({
  ...row,
  key: row.key ? unseal('speech-key', row.key) : null,
});

export async function speechFor(workspaceId: string) {
  const settings = await db.speechSettings.findUnique({ where: { workspaceId } });
  if (!settings) throw new RuleError('speech.errors.notSetUp');
  return { settings, provider: connectSpeech(withKey(settings)) };
}

const recipientOf = (row: { provider: string; baseUrl: string | null }) =>
  row.provider === 'elevenlabs' ? 'ElevenLabs' : new URL(row.baseUrl!).host;

const monthStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

async function usedThisMonth(workspaceId: string) {
  const { _sum } = await db.speechUse.aggregate({
    where: { workspaceId, createdAt: { gte: monthStart() } },
    _sum: { characters: true, costMicros: true },
  });
  return { characters: _sum.characters ?? 0, dollars: Number(_sum.costMicros ?? 0n) / 1e6 };
}

/** For the settings page. Never includes the key. */
export async function getSpeechSettings(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'speech.manage');
  const [row, used, voices] = await Promise.all([
    db.speechSettings.findUnique({ where: { workspaceId } }),
    usedThisMonth(workspaceId),
    db.voice.count({ where: { workspaceId, status: { not: 'withdrawn' } } }),
  ]);
  return {
    used,
    /** Voices that go when the provider changes. */
    voices,
    settings: row && {
      provider: row.provider as 'elevenlabs' | 'openai',
      baseUrl: row.baseUrl ?? '',
      model: row.model,
      keyHint: row.keyHint,
      listenUrl: row.listenUrl ?? '',
      listenModel: row.listenModel ?? '',
      price: row.price,
      monthlyLimit: row.monthlyLimit,
      monthlyCharacters: row.monthlyCharacters,
      cloning: row.cloning,
    },
  };
}

export async function saveSpeechSettings(
  actorId: string,
  workspaceId: string,
  raw: SpeechSettingsInput,
) {
  await requireAccess(workspaceId, actorId, 'speech.manage');
  const input = SpeechSettingsInput.parse(raw);
  const before = await db.speechSettings.findUnique({ where: { workspaceId } });
  const own = input.provider === 'openai';
  const baseUrl = own ? input.baseUrl.replace(/\/+$/, '') : null;
  const listenUrl = own && input.listenUrl ? input.listenUrl.replace(/\/+$/, '') : null;
  try {
    for (const url of [baseUrl, listenUrl])
      if (url !== null) checkUrl(url, getEnv().ALLOW_PRIVATE_NETWORK);
  } catch (error) {
    asRule(error);
  }
  // A saved key only ever goes to the place it was entered for.
  const samePlace = before?.provider === input.provider && (before.baseUrl ?? null) === baseUrl;
  const key =
    input.key || (samePlace && before.key ? unseal('speech-key', before.key) : null) || null;
  if (!own && !key) throw new RuleError('speech.errors.keyMissing');
  const connection: Connection = {
    provider: input.provider,
    baseUrl,
    model: input.model,
    key,
    listenUrl,
    listenModel: own && input.listenModel ? input.listenModel : null,
  };
  // Says one word, so wrong settings are found here and not in the middle of a demo.
  try {
    const provider = connectSpeech(connection);
    const voices = await provider.voices();
    if (!voices.length) throw new SpeechError('no_voices');
    const hello = (voice: string) =>
      provider.speak({ voice, text: 'Hello.', lang: 'en', speed: 1 });
    try {
      await hello(voices[0]!.id);
    } catch (error) {
      // A plan or key can allow some voices only, and a voice can end. One that works is enough.
      const other = voices.at(-1)!;
      const about =
        error instanceof SpeechError &&
        ['no_voice', 'no_permission', 'no_credit'].includes(error.code);
      if (!about || other === voices[0]) throw error;
      await hello(other.id);
    }
  } catch (error) {
    asRule(error);
  }

  const sealed = key ? seal('speech-key', key) : null;
  const data = {
    ...connection,
    key: sealed,
    keyHint: key ? key.slice(-4) : null,
    price: input.price,
    monthlyLimit: input.monthlyLimit,
    monthlyCharacters: Math.floor(input.monthlyCharacters),
    cloning: input.cloning,
    ...(input.cloning && !before?.cloning
      ? { termsAcceptedById: actorId, termsAcceptedAt: new Date() }
      : {}),
  };
  await db.$transaction(async (tx) => {
    // Voices live at the old provider and can't move along.
    if (before && !samePlace) await withdrawAll(tx, { workspaceId });
    await tx.speechSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, ...data },
      update: data,
    });
    // Voices still to be deleted there are deleted with the key that works now.
    if (samePlace)
      await tx.voiceDeletion.updateMany({
        where: { workspaceId, provider: input.provider, baseUrl },
        data: { key: sealed, nextTryAt: new Date() },
      });
    await audit(tx, {
      action: 'speech.update',
      actorId,
      workspaceId,
      metadata: {
        provider: input.provider,
        model: input.model,
        price: input.price,
        monthlyLimit: input.monthlyLimit,
        monthlyCharacters: data.monthlyCharacters,
        cloning: input.cloning,
        keyChanged: !!input.key,
      },
    });
  });
}

export async function removeSpeechSettings(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'speech.manage');
  await db.$transaction(async (tx) => {
    await withdrawAll(tx, { workspaceId });
    await tx.speechSettings.deleteMany({ where: { workspaceId } });
    await audit(tx, { action: 'speech.remove', actorId, workspaceId });
  });
}

// ---------------------------------------------------------------------------
// How to say words
// ---------------------------------------------------------------------------

export const SayInput = z
  .array(
    z.object({
      word: z.string().trim().min(1).max(80),
      // A full stop in here would move the captions.
      say: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .regex(/^[^.!?。！？।\n]*$/u, 'speech.errors.say'),
    }),
  )
  .max(200);
export type Say = z.infer<typeof SayInput>;

export async function saveWords(actorId: string, workspaceId: string, words: Say) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  await db.speechSettings.updateMany({
    where: { workspaceId },
    data: { words: SayInput.parse(words) },
  });
}

/** Writes words the way they should be said. */
export function respell(text: string, words: Say): string {
  if (!words.length) return text;
  const map = new Map(words.map((w) => [w.word.toLowerCase(), w.say]));
  // Longer ones first, so "Kliki Pro" wins over "Kliki".
  const all = [...map.keys()]
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.join('|')})(?![\\p{L}\\p{N}])`, 'giu'),
    (word) => map.get(word.toLowerCase()) ?? word,
  );
}

// ---------------------------------------------------------------------------
// Speaking
// ---------------------------------------------------------------------------

/** What the editor offers. Without settings: null. */
export async function speechOptions(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const row = await db.speechSettings.findUnique({ where: { workspaceId } });
  if (!row) return null;
  let standard: { id: string; name: string; about: string }[] = [];
  let problem: MessageKey | null = null;
  try {
    standard = await connectSpeech(withKey(row)).voices();
  } catch (error) {
    if (!(error instanceof SpeechError)) throw error;
    problem = speechMessages[error.code];
  }
  const own = row.cloning
    ? await db.voice.findMany({
        where: {
          workspaceId,
          status: 'ready',
          OR: [{ userId: actorId }, { everyone: true }, { sharedWith: { has: actorId } }],
        },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      })
    : [];
  return {
    recipient: recipientOf(row),
    problem,
    voices: [
      ...own.map((v) => ({ id: `own:${v.id}`, name: v.name, about: '', cloned: true })),
      ...standard.map((v) => ({ ...v, id: `std:${v.id}`, cloned: false })),
    ],
    words: SayInput.parse(row.words),
    used: await usedThisMonth(workspaceId),
    monthlyLimit: row.monthlyLimit,
    monthlyCharacters: row.monthlyCharacters,
  };
}
export type SpeechOptions = NonNullable<Awaited<ReturnType<typeof speechOptions>>>;

export const SpeakInput = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(DEMO_LIMITS.voiceText, 'validation.tooLong'),
  lang: LanguageCode,
  voice: z.string().regex(/^(own|std):.{1,200}$/),
  speed: z.number().min(0.7).max(1.2),
});
export type SpeakInput = z.infer<typeof SpeakInput>;

/** Counts the characters first, so many requests at once can't slip past the limit. */
async function reserve(
  workspaceId: string,
  use: { userId: string; demoId: string; voiceId: string | null; characters: number },
  limits: { price: number; monthlyLimit: number; monthlyCharacters: number },
) {
  const { id } = await db.speechUse.create({
    data: {
      workspaceId,
      ...use,
      costMicros: BigInt(Math.round(use.characters * limits.price * 1000)),
    },
  });
  const used = await usedThisMonth(workspaceId);
  if (
    used.characters > limits.monthlyCharacters ||
    (limits.price > 0 && used.dollars > limits.monthlyLimit)
  ) {
    await db.speechUse.delete({ where: { id } });
    throw new RuleError('speech.errors.limit');
  }
  return id;
}

export async function speakStep(
  actorId: string,
  demoId: string,
  raw: SpeakInput,
): Promise<Sound & { src: string }> {
  const input = SpeakInput.parse(raw);
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  const { workspaceId } = demo;
  const { settings, provider } = await speechFor(workspaceId);
  const id = input.voice.slice(4);
  const cloned = input.voice.startsWith('own:');
  const text = respell(input.text, SayInput.parse(settings.words));
  // Checked as it will be spoken: the list of words could turn a harmless text into another.
  const voice = cloned
    ? await allowVoice(actorId, workspaceId, id, { text, lang: input.lang })
    : id;
  // Someone's voice must not be reachable by its name at the provider.
  if (!cloned) {
    const ready = await provider.voices().catch(asRule);
    if (!ready.some((v) => v.id === id)) throw new RuleError('speech.errors.noVoice');
  }
  const useId = await reserve(
    workspaceId,
    { userId: actorId, demoId, voiceId: cloned ? id : null, characters: text.length },
    settings,
  );
  let spoken: Awaited<ReturnType<SpeechProvider['speak']>>;
  try {
    spoken = await provider.speak({ voice, text, lang: input.lang, speed: input.speed });
  } catch (error) {
    // Nothing was made, so nothing is counted.
    await db.speechUse.delete({ where: { id: useId } });
    return asRule(error);
  }
  let stored: { id: string; seconds: number };
  try {
    stored = await storeAudio(
      actorId,
      workspaceId,
      spoken.wav,
      cloned ? { ai: 'cloned', voiceId: id } : { ai: 'standard' },
      // The person may have taken the voice back while it was speaking.
      cloned ? (tx) => stillAllowed(tx, actorId, workspaceId, id) : undefined,
    );
  } catch (error) {
    if (error instanceof AudioError)
      throw new RuleError(
        error.code === 'too_long' ? 'speech.errors.tooLong' : 'speech.errors.unreadable',
      );
    throw error;
  }
  const [signed] = await signMedia(workspaceId, [stored.id], EDITOR_LINK_SECONDS);
  return {
    assetId: stored.id,
    seconds: stored.seconds,
    cues: ownCues(input.text, spoken.cues, stored.seconds),
    from: fingerprint(input.text),
    src: signed!.src,
  };
}

/** The times of what was said with the words as they are written. */
function ownCues(text: string, cues: Cue[] | null, seconds: number): Cue[] {
  const written = sentences(text).filter((s) => s.trim());
  return cues?.length === written.length
    ? cues.map((c, i) => ({ at: c.at, text: written[i]!.trim() }))
    : estimateCues(text, seconds);
}
