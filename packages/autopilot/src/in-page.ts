/**
 * Runs inside a page that is being recorded, only for the moment it takes to copy it.
 * Built into text by scripts/build.mjs.
 */
import { findPrivate } from '@kliki/capture';
import { capturePage, type Captured } from '@kliki/page/capture';

export type CopyOptions = {
  /** Words to cover, besides emails and phone numbers. */
  words: string[];
  /** Text of the plan, which the person approved. Nothing else in a field is copied. */
  known: string[];
  /** Parts the person picked on this site. */
  parts: string[];
};
export type InPage = {
  copy: (options: CopyOptions, clicked: Element | null) => Captured;
};
declare global {
  interface Window {
    __recorderCopy?: InPage;
  }
  interface HTMLIFrameElement {
    /** The name under which the copy of the page in it is expected. */
    __recorderFrame?: string;
  }
}

window.__recorderCopy = {
  copy({ words, known, parts }, clicked) {
    const hidden = parts.filter((selector) => {
      try {
        return !!document.querySelector(selector);
      } catch {
        return false; // This page can't read it, so it hides nothing here.
      }
    });
    /** The same rules as for the picture: dots in place of what is covered. */
    const text = (from: string) => {
      let out = from;
      for (const { start, end } of findPrivate(from, { contacts: true, typed: words }))
        out = out.slice(0, start) + '\u2022'.repeat(end - start) + out.slice(end);
      return out;
    };
    return capturePage(
      {
        // Something has to stand there; nothing has this name.
        hidden: hidden.join(',') || 'recorder-hides-nothing',
        text,
        keep: (typed) => known.includes(typed.trim()) && text(typed) === typed,
        askFrame(frame) {
          frame.__recorderFrame = crypto.randomUUID?.() ?? `${Math.random()}`;
          return frame.__recorderFrame;
        },
      },
      clicked,
    );
  },
};
