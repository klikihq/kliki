import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getAuth } from './auth';

/** The signed-in user's session for this request, or null. */
export const getSession = cache(async () => {
  const requestHeaders = await headers(); // first, so the page is never built ahead of time
  return getAuth().api.getSession({ headers: requestHeaders });
});

/** The signed-in user. Sends visitors to sign in, then back to `next`. */
export async function requireUser(next?: string) {
  const session = await getSession();
  if (!session) redirect(next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in');
  return session.user;
}

const HERE = 'http://this.invalid';

/** Only same-site paths, so a crafted link can't send people elsewhere after sign-in. */
export function safeNext(value: string | string[] | undefined | null): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !v.startsWith('/') || !URL.canParse(v, HERE)) return undefined;
  // As a browser reads it: it drops tabs and line breaks and turns \ into /.
  const url = new URL(v, HERE);
  return url.origin === HERE ? url.pathname + url.search + url.hash : undefined;
}
