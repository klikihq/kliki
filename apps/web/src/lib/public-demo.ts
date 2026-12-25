import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { features, getEnv } from '@/env';
import { PUBLIC_LINK_SECONDS } from './assets';
import { getAuth } from './auth';
import { checkDemoPassword, resolvePublicDemo } from './demos';
import {
  checkAccessCode,
  cleanEmail,
  EMAIL_ACCESS_SECONDS,
  hasEmailAccess,
  sendAccessCode,
} from './email-access';
import { getT } from './i18n';
import { findShareLink } from './links';
import { signedPlayerData } from './player-data';
import {
  codePage,
  emailPage,
  htmlResponse,
  messagePage,
  passwordPage,
  playerCsp,
  playerPage,
} from './player-page';
import { limitReached, rateLimit } from './rate-limit';
import { clientAddress, isSameOrigin, readBody } from './request';
import { frameAncestors, listEmbedDomains, themeFor } from './theme';
import { isBot, referringSite } from './visitor';
import { visitToken } from './visits';
import { getMembership } from './workspaces';

/** Wrong passwords for one demo, from everyone together. */
const WRONG_PER_HOUR = 500;

/**
 * Share links (/d/:id) and embeds (/embed/:id). Both show the live version
 * only. A password, when set, is asked for on a form; a correct one sets a
 * cookie tied to that password, so changing the password locks people out.
 * A demo can also be limited to approved email addresses (email-access.ts).
 */

type Mode = 'page' | 'embed';

const cookieName = (publicId: string) => `demo_access_${publicId}`;
const emailCookieName = (publicId: string) => `demo_email_${publicId}`;

