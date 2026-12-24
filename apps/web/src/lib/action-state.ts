import type { MessageKey, Vars } from '@kliki/i18n';
import { DemoError, type DemoErrorCode } from './demos';
import { RuleError } from './rule-error';
import { WorkspaceError, type WorkspaceErrorCode } from './workspaces';

/** What a form action returns. Messages are i18n keys, translated by the form. */
export type ActionState = {
  ok?: boolean;
  error?: MessageKey;
  errorVars?: Vars;
  success?: MessageKey;
  successVars?: Vars;
  fields?: Record<string, string>;
  /** Echoed back so a failed form keeps what was typed (never passwords). */
  values?: Record<string, string>;
  /** Extra data, such as a freshly created invite link. */
  data?: Record<string, string>;
};

const workspaceMessages: Record<WorkspaceErrorCode, MessageKey> = {
  not_found: 'errors.forbiddenBody',
  forbidden: 'members.noPermission',
  owner_only: 'members.ownerOnly',
  last_owner: 'members.lastOwner',
  name_mismatch: 'settings.dangerMismatch',
  invite_invalid: 'invite.invalid',
  invite_email: 'invite.wrongEmail',
};

export const demoMessages: Record<DemoErrorCode, MessageKey> = {
  invalid_content: 'demoErrors.invalid',
  too_large: 'demoErrors.tooLarge',
  foreign_asset: 'demoErrors.foreignAsset',
  no_steps: 'demoErrors.noSteps',
  end_button: 'demoErrors.endButton',
  local_link: 'demoErrors.localLink',
  not_published: 'demoErrors.notPublished',
  form_incomplete: 'demoErrors.formIncomplete',
  variable_fallback: 'demoErrors.variableFallback',
  broken_path: 'demoErrors.brokenPath',
  demo_target: 'demoErrors.demoTarget',
  voice_text: 'demoErrors.voiceText',
};

/** Turns known rule violations into messages. Anything else is a real error and is rethrown. */
export function toActionError(error: unknown): ActionState {
  if (error instanceof WorkspaceError) return { error: workspaceMessages[error.code] };
  if (error instanceof RuleError) return { error: error.key };
  if (error instanceof DemoError) return { error: demoMessages[error.code] };
  throw error;
}

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}
