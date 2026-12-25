import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { getEnv } from '@/env';

/**
 * Keys for different jobs, all derived from AUTH_SECRET, so one can't be used
 * in place of another. Changing AUTH_SECRET makes stored secrets unreadable.
 */
type Purpose =
  | 'visit-token'
  | 'visitor'
  | 'rate-limit'
  | 'demo-email'
  | 'webhook-secret'
  | 'ai-key'
  | 'browser-session'
  | 'assistant'
  | 'speech-key'
  | 'zanoo-sign-in';

const keys = new Map<string, Buffer>();

function keyFor(purpose: Purpose): Buffer {
  const secret = getEnv().AUTH_SECRET;
  const cached = keys.get(`${purpose}\n${secret}`);
  if (cached) return cached;
  const key = Buffer.from(hkdfSync('sha256', secret, '', purpose, 32));
  keys.set(`${purpose}\n${secret}`, key);
  return key;
}

export function keyedHash(purpose: Purpose, text: string): Buffer {
  return createHmac('sha256', keyFor(purpose)).update(text).digest();
}

/** Text nobody else could have written, for handing to a browser and getting back. */
export function sign(purpose: Purpose, value: unknown): string {
  const body = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${body}.${keyedHash(purpose, body).toString('base64url')}`;
}

/** What `sign` was given, or null if it was changed or made up. */
export function unsign(purpose: Purpose, text: string): unknown {
  const [body, signature, extra] = text.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = keyedHash(purpose, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** Encrypts something the server must be able to read again (AES-256-GCM). */
export function seal(purpose: Purpose, text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(purpose), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function unseal(purpose: Purpose, sealed: string): string {
  const bytes = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', keyFor(purpose), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return decipher.update(bytes.subarray(28), undefined, 'utf8') + decipher.final('utf8');
}
