import 'server-only';
import { createHash } from 'node:crypto';
import {
  fontStacks,
  matchDemos,
  textColorOn,
  type RoutingContent,
  type ShowcaseContent,
} from '@kliki/schema';
import { signAssets, PUBLIC_LINK_SECONDS } from './assets';
import { escapeHtml as h } from './html';
import { getT } from './i18n';
import { pageCss } from './page-styles';
import { publicPage, type DemoCard } from './pages';
import { htmlResponse, messagePage, playerCsp, shell } from './player-page';
import { fileOrigin } from './storage';
import { frameAncestors, listEmbedDomains, themeFor } from './theme';

/**
 * Showcases and routing pages for visitors (/p/:id), and the same pages as a
 * demo hub inside another app (/embed/p/:id). Plain HTML and ordinary forms:
 * they need no script, and nothing about the visitor is stored.
 */

type Mode = 'page' | 'embed';

const hash = createHash('sha256').update(pageCss).digest('hex').slice(0, 12);
export const pageStylesPath = `/player/pages.${hash}.css`;

export async function servePublicPage(
  request: Request,
  publicId: string,
  mode: Mode,
): Promise<Response> {
  const t = getT();
  const found = await publicPage(publicId);
  const ancestors =
    mode === 'embed'
      ? frameAncestors(found ? await listEmbedDomains(found.workspaceId) : [])
      : "'none'";
  const headers = mode === 'page' ? { 'X-Frame-Options': 'DENY' } : undefined;
  if (!found)
    return htmlResponse(messagePage(t('publicPage.missingTitle'), t('publicPage.missingBody')), {
      status: 404,
      csp: playerCsp(ancestors),
      headers,
    });

  const { page, cards } = found;
  const query = new URL(request.url).searchParams;
  const theme = await themeFor(found.workspaceId);
  const vars = `:root{--color:${theme.color};--on:${textColorOn(theme.color)};--font:${fontStacks[theme.font]};--radius:${theme.radius}px}`;
  const files = fileOrigin();
  const csp = [
    "default-src 'none'",
    `style-src 'self' 'sha256-${createHash('sha256').update(vars).digest('base64')}'`,
    `img-src 'self' ${files}`,
    "frame-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${ancestors}`,
  ].join('; ');
  const send = (body: string) =>
    htmlResponse(
      shell(
        page.title,
        `<meta name="robots" content="noindex, nofollow">\n<meta name="referrer" content="strict-origin-when-cross-origin">\n<style>${vars}</style>`,
        body,
        mode === 'embed' ? 'widget' : '',
        pageStylesPath,
      ),
      { csp, headers },
    );

  const self = `/${mode === 'embed' ? 'embed/' : ''}p/${found.publicId}`;
  // In a widget the demo opens in place, with a way back to the list.
  const opened = mode === 'embed' ? query.get('open') : null;
  const demo = opened ? [...cards.values()].find((c) => c.publicId === opened) : undefined;
  if (demo) {
    query.delete('open');
    const back = query.size ? `${self}?${query}` : self;
    return send(
      `<div class="top"><a href="${h(back)}">${h(t('publicPage.back'))}</a></div>
<iframe class="frame" src="/embed/${h(demo.publicId)}" title="${h(demo.title || t('publicPage.untitled'))}" allow="fullscreen" allowfullscreen></iframe>`,
    );
  }

  const href = (card: DemoCard) => {
    if (mode === 'page') return `/d/${card.publicId}`;
    const params = new URLSearchParams(query);
    params.set('open', card.publicId);
    return `${self}?${params}`;
  };
  const list = (demos: DemoCard[]) =>
    `<ul class="demos">${demos
      .map(
        (c) =>
          `<li><a href="${h(href(c))}">${
            c.cover
              ? `<img src="${h(c.cover.src)}"${c.cover.srcset ? ` srcset="${h(c.cover.srcset)}" sizes="320px"` : ''} alt="" loading="lazy">`
              : '<i></i>'
          }<span>${h(c.title || t('publicPage.untitled'))}</span></a></li>`,
      )
      .join('')}</ul>`;
  const pick = (ids: string[]) => ids.flatMap((id) => cards.get(id) ?? []);

  let logo = '';
  if (theme.logoAssetId) {
    const [image] = await signAssets(found.workspaceId, [theme.logoAssetId], PUBLIC_LINK_SECONDS);
    if (image) logo = `<img class="logo" src="${h(image.src)}" alt="">`;
  }
  const head = `${logo}<h1>${h(page.title)}</h1>${page.content.intro ? `<p class="intro">${h(page.content.intro)}</p>` : ''}`;
  const body =
    page.kind === 'showcase'
      ? showcase(page.content, query, { self, mode, pick, list, total: cards.size })
      : routing(page.content, query, { self, pick, list });
  return send(`<main>${head}${body}</main>`);
}

