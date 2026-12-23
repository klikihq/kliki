import { NextResponse, type NextRequest } from 'next/server';
import { getEnv } from '@/env';
import { INVITE_COOKIE } from '@/lib/registration';
import { findInvite } from '@/lib/workspaces';

/**
 * Remembers the invite while the visitor signs in or creates an account,
 * then sends them on. The cookie lets an invited person register when
 * registration is otherwise closed.
 */
export async function GET(request: NextRequest, context: RouteContext<'/invite/[token]/start'>) {
  const { token } = await context.params;
  const base = getEnv().APP_URL;
  if (!(await findInvite(token)))
    return NextResponse.redirect(new URL(`/invite/${encodeURIComponent(token)}`, base));

  const to = request.nextUrl.searchParams.get('to') === 'sign-up' ? '/sign-up' : '/sign-in';
  const next = `/invite/${encodeURIComponent(token)}`;
  const response = NextResponse.redirect(new URL(`${to}?next=${encodeURIComponent(next)}`, base));
  response.cookies.set(INVITE_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: base.startsWith('https://'),
    path: '/',
    maxAge: 60 * 60 * 24,
  });
  return response;
}
