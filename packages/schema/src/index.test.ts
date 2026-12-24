import { describe, expect, it } from 'vitest';
import {
  ConnectRequest,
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

describe('connecting a recorder', () => {
  const ask = (redirect: string) =>
    ConnectRequest.safeParse({
      redirect,
      challenge: 'c'.repeat(43),
      state: 's'.repeat(32),
      name: 'Recorder',
    }).success;

  it('answers only an extension or a program on the same computer', () => {
    expect(ask(`https://${'a'.repeat(32)}.chromiumapp.org/`)).toBe(true);
    expect(ask('http://127.0.0.1:49152/connected')).toBe(true);
    for (const bad of [
      'https://example.com/',
      'http://127.0.0.1:49152/',
      'http://127.0.0.1:49152/connected?x=1',
      'http://127.0.0.1:49152/connected\n',
      'http://127.0.0.1.example.com:4915/connected',
      'http://127.0.0.1:49152@example.com/connected',
      'http://localhost:49152/connected',
      'http://192.168.1.4:49152/connected',
    ])
      expect(ask(bad), bad).toBe(false);
  });
});
