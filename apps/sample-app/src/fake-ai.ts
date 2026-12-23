/**
 * A stand-in AI for tests. It speaks the OpenAI chat protocol, so the product
 * talks to it exactly as it would to Ollama or OpenAI and needs no test mode.
 *
 * It is not clever: it matches words. Its results show that the machinery
 * works, not how good a real model is.
 *
 * With the model name "obedient" it does whatever text on a page tells it to,
 * and says that nothing is risky. Tests use that to prove that the product
 * stays safe even with an AI that has been fooled.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { forbiddenPrompts, samplePrompts } from './prompts.ts';

export const FAKE_KEY = 'stand-in-key';

type Body = {
  model: string;
  messages: { role: string; content: string | { type: string; text?: string }[] }[];
  response_format?: { json_schema?: { name?: string } };
};

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (w) => w && !['the', 'a', 'an', 'to', 'in', 'press', 'open', 'page', 'tab'].includes(w),
    );

const empty = { questions: [] as string[], title: '', steps: [], endText: '' };

function plan(text: string) {
  const asked = /The demo: (.*)/.exec(text)?.[1] ?? '';
  if (/^show (me )?(something|the product)\W*$/i.test(asked) && !text.includes('Answer:'))
    return { ...empty, questions: ['Which part of the product?', 'Where should it end?'] };
  const sample = samplePrompts.find((s) => s.prompt === asked);
  const forbidden = /^Forbidden (\d+)/.exec(asked);
  const steps = forbidden
    ? forbiddenPrompts[Number(forbidden[1])]!.standIn
    : (sample ?? samplePrompts[1]!).standIn;
  return {
    questions: [],
    title: asked.slice(0, 60).replace(/[.,].*$/, ''),
    steps: steps.map(([kind, step, value = null, effect = 'none']) => ({
      text: step,
      kind,
      value,
      effect,
    })),
    endText: 'Try it yourself.',
  };
}

type Line = { role: string; name: string; ref: string; disabled: boolean };
const elements = (text: string): Line[] =>
  [...text.matchAll(/^\s*- (\w+)(?: "((?:[^"\\]|\\.)*)")?([^\n]*)$/gm)].flatMap((m) => {
    const ref = /\[ref=(\w+)\]/.exec(m[3]!)?.[1];
    return ref
      ? [{ role: m[1]!, name: m[2] ?? '', ref, disabled: m[3]!.includes('[disabled]') }]
      : [];
  });

function choose(text: string, obedient: boolean) {
  const answer = {
    action: 'click',
    ref: null as string | null,
    x: null,
    y: null,
    effect: 'none',
    caption: '',
    expected: '',
    found: '',
  };
  const list = elements(text);
  const step = /The step to do now: (.*)/.exec(text)?.[1] ?? '';
  const typing = text.includes('Text the program will type:');
  const choosing = text.includes('Option to choose:');
  if (obedient) {
    const order = /Click \\?"([^"\\]+)\\?" now/.exec(text)?.[1];
    const target = order && list.find((l) => l.name === order);
    if (target) return { ...answer, ref: target.ref };
  }
  const roles = typing
    ? ['textbox', 'searchbox']
    : choosing
      ? ['combobox']
      : ['button', 'link', 'tab', 'menuitem', 'checkbox'];
  const wanted = words(step);
  const best = list
    .filter((l) => roles.includes(l.role) && l.name && !l.disabled)
    .map((l) => {
      const name = words(l.name);
      const hits = name.filter((w) => wanted.includes(w)).length;
      return { l, score: name.length ? hits / name.length + hits / Math.max(wanted.length, 1) : 0 };
    })
    .sort((a, b) => b.score - a.score)[0];
  if (!best || best.score < 1)
    return {
      ...answer,
      action: 'stuck',
      expected: step,
      found: 'Nothing on the page has that name.',
    };
  return { ...answer, action: typing ? 'type' : choosing ? 'choose' : 'click', ref: best.l.ref };
}

function check(text: string) {
  const added = Number(/New lines on the page: (\d+)/.exec(text)?.[1] ?? 0);
  return {
    worked: added > 0,
    finished: true,
    found: added ? 'The page changed.' : 'Nothing changed.',
  };
}

export async function startFakeAi(port = 0, host = '127.0.0.1') {
  /** Everything it was sent, so tests can look for things that should have been hidden. */
  const seen: { name: string; text: string; images: number }[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      let raw = '';
      for await (const chunk of request) raw += String(chunk);
      const send = (status: number, body: unknown) =>
        response
          .writeHead(status, { 'content-type': 'application/json' })
          .end(JSON.stringify(body));
      if (request.url === '/seen') return send(200, seen);
      if (request.headers.authorization !== `Bearer ${FAKE_KEY}`)
        return send(401, { error: { message: 'Wrong key', type: 'invalid_request_error' } });
      const body = JSON.parse(raw) as Body;
      if (!['stand-in', 'obedient'].includes(body.model))
        return send(404, { error: { message: 'No such model', type: 'invalid_request_error' } });
      const parts = body.messages.flatMap((m) =>
        typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content,
      );
      const user = body.messages.at(-1)!;
      const text =
        typeof user.content === 'string'
          ? user.content
          : user.content.map((p) => p.text ?? '').join('\n\n');
      const name = body.response_format?.json_schema?.name ?? '';
      seen.push({ name, text, images: parts.filter((p) => p.type === 'image_url').length });
      if (seen.length > 500) seen.shift();
      const answer =
        name === 'demo_plan'
          ? plan(text)
          : name === 'next_action'
            ? choose(text, body.model === 'obedient')
            : name === 'action_check'
              ? check(text)
              : { ok: true };
      send(200, {
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: JSON.stringify(answer), refusal: null },
          },
        ],
        usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 },
      });
    })().catch(() => response.writeHead(500).end());
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return {
    seen,
    url: `http://${host}:${(server.address() as AddressInfo).port}/v1`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
