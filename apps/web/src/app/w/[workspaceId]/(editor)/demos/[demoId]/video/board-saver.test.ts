import { newScene, walkthrough, type Board } from '@kliki/studio/board';
import { expect, it, vi } from 'vitest';
import { BoardSaver } from './board-saver';

const board = (text: string): Board => ({
  ...walkthrough({ title: 'x', end: '', button: '', steps: [] }),
  scenes: [newScene('title', { text })],
});

it('sends the newest storyboard with the version before it', async () => {
  const sent: [string, number, string][] = [];
  const told = vi.fn();
  const saver = new BoardSaver(
    ({ language, version, board }) => {
      sent.push([language, version, board.scenes[0]!.text]);
      return Promise.resolve({ version: version + 1 });
    },
    new Map([['de', 4]]),
    told,
  );
  saver.save('', board('a'));
  saver.save('', board('b'));
  saver.save('de', board('c'));
  await Promise.all([saver.flush(), saver.flush()]);
  saver.save('', board('d'));
  await saver.flush();
  expect(sent).toEqual([
    ['', 0, 'b'],
    ['de', 4, 'c'],
    ['', 1, 'd'],
  ]);
  expect(told).toHaveBeenLastCalledWith('saved', null);
  expect(saver.dirty).toBe(false);
});

it('tries again without a connection, and stops when somebody else saved', async () => {
  vi.useFakeTimers();
  const told = vi.fn();
  const put = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ version: 1 })
    .mockResolvedValue({ problem: 'video.errors.changed' });
  const saver = new BoardSaver(put, new Map(), told);
  saver.save('', board('a'));
  await vi.advanceTimersByTimeAsync(800);
  expect(told).toHaveBeenLastCalledWith('error', 'video.errors.offline');
  await vi.advanceTimersByTimeAsync(5000);
  expect(told).toHaveBeenLastCalledWith('saved', null);
  saver.save('', board('b'));
  await saver.flush();
  saver.save('', board('c'));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(put).toHaveBeenCalledTimes(3);
  expect(told).toHaveBeenLastCalledWith('error', 'video.errors.changed');
  vi.useRealTimers();
});
