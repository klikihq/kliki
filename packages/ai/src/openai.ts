import { checkUrl, resolvePublic } from '@kliki/netguard';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import { Agent, fetch as undiciFetch } from 'undici';
import { providerSaid, readAnswer, sendable } from './answer';
import { AiError, type AiErrorCode, type AiProvider, type Answer, type Question } from './types';

/**
 * Any server that speaks the OpenAI chat protocol: OpenAI, Ollama, LM Studio,
 * vLLM and others. The address is typed in by a workspace administrator, so it
 * gets the same checks as a webhook: no private addresses unless allowed, the
 * checked address is the one connected to, and no redirects.
 */
export function openaiProvider(options: {
  key: string | null;
  model: string;
  baseURL: string;
  allowPrivate: boolean;
}): AiProvider {
  const agent = new Agent({
    connect: {
      lookup: (hostname, lookupOptions, done) => {
        resolvePublic(hostname, options.allowPrivate).then(
          (found) => {
            if (lookupOptions.all) done(null, found);
            else done(null, found[0]!.address, found[0]!.family);
          },
          (error: Error) => done(error, '', 4),
        );
      },
    },
  });
  const guardedFetch = async (input: unknown, init?: unknown) => {
    const url = input instanceof Request ? input.url : String(input);
    // Also covers addresses written as numbers, which are never looked up.
    checkUrl(url, options.allowPrivate);
    const response = await undiciFetch(url, {
      ...(init as Parameters<typeof undiciFetch>[1]),
      dispatcher: agent,
      redirect: 'error',
    });
    if (response.status !== 400) return response;
    // Google and xAI call a wrong key a bad request, each in its own words.
    const text = await response.text();
    return new Response(text, {
      status: /api key/i.test(text) ? 401 : 400,
      headers: { 'content-type': response.headers.get('content-type') ?? 'application/json' },
    });
  };
  const client = new OpenAI({
    // Local servers need no key, but the library wants something.
    apiKey: options.key ?? 'none',
    baseURL: options.baseURL.replace(/\/$/, ''),
    organization: null,
    project: null,
    fetch: guardedFetch as unknown as typeof fetch,
    timeout: 180_000,
    maxRetries: 2,
  });

  // OpenRouter passes questions on. Only to servers that keep to the shape of the answer.
  const routing =
    new URL(options.baseURL).hostname === 'openrouter.ai'
      ? { provider: { require_parameters: true } }
      : {};

  return {
    async ask<T>(question: Question<T>): Promise<Answer<T>> {
      let completion: OpenAI.Chat.Completions.ChatCompletion;
      try {
        completion = await client.chat.completions.create(
          {
            model: options.model,
            messages: [
              { role: 'system', content: sendable(question.system) },
              {
                role: 'user',
                content: question.parts.map((part) =>
                  part.type === 'text'
                    ? { type: 'text' as const, text: sendable(part.text) }
                    : {
                        type: 'image_url' as const,
                        image_url: {
                          url: `data:${part.mime};base64,${Buffer.from(part.data).toString('base64')}`,
                        },
                      },
                ),
              },
            ],
            response_format: zodResponseFormat(question.schema, question.name),
            ...routing,
          },
          { signal: question.signal },
        );
      } catch (error) {
        throw asAiError(error);
      }
      const { prompt_tokens = 0, completion_tokens = 0, total_tokens = 0 } = completion.usage ?? {};
      const usage = {
        input: prompt_tokens,
        // Some providers count thinking only in the total, but do charge for it.
        output: Math.max(completion_tokens, total_tokens - prompt_tokens),
      };
      const choice = completion.choices[0];
      if (choice?.message.refusal || choice?.finish_reason === 'content_filter')
        throw new AiError('refused', usage);
      if (!choice || choice.finish_reason === 'length') throw new AiError('unreadable', usage);
      return readAnswer(choice.message.content ?? '', question.schema, usage);
    },
  };
}

function asAiError(error: unknown): AiError {
  if (!(error instanceof OpenAI.APIError)) throw error;
  return new AiError(codeOf(error), undefined, providerSaid(error));
}

function codeOf(error: InstanceType<typeof OpenAI.APIError>): AiErrorCode {
  if (error instanceof OpenAI.APIUserAbortError) return 'stopped';
  if (error instanceof OpenAI.AuthenticationError) return 'bad_key';
  if (error instanceof OpenAI.PermissionDeniedError) return 'bad_key';
  if (error instanceof OpenAI.NotFoundError) return 'bad_model';
  if (error instanceof OpenAI.RateLimitError)
    return error.code === 'insufficient_quota' ? 'no_credit' : 'busy';
  if (error instanceof OpenAI.APIConnectionError) return 'unreachable';
  // OpenRouter and DeepSeek ask for money this way.
  if (error.status === 402) return 'no_credit';
  return (error.status ?? 500) >= 500 ? 'busy' : 'bad_request';
}