type Tools = {
  self: string;
  pick: (ids: string[]) => DemoCard[];
  list: (demos: DemoCard[]) => string;
};

/** Search helps once there is something to search through. A hub always has it. */
const SEARCH_FROM = 7;

function showcase(
  content: ShowcaseContent,
  query: URLSearchParams,
  { self, mode, pick, list, total }: Tools & { mode: Mode; total: number },
): string {
  const t = getT();
  const find = (query.get('find') ?? '').trim().slice(0, 100);
  const words = find.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const search =
    mode === 'embed' || find || total >= SEARCH_FROM
      ? `<form class="find" role="search" action="${h(self)}"><input type="search" name="find" value="${h(find)}" maxlength="100" aria-label="${h(t('publicPage.search'))}" placeholder="${h(t('publicPage.search'))}"><button>${h(t('publicPage.searchButton'))}</button></form>`
      : '';
  let shown = 0;
  const sections = content.sections
    .map((section) => {
      const demos = pick(section.demos).filter((c) => {
        const text = `${c.title} ${section.title}`.toLocaleLowerCase();
        return words.every((w) => text.includes(w));
      });
      shown += demos.length;
      if (!demos.length) return '';
      return `<section>${section.title ? `<h2>${h(section.title)}</h2>` : ''}${list(demos)}</section>`;
    })
    .join('');
  const found = find
    ? `<p class="none" role="status">${h(shown ? t('publicPage.found', { count: shown, find }) : t('publicPage.nothing', { find }))} <a href="${h(self)}">${h(t('publicPage.showAll'))}</a></p>`
    : shown
      ? ''
      : `<p class="none">${h(t('publicPage.empty'))}</p>`;
  return `${search}${found}${sections}`;
}

function routing(content: RoutingContent, query: URLSearchParams, tools: Tools): string {
  const t = getT();
  const answers: Record<string, string> = {};
  content.questions.forEach((q, i) => {
    const option = q.options.find((o) => o.id === query.get(`q${i + 1}`));
    if (option) answers[q.id] = option.id;
  });
  const complete = content.questions.every((q) => answers[q.id]);
  if (!complete || query.has('change')) {
    const questions = content.questions
      .map(
        (q, i) =>
          `<fieldset><legend>${h(q.text)}</legend>${q.options
            .map(
              (o) =>
                `<label class="option"><input type="radio" name="q${i + 1}" value="${h(o.id)}" required${answers[q.id] === o.id ? ' checked' : ''}>${h(o.text)}</label>`,
            )
            .join('')}</fieldset>`,
      )
      .join('');
    return `<form class="ask" action="${h(tools.self)}">${questions}<button>${h(t('publicPage.showDemos'))}</button></form>`;
  }
  const { demos } = matchDemos(content, answers);
  // Rules may name demos that were taken offline since.
  const found = tools.pick(demos);
  const cards = found.length ? found : tools.pick(content.otherwise);
  const given = content.questions
    .map((q) => q.options.find((o) => o.id === answers[q.id])!.text)
    .join(', ');
  const again = new URLSearchParams(query);
  again.set('change', '1');
  return `<h2>${h(t('publicPage.forYou'))}</h2><p class="answers">${h(t('publicPage.answers', { answers: given }))} <a href="${h(`${tools.self}?${again}`)}">${h(t('publicPage.change'))}</a></p>${
    cards.length ? tools.list(cards) : `<p class="none">${h(t('publicPage.empty'))}</p>`
  }`;
}
