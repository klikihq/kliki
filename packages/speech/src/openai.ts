import { FormData } from 'undici';
import { z } from 'zod';
import { client, jsonBody } from './http';
import { SpeechError, type SpeechProvider } from './types';

/**
 * Your own server that speaks OpenAI's audio protocol. Making and deleting voices isn't part of
 * that protocol; it follows chatterbox-tts-api (POST and DELETE /voices), and servers without it
 * can still read texts in standard voices.
 */

const Names = z.object({
  voices: z.array(
    z.union([
      z.string().transform((name) => ({ id: name })),
      z
        .object({ id: z.string().optional(), name: z.string().optional() })
        .transform((v) => ({ id: v.name ?? v.id ?? '' })),
    ]),
  ),
});

/** Voices we made have names like this, whoever asks for the list. */
export const OWN_VOICE = /^kliki-[0-9a-f-]{36}$/;

export function openaiSpeech(options: {
  key: string | null;
  model: string;
  /** With /v1 at the end. */
  baseUrl: string;
  /** Where recordings become text. null: this can't be done, so no voice can be made. */
  transcription: { baseUrl: string; model: string } | null;
  allowPrivate: boolean;
}): SpeechProvider {
  const headers: Record<string, string> = options.key
    ? { Authorization: `Bearer ${options.key}` }
    : {};
  const http = client({ baseUrl: options.baseUrl, headers, allowPrivate: options.allowPrivate });

  const names = async () => (await http.json(Names, '/voices')).voices.map((v) => v.id);

  return {
    async voices() {
      return (await names())
        .filter((id) => id && !OWN_VOICE.test(id))
        .map((id) => ({ id, name: id, about: '' }));
    },

    async speak({ voice, text, lang, speed }) {
      const wav = await http.send(
        '/audio/speech',
        jsonBody({
          model: options.model,
          input: text,
          voice,
          speed,
          language: lang.split('-')[0],
          response_format: 'wav',
        }),
        300,
      );
      return { wav, cues: null };
    },

    async transcribe(wav, lang) {
      if (!options.transcription) throw new SpeechError('unsupported');
      const { baseUrl, model } = options.transcription;
      // The key belongs to the other server, unless both are the same one.
      const same = new URL(baseUrl).origin === new URL(options.baseUrl).origin;
      const listener = client({
        baseUrl,
        headers: same ? headers : {},
        allowPrivate: options.allowPrivate,
      });
      const form = new FormData();
      form.set('model', model);
      form.set('language', lang.split('-')[0]!);
      form.set('response_format', 'json');
      form.set('file', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'recording.wav');
      const { text } = await listener.json(
        z.object({ text: z.string() }),
        '/audio/transcriptions',
        { method: 'POST', body: form },
        300,
      );
      return text;
    },

    async createVoice({ name, wav, lang }) {
      const form = new FormData();
      form.set('voice_name', name);
      form.set('language', lang.split('-')[0]!);
      form.set('voice_file', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'voice.wav');
      await http.send('/voices', { method: 'POST', body: form });
      return { id: name, unproven: false };
    },

    async findVoice(name) {
      return (await names()).includes(name) ? name : null;
    },

    async deleteVoice(id) {
      try {
        await http.send(`/voices/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch (error) {
        // "Not found" may also mean that this server can't delete at all. Only the list tells.
        if (!(error instanceof SpeechError) || error.code !== 'no_voice') throw error;
        if ((await names()).includes(id)) throw new SpeechError('unsupported');
      }
    },
  };
}
