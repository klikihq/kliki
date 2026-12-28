/** What is said, cut into pieces that can be read while they are heard. */
import type { Plan } from './timing';

export type Subtitle = { from: number; to: number; text: string };

/** Pieces of a text, cut after sentences and commas first, and never in a word. */
export function pieces(text: string, most: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const out: string[] = [];
  let line = '';
  words.forEach((word, i) => {
    const longer = line ? `${line} ${word}` : word;
    if (line && longer.length > most) {
      out.push(line);
      line = word;
    } else line = longer;
    const rest = words.slice(i + 1).join(' ').length;
    const sentence = words
      .slice(i + 1)
      .join(' ')
      .split(/(?<=[.!?。！？])\s/)[0]!;
    const fits = line.length + 1 + sentence.length <= most;
    const comma = /[,;:]$/.test(line) && line.length > most * 0.55 && !fits;
    const stop = /[.!?。！？]$/.test(line) || comma;
    if (stop && rest > 8 && line.length > 8) {
      out.push(line);
      line = '';
    }
  });
  if (line) out.push(line);
  return out;
}

export function subtitles(plan: Plan, most = 48): Subtitle[] {
  const all = plan.voices.flatMap((v): Subtitle[] => {
    const text = plan.parts.find((p) => p.index === v.index)?.scene.voice?.text ?? '';
    const parts = pieces(text, most);
    const letters = parts.reduce((n, p) => n + p.length, 0);
    let at = v.at;
    return parts.map((p) => {
      const from = at;
      at += (p.length / letters) * v.seconds;
      return { from, to: at, text: p };
    });
  });
  // Two are never shown at the same time.
  return all.map((s, i) => ({ ...s, to: Math.min(s.to, all[i + 1]?.from ?? s.to) }));
}

const clock = (t: number, comma: ',' | '.') => {
  const ms = Math.max(0, Math.round(t * 1000));
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${comma}${String(ms % 1000).padStart(3, '0')}`;
};
/** The file every video platform takes. */
export const srt = (list: Subtitle[]): string =>
  list
    .map((s, i) => `${i + 1}\n${clock(s.from, ',')} --> ${clock(s.to, ',')}\n${s.text}\n`)
    .join('\n');
/** The one web pages use. */
export const vtt = (list: Subtitle[]): string =>
  `WEBVTT\n\n${list.map((s) => `${clock(s.from, '.')} --> ${clock(s.to, '.')}\n${s.text.replaceAll('-->', '→')}\n`).join('\n')}`;
