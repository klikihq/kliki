import type { z } from 'zod';

export type Part =
  | { type: 'text'; text: string }
  | { type: 'image'; mime: 'image/jpeg' | 'image/png'; data: Uint8Array };

export type Question<T> = {
  /** Short name for the answer's shape: letters and underscores. */
  name: string;
  /** Our instructions. Never put page content here. */
  system: string;
  parts: Part[];
  schema: z.ZodType<T>;
  /** Room for the answer, thinking included. */
  maxTokens?: number;
  signal?: AbortSignal;
};

export type Usage = { input: number; output: number };
export type Answer<T> = { value: T; usage: Usage };

export type AiErrorCode =
  | 'bad_key'
  | 'bad_model'
  | 'bad_request'
  | 'no_credit'
  | 'busy'
  | 'refused'
  | 'unreadable'
  | 'unreachable'
  | 'stopped';

export class AiError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    /** Failed answers can still cost money. */
    public readonly usage: Usage = { input: 0, output: 0 },
    /** What the provider said, for the server's log. Never shown to people. */
    public readonly detail = '',
  ) {
    super(code);
    this.name = 'AiError';
  }
}

export interface AiProvider {
  ask<T>(question: Question<T>): Promise<Answer<T>>;
}
