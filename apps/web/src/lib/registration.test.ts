import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { decideRegistration, readCookie, runAsSetup } from './registration';
import { createInvite, createWorkspace } from './workspaces';

beforeEach(resetDatabase);

describe('registration', () => {
  it('creates the first account only through setup, as administrator', async () => {
    expect(await decideRegistration('a@example.com', undefined)).toEqual({
      allowed: false,
      reason: 'setup_required',
    });
    expect(await runAsSetup(() => decideRegistration('a@example.com', undefined))).toEqual({
      allowed: true,
      isAdmin: true,
    });
  });

  it('closes after the first account unless there is a valid invite', async () => {
    const owner = await makeUser('Owner');
    const w = await createWorkspace(owner.id, 'Team');
    expect(await decideRegistration('new@example.com', undefined)).toEqual({
      allowed: false,
      reason: 'registration_closed',
    });
    // Setup can't be reused to make a second administrator.
    expect(await runAsSetup(() => decideRegistration('new@example.com', undefined))).toMatchObject({
      allowed: false,
    });

    const { token } = await createInvite(owner.id, w.id, 'viewer');
    expect(await decideRegistration('new@example.com', token)).toEqual({
      allowed: true,
      isAdmin: false,
    });
    expect(await decideRegistration('new@example.com', 'forged')).toMatchObject({ allowed: false });

    const emailed = await createInvite(owner.id, w.id, 'viewer', 'invited@example.com');
    expect(await decideRegistration('someone-else@example.com', emailed.token)).toMatchObject({
      allowed: false,
    });
    expect(await decideRegistration('Invited@Example.com', emailed.token)).toMatchObject({
      allowed: true,
    });
  });

  it('reads cookies safely', () => {
    expect(readCookie('a=1; pending_invite=abc%20d; b=2', 'pending_invite')).toBe('abc d');
    expect(readCookie(undefined, 'x')).toBeUndefined();
  });
});
