import { describe, expect, it } from 'vitest';
import {
  CreateInviteInput,
  Email,
  fieldErrors,
  Password,
  SignUpInput,
  WorkspaceName,
} from './index';

describe('schemas', () => {
  it('normalises email addresses', () => {
    expect(Email.parse('  Ana@Example.COM ')).toBe('ana@example.com');
  });

  it('rejects short passwords with an i18n key', () => {
    const result = Password.safeParse('short');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('validation.passwordShort');
  });

  it('reports the first error per field', () => {
    const result = SignUpInput.safeParse({ name: '', email: 'nope', password: 'x' });
    expect(result.success).toBe(false);
    expect(fieldErrors(result.error!)).toEqual({
      name: 'validation.required',
      email: 'validation.email',
      password: 'validation.passwordShort',
    });
  });

  it('trims workspace names and refuses blank ones', () => {
    expect(WorkspaceName.parse('  Team  ')).toBe('Team');
    expect(WorkspaceName.safeParse('   ').success).toBe(false);
  });

  it('never lets an invite create an owner', () => {
    expect(CreateInviteInput.safeParse({ workspaceId: 'w', role: 'owner' }).success).toBe(false);
  });
});
