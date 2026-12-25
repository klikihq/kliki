import 'server-only';
import { createHash } from 'node:crypto';
import { fontStacks, textColorOn } from '@kliki/schema';
import { PUBLIC_LINK_SECONDS, signAssets } from './assets';
import {
  ask,
  askPerson,
  ASSISTANT_LIMITS,
  publicAssistant,
  type PublicAssistant,
  type ShownTurn,
} from './assistant';
import { escapeHtml as h } from './html';
import { getT } from './i18n';
import { htmlResponse, messagePage, playerCsp, shell } from './player-page';
import { pageStylesPath, topBar } from './public-page';
import { clientAddress, isSameOrigin, readBody } from './request';
import { fileOrigin } from './storage';
import { frameAncestors, listEmbedDomains, themeFor } from './theme';

/**
 * The assistant for visitors (/a/:id), and the same inside another site (/embed/a/:id).
 * Ordinary forms, like showcases: it works without scripts and sets no cookies.
 */

type Mode = 'page' | 'embed';
type View = {
  turns: ShownTurn[];
  talk: string;
  /** Said at the top of the form it belongs to. */
  problem?: string;
  personProblem?: string;
  said?: string;
  question?: string;
  name?: string;
  email?: string;
};

async function headersFor(workspaceId: string | null, mode: Mode) {
  return {
    ancestors:
      mode === 'embed'
        ? frameAncestors(workspaceId ? await listEmbedDomains(workspaceId) : [])
        : "'none'",
    headers: mode === 'page' ? { 'X-Frame-Options': 'DENY' } : undefined,
  };
}

async function missing(mode: Mode) {
  const t = getT();
  const { ancestors, headers } = await headersFor(null, mode);
  return htmlResponse(
    messagePage(t('assistant.public.missingTitle'), t('assistant.public.missingBody')),
    { status: 404, csp: playerCsp(ancestors), headers },
  );
}

