import type { Prisma, PrismaClient } from '@kliki/db';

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
  | 'demo.publish'
  | 'demo.unpublish'
  | 'demo.version_live'
  | 'demo.sharing'
  | 'demo.export'
  | 'demo.delete'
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
  | 'recording.update_demo'
  | 'session.save'
  | 'session.delete'
  | 'asset.redact'
  | 'theme.update'
  | 'embed.domains'
  | 'recorder.connect'
  | 'recorder.revoke';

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
  await client.auditLog.create({
    data: {
      action: entry.action,
      actorId: entry.actorId,
      workspaceId: entry.workspaceId ?? null,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ...(entry.metadata ? { metadata: entry.metadata } : {}),
    },
  });
}
