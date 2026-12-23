import 'server-only';
import { brand } from '@kliki/brand';
import { PLAYER_DATA_ID, PLAYER_ROOT_ID, type PlayerData } from '@kliki/player';
import { playerHash } from '@kliki/player/bundle';
import { jsonForScript } from '@kliki/schema';
import { getEnv } from '@/env';
import { escapeHtml } from './html';
import { getT } from './i18n';
import { fileOrigin } from './storage';

export type PageMeta = {
  /** Lets search engines list the page. Only public demos. */
  index: boolean;
  /** Absolute address of the social preview image, when the demo may show one. */
  ogImage?: string | null;
  /** Canonical address of the page. */
  url?: string;
};

export function playerAssetPath(kind: 'js' | 'css'): string {
  return `/player/player.${playerHash}.${kind}`;
}

/** Policy for pages that show a demo. Only our own player runs; images come from file storage. */
export function playerCsp(frameAncestors: string): string {
  const files = fileOrigin();
  const self = new URL(getEnv().APP_URL).origin;
  const img = files === self ? "'self'" : `'self' ${files}`;
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    `img-src ${img}`,
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join('; ');
}

function shell(title: string, head: string, body: string, bodyClass = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${playerAssetPath('css')}">
${head}
</head>
<body class="kp-page${bodyClass ? ` ${bodyClass}` : ''}">
${body}
</body>
</html>`;
}

/** A page that plays a demo. */
export function playerPage(data: PlayerData, meta: PageMeta, banner?: string): string {
  const t = getT();
  const title = data.title || brand.name;
  const head = [
    `<meta name="robots" content="${meta.index ? 'index, follow' : 'noindex, nofollow'}">`,
    `<meta name="referrer" content="strict-origin-when-cross-origin">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:site_name" content="${escapeHtml(brand.name)}">`,
    meta.url ? `<meta property="og:url" content="${escapeHtml(meta.url)}">` : '',
    meta.url && meta.index ? `<link rel="canonical" href="${escapeHtml(meta.url)}">` : '',
    meta.ogImage
      ? `<meta property="og:image" content="${escapeHtml(meta.ogImage)}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">`
      : '',
    `<script src="${playerAssetPath('js')}" defer></script>`,
  ]
    .filter(Boolean)
    .join('\n');
  const body = [
    banner ? `<p class="kp-banner" role="status">${escapeHtml(banner)}</p>` : '',
    `<main class="kp-main kp-main--${data.mode}">`,
    `<div id="${PLAYER_ROOT_ID}" class="kp-host" data-failed="${escapeHtml(t('player.failed'))}"><noscript>${escapeHtml(t('player.noScript'))}</noscript></div>`,
    `</main>`,
    `<script type="application/json" id="${PLAYER_DATA_ID}">${jsonForScript(data)}</script>`,
  ].join('\n');
  return shell(title, head, body, data.mode === 'embed' ? 'kp-page--embed' : '');
}

/** A plain message page, such as "this link has expired". */
export function messagePage(title: string, message: string, extra = ''): string {
  return shell(
    title,
    '<meta name="robots" content="noindex, nofollow">',
    `<main class="kp-main kp-notice"><div class="kp-card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${extra}</div></main>`,
  );
}

/** Asks for a demo's password. Posts back to the same address. */
export function passwordPage(action: string, error?: string): string {
  const t = getT();
  const form = `<form method="post" action="${escapeHtml(action)}" class="kp-form">
<label for="password">${escapeHtml(t('publicDemo.passwordLabel'))}</label>
<input id="password" name="password" type="password" required autocomplete="current-password" maxlength="128"${error ? ' aria-invalid="true" aria-describedby="password-error"' : ''} autofocus>
${error ? `<p id="password-error" class="kp-form-error" role="alert">${escapeHtml(error)}</p>` : ''}
<button type="submit" class="kp-btn">${escapeHtml(t('publicDemo.passwordSubmit'))}</button>
</form>`;
  return messagePage(t('publicDemo.passwordTitle'), t('publicDemo.passwordBody'), form);
}

export function htmlResponse(
  html: string,
  init: { status?: number; csp: string; cache?: string; headers?: Record<string, string> },
) {
  return new Response(html, {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': init.csp,
      'Cache-Control': init.cache ?? 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...init.headers,
    },
  });
}
