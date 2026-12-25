/**
 * Shared Zod schemas for the app, API and (later) the extension.
 * Error messages are i18n keys from @kliki/i18n, so every client can translate them.
 */
import { z } from 'zod';

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
export const NAME_MAX = 80;
export const INVITE_DAYS = 7;

export const roles = ['owner', 'admin', 'editor', 'viewer'] as const;
export const Role = z.enum(roles);
export type Role = z.infer<typeof Role>;

/** Higher number = more power. */
export const roleRank: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

const trimmed = (max: number) =>
  z.string().trim().min(1, 'validation.required').max(max, 'validation.tooLong');

export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'validation.required')
  .pipe(z.email('validation.email'));

export const Password = z
  .string()
  .min(PASSWORD_MIN, 'validation.passwordShort')
  .max(PASSWORD_MAX, 'validation.passwordLong');

export const PersonName = trimmed(NAME_MAX);
export const WorkspaceName = trimmed(NAME_MAX);

export const SignUpInput = z.object({ name: PersonName, email: Email, password: Password });
export type SignUpInput = z.infer<typeof SignUpInput>;

export const SignInInput = z.object({
  email: Email,
  password: z.string().min(1, 'validation.required'),
});

export const CreateWorkspaceInput = z.object({ name: WorkspaceName });
export const RenameWorkspaceInput = z.object({
  workspaceId: z.string().min(1),
  name: WorkspaceName,
});

/** Owners are made by promotion, never by invite. */
export const InviteRole = z.enum(['admin', 'editor', 'viewer']);
export const CreateInviteInput = z.object({
  workspaceId: z.string().min(1),
  role: InviteRole,
  email: Email.optional(),
});

export const ChangeRoleInput = z.object({
  workspaceId: z.string().min(1),
  memberId: z.string().min(1),
  role: Role,
});

/** Returns the first error message (an i18n key) per field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '_');
    out[field] ??= issue.message;
  }
  return out;
}

export * from './demo';
export * from './flow';
export * from './page';
export * from './translation';
export * from './pages';
export * from './theme';
export * from './demo-file';
export * from './sharing';
export * from './recording';
export * from './forms';
export * from './tracking';
export * from './live';
export * from './check';
