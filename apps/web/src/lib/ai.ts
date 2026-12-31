import 'server-only';
import {
  AiError,
  anthropicProvider,
  costMicros,
  openaiProvider,
  serviceOf,
  type AiErrorCode,
  type AiProvider,
  type AiProviderName,
  type Usage,
} from '@kliki/ai';
import { CostLimit } from '@kliki/autopilot';
import { db } from '@kliki/db';
import { BlockedAddress, checkUrl } from '@kliki/netguard';
import type { MessageKey } from '@kliki/i18n';
import { z } from 'zod';
import { getEnv } from '@/env';
import { audit } from './audit';
import { RuleError } from './rule-error';
import { seal, unseal } from './secrets';
import { requireAccess } from './workspaces';

/** A workspace's AI provider, what it costs and how much it may cost. */

const Dollars = z.preprocess(
  // An empty field isn't 0: that would quietly switch the counting off.
  (value) => (typeof value === 'string' && !value.trim() ? undefined : value),
  z.coerce
    .number({ error: 'validation.number' })
    .min(0, 'validation.number')
    .max(100_000, 'validation.number'),
);

export const AiSettingsInput = z
  .object({
    provider: z.enum(['anthropic', 'openai']),
    baseUrl: z.string().trim().max(500),
    model: z.string().trim().min(1, 'validation.required').max(120),
    /** Empty: keep the saved one. */
    key: z.string().trim().max(500),
    inputPrice: Dollars,
    outputPrice: Dollars,
    monthlyLimit: Dollars,
    recordingLimit: Dollars,
  })
  .superRefine((s, ctx) => {
    // One price at 0 makes the limits count far too little. Only your own server is free, and
    // then both are 0.
    const free = !!serviceOf(s).ownAddress;
    for (const [name, other] of [
      ['inputPrice', 'outputPrice'],
      ['outputPrice', 'inputPrice'],
    ] as const)
      if (s[name] === 0 && (!free || s[other] > 0))
        ctx.addIssue({ code: 'custom', path: [name], message: 'validation.price' });
  });
export type AiSettingsInput = z.infer<typeof AiSettingsInput>;

export const aiMessages: Record<AiErrorCode, MessageKey> = {
  bad_key: 'ai.errors.badKey',
  bad_model: 'ai.errors.badModel',
  bad_request: 'ai.errors.badRequest',
  no_credit: 'ai.errors.noCredit',
  busy: 'ai.errors.busy',
  refused: 'ai.errors.refused',
  unreadable: 'ai.errors.unreadable',
  unreachable: 'ai.errors.unreachable',
  stopped: 'ai.errors.busy',
};

const monthStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** Dollars spent this calendar month (UTC). */
export async function spentThisMonth(workspaceId: string): Promise<number> {
  const { _sum } = await db.aiUsage.aggregate({
    where: { workspaceId, createdAt: { gte: monthStart() } },
    _sum: { costMicros: true },
  });
  return Number(_sum.costMicros ?? 0n) / 1e6;
}

export async function spentOnRun(runId: string): Promise<number> {
  const { _sum } = await db.aiUsage.aggregate({ where: { runId }, _sum: { costMicros: true } });
  return Number(_sum.costMicros ?? 0n) / 1e6;
}

/** For the settings page. Never includes the key. */
export async function getAiSettings(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'ai.manage');
  const row = await db.aiSettings.findUnique({ where: { workspaceId } });
  const spent = await spentThisMonth(workspaceId);
  const privateAllowed = getEnv().ALLOW_PRIVATE_NETWORK;
  if (!row) return { settings: null, spent, privateAllowed };
  return {
    spent,
    privateAllowed,
    settings: {
      provider: row.provider as AiProviderName,
      baseUrl: row.baseUrl ?? '',
      model: row.model,
      keyHint: row.keyHint,
      inputPrice: row.inputPrice,
      outputPrice: row.outputPrice,
      monthlyLimit: row.monthlyLimit,
      recordingLimit: row.recordingLimit,
    },
  };
}

function recipientOf(row: { provider: string; baseUrl: string | null }) {
  const service = serviceOf(row);
  // An address someone typed in says more than a name.
  return service.ownAddress ? new URL(row.baseUrl!).host : service.name;
}

/** What people who record may know: who gets the data, and the limits. */
export async function aiSummary(workspaceId: string) {
  const row = await db.aiSettings.findUnique({ where: { workspaceId } });
  if (!row) return null;
  return {
    model: row.model,
    /** Where pages and pictures are sent. */
    recipient: recipientOf(row),
    inputPrice: row.inputPrice,
    outputPrice: row.outputPrice,
    monthlyLimit: row.monthlyLimit,
    recordingLimit: row.recordingLimit,
    spent: await spentThisMonth(workspaceId),
  };
}

