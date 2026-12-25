/** Written into every file with a voice made by AI, and read back when such a file is uploaded. */
export const AI_COMMENT = 'AI-generated voice';

/** A "LIST INFO" part of a WAV file with that comment, which most programs show. */
export function aiComment(): Uint8Array<ArrayBuffer> {
  const length = (AI_COMMENT.length + 2) & ~1;
  const part = new Uint8Array(20 + length);
  const view = new DataView(part.buffer);
  const write = (at: number, text: string) => part.set(new TextEncoder().encode(text), at);
  write(0, 'LIST');
  view.setUint32(4, 12 + length, true);
  write(8, 'INFOICMT');
  view.setUint32(16, length, true);
  write(20, AI_COMMENT);
  return part;
}