function accessToken(publicId: string, passwordHash: string): string {
  return createHmac('sha256', getEnv().AUTH_SECRET)
    .update(`demo-access\n${publicId}\n${passwordHash}`)
    .digest('base64url');
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function hasAccess(request: Request, publicId: string, passwordHash: string): boolean {
  const given = readCookie(request, cookieName(publicId));
  if (!given) return false;
  const expected = Buffer.from(accessToken(publicId, passwordHash));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function cookie(name: string, value: string, mode: Mode): string {
  const secure = getEnv().APP_URL.startsWith('https://');
  // Embeds sit on other sites, so their cookie must be sent in third-party frames.
  const sameSite = mode === 'embed' && secure ? 'None' : 'Lax';
  return [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    secure ? 'Secure' : '',
    `Max-Age=${EMAIL_ACCESS_SECONDS}`,
  ]
    .filter(Boolean)
    .join('; ');
}

export async function servePublicDemo(
  request: Request,
  publicId: string,
  mode: Mode,
): Promise<Response> {
  const t = getT();
  const found = await resolvePublicDemo(publicId);
  const workspaceId = found.status === 'ok' ? found.demo.workspaceId : null;
  const ancestors =
    mode === 'embed'
      ? frameAncestors(workspaceId ? await listEmbedDomains(workspaceId) : [])
      : "'none'";
  const csp = playerCsp(ancestors);
  const frame = mode === 'page' ? { 'X-Frame-Options': 'DENY' } : undefined;

  if (found.status !== 'ok') {
    const expired = found.status === 'expired';
    return htmlResponse(
      messagePage(
        t(expired ? 'publicDemo.expiredTitle' : 'publicDemo.missingTitle'),
        t(expired ? 'publicDemo.expiredBody' : 'publicDemo.missingBody'),
      ),
      { status: expired ? 410 : 404, csp, headers: frame },
    );
  }

  const { demo, content, versionId } = found;
  // The tracked link survives the password and email questions.
  const via = new URL(request.url).searchParams.get('via');
  const link = await findShareLink(demo.id, via);
  const action = `/${mode === 'page' ? 'd' : 'embed'}/${demo.publicId}${
    link ? `?via=${encodeURIComponent(via!)}` : ''
  }`;
  const ask = (html: string, status: number) => htmlResponse(html, { status, csp, headers: frame });
  const cookies: string[] = [];

  let form = new URLSearchParams();
  const needsPassword =
    !!demo.passwordHash && !hasAccess(request, demo.publicId, demo.passwordHash);
  const needsEmail =
    demo.allowedEmails.length > 0 &&
    !hasEmailAccess(demo, readCookie(request, emailCookieName(demo.publicId)));
  if (request.method === 'POST') {
    if (!isSameOrigin(request)) return new Response('Forbidden', { status: 403 });
    form = new URLSearchParams(new TextDecoder().decode(await readBody(request, 4096)));
  }

  if (demo.passwordHash && needsPassword) {
    if (!form.has('password')) return ask(passwordPage(action), 401);
    if (!(await rateLimit(`demo-password:${demo.publicId}:${clientAddress(request)}`, 10, 300)))
      return ask(passwordPage(action, t('publicDemo.rateLimited')), 429);
    // Someone with many addresses gets no further. Only wrong passwords count here, so a
    // demo that many people open at once stays open.
    const wrong = `demo-password-wrong:${demo.publicId}`;
    if (await limitReached(wrong, WRONG_PER_HOUR, 3600))
      return ask(passwordPage(action, t('publicDemo.rateLimited')), 429);
    if (!(await checkDemoPassword(demo.passwordHash, form.get('password') ?? ''))) {
      await rateLimit(wrong, WRONG_PER_HOUR, 3600);
      return ask(passwordPage(action, t('publicDemo.passwordWrong')), 401);
    }
    cookies.push(
      cookie(cookieName(demo.publicId), accessToken(demo.publicId, demo.passwordHash), mode),
    );
  }
  if (needsEmail) {
    if (!features.email())
      return ask(messagePage(t('publicDemo.emailTitle'), t('publicDemo.emailOff')), 503);
    const email = cleanEmail(form.get('email') ?? '');
    const withCookies = (response: Response) => {
      for (const c of cookies) response.headers.append('Set-Cookie', c);
      return response;
    };
    if (!email) return withCookies(ask(emailPage(action), 401));
    if (!(await rateLimit(`demo-email:${demo.publicId}:${clientAddress(request)}`, 20, 600)))
      return ask(emailPage(action, t('publicDemo.rateLimited')), 429);
    if (!form.has('code')) {
      if (!z.email().safeParse(email).success)
        return ask(emailPage(action, t('validation.email')), 401);
      await sendAccessCode(demo, email);
      return ask(codePage(action, email), 401);
    }
    const pass = await checkAccessCode(demo, email, form.get('code') ?? '');
    if (!pass) return ask(codePage(action, email, t('publicDemo.codeWrong')), 401);
    cookies.push(cookie(emailCookieName(demo.publicId), pass, mode));
  }
  if (request.method === 'POST' && !cookies.length)
    return Response.redirect(new URL(action, getEnv().APP_URL), 303);

  const theme = await themeFor(demo.workspaceId);
  const data = await signedPlayerData(
    content,
    demo.workspaceId,
    theme,
    mode,
    PUBLIC_LINK_SECONDS,
    link?.values,
  );
  if (await countsAsVisit(request, demo.workspaceId)) {
    data.track = {
      url: '/api/visits',
      formUrl: '/api/visits/form',
      token: visitToken({
        demoId: demo.id,
        versionId,
        linkId: link?.id ?? null,
        referrer: referringSite(request.headers.get('referer'), new URL(getEnv().APP_URL).origin),
        embedded: mode === 'embed',
      }),
      ask: demo.askFirst,
    };
  }
  const open = !demo.passwordHash && !demo.allowedEmails.length;
  const url = `${getEnv().APP_URL}/d/${demo.publicId}`;
  const html = playerPage(data, {
    index: mode === 'page' && demo.visibility === 'public' && open,
    url,
    ogImage: !open || !content.steps.some((s) => s.assetId) ? null : `${url}/og`,
  });
  const response = htmlResponse(html, {
    csp: playerCsp(ancestors, { sends: !!data.track, pages: data.steps.some((s) => s.page) }),
    headers: frame,
  });
  for (const c of cookies) response.headers.append('Set-Cookie', c);
  return response;
}

/** Known bots, and signed-in members looking at their own demo, aren't visits. */
async function countsAsVisit(request: Request, workspaceId: string): Promise<boolean> {
  if (isBot(request.headers.get('user-agent'))) return false;
  if (!request.headers.has('cookie')) return true;
  const session = await getAuth().api.getSession({ headers: request.headers });
  return !session || !(await getMembership(workspaceId, session.user.id));
}