async function render(assistant: PublicAssistant, mode: Mode, view: View): Promise<Response> {
  const t = getT();
  const { ancestors, headers } = await headersFor(assistant.workspaceId, mode);
  const theme = await themeFor(assistant.workspaceId);
  const vars = `:root{--color:${theme.color};--on:${textColorOn(theme.color)};--font:${fontStacks[theme.font]};--radius:${theme.radius}px}`;
  const csp = [
    "default-src 'none'",
    `style-src 'self' 'sha256-${createHash('sha256').update(vars).digest('base64')}'`,
    `img-src 'self' ${fileOrigin()}`,
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${ancestors}`,
  ].join('; ');
  let logo = '';
  if (theme.logoAssetId) {
    const [image] = await signAssets(
      assistant.workspaceId,
      [theme.logoAssetId],
      PUBLIC_LINK_SECONDS,
    );
    if (image) logo = `<img class="logo" src="${h(image.src)}" alt="">`;
  }
  const target = mode === 'embed' ? ' target="_blank" rel="noopener"' : '';
  const turns = view.turns
    .map((turn) => {
      const from = turn.sources.flatMap((s) =>
        s.url ? [`<a href="${h(s.url)}"${target}>${h(s.title)}</a>`] : [],
      );
      return `<li><div class="q">${h(turn.question)}</div><div class="a">${h(
        turn.answer ?? t('assistant.public.unknown'),
      )}</div>${from.length ? `<p class="from">${h(t('assistant.public.from'))} ${from.join(', ')}</p>` : ''}</li>`;
    })
    .join('');
  const hidden = `<input type="hidden" name="talk" value="${h(view.talk)}">`;
  const problem = (text: string | undefined, id: string) =>
    text ? `<p id="${id}" class="said" role="alert">${h(text)}</p>` : '';
  const askForm = `<form class="question" method="post">${hidden}
<div><label for="question">${h(t('assistant.public.ask'))}</label>
<textarea id="question" name="question" rows="2" maxlength="${ASSISTANT_LIMITS.question}" required${view.problem ? ' aria-describedby="question-problem"' : ''}>${h(view.question ?? '')}</textarea></div>
${problem(view.problem, 'question-problem')}<button name="do" value="ask">${h(t('assistant.public.send'))}</button></form>`;
  const personForm =
    view.turns.length && view.talk
      ? `<form class="person" method="post">${hidden}<h2>${h(t('assistant.public.personTitle'))}</h2>
<p>${h(t('assistant.public.personBody', { name: assistant.workspaceName }))}</p>
${problem(view.personProblem, 'person-problem')}<div><label for="name">${h(t('assistant.public.yourName'))}</label><input id="name" type="text" name="name" maxlength="80" autocomplete="name" value="${h(view.name ?? '')}"></div>
<div><label for="email">${h(t('assistant.public.yourEmail'))}</label><input id="email" type="email" name="email" maxlength="254" autocomplete="email" required value="${h(view.email ?? '')}"></div>
<button name="do" value="person">${h(t('assistant.public.personSend'))}</button></form>`
      : '';
  const body = `${topBar(logo, mode)}<main><div class="chat"><h1>${h(assistant.title)}</h1>${
    assistant.greeting ? `<p class="intro">${h(assistant.greeting)}</p>` : ''
  }${turns ? `<ul class="turns" role="log">${turns}</ul>` : ''}${
    view.said ? `<p class="said" role="status">${h(view.said)}</p>` : ''
  }${askForm}${personForm}<p class="note">${h(
    t('assistant.public.notice', { name: assistant.workspaceName }),
  )}</p></div></main>`;
  return htmlResponse(
    shell(
      assistant.title,
      `<meta name="robots" content="noindex, nofollow">\n<meta name="referrer" content="strict-origin-when-cross-origin">\n<style>${vars}</style>`,
      body,
      mode === 'embed' ? 'widget' : '',
      pageStylesPath,
    ),
    { csp, headers },
  );
}

export async function showAssistant(publicId: string, mode: Mode): Promise<Response> {
  const assistant = await publicAssistant(publicId);
  return assistant ? render(assistant, mode, { turns: [], talk: '' }) : missing(mode);
}

export async function answerAssistant(
  request: Request,
  publicId: string,
  mode: Mode,
): Promise<Response> {
  const assistant = await publicAssistant(publicId);
  if (!assistant) return missing(mode);
  const t = getT();
  // Other sites must not be able to spend the workspace's money through their visitors.
  if (!isSameOrigin(request)) return showAssistant(publicId, mode);
  const form = new URLSearchParams(new TextDecoder().decode(await readBody(request, 32 * 1024)));
  const one = (name: string) => form.get(name) ?? '';
  const address = clientAddress(request);
  if (one('do') === 'person') {
    const given = { name: one('name').slice(0, 80), email: one('email').slice(0, 254) };
    const { state, turns, talk } = await askPerson(assistant, {
      ...given,
      talk: one('talk'),
      address,
    });
    if (state === 'sent')
      return render(assistant, mode, { turns, talk, said: t('assistant.public.sent') });
    if (state === 'expired')
      return render(assistant, mode, { turns, talk, said: t('assistant.public.expired') });
    return render(assistant, mode, {
      turns,
      talk,
      ...given,
      personProblem: t(state === 'rate' ? 'assistant.public.tooMany' : 'assistant.public.badEmail'),
    });
  }
  const question = one('question');
  const { problem, turns, talk } = await ask(assistant, { question, talk: one('talk'), address });
  if (problem === 'busy')
    return render(assistant, mode, { turns, talk, said: t('assistant.public.busy') });
  if (problem)
    return render(assistant, mode, {
      turns,
      talk,
      question: question.slice(0, ASSISTANT_LIMITS.question),
      problem: t(problem === 'rate' ? 'assistant.public.tooMany' : 'assistant.public.tooLong'),
    });
  return render(assistant, mode, { turns, talk });
}
