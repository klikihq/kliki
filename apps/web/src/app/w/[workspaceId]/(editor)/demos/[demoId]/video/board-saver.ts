import type { MessageKey } from '@kliki/i18n';
import type { Board } from '@kliki/studio/board';

export type SaveState = 'saved' | 'saving' | 'error';
type Put = (body: {
  language: string;
  version: number;
  board: Board;
}) => Promise<{ version: number } | { problem: MessageKey }>;

/** Sends storyboards to the server a moment after each change, one after the other. */
export class BoardSaver {
  private readonly waiting = new Map<string, Board>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<void> = Promise.resolve();
  /** Somebody else saved first: nothing more is sent, so their work stays. */
  private refused = false;

  constructor(
    private readonly put: Put,
    private readonly versions: Map<string, number>,
    private readonly told: (state: SaveState, error: MessageKey | null) => void,
    private readonly wait = 700,
  ) {}

  get dirty() {
    return this.waiting.size > 0;
  }

  save(language: string, board: Board) {
    this.waiting.set(language, board);
    if (this.refused) return;
    this.told('saving', null);
    this.later(this.wait);
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.work = this.work.then(() => this.send());
    return this.work;
  }

  private async send() {
    while (!this.refused) {
      const next = this.waiting.entries().next().value;
      if (!next) break;
      const [language, board] = next;
      this.waiting.delete(language);
      const failed = (error: MessageKey) => {
        // Unless something newer came meanwhile.
        if (!this.waiting.has(language)) this.waiting.set(language, board);
        this.told('error', error);
      };
      try {
        const version = this.versions.get(language) ?? 0;
        const answer = await this.put({ language, version, board });
        if ('problem' in answer) {
          this.refused = answer.problem === 'video.errors.changed';
          failed(answer.problem);
          return;
        }
        this.versions.set(language, answer.version);
      } catch {
        failed('video.errors.offline');
        this.later(5000);
        return;
      }
      if (!this.waiting.size) this.told('saved', null);
    }
  }
}
