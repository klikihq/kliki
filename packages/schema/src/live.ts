/** What the live editing server and the editor tell each other, besides the document itself. */

/** Where the editor finds it, on the app's own address. */
export const LIVE_PATH = '/live';

export type LiveMessage =
  | { t: 'comments' }
  | { t: 'image'; id: string }
  | { t: 'published' }
  /** Their role changed; from now on it decides what the server accepts. */
  | { t: 'role'; role: string }
  /** Nothing more will come, and trying again won't help. */
  | { t: 'out'; why: 'access' | 'gone' };

/** What everyone sees of someone who has the demo open. `user` is filled in by the server. */
export type Presence = {
  user: { id: string; name: string; color: string; viewer: boolean };
  /** Selected step id, or "end". */
  step: string | null;
  /** Mouse position on that step's picture, in percent. */
  cursor: { x: number; y: number } | null;
};

/** Dark enough for white text on them (at least 4.5 to 1). */
export const presenceColors = [
  '#b42318',
  '#9a3412',
  '#854d0e',
  '#3f6212',
  '#166534',
  '#0f766e',
  '#0369a1',
  '#1d4ed8',
  '#6d28d9',
  '#a21caf',
  '#be185d',
  '#475569',
] as const;
