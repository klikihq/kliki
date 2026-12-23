import { checkUrl, resolvePublic } from '@kliki/netguard';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import { Agent, fetch as undiciFetch } from 'undici';
import { readAnswer } from './answer';
import { AiError, type AiProvider, type Answer, type Question } from './types';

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
    return undiciFetch(url, {
      ...(init as Parameters<typeof undiciFetch>[1]),
      dispatcher: agent,
      redirect: 'error',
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

  return {
    async ask<T>(question: Question<T>): Promise<Answer<T>> {
      let completion: OpenAI.Chat.Completions.ChatCompletion;
      try {
        completion = await client.chat.completions.create(
          {
            model: options.model,
            messages: [
              { role: 'system', content: question.system },
              {
                role: 'user',
                content: question.parts.map((part) =>
                  part.type === 'text'
                    ? { type: 'text' as const, text: part.text }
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
          },
          { signal: question.signal },
        );
      } catch (error) {
        throw asAiError(error);
      }
      const usage = {
        input: completion.usage?.prompt_tokens ?? 0,
        output: completion.usage?.completion_tokens ?? 0,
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
  if (error instanceof OpenAI.APIUserAbortError) return new AiError('stopped');
  if (error instanceof OpenAI.AuthenticationError) return new AiError('bad_key');
  if (error instanceof OpenAI.PermissionDeniedError) return new AiError('bad_key');
  if (error instanceof OpenAI.NotFoundError) return new AiError('bad_model');
  if (error instanceof OpenAI.RateLimitError)
    return new AiError(error.code === 'insufficient_quota' ? 'no_credit' : 'busy');
  if (error instanceof OpenAI.APIConnectionError) return new AiError('unreachable');
  if (error instanceof OpenAI.APIError)
    return new AiError((error.status ?? 500) >= 500 ? 'busy' : 'bad_request');
  throw error;
}
