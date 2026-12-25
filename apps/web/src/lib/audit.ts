import type { Prisma, PrismaClient } from '@kliki/db';
import { keyInUse } from './api-context';

type Client = PrismaClient | Prisma.TransactionClient;

export type AuditAction =
  | 'auth.sign_in'
  | 'auth.sign_up'
  | 'workspace.create'
  | 'workspace.rename'
  | 'workspace.delete'
  | 'member.role_change'
  | 'member.remove'
  | 'member.leave'
  | 'invite.create'
  | 'invite.revoke'
  | 'invite.accept'
  | 'demo.create'
  | 'demo.import'
  | 'demo.record'
  | 'demo.edit'
  | 'demo.publish'
  | 'demo.unpublish'
  | 'demo.version_live'
  | 'demo.sharing'
  | 'demo.export'
  | 'demo.delete'
  | 'demo.trash'
  | 'demo.restore'
  | 'demo.archive'
  | 'demo.unarchive'
  | 'folder.create'
  | 'folder.rename'
  | 'folder.delete'
  | 'page.create'
  | 'page.live'
  | 'page.off'
  | 'page.delete'
  | 'link.create'
  | 'link.delete'
  | 'visits.export'
  | 'leads.export'
  | 'person.delete'
  | 'privacy.update'
  | 'webhook.create'
  | 'webhook.update'
  | 'webhook.delete'
  | 'ai.update'
  | 'ai.remove'
  | 'recording.start'
  | 'recording.explore'
  | 'recording.update_demo'
  | 'session.save'
  | 'session.delete'
  | 'asset.redact'
  | 'theme.update'
  | 'embed.domains'
  | 'recorder.connect'
  | 'recorder.revoke'
  | 'api_key.create'
  | 'api_key.revoke'
  | 'assistant.update'
  | 'speech.update'
  | 'speech.remove'
  | 'voice.create'
  | 'voice.share'
  | 'voice.withdraw'
  | 'voice.deleted';

export type AuditEntry = {
  action: AuditAction;
  actorId: string | null;
  workspaceId?: string | null;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonObject;
};

/** Records who did what. Never pass passwords, tokens or IP addresses in metadata. */
export async function audit(client: Client, entry: AuditEntry): Promise<void> {
  const key = keyInUse.getStore();
  const metadata = key
    ? { ...entry.metadata, apiKey: key.id, apiKeyName: key.name }
    : entry.metadata;
  await client.auditLog.create({
    data: {
      action: entry.action,
      actorId: entry.actorId,
      workspaceId: entry.workspaceId ?? null,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ...(metadata ? { metadata } : {}),
    },
  });
}
