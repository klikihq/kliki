import { createHash, randomBytes } from 'node:crypto';
import { db, type Prisma } from '@kliki/db';
import { INVITE_DAYS, type Role } from '@kliki/schema';
import { audit } from './audit';
import { can, canChangeRole, canRemove, type Action } from './permissions';
import { withdrawAll } from './voice-withdrawal';

/**
 * Workspace rules. Every function takes the acting user's id and checks their
 * membership and role in the database before reading or changing anything.
 */

export type WorkspaceErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'owner_only'
  | 'last_owner'
  | 'name_mismatch'
  | 'invite_invalid'
  | 'invite_email';

export class WorkspaceError extends Error {
  constructor(public readonly code: WorkspaceErrorCode) {
    super(code);
    this.name = 'WorkspaceError';
  }
}

export async function getMembership(workspaceId: string, userId: string) {
  return db.member.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { workspace: true },
  });
}

/** The actor's membership, if their role allows the action. Non-members get not_found. */
export async function requireAccess(workspaceId: string, userId: string, action: Action) {
  const member = await getMembership(workspaceId, userId);
  if (!member) throw new WorkspaceError('not_found');
  if (!can(member.role, action)) throw new WorkspaceError('forbidden');
  return member;
}

export async function listWorkspaces(userId: string) {
  const members = await db.member.findMany({
    where: { userId },
    include: { workspace: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return members.map((m) => ({ id: m.workspace.id, name: m.workspace.name, role: m.role }));
}

export async function createWorkspace(userId: string, name: string) {
  return db.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({
      data: { name, members: { create: { userId, role: 'owner' } } },
    });
    await audit(tx, { action: 'workspace.create', actorId: userId, workspaceId: workspace.id });
    return workspace;
  });
}

export async function renameWorkspace(actorId: string, workspaceId: string, name: string) {
  await requireAccess(workspaceId, actorId, 'workspace.rename');
  await db.$transaction(async (tx) => {
    await tx.workspace.update({ where: { id: workspaceId }, data: { name } });
    await audit(tx, { action: 'workspace.rename', actorId, workspaceId, metadata: { name } });
  });
}

export async function deleteWorkspace(actorId: string, workspaceId: string, confirmName: string) {
  const member = await requireAccess(workspaceId, actorId, 'workspace.delete');
  if (confirmName.trim() !== member.workspace.name) throw new WorkspaceError('name_mismatch');
  const keys = await db.$transaction(async (tx) => {
    // Every stored file of the workspace goes with it; the clean-up job retries any that fail.
    const assets = await tx.asset.findMany({
      where: { workspaceId },
      select: { key: true, variants: { select: { key: true } } },
    });
    const pageFiles = await tx.pageFile.findMany({ where: { workspaceId }, select: { key: true } });
    const keys = [
      ...assets.flatMap((a) => [a.key, ...a.variants.map((v) => v.key)]),
      ...pageFiles.map((f) => f.key),
    ];
    if (keys.length) {
      await tx.storageTombstone.createMany({
        data: keys.map((key) => ({ key })),
        skipDuplicates: true,
      });
    }
    // The provider still has to delete them after the workspace is gone.
    await withdrawAll(tx, { workspaceId });
    await tx.workspace.delete({ where: { id: workspaceId } });
    await audit(tx, {
      action: 'workspace.delete',
      actorId,
      workspaceId,
      metadata: { name: member.workspace.name },
    });
    return keys;
  });
  if (keys.length) {
    const { deleteStoredFiles } = await import('./assets');
    await deleteStoredFiles(keys);
  }
}

export async function listMembers(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'workspace.view');
  return db.member.findMany({
    where: { workspaceId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: [{ createdAt: 'asc' }],
  });
}

/** Locks the workspace's member rows so two changes can't remove the last owner together. */
async function lockMembers(tx: Prisma.TransactionClient, workspaceId: string) {
  await tx.$queryRaw`SELECT id FROM "Member" WHERE "workspaceId" = ${workspaceId} FOR UPDATE`;
}

async function ownerCount(tx: Prisma.TransactionClient, workspaceId: string) {
  return tx.member.count({ where: { workspaceId, role: 'owner' } });
}

export async function changeRole(
  actorId: string,
  workspaceId: string,
  memberId: string,
  role: Role,
) {
  await db.$transaction(async (tx) => {
    await lockMembers(tx, workspaceId);
    const actor = await tx.member.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: actorId } },
    });
    if (!actor) throw new WorkspaceError('not_found');
    const target = await tx.member.findFirst({ where: { id: memberId, workspaceId } });
    if (!target) throw new WorkspaceError('not_found');
    if (target.role === role) return;
    if (!can(actor.role, 'members.manage')) throw new WorkspaceError('forbidden');
    if (!canChangeRole(actor.role, target.role, role)) throw new WorkspaceError('owner_only');
    if (target.role === 'owner' && (await ownerCount(tx, workspaceId)) <= 1) {
      throw new WorkspaceError('last_owner');
    }
    await tx.member.update({ where: { id: target.id }, data: { role } });
    await audit(tx, {
      action: 'member.role_change',
      actorId,
      workspaceId,
      targetType: 'user',
      targetId: target.userId,
      metadata: { from: target.role, to: role },
    });
  });
}

