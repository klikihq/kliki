import type { Cue } from './types';

/** Cuts a text into sentences. Together they are the text again. */
export function sentences(text: string): string[] {
  const parts = text.match(/[^.!?。！？।\n]*(?:[.!?。！？।\n]+["'”’»)\]]*\s*|$)/gu) ?? [];
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    // "3.5" and "e.g." aren't ends: a sentence starts after a space and isn't tiny.
    const last = out.at(-1);
    if (last !== undefined && (!/\s$|[。！？]["'”’»)\]]*$/u.test(last) || last.trim().length < 6))
      out[out.length - 1] = last + part;
    else out.push(part);
  }
  return out;
}

/** When each sentence starts, from the start of each letter. */
export function cuesFrom(text: string, letters: string[], starts: number[]): Cue[] | null {
  if (letters.join('') !== text || letters.length !== starts.length) return null;
  // Letters can be more than one unit long (emoji), so positions are counted along.
  const at = new Map<number, number>();
  let position = 0;
  letters.forEach((letter, i) => {
    at.set(position, starts[i]!);
    position += letter.length;
  });
  let from = 0;
  const cues: Cue[] = [];
  for (const sentence of sentences(text)) {
    const start = at.get(from);
    if (start === undefined) return null;
    if (sentence.trim()) cues.push({ at: Math.round(start * 100) / 100, text: sentence.trim() });
    from += sentence.length;
  }
  return cues;
}

/** Without times from the provider: shared out by length. Close, not exact. */
export function estimateCues(text: string, seconds: number): Cue[] {
  const all = sentences(text);
  const total = all.reduce((sum, s) => sum + s.length, 0) || 1;
  let before = 0;
  return all.flatMap((sentence) => {
    const at = Math.round((before / total) * seconds * 100) / 100;
    before += sentence.length;
    return sentence.trim() ? [{ at, text: sentence.trim() }] : [];
  });
}
