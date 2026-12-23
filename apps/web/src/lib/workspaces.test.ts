import { db } from '@kliki/db';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import {
  acceptInvite,
  changeRole,
  createInvite,
  createWorkspace,
  deleteWorkspace,
  findInvite,
  hashToken,
  listInvites,
  listMembers,
  listWorkspaces,
  removeMember,
  renameWorkspace,
  revokeInvite,
  WorkspaceError,
} from './workspaces';

const rejectsWith = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toSatisfy((e) => e instanceof WorkspaceError && e.code === code);

async function memberId(workspaceId: string, userId: string) {
  const m = await db.member.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  return m.id;
}

async function addMember(
  workspaceId: string,
  userId: string,
  role: 'owner' | 'admin' | 'editor' | 'viewer',
) {
  return db.member.create({ data: { workspaceId, userId, role } });
}

beforeEach(resetDatabase);

describe('workspaces', () => {
  it('makes the creator the owner and lists only their workspaces', async () => {
    const ana = await makeUser('Ana');
    const ben = await makeUser('Ben');
    const a = await createWorkspace(ana.id, 'Ana team');
    await createWorkspace(ben.id, 'Ben team');

    expect(await listWorkspaces(ana.id)).toEqual([{ id: a.id, name: 'Ana team', role: 'owner' }]);
    const audit = await db.auditLog.findMany({ where: { workspaceId: a.id } });
    expect(audit.map((e) => e.action)).toEqual(['workspace.create']);
  });

  it('gives no access at all to another workspace', async () => {
    const ana = await makeUser('Ana');
    const mallory = await makeUser('Mallory');
    const target = await createWorkspace(ana.id, 'Private');
    const own = await createWorkspace(mallory.id, 'Own');
    const anaMember = await memberId(target.id, ana.id);

    await rejectsWith(listMembers(mallory.id, target.id), 'not_found');
    await rejectsWith(renameWorkspace(mallory.id, target.id, 'Hacked'), 'not_found');
    await rejectsWith(deleteWorkspace(mallory.id, target.id, 'Private'), 'not_found');
    await rejectsWith(createInvite(mallory.id, target.id, 'admin'), 'not_found');
    await rejectsWith(listInvites(mallory.id, target.id), 'not_found');
    await rejectsWith(changeRole(mallory.id, target.id, anaMember, 'viewer'), 'not_found');
    await rejectsWith(removeMember(mallory.id, target.id, anaMember), 'not_found');
    // Using their own workspace id with someone else's member id finds nothing either.
    await rejectsWith(changeRole(mallory.id, own.id, anaMember, 'viewer'), 'not_found');
    await rejectsWith(removeMember(mallory.id, own.id, anaMember), 'not_found');

    const unchanged = await db.workspace.findUniqueOrThrow({
      where: { id: target.id },
      include: { members: true },
    });
    expect(unchanged.name).toBe('Private');
    expect(unchanged.members).toHaveLength(1);
    expect(unchanged.members[0]?.role).toBe('owner');
  });

  it('only lets owners and admins manage, and only owners touch owners', async () => {
    const owner = await makeUser('Owner');
    const admin = await makeUser('Admin');
    const editor = await makeUser('Editor');
    const viewer = await makeUser('Viewer');
    const w = await createWorkspace(owner.id, 'Team');
    await addMember(w.id, admin.id, 'admin');
    await addMember(w.id, editor.id, 'editor');
    await addMember(w.id, viewer.id, 'viewer');
    const ownerM = await memberId(w.id, owner.id);
    const viewerM = await memberId(w.id, viewer.id);

    await rejectsWith(changeRole(editor.id, w.id, viewerM, 'editor'), 'forbidden');
    await rejectsWith(removeMember(viewer.id, w.id, ownerM), 'forbidden');
    await rejectsWith(createInvite(editor.id, w.id, 'viewer'), 'forbidden');
    await rejectsWith(renameWorkspace(editor.id, w.id, 'X'), 'forbidden');

    await rejectsWith(changeRole(admin.id, w.id, viewerM, 'owner'), 'owner_only');
    await rejectsWith(changeRole(admin.id, w.id, ownerM, 'viewer'), 'owner_only');
    await rejectsWith(removeMember(admin.id, w.id, ownerM), 'owner_only');
    await rejectsWith(deleteWorkspace(admin.id, w.id, 'Team'), 'forbidden');

    await changeRole(admin.id, w.id, viewerM, 'editor');
    expect((await db.member.findUniqueOrThrow({ where: { id: viewerM } })).role).toBe('editor');
    await renameWorkspace(admin.id, w.id, 'Renamed');
    expect((await db.workspace.findUniqueOrThrow({ where: { id: w.id } })).name).toBe('Renamed');
  });

  it('always keeps at least one owner', async () => {
    const owner = await makeUser('Owner');
    const w = await createWorkspace(owner.id, 'Team');
    const ownerM = await memberId(w.id, owner.id);
    await rejectsWith(changeRole(owner.id, w.id, ownerM, 'admin'), 'last_owner');
    await rejectsWith(removeMember(owner.id, w.id, ownerM), 'last_owner');
  });

  it('keeps an owner when two owners demote each other at the same moment', async () => {
    const a = await makeUser('A');
    const b = await makeUser('B');
    const w = await createWorkspace(a.id, 'Team');
    await addMember(w.id, b.id, 'owner');
    const results = await Promise.allSettled([
      changeRole(a.id, w.id, await memberId(w.id, b.id), 'viewer'),
      changeRole(b.id, w.id, await memberId(w.id, a.id), 'viewer'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.member.count({ where: { workspaceId: w.id, role: 'owner' } })).toBe(1);
  });

  it('lets a member leave, but not the last owner', async () => {
    const owner = await makeUser('Owner');
    const editor = await makeUser('Editor');
    const w = await createWorkspace(owner.id, 'Team');
    await addMember(w.id, editor.id, 'editor');
    await removeMember(editor.id, w.id, await memberId(w.id, editor.id));
    expect(await listWorkspaces(editor.id)).toEqual([]);
    const actions = (await db.auditLog.findMany({ where: { workspaceId: w.id } })).map(
      (e) => e.action,
    );
    expect(actions).toContain('member.leave');
  });

  it('deletes a workspace only with its exact name, and keeps the audit record', async () => {
    const owner = await makeUser('Owner');
    const w = await createWorkspace(owner.id, 'Team');
    await rejectsWith(deleteWorkspace(owner.id, w.id, 'team'), 'name_mismatch');
    await deleteWorkspace(owner.id, w.id, 'Team');
    expect(await db.workspace.findUnique({ where: { id: w.id } })).toBeNull();
    expect(await db.member.count({ where: { workspaceId: w.id } })).toBe(0);
    expect(
      await db.auditLog.count({ where: { workspaceId: w.id, action: 'workspace.delete' } }),
    ).toBe(1);
  });
});

describe('invites', () => {
  it('stores only a hash and adds the person with the chosen role, once', async () => {
    const owner = await makeUser('Owner');
    const guest = await makeUser('Guest');
    const other = await makeUser('Other');
    const w = await createWorkspace(owner.id, 'Team');
    const { token, invite } = await createInvite(owner.id, w.id, 'editor');

    const stored = await db.invite.findUniqueOrThrow({ where: { id: invite.id } });
    expect(stored.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(await listInvites(owner.id, w.id)).toHaveLength(1);

    expect(await acceptInvite(guest.id, guest.email, token)).toBe(w.id);
    expect(
      (
        await db.member.findUniqueOrThrow({
          where: { workspaceId_userId: { workspaceId: w.id, userId: guest.id } },
        })
      ).role,
    ).toBe('editor');
    expect(await listInvites(owner.id, w.id)).toHaveLength(0);
    expect(await findInvite(token)).toBeNull();
    await rejectsWith(acceptInvite(other.id, other.email, token), 'invite_invalid');
  });

  it('refuses revoked, expired and unknown invites', async () => {
    const owner = await makeUser('Owner');
    const guest = await makeUser('Guest');
    const w = await createWorkspace(owner.id, 'Team');

    const revoked = await createInvite(owner.id, w.id, 'viewer');
    await revokeInvite(owner.id, w.id, revoked.invite.id);
    await rejectsWith(acceptInvite(guest.id, guest.email, revoked.token), 'invite_invalid');

    const expired = await createInvite(owner.id, w.id, 'viewer');
    await db.invite.update({
      where: { id: expired.invite.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await rejectsWith(acceptInvite(guest.id, guest.email, expired.token), 'invite_invalid');

    await rejectsWith(acceptInvite(guest.id, guest.email, 'not-a-real-token'), 'invite_invalid');
    expect(await listWorkspaces(guest.id)).toEqual([]);
  });

  it('lets only the named address use an emailed invite', async () => {
    const owner = await makeUser('Owner');
    const intended = await makeUser('Intended');
    const stranger = await makeUser('Stranger');
    const w = await createWorkspace(owner.id, 'Team');
    const { token } = await createInvite(owner.id, w.id, 'viewer', intended.email);

    await rejectsWith(acceptInvite(stranger.id, stranger.email, token), 'invite_email');
    expect(await acceptInvite(intended.id, intended.email.toUpperCase(), token)).toBe(w.id);
  });

  it("can't be revoked from another workspace", async () => {
    const ana = await makeUser('Ana');
    const mallory = await makeUser('Mallory');
    const a = await createWorkspace(ana.id, 'A');
    const m = await createWorkspace(mallory.id, 'M');
    const { invite } = await createInvite(ana.id, a.id, 'viewer');
    await rejectsWith(revokeInvite(mallory.id, m.id, invite.id), 'not_found');
    expect((await db.invite.findUniqueOrThrow({ where: { id: invite.id } })).revokedAt).toBeNull();
  });
});
