/** What the person watching sees: the newest picture of the browser, as soon as there is one. */
import type { CDPSession, Page } from 'playwright-core';

/** Lets someone wait for "anything newer than what I have". */
export class Changes {
  version = 0;
  private readonly waiting = new Set<() => void>();

  bump() {
    this.version++;
    for (const go of [...this.waiting]) go();
  }

  /** Returns at once if there is something newer than `seen`, else at the next change or after `ms`. */
  async after(seen: number, ms: number, signal?: AbortSignal): Promise<void> {
    if (this.version !== seen || signal?.aborted) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        this.waiting.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener('abort', done, { once: true });
      this.waiting.add(done);
    });
  }
}

/** Between two pictures. Enough to look smooth without keeping the server busy. */
const GAP_MS = 60;
/** The page is quiet once no picture came for this long. */
const QUIET_MS = 150;
/** With nobody watching for this long, the browser stops making pictures. */
const IDLE_MS = 10_000;
/** How long to wait for the page to look normal again after a masked picture. */
const UNCOVER_MS = 250;

export type LiveFrame = { version: number; jpeg: Buffer };

/**
 * Chrome sends a picture whenever the page looks different. That is much
 * faster than taking screenshots, and doesn't hold up the recording.
 */
export class LiveScreen {
  private readonly changes = new Changes();
  private frame: Buffer | null = null;
  private page: Page | null = null;
  /** The page being watched, or about to be. */
  private watched: Page | null = null;
  private session: CDPSession | null = null;
  private viewers = 0;
  private idle: NodeJS.Timeout | undefined;
  private quiet: NodeJS.Timeout | undefined;
  private covering = 0;
  private held: Buffer | null = null;

  constructor(private readonly size: { width: number; height: number }) {}

  /** Shows this page from now on. */
  follow(page: Page | null) {
    this.page = page;
    if (!page) this.stop();
    // Someone may have been waiting since before there was a page.
    else if (this.watched || this.viewers) void this.start();
  }

  /** The next picture after `seen`, or null if nothing changed in time. */
  async next(seen: number, ms: number, signal?: AbortSignal): Promise<LiveFrame | null> {
    this.viewers++;
    clearTimeout(this.idle);
    try {
      void this.start();
      await this.changes.after(seen, ms, signal);
      const { version } = this.changes;
      return this.frame && version !== seen ? { version, jpeg: this.frame } : null;
    } finally {
      if (!--this.viewers) {
        this.idle = setTimeout(() => this.stop(), IDLE_MS);
        this.idle.unref();
      }
    }
  }

  /** Private parts blink while a masked picture is taken. The person needn't see that. */
  async covered<T>(work: () => Promise<T>): Promise<T> {
    this.covering++;
    try {
      return await work();
    } finally {
      // The page may really have changed meanwhile, so the last picture isn't lost.
      if (!--this.covering)
        setTimeout(() => {
          if (!this.covering && this.held) this.publish(this.held);
        }, UNCOVER_MS).unref();
    }
  }

  stop() {
    clearTimeout(this.idle);
    clearTimeout(this.quiet);
    const { session } = this;
    this.session = null;
    this.watched = null;
    session?.detach().catch(() => undefined);
  }

  private async start() {
    const { page } = this;
    if (!page || this.watched === page) return;
    this.stop();
    this.watched = page;
    try {
      const session = await page.context().newCDPSession(page);
      if (this.watched !== page) return void session.detach().catch(() => undefined);
      this.session = session;
      // Chrome drops pictures while a few are unconfirmed, and doesn't make up for the last
      // one. So once the page is quiet, ask again how it looks.
      let asked = true;
      const cast = async () => {
        asked = true;
        await session.send('Page.startScreencast', {
          format: 'jpeg',
          quality: 60,
          maxWidth: this.size.width,
          maxHeight: this.size.height,
        });
      };
      const again = () => {
        session
          .send('Page.stopScreencast')
          .then(cast)
          .catch(() => this.retry(page));
      };
      session.on('Page.screencastFrame', ({ data, sessionId }) => {
        if (this.session !== session) return;
        this.arrived(Buffer.from(data, 'base64'));
        clearTimeout(this.quiet);
        // The answer itself needs no asking again.
        if (!asked) this.quiet = setTimeout(again, QUIET_MS).unref();
        asked = false;
        // Chrome sends the next one only after this.
        setTimeout(() => {
          session.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
        }, GAP_MS).unref();
      });
      await cast();
    } catch {
      this.retry(page);
    }
  }

  /** The page closed just now, or the browser was too busy. Try again if someone is waiting. */
  private retry(page: Page) {
    if (this.watched !== page) return;
    this.stop();
    setTimeout(() => {
      if (this.viewers) void this.start();
    }, 500).unref();
  }

  private arrived(jpeg: Buffer) {
    if (this.covering) this.held = jpeg;
    else this.publish(jpeg);
  }

  private publish(jpeg: Buffer) {
    this.held = null;
    if (this.frame?.equals(jpeg)) return;
    this.frame = jpeg;
    this.changes.bump();
  }
}
