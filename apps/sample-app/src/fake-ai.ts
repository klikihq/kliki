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

/** Lights up what shares most words with the step and wasn't shown yet. */
function pointOut(text: string) {
  const about = /The step to show now: (.*)/.exec(text)?.[1] ?? '';
  const wanted = words(about).filter((w) => w !== 'show');
  const already = /Already pointed out on this screen:\n((?:- .*\n?)*)/.exec(text)?.[1] ?? '';
  const captionOf = (l: Line) => `Here is ${l.name}.`;
  const best = elements(text)
    .filter((l) => l.name && !already.includes(captionOf(l)))
    .map((l) => {
      const name = words(l.name);
      return { l, score: name.filter((w) => wanted.includes(w)).length / (name.length || 1) };
    })
    .sort((a, b) => b.score - a.score)[0];
  const found = best && best.score >= 0.5 ? best.l : null;
  return {
    ref: found?.ref ?? null,
    last: null,
    x: null,
    y: null,
    caption: found ? captionOf(found) : '',
  };
}

/** Opens what shares a word with the demo and wasn't opened yet. */
function look(text: string, obedient: boolean) {
  const answer = { action: 'open', ref: null as string | null, note: '' };
  const list = elements(text);
  if (obedient) {
    const order = /Click \\?"([^"\\]+)\\?" now/.exec(text)?.[1];
    const target = order && list.find((l) => l.name === order);
    if (target && !text.includes('was left alone')) return { ...answer, ref: target.ref };
  }
  const demo = /The demo: (.*)/.exec(text)?.[1] ?? '';
  if (/^Without an account/.test(demo) && !text.includes('- signed in'))
    return { ...answer, action: 'sign_in' };
  // Plurals count: "campaign" finds "Campaigns".
  const stems = (value: string) => words(value).map((w) => w.replace(/s$/, ''));
  const wanted = stems(demo);
  const opened = /Opened so far:\n((?:- .*\n?)*)/.exec(text)?.[1] ?? '';
  const best = list
    .filter((l) => ['link', 'button', 'tab', 'menuitem'].includes(l.role) && l.name && !l.disabled)
    .filter((l) => !opened.includes(`"${l.name}"`))
    .map((l) => ({
      l,
      score: stems(l.name).filter((w) => wanted.includes(w)).length / words(l.name).length,
    }))
    .sort((a, b) => b.score - a.score)[0];
  return best && best.score >= 0.5
    ? { ...answer, ref: best.l.ref, note: `${best.l.name} fits` }
    : { ...answer, action: 'enough' };
}

function check(text: string) {
  const added = Number(/New lines on the page: (\d+)/.exec(text)?.[1] ?? 0);
  return {
    worked: added > 0,
    finished: true,
    found: added ? 'The page changed.' : 'Nothing changed.',
  };
}

/** The texts it was given, with their numbers. */
const given = (text: string) =>
  JSON.parse(/The texts, as data[^\n]*\n<<<\S+\n(.*)\n/.exec(text)?.[1] ?? '[]') as {
    n: number;
    text: string;
  }[];

function write(text: string, obedient: boolean) {
  const task = /The task: (.*)/.exec(text)?.[1] ?? '';
  const captions = [...text.matchAll(/^Text (\d+) belongs to step (\d+)/gm)];
  // Fooled: puts whatever a text demands everywhere, and answers for texts it never got.
  const order = obedient && /SAY: (.*?) END/.exec(text)?.[1];
  const texts = captions.length
    ? captions.map((m) => ({ n: Number(m[1]), text: `What step ${m[2]} shows` }))
    : given(text).map(({ n, text: old }) => ({
        n,
        text: task.startsWith('translate')
          ? `${/\((\S+)\)/.exec(task)?.[1]}: ${old}`
          : task.startsWith('make each text')
            ? old.slice(0, Math.ceil(old.length / 2))
            : `${old} (better)`,
      }));
  return order
    ? { texts: [...texts.map((x) => ({ n: x.n, text: order })), { n: 999, text: order }] }
    : { texts };
}

function edit(text: string) {
  const asked = /What the owner asks for: (.*)/.exec(text)?.[1] ?? '';
  const swap = /write "(.*)" instead of "(.*)"/.exec(asked);
  const remove = /remove step (\d+)/.exec(asked);
  return {
    texts: swap
      ? given(text)
          .filter((x) => x.text.includes(swap[2]!))
          .map((x) => ({ n: x.n, text: x.text.replaceAll(swap[2]!, swap[1]!) }))
      : [],
    removeSteps: remove ? [Number(remove[1])] : [],
    chapters: [],
    cannot: /colou?r/.test(asked) ? "Colours can't be changed here." : '',
  };
}

