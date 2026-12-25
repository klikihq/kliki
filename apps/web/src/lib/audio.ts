import 'server-only';
import { DEMO_LIMITS } from '@kliki/schema';
import { aiComment } from './ai-comment';

/**
 * Voiceover files. The editor turns every recording and upload into 16-bit
 * mono WAV before sending it. That format is simple enough to check
 * completely here: the length is measured, not believed, and only the sound
 * itself is kept, with a fresh header and no tags.
 */

export const AUDIO_MAX_RATE = 24_000;
export const AUDIO_MAX_BYTES = DEMO_LIMITS.voiceSeconds * AUDIO_MAX_RATE * 2 + 64 * 1024;

export type AudioErrorCode = 'not_audio' | 'too_long' | 'empty';

export class AudioError extends Error {
  constructor(public readonly code: AudioErrorCode) {
    super(code);
    this.name = 'AudioError';
  }
}

/** Silence, as long as another recording. */
export const silence = (seconds: number): Buffer => {
  const length = Math.max(1, Math.round(seconds * 8000)) * 2;
  return Buffer.concat([wavHeader(length, 8000), Buffer.alloc(length)]);
};

export function processAudio(
  input: Uint8Array,
  options: { ai?: boolean } = {},
): { bytes: Buffer; seconds: number; ai: boolean } {
  const file = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const tag = (at: number) => file.toString('latin1', at, at + 4);
  if (file.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new AudioError('not_audio');
  // Only our own note counts, wherever it stands.
  const ai = !!options.ai || file.includes(Buffer.from(aiComment()));
  let rate = 0;
  for (let at = 12; at + 8 <= file.length;) {
    const size = file.readUInt32LE(at + 4);
    const start = at + 8;
    if (tag(at) === 'fmt ') {
      if (size < 16 || start + 16 > file.length) throw new AudioError('not_audio');
      const plain =
        file.readUInt16LE(start) === 1 &&
        file.readUInt16LE(start + 2) === 1 &&
        file.readUInt16LE(start + 14) === 16;
      rate = file.readUInt32LE(start + 4);
      if (!plain || rate < 8000 || rate > AUDIO_MAX_RATE) throw new AudioError('not_audio');
    } else if (tag(at) === 'data') {
      if (!rate) throw new AudioError('not_audio');
      const length = Math.min(size, file.length - start) & ~1;
      const seconds = length / 2 / rate;
      if (seconds < 0.2) throw new AudioError('empty');
      if (seconds > DEMO_LIMITS.voiceSeconds + 0.5) throw new AudioError('too_long');
      const note = ai ? aiComment() : Buffer.alloc(0);
      const header = wavHeader(length, rate);
      header.writeUInt32LE(36 + length + note.length, 4);
      return {
        ai,
        bytes: Buffer.concat([header, file.subarray(start, start + length), note]),
        seconds: Math.round(seconds * 100) / 100,
      };
    }
    at = start + size + (size % 2);
  }
  throw new AudioError('not_audio');
}

function wavHeader(length: number, rate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + length, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(length, 40);
  return header;
}
