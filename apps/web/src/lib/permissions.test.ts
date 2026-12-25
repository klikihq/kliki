import { describe, expect, it } from 'vitest';
import { can, canChangeRole, canRemove, invitableRoles } from './permissions';
import { safeNext } from './session';

describe('permissions', () => {
  it('ranks roles', () => {
    expect(can('viewer', 'workspace.view')).toBe(true);
    expect(can('viewer', 'demos.edit')).toBe(false);
    expect(can('editor', 'demos.edit')).toBe(true);
    expect(can('editor', 'members.manage')).toBe(false);
    expect(can('admin', 'members.manage')).toBe(true);
    expect(can('admin', 'workspace.delete')).toBe(false);
    expect(can('owner', 'workspace.delete')).toBe(true);
  });

  it('keeps owners in owner hands', () => {
    expect(canChangeRole('admin', 'editor', 'admin')).toBe(true);
    expect(canChangeRole('admin', 'editor', 'owner')).toBe(false);
    expect(canChangeRole('admin', 'owner', 'admin')).toBe(false);
    expect(canChangeRole('owner', 'editor', 'owner')).toBe(true);
    expect(canChangeRole('editor', 'viewer', 'editor')).toBe(false);
    expect(canRemove('admin', 'owner')).toBe(false);
    expect(canRemove('owner', 'owner')).toBe(true);
    expect(invitableRoles('owner')).not.toContain('owner');
    expect(invitableRoles('editor')).toEqual([]);
  });
});

describe('safeNext', () => {
  it.each([
    ['/w/abc', '/w/abc'],
    ['//evil.example', undefined],
    ['https://evil.example', undefined],
    ['/\\evil.example', undefined],
    ['/\t/evil.example/x', undefined],
    ['/\n/evil.example', undefined],
    ['/w/abc?a=//x#b', '/w/abc?a=//x#b'],
    [undefined, undefined],
  ])('%s -> %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});
