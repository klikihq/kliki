import 'server-only';
import { brand } from '@kliki/brand';
import { emailAllowed } from '@kliki/schema';
import { getT } from './i18n';
import { sendMail } from './mail';
import { rateLimit } from './rate-limit';
import { keyedHash, sign, unsign } from './secrets';

/**
 * Demos limited to approved email addresses. A viewer proves an address is
 * theirs with a code sent to it. Codes are computed, not stored: one lasts
 * until the end of the next ten-minute window.
 */

const WINDOW_MS = 10 * 60_000;
export const EMAIL_ACCESS_SECONDS = 12 * 3600;

function codeFor(publicId: string, email: string, window: number): string {
  const hash = keyedHash('demo-email', `code\n${publicId}\n${email}\n${window}`);
  return String(hash.readUIntBE(0, 6) % 1_000_000).padStart(6, '0');
}

const windowOf = (now: number) => Math.floor(now / WINDOW_MS);
export const cleanEmail = (value: string) => value.trim().toLowerCase().slice(0, 254);

/**
 * Sends a code if the address is on the list. The caller shows the same
 * answer either way, so the list can't be guessed at.
 */
export async function sendAccessCode(
  demo: { publicId: string; allowedEmails: string[] },
  given: string,
  now = Date.now(),
): Promise<void> {
  const email = cleanEmail(given);
  if (!emailAllowed(demo.allowedEmails, email)) return;
  if (!(await rateLimit(`demo-email-send:${demo.publicId}:${email}`, 3, 600))) return;
  const t = getT();
  const code = codeFor(demo.publicId, email, windowOf(now));
  // Not waited for: the time taken would tell listed addresses from others.
  void sendMail(
    email,
    t('publicDemo.codeSubject', { code }),
    t('publicDemo.codeMail', { code, brand: brand.name }),
  ).catch((error: unknown) =>
    console.error('Access code email:', error instanceof Error ? error.message : 'failed'),
  );
}

/** A pass to keep in a cookie, or null if the code is wrong, old or tried too often. */
export async function checkAccessCode(
  demo: { publicId: string; allowedEmails: string[] },
  given: string,
  code: string,
  now = Date.now(),
): Promise<string | null> {
  const email = cleanEmail(given);
  // Counted for every address, listed or not. Ten tries at a million codes.
  if (!(await rateLimit(`demo-email-code:${demo.publicId}:${email}`, 10, 1200))) return null;
  if (!emailAllowed(demo.allowedEmails, email)) return null;
  const window = windowOf(now);
  const typed = code.replace(/\s/g, '');
  const right = [window, window - 1].some((w) => codeFor(demo.publicId, email, w) === typed);
  return right
    ? sign('demo-email', { d: demo.publicId, m: email, x: now + EMAIL_ACCESS_SECONDS * 1000 })
    : null;
}

/** Checked on every visit, so taking someone off the list locks them out at once. */
export function hasEmailAccess(
  demo: { publicId: string; allowedEmails: string[] },
  pass: string | null,
  now = Date.now(),
): boolean {
  const value = pass ? (unsign('demo-email', pass) as { d: string; m: string; x: number }) : null;
  return (
    !!value &&
    value.d === demo.publicId &&
    value.x > now &&
    emailAllowed(demo.allowedEmails, value.m)
  );
}
