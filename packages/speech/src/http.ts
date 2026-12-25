import { BlockedAddress, checkUrl, resolvePublic } from '@kliki/netguard';
import { Agent, fetch as undiciFetch, type RequestInit, type Response } from 'undici';
import type { z } from 'zod';
import { SpeechError, type SpeechErrorCode } from './types';

/** More than two minutes of speech, as base64 in JSON. */
const MAX_BYTES = 40 * 1024 * 1024;

/**
 * Requests to an address an administrator typed in: no private addresses unless allowed, the
 * checked address is the one connected to, and no redirects.
 */
export function client(options: {
  baseUrl: string;
  headers: Record<string, string>;
  allowPrivate: boolean;
}) {
  const agent = new Agent({
    connect: {
      lookup: (hostname, lookupOptions, done) => {
        resolvePublic(hostname, options.allowPrivate).then(
          (found) => {
            if (lookupOptions.all) done(null, found);
            else done(null, found[0]!.address, found[0]!.family);
          },
          (error: Error) => done(error, '', 4),
        );
      },
    },
  });
  const base = options.baseUrl.replace(/\/$/, '');

  async function send(path: string, init: RequestInit = {}, seconds = 120): Promise<Buffer> {
    let response: Response;
    let body: Buffer;
    try {
      checkUrl(base + path, options.allowPrivate);
      response = await undiciFetch(base + path, {
        ...init,
        headers: { ...options.headers, ...(init.headers as Record<string, string>) },
        dispatcher: agent,
        redirect: 'error',
        signal: AbortSignal.timeout(seconds * 1000),
      });
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of response.body ?? []) {
        size += (part as Uint8Array).length;
        if (size > MAX_BYTES) throw new SpeechError('unreadable');
        parts.push(part as Uint8Array);
      }
      body = Buffer.concat(parts);
    } catch (error) {
      if (error instanceof SpeechError || error instanceof BlockedAddress) throw error;
      throw new SpeechError('unreachable');
    }
    if (!response.ok) {
      const text = body.toString('utf8');
      // For whoever runs the server. The provider's own words can hold parts of a key, codes can't.
      const codes = [...text.slice(0, 5000).matchAll(/"(?:code|status)"\s*:\s*"([a-z_]{1,60})"/g)];
      console.warn(`Speech provider: ${response.status} ${codes.map((m) => m[1]).join(' ')}`);
      throw new SpeechError(codeFor(response.status, text));
    }
    return body;
  }

  return {
    send,
    async json<T>(schema: z.ZodType<T>, path: string, init?: RequestInit, seconds?: number) {
      const body = await send(path, init, seconds);
      let value: unknown;
      try {
        value = JSON.parse(body.toString('utf8'));
      } catch {
        throw new SpeechError('unreadable');
      }
      const parsed = schema.safeParse(value);
      if (!parsed.success) throw new SpeechError('unreadable');
      return parsed.data;
    },
  };
}

export const jsonBody = (value: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(value),
});

function codeFor(status: number, body: string): SpeechErrorCode {
  if (/voice_not_found/.test(body)) return 'no_voice';
  // ElevenLabs says 401 for more than a wrong key.
  if (/missing_permission/.test(body)) return 'no_permission';
  if (/quota_exceeded|insufficient_credits/.test(body)) return 'no_credit';
  if (/unusual_activity/.test(body)) return 'blocked';
  if (status === 401) return 'bad_key';
  if (status === 402) return 'no_credit';
  if (status === 403) return 'no_permission';
  if (status === 404) return 'no_voice';
  if (status === 429 || status >= 500) return 'busy';
  return 'bad_request';
}