/** Removes a member, or lets members remove themselves (leave). */
export async function removeMember(actorId: string, workspaceId: string, memberId: string) {
  await db.$transaction(async (tx) => {
    await lockMembers(tx, workspaceId);
    const actor = await tx.member.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: actorId } },
    });
    if (!actor) throw new WorkspaceError('not_found');
    const target = await tx.member.findFirst({ where: { id: memberId, workspaceId } });
    if (!target) throw new WorkspaceError('not_found');
    const leaving = target.userId === actorId;
    if (!leaving) {
      if (!can(actor.role, 'members.manage')) throw new WorkspaceError('forbidden');
      if (!canRemove(actor.role, target.role)) throw new WorkspaceError('owner_only');
    }
    if (target.role === 'owner' && (await ownerCount(tx, workspaceId)) <= 1) {
      throw new WorkspaceError('last_owner');
    }
    await tx.member.delete({ where: { id: target.id } });
    // Keys act for them; none should wake up again if they come back.
    await tx.apiKey.deleteMany({ where: { workspaceId, userId: target.userId } });
    // Their saved sign-ins are no use to anyone else.
    await tx.browserSession.deleteMany({ where: { workspaceId, userId: target.userId } });
    // Their voice goes with them, and voices shared with them are out of reach.
    await withdrawAll(tx, { workspaceId, userId: target.userId });
    await tx.$executeRaw`UPDATE "Voice" SET "sharedWith" = array_remove("sharedWith", ${target.userId}) WHERE "workspaceId" = ${workspaceId}`;
    await audit(tx, {
      action: leaving ? 'member.leave' : 'member.remove',
      actorId,
      workspaceId,
      targetType: 'user',
      targetId: target.userId,
    });
  });
}

// ---------------------------------------------------------------------------
// Invites: each link lets one person join. Only a hash of the token is stored.
// ---------------------------------------------------------------------------

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createInvite(
  actorId: string,
  workspaceId: string,
  role: Exclude<Role, 'owner'>,
  email?: string,
) {
  await requireAccess(workspaceId, actorId, 'invites.manage');
  const token = randomBytes(32).toString('base64url');
  const invite = await db.$transaction(async (tx) => {
    const created = await tx.invite.create({
      data: {
        workspaceId,
        role,
        email: email ?? null,
        tokenHash: hashToken(token),
        createdById: actorId,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
      },
    });
    await audit(tx, {
      action: 'invite.create',
      actorId,
      workspaceId,
      targetType: 'invite',
      targetId: created.id,
      metadata: { role, byEmail: !!email },
    });
    return created;
  });
  return { token, invite };
}

const usable = (now: Date) => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: now } });

export async function listInvites(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'invites.manage');
  return db.invite.findMany({
    where: { workspaceId, ...usable(new Date()) },
    orderBy: { createdAt: 'desc' },
    select: { id: true, role: true, email: true, expiresAt: true, createdAt: true },
  });
}

export async function revokeInvite(actorId: string, workspaceId: string, inviteId: string) {
  await requireAccess(workspaceId, actorId, 'invites.manage');
  await db.$transaction(async (tx) => {
    const { count } = await tx.invite.updateMany({
      where: { id: inviteId, workspaceId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw new WorkspaceError('not_found');
    await audit(tx, {
      action: 'invite.revoke',
      actorId,
      workspaceId,
      targetType: 'invite',
      targetId: inviteId,
    });
  });
}

/** A usable invite for this token, or null. Safe to call without signing in. */
export async function findInvite(token: string) {
  if (!token || token.length > 100) return null;
  return db.invite.findFirst({
    where: { tokenHash: hashToken(token), ...usable(new Date()) },
    include: {
      workspace: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
    },
  });
}

/** Adds the user to the invite's workspace. Returns the workspace id. */
export async function acceptInvite(userId: string, userEmail: string, token: string) {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Invite"
      WHERE "tokenHash" = ${hashToken(token)} AND "acceptedAt" IS NULL AND "revokedAt" IS NULL AND "expiresAt" > now()
      FOR UPDATE`;
    const id = rows[0]?.id;
    if (!id) throw new WorkspaceError('invite_invalid');
    const invite = await tx.invite.findUniqueOrThrow({ where: { id } });
    if (invite.email && invite.email !== userEmail.toLowerCase())
      throw new WorkspaceError('invite_email');

    const existing = await tx.member.findUnique({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
    });
    // Already a member: keep the link usable for the person it was meant for.
    if (existing) return invite.workspaceId;

    await tx.member.create({
      data: { workspaceId: invite.workspaceId, userId, role: invite.role },
    });
    await tx.invite.update({
      where: { id },
      data: { acceptedAt: new Date(), acceptedById: userId },
    });
    await audit(tx, {
      action: 'invite.accept',
      actorId: userId,
      workspaceId: invite.workspaceId,
      targetType: 'invite',
      targetId: id,
      metadata: { role: invite.role },
    });
    return invite.workspaceId;
  });
}
