import { DEMO_LIMITS } from '@kliki/schema';
import type { MessageKey } from '@kliki/i18n';
import { apiErrorMessage } from '@/lib/api-errors';

/**
 * Turns whatever the browser can play or record into 16-bit mono WAV. That
 * plays in every browser and in downloaded demos, and the server can check it
 * completely.
 */
const RATE = 24_000;
/** Before decoding. Long files are refused by length afterwards. */
const MAX_INPUT = 50 * 1024 * 1024;

export class SoundError extends Error {
  constructor(public readonly key: MessageKey) {
    super(key);
  }
}

export async function toWav(input: Blob): Promise<Blob> {
  if (input.size > MAX_INPUT) throw new SoundError('voice.tooLong');
  const context = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await context.decodeAudioData(await input.arrayBuffer());
  } catch {
    throw new SoundError('voice.unreadable');
  } finally {
    void context.close();
  }
  if (decoded.duration > DEMO_LIMITS.voiceSeconds + 0.4) throw new SoundError('voice.tooLong');
  // Mixes to one channel and changes the rate.
  const mixer = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const source = mixer.createBufferSource();
  source.buffer = decoded;
  source.connect(mixer.destination);
  source.start();
  const samples = (await mixer.startRendering()).getChannelData(0);

  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view], { type: 'audio/wav' });
}

export async function uploadSound(
  demoId: string,
  wav: Blob,
): Promise<{ id: string; src: string; seconds: number }> {
  let response: Response;
  try {
    response = await fetch(`/api/demos/${demoId}/audio`, {
      method: 'POST',
      body: wav,
      headers: { 'Content-Type': 'audio/wav' },
    });
  } catch {
    throw new SoundError('common.errorOffline');
  }
  const body = (await response.json().catch(() => ({}))) as {
    id: string;
    src: string;
    seconds: number;
    error?: string;
  };
  if (!response.ok) throw new SoundError(apiErrorMessage(body.error));
  return body;
}

export async function soundLink(workspaceId: string, id: string): Promise<string | null> {
  try {
    const response = await fetch(`/api/w/${workspaceId}/audio?id=${id}`);
    const body = (await response.json()) as { audio: { src: string } | null };
    return body.audio?.src ?? null;
  } catch {
    return null;
  }
}
