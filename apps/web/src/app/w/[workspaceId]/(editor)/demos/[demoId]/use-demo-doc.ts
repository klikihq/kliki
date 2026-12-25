'use client';

import {
  createUndoManager,
  endButtonProblem,
  endMessageText,
  readDemo,
  readEndButton,
  readEndForm,
  readSettings,
  readSteps,
  REMOTE,
  titleText,
  Y,
} from '@kliki/doc';
import type { MessageKey } from '@kliki/i18n';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { apiErrorMessage } from '@/lib/api-errors';

export type SignedImage = {
  id: string;
  src: string;
  srcset?: string;
  width: number;
  height: number;
};
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error' | 'offline' | 'signedOut';

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Changes counter per document, for React to re-read after every change. */
function useDocVersion(doc: Y.Doc): number {
  const ref = useRef(0);
  const subscribe = useCallback(
    (notify: () => void) => {
      const handler = () => {
        ref.current += 1;
        notify();
      };
      doc.on('afterTransaction', handler);
      return () => doc.off('afterTransaction', handler);
    },
    [doc],
  );
  return useSyncExternalStore(
    subscribe,
    () => ref.current,
    () => 0,
  );
}

class SaveError extends Error {
  constructor(
    public readonly code: string | undefined,
    public readonly status: number,
  ) {
    super(code ?? String(status));
  }
}

/**
 * Sends local changes to the server: batched after a short pause, one request
 * at a time, retried with back-off. The server answers with anything this tab
 * is missing. Nothing is lost if a save fails; it is sent again.
 */
class Saver {
  private pending: Uint8Array | null = null;
  private sending = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  /** The server said that this person may not change this demo (any more). */
  refused = false;
  private listeners = new Set<() => void>();
  status: SaveStatus = 'saved';
  error: MessageKey | null = null;

  constructor(
    private readonly doc: Y.Doc,
    private readonly url: string,
  ) {
    doc.on('update', this.onUpdate);
  }

  dispose() {
    this.doc.off('update', this.onUpdate);
    clearTimeout(this.timer);
  }

  private onUpdate = (
    update: Uint8Array,
    _origin: unknown,
    _doc: Y.Doc,
    transaction: Y.Transaction,
  ) => {
    // Everyone saves their own changes. Those of others arrive through `Live`.
    if (!transaction.local) return;
    this.pending = this.pending ? Y.mergeUpdates([this.pending, update]) : update;
    if (this.status !== 'error' && this.status !== 'signedOut') this.set('unsaved');
    this.schedule(this.failures ? this.backoff() : 700);
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(status: SaveStatus, error: MessageKey | null = null) {
    this.status = status;
    this.error = error;
    for (const l of this.listeners) l();
  }

  get dirty() {
    return this.sending || this.pending !== null;
  }

  /** Gives up what can't be saved. */
  discard() {
    clearTimeout(this.timer);
    this.pending = null;
  }

  private backoff() {
    return Math.min(30_000, 1000 * 2 ** Math.min(this.failures, 5));
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Saves now. Resolves once everything made so far is saved, or the attempt failed. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.sending) {
      await new Promise<void>((resolve) => {
        const stop = this.subscribe(() => {
          if (!this.sending) {
            stop();
            resolve();
          }
        });
      });
      return this.flush();
    }
    if (!this.pending) return this.status === 'saved';
    const sending = this.pending;
    this.pending = null;
    this.sending = true;
    this.set('saving');
    try {
      const vector = Y.encodeStateVector(this.doc);
      const body = new Uint8Array(4 + sending.byteLength + vector.byteLength);
      new DataView(body.buffer).setUint32(0, sending.byteLength);
      body.set(sending, 4);
      body.set(vector, 4 + sending.byteLength);
      const response = await fetch(this.url, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as { error?: string };
        throw new SaveError(json.error, response.status);
      }
      const diff = new Uint8Array(await response.arrayBuffer());
      if (diff.byteLength) Y.applyUpdate(this.doc, diff, REMOTE);
      this.failures = 0;
      this.refused = false;
      this.sending = false;
      if (this.pending) this.schedule(300);
      else this.set('saved');
      return !this.pending;
    } catch (error) {
      this.pending = this.pending ? Y.mergeUpdates([sending, this.pending]) : sending;
      this.sending = false;
      this.failures += 1;
      if (error instanceof SaveError) {
        this.refused = error.status === 403 || error.status === 404;
        if (error.status === 401) this.set('signedOut', 'apiErrors.signedOut');
        else this.set('error', apiErrorMessage(error.code));
      } else {
        this.set('offline', 'editor.offline');
      }
      this.schedule(this.backoff());
      return false;
    }
  }
}

