import { FormData } from 'undici';
import { z } from 'zod';
import { cuesFrom } from './cues';
import { client, jsonBody } from './http';
import { SpeechError, type SpeechProvider } from './types';

/** https://elevenlabs.io/docs/api-reference */

export const ELEVENLABS = 'https://api.elevenlabs.io';

const Voices = z.object({
  voices: z.array(
    z.object({
      voice_id: z.string(),
      name: z.string(),
      category: z.string().nullish(),
      is_owner: z.boolean().nullish(),
      labels: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
  has_more: z.boolean().default(false),
  next_page_token: z.string().nullish(),
});

export function elevenLabs(options: {
  key: string;
  model: string;
  /** For tests. */
  baseUrl?: string;
  allowPrivate?: boolean;
}): SpeechProvider {
  const http = client({
    baseUrl: options.baseUrl ?? ELEVENLABS,
    headers: { 'xi-api-key': options.key },
    allowPrivate: options.allowPrivate ?? false,
  });

  async function list(query: string) {
    const found: z.infer<typeof Voices>['voices'] = [];
    let next = '';
    for (let page = 0; page < 10; page++) {
      const answer = await http.json(Voices, `/v2/voices?page_size=100&${query}${next}`);
      found.push(...answer.voices);
      if (!answer.has_more || !answer.next_page_token) break;
      next = `&next_page_token=${encodeURIComponent(answer.next_page_token)}`;
    }
    return found;
  }

  return {
    async voices() {
      // Their "Default" voices end on 31 December 2026. Since then an account has the ones
      // somebody added from the Voice Library, or designed with words.
      const [ready, library, designed] = await Promise.all(
        ['voice_type=default', 'voice_type=community', 'category=generated'].map(list),
      );
      // Never a clone somebody made in this account: that voice belongs to a person.
      const allowed = [
        ...ready!.filter((v) => v.category === 'premade'),
        ...library!.filter((v) => v.category !== 'cloned' && v.is_owner !== true),
        ...designed!.filter((v) => v.category === 'generated'),
      ];
      return [...new Map(allowed.map((v) => [v.voice_id, v])).values()].map((v) => ({
        id: v.voice_id,
        name: v.name,
        about: ['gender', 'accent', 'age']
          .flatMap((k) => (typeof v.labels?.[k] === 'string' ? [v.labels[k]] : []))
          .join(', '),
      }));
    },

    async speak({ voice, text, lang, speed }) {
      const answer = await http.json(
        z.object({
          audio_base64: z.string(),
          alignment: z
            .object({
              characters: z.array(z.string()),
              character_start_times_seconds: z.array(z.number()),
            })
            .nullish(),
        }),
        `/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=wav_24000`,
        jsonBody({
          text,
          model_id: options.model,
          // This model finds out by itself and refuses to be told.
          ...(options.model.includes('multilingual_v2')
            ? {}
            : { language_code: lang.split('-')[0] }),
          voice_settings: { speed },
        }),
      );
      const { alignment } = answer;
      return {
        wav: Buffer.from(answer.audio_base64, 'base64'),
        cues: alignment
          ? cuesFrom(text, alignment.characters, alignment.character_start_times_seconds)
          : null,
      };
    },

    async transcribe(wav, lang) {
      const form = new FormData();
      form.set('model_id', 'scribe_v3');
      form.set('language_code', lang.split('-')[0]!);
      form.set('tag_audio_events', 'false');
      form.set('file', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'recording.wav');
      const { text } = await http.json(z.object({ text: z.string() }), '/v1/speech-to-text', {
        method: 'POST',
        body: form,
      });
      return text;
    },

    async createVoice({ name, wav }) {
      const form = new FormData();
      form.set('name', name);
      form.append('files', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'voice.wav');
      const made = await http.json(
        z.object({ voice_id: z.string().min(1), requires_verification: z.boolean() }),
        '/v1/voices/add',
        { method: 'POST', body: form },
      );
      return { id: made.voice_id, unproven: made.requires_verification };
    },

    async findVoice(name) {
      const found = await list(`search=${encodeURIComponent(name)}`);
      return found.find((v) => v.name === name)?.voice_id ?? null;
    },

    async deleteVoice(id) {
      try {
        await http.send(`/v1/voices/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch (error) {
        if (error instanceof SpeechError && error.code === 'no_voice') return;
        throw error;
      }
    },
  };
}
