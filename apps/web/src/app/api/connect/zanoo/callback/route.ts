import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { getEnv } from '@/env';
import { RuleError } from '@/lib/rule-error';
import { getSession } from '@/lib/session';
import { WorkspaceError } from '@/lib/workspaces';
import { finishZanoo, ZANOO_COOKIE } from '@/lib/zanoo-connection';

/** Zanoo sends the browser back here, with a code or the reason why there is none. */
export async function GET(request: NextRequest) {
  const { APP_URL } = getEnv();
  const go = (path: string) => {
    const response = NextResponse.redirect(new URL(path, APP_URL), 303);
    // The code in this address must not travel on, and the cookie works once.
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(ZANOO_COOKIE, '', { path: '/api/connect/zanoo', maxAge: 0 });
    return response;
  };
  const session = await getSession();
  if (!session) return go('/sign-in');
  const cookie = (await cookies()).get(ZANOO_COOKIE)?.value;
  try {
    const { workspaceId, result } = await finishZanoo(
      session.user.id,
      cookie,
      request.nextUrl.searchParams,
    );
    return go(workspaceId ? `/w/${workspaceId}/settings?zanoo=${result}#webhooks` : '/');
  } catch (error) {
    if (error instanceof RuleError || error instanceof WorkspaceError) return go('/');
    throw error;
  }
}
