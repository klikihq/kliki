import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for ElevenLabs (at /) and for a server with OpenAI's audio protocol (at /v1o).
 * It hums instead of talking, and "hears" whatever a test tells it to.
 */
export const FAKE_SPEECH_KEY = 'fake-speech-key';

/** A hum, 24 kHz mono, about as long as saying the text takes. */
export function hum(seconds: number): Buffer {
  const rate = 24_000;
  const count = Math.round(seconds * rate);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(36 + count * 2, 4);
  wav.write('WAVEfmt ', 8, 'latin1');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'latin1');
  wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++)
    wav.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 180) * 6000), 44 + i * 2);
  return wav;
}

export async function startFakeSpeech(port = 0, host = '127.0.0.1') {
  const state = {
    /** What the next recording is taken to say. */
    hears: '',
    /** Voices made here: id to name. */
    voices: new Map<string, string>(),
    /** Every text that was spoken, with the voice. */
    spoken: [] as { voice: string; text: string; speed: number; lang: string }[],
    /** Answers these kinds of request with this status instead. */
    fail: {} as Partial<Record<'speak' | 'hear' | 'make' | 'delete' | 'list', number>>,
    /** Its "Default" voices end with 2026; library voices are there once somebody adds them. */
    defaults: true,
    library: false,
    /** What the next refusal says, besides its status. */
    refusal: 'made_to_fail',
    unproven: false,
    /** Runs while a text is being spoken, before the answer. */
    whileSpeaking: null as (() => Promise<void>) | null,
    /** Runs while a recording is turned into text. */
    whileHearing: null as (() => Promise<unknown>) | null,
    /** Runs after a voice was made, before the answer. */
    afterMaking: null as (() => Promise<void>) | null,
  };
  let made = 0;
  const server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks);
      const json = (status: number, body: unknown) =>
        response
          .writeHead(status, { 'content-type': 'application/json' })
          .end(JSON.stringify(body));
      const problem = (status: number, code: string) => json(status, { detail: { code } });
      const fails = (what: keyof typeof state.fail) => {
        const status = state.fail[what];
        if (status) problem(status, state.refusal);
        return !!status;
      };
      const url = new URL(request.url!, 'http://x');
      const own = url.pathname.startsWith('/v1o');
      const key = own
        ? request.headers.authorization === `Bearer ${FAKE_SPEECH_KEY}`
        : request.headers['xi-api-key'] === FAKE_SPEECH_KEY;
      if (!key) return problem(401, 'invalid_api_key');
      const path = `${request.method} ${url.pathname.replace('/v1o', '')}`;
      const field = (name: string) =>
        new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(raw.toString('latin1'))?.[1] ?? '';
      const hasSound = raw.includes('RIFF');

      if (path === 'GET /v2/voices' || (own && path === 'GET /voices')) {
        if (fails('list')) return;
        const cloned = [...state.voices].map(([voice_id, name]) => ({
          voice_id,
          name,
          category: 'cloned',
        }));
        if (own) return json(200, { voices: [{ name: 'river' }, ...cloned] });
        const search = url.searchParams.get('search');
        const ready = [
          { voice_id: 'anna', name: 'Anna', category: 'premade', labels: { gender: 'female' } },
          { voice_id: 'ben', name: 'Ben', category: 'premade', labels: { gender: 'male' } },
        ];
        // Added from their library by somebody, and a colleague's clone that is shared there too.
        const library = [
          { voice_id: 'iris', name: 'Iris', category: 'professional', is_owner: false },
          { voice_id: 'boss', name: 'The boss', category: 'professional', is_owner: true },
        ];
        const type = url.searchParams.get('voice_type');
        const voices = search
          ? cloned.filter((v) => v.name.includes(search))
          : type === 'default'
            ? state.defaults
              ? ready
              : []
            : type === 'community'
              ? state.library
                ? library
                : []
              : cloned.filter((v) => v.category === url.searchParams.get('category'));
        return json(200, { voices, has_more: false });
      }
      const speak = own
        ? path === 'POST /audio/speech'
        : /^POST \/v1\/text-to-speech\/([^/]+)\/with-timestamps$/.exec(path);
      if (speak) {
        if (fails('speak')) return;
        const body = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        const voice = own ? String(body.voice) : decodeURIComponent((speak as RegExpExecArray)[1]!);
        const known = own
          ? voice === 'river' || [...state.voices.values()].includes(voice)
          : ['anna', 'ben'].includes(voice) || voice === 'iris' || state.voices.has(voice);
        if (!known) return problem(404, 'voice_not_found');
        const text = String(body.text ?? body.input);
        const speed = Number(body.speed ?? (body.voice_settings as { speed: number }).speed);
        state.spoken.push({
          voice,
          text,
          speed,
          lang: String(body.language_code ?? body.language ?? ''),
        });
        await state.whileSpeaking?.();
        const letters = [...text];
        const each = 0.06 / speed;
        const wav = hum(Math.max(0.5, letters.length * each));
        if (own) return response.writeHead(200, { 'content-type': 'audio/wav' }).end(wav);
        return json(200, {
          audio_base64: wav.toString('base64'),
          alignment: {
            characters: letters,
            character_start_times_seconds: letters.map((_, i) => i * each),
            character_end_times_seconds: letters.map((_, i) => (i + 1) * each),
          },
        });
      }
      if (path === 'POST /v1/speech-to-text' || path === 'POST /audio/transcriptions') {
        if (fails('hear')) return;
        await state.whileHearing?.();
        return hasSound ? json(200, { text: state.hears }) : problem(400, 'no_file');
      }
      if (path === 'POST /v1/voices/add' || (own && path === 'POST /voices')) {
        if (fails('make')) return;
        if (!hasSound) return problem(400, 'no_file');
        const name = field(own ? 'voice_name' : 'name');
        const id = own ? name : `v${++made}`;
        state.voices.set(id, name);
        await state.afterMaking?.();
        return json(200, { voice_id: id, requires_verification: state.unproven });
      }
      const remove = /^DELETE (?:\/v1)?\/voices\/([^/]+)$/.exec(path);
      if (remove) {
        if (fails('delete')) return;
        return state.voices.delete(decodeURIComponent(remove[1]!))
          ? json(200, { status: 'ok' })
          : problem(404, 'voice_not_found');
      }
      problem(404, 'no_such_address');
    })().catch(() => response.writeHead(500).end());
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  const url = `http://${host}:${(server.address() as AddressInfo).port}`;
  return {
    state,
    url,
    openaiUrl: `${url}/v1o`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
