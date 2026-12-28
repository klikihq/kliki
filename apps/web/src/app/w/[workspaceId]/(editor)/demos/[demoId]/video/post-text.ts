import type { Board } from '@kliki/studio/board';

/** A text to post with the video, from the words that are in it. */
export function postText(board: Board): string {
  const plain = (text: string) => text.replaceAll('*', '').replace(/\s+/g, ' ').trim();
  const end = board.scenes.findLast((s) => s.kind === 'end');
  const [first, ...rest] = board.scenes.filter((s) => s !== end);
  const middle = rest.flatMap((s) => {
    const words = plain([s.number, s.text].filter(Boolean).join(' '));
    if (s.kind === 'features')
      return [words, ...s.items.map((i) => plain([i.name, i.text].filter(Boolean).join(': ')))];
    if (s.kind === 'quote') return words ? [`“${words}”${s.note ? ` ${plain(s.note)}` : ''}`] : [];
    return [words];
  });
  const points = [...new Set(middle.filter(Boolean))].slice(0, 6);
  return `${[
    first ? plain(first.text) : '',
    points.map((p) => `• ${p}`).join('\n'),
    end ? plain([end.text, end.button].filter(Boolean).join('\n').replace('\n', ' → ')) : '',
  ]
    .filter(Boolean)
    .join('\n\n')}\n`;
}
