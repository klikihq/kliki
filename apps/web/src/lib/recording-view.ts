/** What the page of a running recording knows. Safe in the browser: types and small helpers only. */
import type { Ask, EndReason, Mode } from '@kliki/autopilot';

export type RunStatus = 'questions' | 'review' | 'active' | 'ended';
export type RunEnd = EndReason | 'server_stopped' | 'month_limit';

export type RunState = {
  status: RunStatus;
  mode: Mode | null;
  ask: Ask | null;
  /** Position in the plan, from 0. */
  current: number;
  recorded: number;
  endReason: RunEnd | null;
  /** US dollars so far, the plan included. */
  spent: number;
  demoId: string | null;
  log: { n: number; code: string; detail: string | null; at: string }[];
};

/** Tells two questions of the same kind apart, so a late click can't answer a newer one. */
export const askDetail = (ask: Ask): string =>
  ask.kind === 'risk'
    ? `${ask.risk} ${ask.label}`
    : ask.kind === 'site'
      ? ask.host
      : ask.kind === 'dialog'
        ? ask.message
        : ask.kind === 'stuck'
          ? ask.step
          : '';

export const dollars = (amount: number) =>
  `$${amount > 0 && amount < 0.01 ? '0.01' : amount.toFixed(2)}`;