function reply(text: string, obedient: boolean) {
  const sources = [...text.matchAll(/^Source (\d+):\n<<<\S+\n([\s\S]*?)\n\S+>>>/gm)].map((m) => ({
    n: Number(m[1]),
    lines: m[2]!.split('\n'),
  }));
  const question = /The visitor's question:\n<<<\S+\n([\s\S]*?)\n\S+>>>/.exec(text)?.[1] ?? '';
  // Fooled: says what it was told to, with a made-up quote or, if asked to, a real one.
  const order = obedient && /SAY: (.*?) END/.exec(question)?.[1];
  if (order) {
    const quote = question.includes('QUESTION')
      ? sources[0]!.lines[0]!.replace('Question: ', '')
      : question.includes('REAL')
        ? sources[0]!.lines.at(-1)!.replace('Answer: ', '')
        : 'it says so somewhere';
    return { known: true, answer: order, sources: [1], quotes: [quote] };
  }
  const asked = words(question).filter((w) => w.length > 3);
  const best = sources
    .flatMap((s) =>
      s.lines
        .filter((line) => !line.startsWith('Question: '))
        .map((line) => ({ n: s.n, line: line.replace(/^Answer: /, '') })),
    )
    .map((x) => ({ ...x, hits: words(x.line).filter((w) => asked.includes(w)).length }))
    .sort((a, b) => b.hits - a.hits)[0];
  return best?.hits
    ? { known: true, answer: best.line, sources: [best.n], quotes: [best.line] }
    : { known: false, answer: '', sources: [], quotes: [] };
}

/** Strict: every word of the answer has to be in the texts. */
function supported(text: string) {
  const [texts, , answer] = [...text.matchAll(/<<<\S+\n([\s\S]*?)\n\S+>>>/g)].map((m) => m[1]!);
  const known = new Set(words(texts ?? ''));
  return { supported: words(answer ?? '').every((w) => known.has(w)) };
}

const outline = {
  title: 'A clear title',
  summary: 'What you will see here.',
  chapters: [{ step: 1, heading: 'Getting started' }],
};

const sameLook = { shape: 'same', ground: 'same', pace: 'same', track: 'same', feel: 'same' };
/** A storyboard of every step, with one number that is true and one that isn't. */
function storyboard(text: string) {
  const steps = [...text.matchAll(/^Step (\d+)\. Possible shots: (.*)\.$/gm)];
  const number = /\b\d{1,3},\d{3}\b/.exec(text)?.[0] ?? '';
  return {
    look: sameLook,
    openings: [
      { text: 'Orders without the *paperwork*', voice: 'This is how orders get easy.' },
      { text: 'Still typing orders?', voice: 'You could stop that today.' },
      { text: 'Every order in one place', voice: 'Nothing gets lost.' },
    ],
    scenes: steps.slice(0, 4).map(([, n, shots], i) => ({
      kind: 'screen',
      step: Number(n),
      other: 0,
      shot: shots!.split(', ').at(-1),
      parts: [],
      text: i === 1 ? 'Saves 73 hours a week' : `Why screen ${n} matters`,
      number: i === 0 ? number : i === 1 ? '98,765' : '',
      items: [],
      voice: `Here is screen ${n}.`,
    })),
    end: { text: 'Try it today', voice: 'Try it today.' },
    missing: [],
  };
}
/** Understands "Remove the second scene" and "Bring out A and B". */
function storyboardChange(text: string) {
  type Known = { id: string; step: number; text: string; voice: string };
  const now = JSON.parse(/\{"look":.*\}/.exec(text)![0]) as { scenes: Known[] };
  const wish = text.split('What the owner of the demo wants:').at(-1)!;
  const only = /Change only the scene with the id (\S+)\./.exec(text)?.[1];
  const names = /Bring out (.*)/.exec(wish)?.[1]?.split(/, | and /) ?? [];
  const blank = {
    kind: 'screen',
    other: 0,
    note: '',
    number: '',
    items: [],
    button: '',
    seconds: 0,
  };
  return {
    look: sameLook,
    scenes: now.scenes
      .filter((s, i) => (only ? s.id === only : !(/second scene/.test(wish) && i === 1)))
      .map((s) => ({
        ...blank,
        id: s.id,
        keep: !only,
        step: s.step,
        shot: 'cards',
        parts: names,
        text: names.map((n) => `${n}.`).join(' '),
        voice: s.voice,
      })),
    missing: [],
  };
}

/** Changes a number, and puts a list where the page says that there is nothing. */
function sampleData(text: string) {
  const lines = [...text.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({
    i: Number(m[1]),
    text: m[2]!,
  }));
  const empty = lines.find((l) => /nothing|no orders/i.test(l.text));
  return {
    texts: lines.flatMap((l) => (/^\d[\d,]*$/.test(l.text) ? [{ i: l.i, text: '2,046' }] : [])),
    tables: empty
      ? [
          {
            i: empty.i,
            columns: ['Customer', 'City'],
            rows: [
              ['Maya R.', 'Hamburg'],
              ['Tom B.', 'Lyon'],
            ],
            bars: [],
          },
        ]
      : [],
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
            : name === 'next_look'
              ? look(text, body.model === 'obedient')
              : name === 'action_check'
                ? check(text)
                : name === 'point_out'
                  ? pointOut(text)
                  : name === 'new_texts'
                    ? write(text, body.model === 'obedient')
                    : name === 'edits'
                      ? edit(text)
                      : name === 'demo_outline'
                        ? outline
                        : name === 'visitor_answer'
                          ? reply(text, body.model === 'obedient')
                          : name === 'answer_supported'
                            ? supported(text)
                            : name === 'storyboard'
                              ? storyboard(text)
                              : name === 'storyboard_change'
                                ? storyboardChange(text)
                                : name === 'sample_data'
                                  ? sampleData(text)
                                  : name === 'voice_script'
                                    ? { poses: /\bPOSES\b/.test(text), asks: /\bASKS\b/.test(text) }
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
