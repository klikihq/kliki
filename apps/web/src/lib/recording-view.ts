/** What the page of a running recording knows. Safe in the browser: types and small helpers only. */
import type { Ask, EndReason, Mode } from '@kliki/autopilot';

export type RunStatus = 'exploring' | 'questions' | 'review' | 'active' | 'ended';
export type RunEnd = EndReason | 'server_stopped' | 'month_limit' | 'no_plan';

export type RunState = {
  /** Goes up with every change. */
  version: number;
  status: RunStatus;
  mode: Mode | null;
  ask: Ask | null;
  /** The same question asked again has another number. */
  askId: number;
  thinking: boolean;
  /** Position in the plan, from 0. */
  current: number;
  recorded: number;
  /** Pages looked at before the plan. */
  seen: number;
  endReason: RunEnd | null;
  /** US dollars so far, the plan included. */
  spent: number;
  demoId: string | null;
  log: { n: number; code: string; detail: string | null; at: string }[];
};

export const dollars = (amount: number) =>
  `$${amount > 0 && amount < 0.01 ? '0.01' : amount.toFixed(2)}`;
