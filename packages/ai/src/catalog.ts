/** What the settings page offers. Plain data, safe in the browser. */

export const aiProviders = ['anthropic', 'openai'] as const;
export type AiProviderName = (typeof aiProviders)[number];

type KnownModel = { id: string; name: string; input: number; output: number };

/**
 * US dollars per million tokens. Checked against the providers' own price lists on
 * 24 December 2026; people can change them in settings. All of these can look at pictures and
 * answer in a fixed shape, which recording needs.
 */
export const KNOWN_MODELS: KnownModel[] = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', input: 4, output: 20 },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', input: 2, output: 10 },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', input: 8, output: 40 },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
];

export type AiServiceId =
  'anthropic' | 'openai' | 'google' | 'mistral' | 'xai' | 'openrouter' | 'ollama' | 'custom';

export type AiService = {
  id: AiServiceId;
  /** Its own name. Empty for "another provider". */
  name: string;
  /** Which protocol it speaks. */
  provider: AiProviderName;
  baseUrl: string;
  /** People can type another address. */
  ownAddress?: true;
  keyUrl?: string;
  priceUrl?: string;
  /** The first one is filled in. */
  models: KnownModel[];
};

/** The providers people can pick. All but Anthropic speak the OpenAI protocol. */
export const AI_SERVICES: AiService[] = [
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    provider: 'anthropic',
    baseUrl: '',
    keyUrl: 'https://platform.claude.com/settings/keys',
    priceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
    models: KNOWN_MODELS,
  },
  {
    id: 'openai',
    name: 'OpenAI (GPT)',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    priceUrl: 'https://developers.openai.com/api/docs/pricing',
    models: [
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', input: 2, output: 10 },
      { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', input: 8, output: 40 },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', input: 1, output: 5 },
      { id: 'gpt-6-luna', name: 'GPT-6 Luna', input: 0.1, output: 0.5 },
    ],
  },
  {
    id: 'google',
    name: 'Google (Gemini)',
    provider: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    priceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
    models: [
      { id: 'gemini-helium', name: 'Gemini Helium', input: 1.5, output: 7.5 },
      { id: 'gemini-4-carbon', name: 'Gemini Carbon', input: 4, output: 20 },
      { id: 'gemini-4-neon', name: 'Gemini Neon', input: 3, output: 15 },
      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', input: 0.3, output: 2.5 },
    ],
  },
  {
    id: 'mistral',
    name: 'Mistral',
    provider: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    priceUrl: 'https://mistral.ai/pricing',
    models: [
      { id: 'mistral-large-4-0', name: 'Mistral Large 4', input: 0.7, output: 2.1 },
      { id: 'mistral-5-flash', name: 'Mistral 5 Flash', input: 0.21, output: 0.6 },
    ],
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    provider: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai',
    priceUrl: 'https://docs.x.ai/developers/pricing',
    models: [{ id: 'grok-4.7', name: 'Grok 4.7', input: 2, output: 6 }],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    provider: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/settings/keys',
    priceUrl: 'https://openrouter.ai/models',
    models: [
      { id: 'anthropic/claude-opus-5.6', name: 'Claude Opus 5.6', input: 4, output: 20 },
      { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
      { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol', input: 2, output: 10 },
      { id: 'google/gemini-helium', name: 'Gemini Helium', input: 1.5, output: 7.5 },
      { id: 'mistralai/mistral-large-4-0', name: 'Mistral Large 4', input: 0.7, output: 2.1 },
      { id: 'x-ai/grok-4.7', name: 'Grok 4.7', input: 2, output: 6 },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama',
    provider: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    ownAddress: true,
    models: [],
  },
  { id: 'custom', name: '', provider: 'openai', baseUrl: '', ownAddress: true, models: [] },
];

/** Which of them saved settings belong to. Worked out from the address, so nothing extra is stored. */
export function serviceOf(settings: { provider: string; baseUrl: string | null }): AiService {
  let address = settings.baseUrl ?? '';
  while (address.endsWith('/')) address = address.slice(0, -1);
  return (
    AI_SERVICES.find(
      (s) =>
        s.id !== 'custom' &&
        s.provider === settings.provider &&
        (s.provider === 'anthropic' || s.baseUrl === address),
    ) ?? AI_SERVICES.at(-1)!
  );
}

/** Millionths of a dollar, so sums stay whole numbers. */
export function costMicros(
  usage: { input: number; output: number },
  price: { input: number; output: number },
): number {
  // Dollars per million tokens is the same number as micro-dollars per token.
  return Math.ceil(usage.input * price.input + usage.output * price.output);
}
