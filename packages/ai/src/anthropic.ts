import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { readAnswer } from './answer';
import { AiError, type AiProvider, type Answer, type Question } from './types';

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
            system: question.system,
            messages: [
              {
                role: 'user',
                content: question.parts.map((part) =>
                  part.type === 'text'
                    ? { type: 'text' as const, text: part.text }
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
      const usage = {
        input:
          message.usage.input_tokens +
          (message.usage.cache_creation_input_tokens ?? 0) +
          (message.usage.cache_read_input_tokens ?? 0),
        output: message.usage.output_tokens,
      };
      if (message.stop_reason === 'refusal') throw new AiError('refused', usage);
      if (message.stop_reason !== 'end_turn') throw new AiError('unreadable', usage);
      const text = message.content.findLast((block) => block.type === 'text')?.text ?? '';
      return readAnswer(text, question.schema, usage);
    },
  };
}

function asAiError(error: unknown): AiError {
  if (error instanceof Anthropic.APIUserAbortError) return new AiError('stopped');
  if (error instanceof Anthropic.AuthenticationError) return new AiError('bad_key');
  if (error instanceof Anthropic.PermissionDeniedError) return new AiError('bad_key');
  if (error instanceof Anthropic.NotFoundError) return new AiError('bad_model');
  if (error instanceof Anthropic.RateLimitError) return new AiError('busy');
  if (error instanceof Anthropic.APIConnectionError) return new AiError('unreachable');
  if (error instanceof Anthropic.APIError) {
    if (error.type === 'billing_error' || /credit balance is too low/i.test(error.message))
      return new AiError('no_credit');
    return new AiError((error.status ?? 500) >= 500 ? 'busy' : 'bad_request');
  }
  throw error;
}
