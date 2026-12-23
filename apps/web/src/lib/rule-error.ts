import type { MessageKey } from '@kliki/i18n';

/** A rule that was broken, with the message to show for it. */
export class RuleError extends Error {
  constructor(public readonly key: MessageKey) {
    super(key);
    this.name = 'RuleError';
  }
}
