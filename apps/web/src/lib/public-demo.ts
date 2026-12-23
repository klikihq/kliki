import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/env';
import { PUBLIC_LINK_SECONDS } from './assets';
import { checkDemoPassword, resolvePublicDemo } from './demos';
import { getT } from './i18n';
import { signedPlayerData } from './player-data';
import { htmlResponse, messagePage, passwordPage, playerCsp, playerPage } from './player-page';
import { rateLimit } from './rate-limit';
import { clientAddress, isSameOrigin, readBody } from './request';
import { frameAncestors, listEmbedDomains, themeFor } from './theme';

/**
 * Share links (/d/:id) and embeds (/embed/:id). Both show the live version
 * only. A password, when set, is asked for on a form; a correct one sets a
 * cookie tied to that password, so changing the password locks people out.
 */

type Mode = 'page' | 'embed';

const cookieName = (publicId: string) => `demo_access_${publicId}`;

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

function accessCookie(publicId: string, passwordHash: string, mode: Mode): string {
  const secure = getEnv().APP_URL.startsWith('https://');
  // Embeds sit on other sites, so their cookie must be sent in third-party frames.
  const sameSite = mode === 'embed' && secure ? 'None' : 'Lax';
  return [
    `${cookieName(publicId)}=${accessToken(publicId, passwordHash)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    secure ? 'Secure' : '',
    `Max-Age=${60 * 60 * 12}`,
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

  const { demo, content } = found;
  const action = `/${mode === 'page' ? 'd' : 'embed'}/${demo.publicId}`;
  let setCookie: string | undefined;

  if (demo.passwordHash) {
    if (request.method === 'POST') {
      if (!isSameOrigin(request)) return new Response('Forbidden', { status: 403 });
      if (!(await rateLimit(`demo-password:${demo.publicId}:${clientAddress(request)}`, 10, 300))) {
        return htmlResponse(passwordPage(action, t('publicDemo.rateLimited')), {
          status: 429,
          csp,
          headers: frame,
        });
      }
      const form = new URLSearchParams(new TextDecoder().decode(await readBody(request, 4096)));
      if (!(await checkDemoPassword(demo.passwordHash, form.get('password') ?? ''))) {
        return htmlResponse(passwordPage(action, t('publicDemo.passwordWrong')), {
          status: 401,
          csp,
          headers: frame,
        });
      }
      setCookie = accessCookie(demo.publicId, demo.passwordHash, mode);
    } else if (!hasAccess(request, demo.publicId, demo.passwordHash)) {
      return htmlResponse(passwordPage(action), { status: 401, csp, headers: frame });
    }
  } else if (request.method === 'POST') {
    return Response.redirect(new URL(action, getEnv().APP_URL), 303);
  }

  const theme = await themeFor(demo.workspaceId);
  const data = await signedPlayerData(content, demo.workspaceId, theme, mode, PUBLIC_LINK_SECONDS);
  const url = `${getEnv().APP_URL}/d/${demo.publicId}`;
  const html = playerPage(data, {
    index: mode === 'page' && demo.visibility === 'public' && !demo.passwordHash,
    url,
    ogImage: demo.passwordHash || !content.steps.length ? null : `${url}/og`,
  });
  return htmlResponse(html, {
    csp,
    headers: { ...frame, ...(setCookie ? { 'Set-Cookie': setCookie } : {}) },
  });
}
