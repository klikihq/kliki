import 'server-only';
import { brand, wordmarkSvg } from '@kliki/brand';
import { PLAYER_DATA_ID, PLAYER_ROOT_ID, type PlayerData } from '@kliki/player';
import { pageHash, playerHash } from '@kliki/player/bundle';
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

/** Our script for the frames that show saved web pages. */
export const pageScriptPath = `/player/page.${pageHash}.js`;

export function playerAssetPath(kind: 'js' | 'css'): string {
  return `/player/player.${playerHash}.${kind}`;
}

/** Policy for pages that show a demo. Only our own player runs; images and sound come from file storage. */
export function playerCsp(
  frameAncestors: string,
  /** `pages`: it has saved web pages, which bring fonts and inline pictures. */
  options: { sends?: boolean; pages?: boolean } = {},
): string {
  const files = fileOrigin();
  const self = new URL(getEnv().APP_URL).origin;
  const img = files === self ? "'self'" : `'self' ${files}`;
  return [
    "default-src 'none'",
    `script-src 'self'${options.pages ? ` ${self}` : ''}`,
    "style-src 'self'",
    `img-src ${img}${options.pages ? ` ${self} data:` : ''}`,
    ...(options.pages ? [`font-src ${self} data:`, 'frame-src data:'] : []),
    `media-src ${img}`,
    // Only pages that report visits, send forms or fetch saved web pages may contact this server.
    ...(options.sends || options.pages ? ["connect-src 'self'"] : []),
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join('; ');
}

export function shell(
  title: string,
  head: string,
  body: string,
  bodyClass = '',
  css = playerAssetPath('css'),
): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${css}">
${head}
</head>
<body class="kp-page${bodyClass ? ` ${bodyClass}` : ''}">
${body}
</body>
</html>`;
}

/** Below what visitors open directly. Never inside other people's sites. */
export function madeWith(): string {
  const [before = '', after = ''] = getT()('publicDemo.madeWith', { brand: '|' }).split('|');
  const mark = wordmarkSvg({ ink: brand.colors.ink, accent: brand.colors.accent });
  return `<p class="kp-made"><a href="${brand.source}" target="_blank" rel="noopener">${escapeHtml(before.trim())} ${mark} ${escapeHtml(after.trim())}</a></p>`;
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
  const page = data.mode === 'page';
  const body = [
    banner ? `<p class="kp-banner" role="status">${escapeHtml(banner)}</p>` : '',
    page
      ? `<header class="kp-top">${data.theme.logo ? `<img src="${escapeHtml(data.theme.logo.src)}" alt="">` : ''}<h1>${escapeHtml(title)}</h1><a data-kp-offer hidden></a></header>`
      : '',
    `<main class="kp-main kp-main--${data.mode}">`,
    `<div id="${PLAYER_ROOT_ID}" class="kp-host" data-failed="${escapeHtml(t('player.failed'))}"><noscript>${escapeHtml(t('player.noScript'))}</noscript></div>`,
    `</main>`,
    page ? madeWith() : '',
    `<script type="application/json" id="${PLAYER_DATA_ID}">${jsonForScript(data)}</script>`,
  ].join('\n');
  return shell(title, head, body, data.mode === 'embed' ? 'kp-page--embed' : '');
}

const unplugged =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m19 5 3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4ZM7.5 13.5 10 11M10.5 16.5 13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"/></svg>';

/** A plain message page, such as "this link has expired". */
export function messagePage(title: string, message: string, extra = ''): string {
  return shell(
    title,
    '<meta name="robots" content="noindex, nofollow">',
    `<main class="kp-main kp-notice"><div class="kp-card${extra ? '' : ' kp-card--plain'}">${extra ? '' : unplugged}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${extra}</div>${madeWith()}</main>`,
  );
}

type Question = {
  title: string;
  body: string;
  action: string;
  submit: string;
  error?: string | undefined;
  field: { name: string; label: string; attributes: string };
  /** Sent along unchanged. */
  hidden?: Record<string, string>;
  /** More HTML after the form. */
  after?: string;
};

/** A page with one question, posted back to the demo's own address. */
function questionPage(q: Question): string {
  const hidden = Object.entries(q.hidden ?? {})
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`)
    .join('');
  const form = `<form method="post" action="${escapeHtml(q.action)}" class="kp-form">${hidden}
<label for="answer">${escapeHtml(q.field.label)}</label>
<input id="answer" name="${q.field.name}" ${q.field.attributes} required${q.error ? ' aria-invalid="true" aria-describedby="answer-error"' : ''} autofocus>
${q.error ? `<p id="answer-error" class="kp-form-error" role="alert">${escapeHtml(q.error)}</p>` : ''}
<button type="submit" class="kp-btn">${escapeHtml(q.submit)}</button>
</form>${q.after ?? ''}`;
  return messagePage(q.title, q.body, form);
}

export function passwordPage(action: string, error?: string): string {
  const t = getT();
  return questionPage({
    title: t('publicDemo.passwordTitle'),
    body: t('publicDemo.passwordBody'),
    action,
    error,
    submit: t('publicDemo.passwordSubmit'),
    field: {
      name: 'password',
      label: t('publicDemo.passwordLabel'),
      attributes: 'type="password" autocomplete="current-password" maxlength="128"',
    },
  });
}

export function emailPage(action: string, error?: string): string {
  const t = getT();
  return questionPage({
    title: t('publicDemo.emailTitle'),
    body: t('publicDemo.emailBody'),
    action,
    error,
    submit: t('publicDemo.emailSubmit'),
    field: {
      name: 'email',
      label: t('fields.email'),
      attributes: 'type="email" autocomplete="email" maxlength="254"',
    },
  });
}

export function codePage(action: string, email: string, error?: string): string {
  const t = getT();
  return questionPage({
    title: t('publicDemo.codeTitle'),
    body: t('publicDemo.codeBody', { email }),
    action,
    error,
    submit: t('publicDemo.codeSubmit'),
    hidden: { email },
    field: {
      name: 'code',
      label: t('publicDemo.codeLabel'),
      attributes: 'type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="12"',
    },
    after: `<p><a href="${escapeHtml(action)}">${escapeHtml(t('publicDemo.codeAgain'))}</a></p>`,
  });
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