export type DemoDoc = ReturnType<typeof useDemoDoc>;

export function useDemoDoc(demoId: string, initialState: string) {
  const [doc] = useState(() => {
    const d = new Y.Doc();
    Y.applyUpdate(d, fromBase64(initialState), REMOTE);
    return d;
  });
  const [undo] = useState(() => createUndoManager(doc));
  const [saver] = useState(() => new Saver(doc, `/api/demos/${demoId}/doc`));
  const version = useDocVersion(doc);
  const status = useSyncExternalStore(
    saver.subscribe,
    () => saver.status,
    () => 'saved' as SaveStatus,
  );
  const saveError = useSyncExternalStore(
    saver.subscribe,
    () => saver.error,
    () => null,
  );

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!saver.dirty) return;
      void saver.flush();
      event.preventDefault();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') void saver.flush();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [saver]);

  useEffect(() => () => saver.dispose(), [saver]);

  // One undo step per gesture: typing in a field merges, but every click or
  // shortcut starts a new step, however quickly it follows the last change.
  useEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
    const boundary = () => undo.stopCapturing();
    const onKey = (event: KeyboardEvent) => {
      if (
        !typing(event.target) ||
        event.key === 'Tab' ||
        event.key === 'Enter' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        undo.stopCapturing();
      }
    };
    window.addEventListener('pointerdown', boundary, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('focusin', boundary, true);
    return () => {
      window.removeEventListener('pointerdown', boundary, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('focusin', boundary, true);
    };
  }, [undo]);

  const snapshot = useMemo(() => {
    void version;
    const whole = readDemo(doc);
    return {
      title: titleText(doc).toString(),
      steps: readSteps(doc),
      endMessage: endMessageText(doc).toString(),
      endButton: readEndButton(doc),
      endProblem: endButtonProblem(doc),
      endForm: readEndForm(doc),
      variables: whole.variables,
      /** The original first. */
      languages: [whole.language, ...whole.translations.map((l) => l.lang)],
      settings: readSettings(doc),
      canUndo: undo.canUndo(),
      canRedo: undo.canRedo(),
    };
  }, [doc, undo, version]);

  return { doc, undo, saver, status, saveError, version, ...snapshot };
}

async function fetchImages(workspaceId: string, ids: string[]): Promise<SignedImage[]> {
  if (!ids.length) return [];
  try {
    const response = await fetch(`/api/w/${workspaceId}/assets?ids=${ids.join(',')}`);
    if (!response.ok) return [];
    return ((await response.json()) as { images: SignedImage[] }).images;
  } catch {
    return [];
  }
}

/**
 * Short-lived image links for the demo's steps. Fetches links for images it
 * hasn't seen (such as pasted steps) and renews all of them before they expire.
 */
export function useImages(workspaceId: string, initial: SignedImage[], ids: string[]) {
  const [images, setImages] = useState(() => new Map(initial.map((i) => [i.id, i])));
  const key = [...new Set(ids)].sort().join(',');
  const missing = useMemo(
    () => key.split(',').filter((id) => id && !images.has(id)),
    [key, images],
  );

  const merge = useCallback((found: SignedImage[]) => {
    setImages((current) => {
      const next = new Map(current);
      for (const image of found) next.set(image.id, image);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!missing.length) return;
    let live = true;
    void fetchImages(workspaceId, missing).then((found) => {
      if (live) merge(found);
    });
    return () => {
      live = false;
    };
  }, [missing, merge, workspaceId]);

  useEffect(() => {
    const timer = setInterval(
      () => {
        void fetchImages(workspaceId, key.split(',').filter(Boolean)).then(merge);
      },
      40 * 60 * 1000,
    );
    return () => clearInterval(timer);
  }, [key, merge, workspaceId]);

  /** After someone else blurred it: the same picture has another file now. */
  const refresh = useCallback(
    (id: string) => {
      if (key.split(',').includes(id)) void fetchImages(workspaceId, [id]).then(merge);
    },
    [key, merge, workspaceId],
  );

  const add = useCallback((image: SignedImage) => {
    setImages((current) => new Map(current).set(image.id, image));
  }, []);

  return { images, add, refresh };
}
