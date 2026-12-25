'use server';

import { fieldErrors } from '@kliki/schema';
import { refresh } from 'next/cache';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { requireUser } from '@/lib/session';
import {
  removeSpeechSettings,
  SayInput,
  saveSpeechSettings,
  saveWords,
  SpeechSettingsInput,
  type Say,
} from '@/lib/speech';
import {
  removeAudio,
  retryDeletion,
  ShareVoice,
  shareVoice,
  startReading,
  withdrawVoice,
  type ShareVoice as Share,
} from '@/lib/voices';

async function change(
  work: (userId: string) => Promise<unknown>,
  success?: ActionState['success'],
) {
  const user = await requireUser();
  try {
    await work(user.id);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true, ...(success ? { success } : {}) } satisfies ActionState;
}

export async function saveSpeechAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const names = [
    'provider',
    'baseUrl',
    'model',
    'key',
    'listenUrl',
    'listenModel',
    'price',
    'monthlyLimit',
    'monthlyCharacters',
  ];
  const parsed = SpeechSettingsInput.safeParse({
    ...Object.fromEntries(names.map((name) => [name, text(form, name)])),
    cloning: form.get('cloning') === 'on',
    terms: form.get('terms') === 'on',
  });
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  return change(
    (userId) => saveSpeechSettings(userId, text(form, 'workspaceId'), parsed.data),
    'speech.saved',
  );
}

export async function removeSpeechAction(workspaceId: string): Promise<ActionState> {
  return change((userId) => removeSpeechSettings(userId, workspaceId), 'speech.removed');
}

export async function saveWordsAction(workspaceId: string, words: Say): Promise<ActionState> {
  const parsed = SayInput.safeParse(words);
  if (!parsed.success) return { error: 'speech.errors.say' };
  return change((userId) => saveWords(userId, workspaceId, parsed.data));
}

export async function startReadingAction(
  workspaceId: string,
  lang: string,
): Promise<ActionState & { reading?: { id: string; text: string } }> {
  const user = await requireUser();
  try {
    return { ok: true, reading: await startReading(user.id, workspaceId, lang) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function shareVoiceAction(voiceId: string, input: Share): Promise<ActionState> {
  const parsed = ShareVoice.safeParse(input);
  if (!parsed.success) return { error: 'common.errorGeneric' };
  return change((userId) => shareVoice(userId, voiceId, parsed.data), 'voices.shareSaved');
}

export async function withdrawVoiceAction(
  voiceId: string,
  keepAudio: boolean,
): Promise<ActionState> {
  return change((userId) => withdrawVoice(userId, voiceId, { keepAudio }));
}

export async function retryDeletionAction(voiceId: string): Promise<ActionState> {
  return change((userId) => retryDeletion(userId, voiceId));
}

export async function removeAudioAction(voiceId: string): Promise<ActionState> {
  return change((userId) => removeAudio(userId, voiceId), 'voices.audioRemoved');
}
