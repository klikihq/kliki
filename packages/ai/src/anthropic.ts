import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { providerSaid, readAnswer, sendable } from './answer';
import {
  AiError,
  type AiErrorCode,
  type AiProvider,
  type Answer,
  type Question,
  type Usage,
} from './types';

/** Models that take an effort setting. Older ones refuse it. */
const EFFORT = /^claude-(opus|sonnet|fable|haiku)-5/;
/**
 * Models whose safety checks may decline a harmless page. With this on,
 * Anthropic answers with another of its own models instead.
 */
const FALLBACK = /^claude-(opus-5|sonnet-5-[56]|fable-5-[12])/;

export function anthropicProvider(options: {
  key: string;
  model: string;
  /** For tests only. */
  baseURL?: string;
}): AiProvider {
  const { model } = options;
  const client = new Anthropic({
    apiKey: options.key,
    // Only the key from settings counts, never one lying around on the server.
    authToken: null,
    baseURL: options.baseURL ?? 'https://api.anthropic.com',
    timeout: 120_000,
    maxRetries: 2,
  });

  return {
    async ask<T>(question: Question<T>): Promise<Answer<T>> {
      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await client.beta.messages.create(
          {
            model,
            max_tokens: question.maxTokens ?? 8000,
            system: sendable(question.system),
            messages: [
              {
                role: 'user',
                content: question.parts.map((part) =>
                  part.type === 'text'
                    ? { type: 'text' as const, text: sendable(part.text) }
                    : {
                        type: 'image' as const,
                        source: {
                          type: 'base64' as const,
                          media_type: part.mime,
                          data: Buffer.from(part.data).toString('base64'),
                        },
                      },
                ),
              },
            ],
            output_config: {
              format: betaZodOutputFormat(question.schema),
              ...(EFFORT.test(model) ? { effort: 'medium' as const } : {}),
            },
            ...(FALLBACK.test(model)
              ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
              : {}),
          },
          { signal: question.signal },
        );
      } catch (error) {
        throw asAiError(error);
      }
      const usage = countTokens(message.usage);
      if (message.stop_reason === 'refusal') throw new AiError('refused', usage);
      if (message.stop_reason !== 'end_turn') throw new AiError('unreadable', usage);
      const text = message.content.findLast((block) => block.type === 'text')?.text ?? '';
      return readAnswer(text, question.schema, usage);
    },
  };
}

/**
 * When another model took over, the totals leave out what the first one used,
 * though that can be billed too. Counting every attempt may be a little too
 * much, which is the safe side for a spending limit.
 */
function countTokens(usage: Anthropic.Beta.BetaUsage): Usage {
  const tries = usage.iterations?.some((i) => i.type === 'fallback_message')
    ? usage.iterations
    : [usage];
  const total = { input: 0, output: 0 };
  for (const one of tries) {
    total.input +=
      one.input_tokens +
      (one.cache_creation_input_tokens ?? 0) +
      (one.cache_read_input_tokens ?? 0);
    total.output += one.output_tokens;
  }
  return total;
}

function asAiError(error: unknown): AiError {
  if (!(error instanceof Anthropic.APIError)) throw error;
  return new AiError(codeOf(error), undefined, providerSaid(error));
}

function codeOf(error: InstanceType<typeof Anthropic.APIError>): AiErrorCode {
  if (error instanceof Anthropic.APIUserAbortError) return 'stopped';
  if (error instanceof Anthropic.AuthenticationError) return 'bad_key';
  if (error instanceof Anthropic.PermissionDeniedError) return 'bad_key';
  if (error instanceof Anthropic.NotFoundError) return 'bad_model';
  if (error instanceof Anthropic.RateLimitError) return 'busy';
  if (error instanceof Anthropic.APIConnectionError) return 'unreachable';
  if (error.type === 'billing_error' || /credit balance is too low/i.test(error.message))
    return 'no_credit';
  return (error.status ?? 500) >= 500 ? 'busy' : 'bad_request';
}
