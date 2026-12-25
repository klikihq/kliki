import 'server-only';
import { randomBytes } from 'node:crypto';
import { db } from '@kliki/db';
import { z } from 'zod';
import { apiScopes, type ApiScope } from './api-scopes';
import { audit } from './audit';
import { can } from './permissions';
import { RuleError } from './rule-error';
import { hashToken, requireAccess, WorkspaceError } from './workspaces';

const PREFIX = 'kliki_';
const MAX_KEYS = 50;

export const ApiKeyInput = z.object({
  name: z.string().trim().min(1, 'validation.required').max(80, 'validation.tooLong'),
  scopes: z.array(z.enum(apiScopes)).min(1, 'api.pickScope'),
  days: z.enum(['30', '90', '365', 'never']),
});

/** Makes a key and returns it. It can't be shown again. */
export async function createApiKey(
  actorId: string,
  workspaceId: string,
  input: z.infer<typeof ApiKeyInput>,
): Promise<string> {
  await requireAccess(workspaceId, actorId, 'api.use');
  const key = PREFIX + randomBytes(32).toString('base64url');
  await db.$transaction(async (tx) => {
    if ((await tx.apiKey.count({ where: { workspaceId } })) >= MAX_KEYS)
      throw new RuleError('api.tooMany');
    const row = await tx.apiKey.create({
      data: {
        workspaceId,
        userId: actorId,
        name: input.name,
        tokenHash: hashToken(key),
        hint: key.slice(-4),
        scopes: [...new Set(input.scopes)],
        expiresAt:
          input.days === 'never' ? null : new Date(Date.now() + Number(input.days) * 86_400_000),
      },
    });
    await audit(tx, {
      action: 'api_key.create',
      actorId,
      workspaceId,
      targetType: 'api_key',
      targetId: row.id,
      metadata: { name: input.name, scopes: input.scopes },
    });
  });
  return key;
}

/** Your own keys. Admins see everyone's, to be able to end them. */
export async function listApiKeys(actorId: string, workspaceId: string) {
  const { role } = await requireAccess(workspaceId, actorId, 'api.use');
  const rows = await db.apiKey.findMany({
    where: { workspaceId, ...(can(role, 'members.manage') ? {} : { userId: actorId }) },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((k) => ({
    id: k.id,
    name: k.name,
    by: k.user.name,
    hint: k.hint,
    scopes: k.scopes as ApiScope[],
    createdAt: k.createdAt.toISOString(),
    expiresAt: k.expiresAt?.toISOString() ?? null,
    expired: !!k.expiresAt && k.expiresAt <= new Date(),
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
  }));
}

export async function revokeApiKey(actorId: string, keyId: string) {
  const key = await db.apiKey.findUnique({ where: { id: keyId } });
  if (!key) throw new WorkspaceError('not_found');
  const { role } = await requireAccess(key.workspaceId, actorId, 'api.use');
  if (key.userId !== actorId && !can(role, 'members.manage')) throw new WorkspaceError('not_found');
  await db.$transaction(async (tx) => {
    await tx.apiKey.deleteMany({ where: { id: keyId } });
    await audit(tx, {
      action: 'api_key.revoke',
      actorId,
      workspaceId: key.workspaceId,
      targetType: 'api_key',
      targetId: keyId,
      metadata: { name: key.name },
    });
  });
}

export type Caller = {
  keyId: string;
  keyName: string;
  userId: string;
  workspaceId: string;
  scopes: ApiScope[];
};

/** Who a key acts for. Their role is looked up again for every single thing they do. */
export async function callerFor(token: string): Promise<Caller | null> {
  if (!/^kliki_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const key = await db.apiKey.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!key || (key.expiresAt && key.expiresAt <= new Date())) return null;
  if (!key.lastUsedAt || key.lastUsedAt.getTime() < Date.now() - 60_000)
    await db.apiKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  return {
    keyId: key.id,
    keyName: key.name,
    userId: key.userId,
    workspaceId: key.workspaceId,
    scopes: key.scopes as ApiScope[],
  };
}
