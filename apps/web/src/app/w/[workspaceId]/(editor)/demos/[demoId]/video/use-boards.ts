'use client';

import type { MessageKey } from '@kliki/i18n';
import type { Board } from '@kliki/studio/board';
import { useEffect, useState } from 'react';
import { BoardSaver, type SaveState } from './board-saver';

const MOST_UNDO = 60;

/** The storyboards of a demo by language, with undo. */
export function useBoards(
  demoId: string,
  saved: Record<string, { version: number; board: Board }>,
) {
  const [boards, setBoards] = useState<Record<string, Board>>(() =>
    Object.fromEntries(Object.entries(saved).map(([lang, v]) => [lang, v.board])),
  );
  const [past, setPast] = useState<{ language: string; board: Board; of: string }[]>([]);
  const [state, setState] = useState<{ state: SaveState; error: MessageKey | null }>({
    state: 'saved',
    error: null,
  });
  const [saver] = useState(
    () =>
      new BoardSaver(
        async (body) => {
          const text = JSON.stringify(body);
          const response = await fetch(`/api/demos/${demoId}/storyboard`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: text,
            // Also when the page is being left. Browsers refuse this for more than 64 KB.
            keepalive: text.length < 20_000,
          });
          const answer = (await response.json()) as { version: number; message?: MessageKey };
          return response.ok ? answer : { problem: answer.message ?? 'common.errorGeneric' };
        },
        new Map(Object.entries(saved).map(([lang, v]) => [lang, v.version])),
        (now, error) => setState({ state: now, error }),
      ),
  );

  const put = (language: string, board: Board) => {
    setBoards((all) => ({ ...all, [language]: board }));
    saver.save(language, board);
  };
  /** `of`: what is being changed. Typing in one field is one thing to undo, not one per letter. */
  const change = (language: string, before: Board, board: Board, of: string) => {
    setPast((all) => {
      const last = all.at(-1);
      if (of && last?.of === of && last.language === language) return all;
      return [...all, { language, board: before, of }].slice(-MOST_UNDO);
    });
    put(language, board);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return null;
    setPast(past.slice(0, -1));
    put(last.language, last.board);
    return last.language;
  };

  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      if (!saver.dirty) return;
      void saver.flush();
      event.preventDefault();
    };
    window.addEventListener('beforeunload', leaving);
    return () => {
      window.removeEventListener('beforeunload', leaving);
      // Leaving inside the app: what was typed last still goes out.
      if (saver.dirty) void saver.flush();
    };
  }, [saver]);

  return { boards, change, put, undo, canUndo: past.length > 0, ...state };
}