function connect(row: {
  provider: string;
  baseUrl: string | null;
  model: string;
  key: string | null;
}): AiProvider {
  if (row.provider === 'anthropic')
    return anthropicProvider({ key: row.key ?? '', model: row.model });
  return openaiProvider({
    key: row.key,
    model: row.model,
    baseURL: row.baseUrl ?? '',
    allowPrivate: getEnv().ALLOW_PRIVATE_NETWORK,
  });
}

/** Asks one small question before saving, so wrong settings are found here and not halfway. */
export async function saveAiSettings(actorId: string, workspaceId: string, input: AiSettingsInput) {
  await requireAccess(workspaceId, actorId, 'ai.manage');
  const before = await db.aiSettings.findUnique({ where: { workspaceId } });
  const baseUrl = input.provider === 'openai' ? input.baseUrl : null;
  if (baseUrl !== null)
    try {
      checkUrl(baseUrl, getEnv().ALLOW_PRIVATE_NETWORK);
    } catch (error) {
      if (error instanceof BlockedAddress) throw new RuleError('ai.errors.badAddress');
      throw error;
    }
  // A saved key only ever goes to the place it was entered for.
  const samePlace = before?.provider === input.provider && before.baseUrl === baseUrl;
  const key = input.key || (samePlace && before.key ? unseal('ai-key', before.key) : null);
  if (!serviceOf({ ...input, baseUrl }).ownAddress && !key)
    throw new RuleError('ai.errors.keyMissing');

  try {
    await connect({ ...input, baseUrl, key }).ask({
      name: 'check',
      system: 'This is a connection check. Answer with ok set to true.',
      parts: [{ type: 'text', text: 'Is this working?' }],
      schema: z.object({ ok: z.boolean() }),
      maxTokens: 2000,
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    if (error instanceof AiError) throw new RuleError(aiMessages[error.code]);
    throw error;
  }

  const data = {
    provider: input.provider,
    baseUrl,
    model: input.model,
    key: key ? seal('ai-key', key) : null,
    keyHint: key ? key.slice(-4) : null,
    inputPrice: input.inputPrice,
    outputPrice: input.outputPrice,
    monthlyLimit: input.monthlyLimit,
    recordingLimit: input.recordingLimit,
  };
  await db.$transaction(async (tx) => {
    await tx.aiSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, ...data },
      update: data,
    });
    await audit(tx, {
      action: 'ai.update',
      actorId,
      workspaceId,
      metadata: {
        provider: input.provider,
        model: input.model,
        inputPrice: input.inputPrice,
        outputPrice: input.outputPrice,
        monthlyLimit: input.monthlyLimit,
        keyChanged: !!input.key,
      },
    });
  });
}

export async function removeAiSettings(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'ai.manage');
  await db.$transaction(async (tx) => {
    await tx.aiSettings.deleteMany({ where: { workspaceId } });
    await audit(tx, { action: 'ai.remove', actorId, workspaceId });
  });
}

/** The money for this month or this recording is used up. */
export class OverBudget extends CostLimit {
  constructor(public readonly which: 'month' | 'recording') {
    super(which);
    this.name = 'OverBudget';
  }
}

/**
 * The workspace's AI, with the limits built in: checked before every question,
 * and every answer is written down, also the ones that failed.
 */
export async function aiFor(
  workspaceId: string,
  /** userId null: a visitor asked. */
  use: { userId: string | null; purpose: string; runId?: string },
): Promise<AiProvider> {
  const row = await db.aiSettings.findUnique({ where: { workspaceId } });
  if (!row) throw new RuleError('ai.errors.notSetUp');
  const provider = connect({ ...row, key: row.key ? unseal('ai-key', row.key) : null });
  const note = async (usage: Usage) => {
    if (usage.input + usage.output === 0) return;
    await db.aiUsage.create({
      data: {
        workspaceId,
        userId: use.userId,
        runId: use.runId ?? null,
        purpose: use.purpose,
        model: row.model,
        inputTokens: usage.input,
        outputTokens: usage.output,
        costMicros: BigInt(costMicros(usage, { input: row.inputPrice, output: row.outputPrice })),
      },
    });
  };
  return {
    async ask(question) {
      // Read again each time: another recording may have used it up, or the limit was lowered.
      const now = await db.aiSettings.findUnique({ where: { workspaceId } });
      if (!now) throw new RuleError('ai.errors.notSetUp');
      const priced = now.inputPrice + now.outputPrice > 0;
      if (priced && (await spentThisMonth(workspaceId)) >= now.monthlyLimit)
        throw new OverBudget('month');
      if (priced && use.runId && (await spentOnRun(use.runId)) >= now.recordingLimit)
        throw new OverBudget('recording');
      try {
        const answer = await provider.ask(question);
        await note(answer.usage);
        return answer;
      } catch (error) {
        if (error instanceof AiError) {
          if (error.code !== 'stopped')
            console.error(`AI (${use.purpose}, ${row.model}): ${error.code}`, error.detail);
          await note(error.usage);
        }
        throw error;
      }
    },
  };
}
