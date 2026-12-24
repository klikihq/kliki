'use client';

import { HocuspocusProvider } from '@hocuspocus/provider';
import type { Y } from '@kliki/doc';
import { LIVE_PATH, type LiveMessage, type Presence } from '@kliki/schema';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

export type Other = Presence & { client: number };
export type LiveStatus = 'online' | 'reconnecting' | 'offline';

export type LiveEvents = {
  onMessage: (message: LiveMessage) => void;
};

const CURSOR_EVERY = 60;

/**
 * The connection to the others who have this demo open: their changes, where
 * they are and what else is new. Nothing depends on it for saving (see Saver).
 * Kept outside React, because cursors move far more often than the page should
 * be drawn again.
 */
export class Live {
  status: LiveStatus = 'reconnecting';
  others: Other[] = [];
  private listeners = new Set<() => void>();
  private provider: HocuspocusProvider | null = null;
  private place: Pick<Presence, 'step' | 'cursor'> = { step: null, cursor: null };
  private cursorTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly doc: Y.Doc,
    private readonly demoId: string,
    private readonly events: { current: LiveEvents },
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed() {
    for (const l of this.listeners) l();
  }

  connect() {
    this.close();
    const url = new URL(LIVE_PATH, window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const provider = new HocuspocusProvider({
      url: url.href,
      name: this.demoId,
      document: this.doc,
      delay: 500,
      minDelay: 500,
      maxDelay: 10_000,
      flushDelay: 40,
      token: async () => {
        const response = await fetch(`/api/demos/${this.demoId}/live`, { method: 'POST' });
        if ([401, 403, 404].includes(response.status) && this.provider === provider)
          this.events.current.onMessage({ t: 'out', why: 'access' });
        if (!response.ok) throw new Error(`No pass (${response.status})`);
        return ((await response.json()) as { pass: string }).pass;
      },
      onStatus: () => this.update(),
      onClose: () => this.update(),
      onAuthenticationFailed: () => {
        // Such as a server that couldn't answer just now. Tries again from the start.
        if (this.provider === provider) provider.configuration.websocketProvider.disconnect();
        setTimeout(() => {
          if (this.provider === provider) void provider.connect();
        }, 5000);
        this.update();
      },
      // Said again after every connection, or the server takes it for old news.
      onSynced: () => {
        this.sendPlace();
        this.update();
      },
      onAwarenessChange: () => this.update(),
      onStateless: ({ payload }) =>
        this.events.current.onMessage(JSON.parse(payload) as LiveMessage),
    });
    this.provider = provider;
    window.addEventListener('online', this.online);
    window.addEventListener('offline', this.update);
    this.update();
  }

  close() {
    window.removeEventListener('online', this.online);
    window.removeEventListener('offline', this.update);
    clearTimeout(this.cursorTimer);
    this.cursorTimer = undefined;
    const old = this.provider;
    this.provider = null;
    old?.destroy();
    this.update();
  }

  private online = () => {
    void this.provider?.connect();
    this.update();
  };

  private update = () => {
    const p = this.provider;
    this.status = !navigator.onLine ? 'offline' : p?.isSynced ? 'online' : 'reconnecting';
    this.others =
      this.status === 'online'
        ? ([...(p?.awareness?.getStates() ?? [])] as [number, Presence][])
            .filter(([client, state]) => client !== this.doc.clientID && !!state.user)
            .map(([client, state]) => ({ ...state, client }))
            .sort((a, b) => a.client - b.client)
        : [];
    this.changed();
  };

  private sendPlace() {
    this.provider?.awareness?.setLocalState({ ...this.place });
  }

  setStep(step: string | null) {
    if (this.place.step === step) return;
    this.place = { step, cursor: null };
    this.sendPlace();
  }

  setCursor(cursor: Presence['cursor']) {
    this.place = { ...this.place, cursor };
    this.cursorTimer ??= setTimeout(() => {
      this.cursorTimer = undefined;
      this.sendPlace();
    }, CURSOR_EVERY);
  }
}

export function useLive(doc: Y.Doc, demoId: string, step: string | null, events: LiveEvents) {
  const latest = useRef(events);
  const [live] = useState(() => new Live(doc, demoId, latest));
  useEffect(() => {
    latest.current = events;
  });
  useEffect(() => {
    live.connect();
    return () => live.close();
  }, [live]);
  useEffect(() => live.setStep(step), [live, step]);
  return live;
}

/** Draws again only when `read` gives something else, so keep its result a plain value. */
export function useLiveValue<T extends string | number | null>(live: Live, read: () => T): T {
  return useSyncExternalStore(live.subscribe, read, () => read());
}

const nobody: Other[] = [];
export function useOthers(live: Live): Other[] {
  return useSyncExternalStore(
    live.subscribe,
    () => live.others,
    () => nobody,
  );
}
