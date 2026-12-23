import { AsyncLocalStorage } from 'node:async_hooks';
import { db } from '@kliki/db';
import { getEnv } from '@/env';
import { findInvite } from './workspaces';

/**
 * Who may create an account:
 * - the very first account, but only through the setup page (it becomes the administrator);
 * - anyone, if ALLOW_REGISTRATION is on;
 * - otherwise only someone holding a valid invite (the invite cookie is set by /invite/<token>/start).
 */

export const INVITE_COOKIE = 'pending_invite';

const setupScope = new AsyncLocalStorage<true>();

/** Runs `fn` as the setup page. Only inside it can the first account be created. */
export function runAsSetup<T>(fn: () => Promise<T>): Promise<T> {
  return setupScope.run(true, fn);
}

export type RegistrationDecision =
  | { allowed: true; isAdmin: boolean }
  | { allowed: false; reason: 'setup_required' | 'registration_closed' };

export async function decideRegistration(
  email: string,
  inviteToken: string | undefined,
): Promise<RegistrationDecision> {
  const users = await db.user.count();
  if (users === 0) {
    return setupScope.getStore()
      ? { allowed: true, isAdmin: true }
      : { allowed: false, reason: 'setup_required' };
  }
  if (getEnv().ALLOW_REGISTRATION) return { allowed: true, isAdmin: false };
  if (inviteToken) {
    const invite = await findInvite(inviteToken);
    if (invite && (!invite.email || invite.email === email.toLowerCase()))
      return { allowed: true, isAdmin: false };
  }
  return { allowed: false, reason: 'registration_closed' };
}

/** Whether the sign-up form should be offered at all. */
export async function registrationOpen(inviteToken: string | undefined): Promise<boolean> {
  if (getEnv().ALLOW_REGISTRATION) return true;
  return !!inviteToken && !!(await findInvite(inviteToken));
}

export function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}
