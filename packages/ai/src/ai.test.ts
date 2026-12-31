import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AI_SERVICES, costMicros, serviceOf } from './catalog';
import { AiError, anthropicProvider, openaiProvider, type AiErrorCode } from './index';

let reply: { status: number; body: unknown } = { status: 200, body: {} };
let last: { authorization?: string; body: string } = { body: '' };
const server = createServer((request, response) => {
  void (async () => {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    last = { authorization: request.headers.authorization, body };
    response
      .writeHead(reply.status, {
        'content-type': 'application/json',
        location: 'http://127.0.0.1:1',
      })
      .end(JSON.stringify(reply.body));
  })();
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
afterAll(() => server.close());
const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;

const question = {
  name: 'check',
  system: 'Say yes.',
  parts: [
    { type: 'text' as const, text: 'Yes?' },
    { type: 'image' as const, mime: 'image/png' as const, data: new Uint8Array([1, 2, 3]) },
  ],
  schema: z.object({ yes: z.boolean() }),
};
const ask = (over = {}) =>
  openaiProvider({ key: 'k-1', model: 'm', baseURL, allowPrivate: true, ...over }).ask(question);
const says = (content: string, finish_reason = 'stop') => ({
  status: 200,
  body: {
    choices: [{ message: { content }, finish_reason }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  },
});
async function failure(work: Promise<unknown>) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AiError);
  return error as AiError;
}

describe('a provider that speaks the OpenAI protocol', () => {
  it('sends text, pictures and the key, and reads the answer', async () => {
    reply = says('```json\n{"yes":true}\n```');
    expect(await ask()).toEqual({ value: { yes: true }, usage: { input: 10, output: 5 } });
    expect(last.authorization).toBe('Bearer k-1');
    expect(last.body).toContain('data:image/png;base64,AQID');
  });

  it('counts the cost of answers it cannot use', async () => {
    for (const bad of [says('no'), says('{"yes":"maybe"}'), says('{"yes":true}', 'length')]) {
      reply = bad;
      const error = await failure(ask());
      expect(error.code).toBe('unreadable');
      expect(error.usage).toEqual({ input: 10, output: 5 });
    }
  });

  it('names what went wrong', async () => {
    const cases: [number, unknown, AiErrorCode][] = [
      [401, {}, 'bad_key'],
      [404, {}, 'bad_model'],
      [400, {}, 'bad_request'],
      [402, {}, 'no_credit'],
    ];
    for (const [status, body, code] of cases) {
      reply = { status, body };
      expect((await failure(ask())).code).toBe(code);
    }
  });

  it('never sends half an emoji', async () => {
    reply = says('{"yes":true}');
    const cut = 'Hello \u{1F44B}'.slice(0, -1);
    const text = { type: 'text' as const, text: `${cut} and \u{1F44B}` };
    await openaiProvider({ key: 'k-1', model: 'm', baseURL, allowPrivate: true }).ask({
      ...question,
      parts: [text],
    });
    expect(last.body).toContain('Hello \uFFFD and \u{1F44B}');
    expect(last.body).not.toMatch(/\\ud83d/i);
  });

  it("keeps the provider's reason, without the key", async () => {
    reply = { status: 400, body: { error: { message: 'Bad picture for sk-abcdef123456' } } };
    expect((await failure(ask())).detail).toBe('400 Bad picture for [key]');
  });

  it('counts thinking that is only in the total', async () => {
    reply = says('{"yes":true}');
    Object.assign((reply.body as { usage: object }).usage, { total_tokens: 40 });
    expect((await ask()).usage).toEqual({ input: 10, output: 30 });
  });

  it('knows a wrong key by what Google and xAI say about it', async () => {
    const google = [{ error: { code: 400, message: 'Please pass a valid API key' } }];
    const xai = { code: 'invalid-argument', error: 'Incorrect API key provided.' };
    for (const body of [google, xai]) {
      reply = { status: 400, body };
      expect((await failure(ask())).code).toBe('bad_key');
    }
  });

  it('does not follow redirects or go to private addresses', async () => {
    last = { body: 'untouched' };
    expect((await failure(ask({ allowPrivate: false }))).code).toBe('unreachable');
    expect(last.body).toBe('untouched');
  }, 20_000);
});

describe('Anthropic', () => {
  const claude = () =>
    anthropicProvider({ key: 'k-2', model: 'claude-opus-5-6', baseURL: baseURL.slice(0, -3) }).ask(
      question,
    );
  const message = (stop_reason: string, text = '') => ({
    status: 200,
    body: {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-6',
      content: [
        { type: 'thinking', thinking: '', signature: 'x' },
        ...(text ? [{ type: 'text', text }] : []),
      ],
      stop_reason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2 },
    },
  });

  it('asks for the shape we need and reads the answer', async () => {
    reply = message('end_turn', '{"yes":true}');
    expect(await claude()).toEqual({ value: { yes: true }, usage: { input: 12, output: 5 } });
    const sent = JSON.parse(last.body) as Record<string, unknown>;
    expect(sent).toMatchObject({
      model: 'claude-opus-5-6',
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(sent).not.toHaveProperty('thinking');
    expect(last.body).toContain('"data":"AQID"');
  });

  it('counts every attempt when another model took over', async () => {
    const answer = message('end_turn', '{"yes":true}');
    const iterations = [
      { type: 'message', model: 'claude-opus-5-6', input_tokens: 100, output_tokens: 7 },
      { type: 'fallback_message', model: 'other', input_tokens: 10, output_tokens: 5 },
    ];
    reply = { ...answer, body: { ...answer.body, usage: { ...answer.body.usage, iterations } } };
    expect((await claude()).usage).toEqual({ input: 110, output: 12 });
  });

  it('names what went wrong, and counts what it cost', async () => {
    const error = (type: string, text: string) => ({
      type: 'error',
      error: { type, message: text },
    });
    const cases: [typeof reply, AiErrorCode][] = [
      [message('refusal'), 'refused'],
      [message('max_tokens', '{"yes":'), 'unreadable'],
      [message('schema_enforcement_failed', 'x'), 'unreadable'],
      [{ status: 401, body: error('authentication_error', 'x') }, 'bad_key'],
      [{ status: 404, body: error('not_found_error', 'x') }, 'bad_model'],
      [
        { status: 400, body: error('invalid_request_error', 'Your credit balance is too low.') },
        'no_credit',
      ],
    ];
    for (const [answer, code] of cases) {
      reply = answer;
      const failed = await failure(claude());
      expect(failed.code).toBe(code);
      expect(failed.usage.input).toBe(answer.status === 200 ? 12 : 0);
    }
  });
});

describe('the list of providers', () => {
  it('recognises saved settings by their address', () => {
    for (const { id, provider, baseUrl } of AI_SERVICES)
      expect(serviceOf({ provider, baseUrl: baseUrl || null }).id).toBe(id);
    const at = (baseUrl: string) => serviceOf({ provider: 'openai', baseUrl }).id;
    expect(at('https://api.openai.com/v1/')).toBe('openai');
    expect(at('https://api.openai.com.example.com/v1')).toBe('custom');
  });

  it('has a price for every model it offers', () => {
    for (const { models } of AI_SERVICES)
      for (const model of models) expect(Math.min(model.input, model.output)).toBeGreaterThan(0);
  });
});

it('works out costs in millionths of a dollar', () => {
  expect(costMicros({ input: 1000, output: 100 }, { input: 4, output: 20 })).toBe(6000);
  expect(costMicros({ input: 1, output: 0 }, { input: 0.1, output: 0 })).toBe(1);
});
