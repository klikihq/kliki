/** What the settings page offers. Plain data, safe in the browser. */

export const aiProviders = ['anthropic', 'openai'] as const;
export type AiProviderName = (typeof aiProviders)[number];

/** US dollars per million tokens. Checked December 2026; people can change them in settings. */
export const KNOWN_MODELS: { id: string; name: string; input: number; output: number }[] = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', input: 4, output: 20 },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', input: 2, output: 10 },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', input: 8, output: 40 },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
];

export const DEFAULT_MODEL = KNOWN_MODELS[0]!;

/** Millionths of a dollar, so sums stay whole numbers. */
export function costMicros(
  usage: { input: number; output: number },
  price: { input: number; output: number },
): number {
  // Dollars per million tokens is the same number as micro-dollars per token.
  return Math.ceil(usage.input * price.input + usage.output * price.output);
}
