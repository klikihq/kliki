/** Shared by the web app and the live editing server. Needs Node.js. */
import { contentAssetIds, type DemoContent } from '@kliki/schema';
import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * Tells whether two demos are the same. Parts that were added later are
 * left out when unused, so demos published before they existed don't look changed.
 */
export function hashContent(content: DemoContent): string {
  const text = JSON.stringify(content, (key, value: unknown) =>
    // Viewers never get it.
    key === 'pageAside' ||
    (['form', 'next', 'voice', 'video', 'page', 'k', 'from'].includes(key) && value === null) ||
    (key === 'heading' && value === '') ||
    (key === 'frame' && value === 'none') ||
    (key === 'language' && value === 'en') ||
    (key === 'langs' && !Object.keys(value as object).length) ||
    (['variables', 'choices', 'translations', 'cues'].includes(key) &&
      Array.isArray(value) &&
      !value.length)
      ? undefined
      : value,
  );
  return createHash('sha256').update(text).digest('hex');
}

/** What the demo's own row says about the draft. */
export function draftFields(content: DemoContent) {
  return {
    title: content.title.trim(),
    stepCount: content.steps.length,
    coverAssetId: content.steps.find((s) => s.assetId)?.assetId ?? null,
    draftAssetIds: contentAssetIds(content),
    draftHash: hashContent(content),
  };
}

export const MAX_UPDATE_BYTES = 2 * 1024 * 1024;
export const MAX_DOC_BYTES = 8 * 1024 * 1024;

/** Lets one signed-in person open one demo on the live server, within a minute. */
export type LivePass = { user: string; session: string; demo: string; until: number };

const mac = (secret: string, body: string) =>
  createHmac('sha256', Buffer.from(hkdfSync('sha256', secret, '', 'live-pass', 32)))
    .update(body)
    .digest();

export function signLivePass(secret: string, pass: LivePass): string {
  const body = Buffer.from(JSON.stringify(pass)).toString('base64url');
  return `${body}.${mac(secret, body).toString('base64url')}`;
}

export function openLivePass(secret: string, text: string, now = Date.now()): LivePass | null {
  const [body, signature, extra] = text.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = mac(secret, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const pass = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LivePass;
  return pass.until > now ? pass : null;
}
