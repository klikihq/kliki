/**
 * Tells the demo's owner how far a viewer got. Only runs on pages of the
 * server the demo came from, never in downloaded files or previews.
 *
 * - Off when the browser asks not to be tracked, and for automated browsers.
 * - If the owner chose to ask first, nothing is sent or kept before a yes.
 * - Events are sent in batches and repeated until the server confirms them;
 *   each has a number, so the server stores it once.
 */
import type { FormResult, PlayerHooks, PlayerLabels, TrackSettings } from './types';

type Event = { n: number; t: string; at: number; step?: string; choice?: string };

const EVERY = 5000;
const IDLE = 60_000;
const VISITOR = 'demo-visitor';
const ANSWER = 'demo-visits-allowed';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage is blocked, such as in some embedded pages.
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Works without; this visit then counts as a new visitor.
  }
}

/** crypto.randomUUID needs https; a demo opened over plain http still works. */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function wantsPrivacy(nav: Navigator): boolean {
  const extra = nav as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === '1' || extra.globalPrivacyControl === true || nav.webdriver === true;
}

/** `before` is where the question goes, if one is needed. */
export function track(
  settings: TrackSettings,
  labels: PlayerLabels,
  autoplay: boolean,
  before: HTMLElement,
): PlayerHooks {
  const opened = Date.now();
  const off = wantsPrivacy(navigator);
  let state: 'waiting' | 'on' | 'off' = off ? 'off' : settings.ask ? 'waiting' : 'on';
  let queue: Event[] = [];
  let count = 0;
  let active = 0;
  let reported = -1;
  let lastTick = opened;
  let lastAction = opened;
  let sending: Promise<void> | null = null;
  let visitor = '';

  if (state === 'waiting') {
    const answer = read(ANSWER);
    if (answer === 'yes') state = 'on';
    else if (answer === 'no') state = 'off';
    else askFirst();
  }

  function askFirst() {
    const bar = document.createElement('div');
    bar.className = 'kp-ask';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', labels.ask);
    const text = document.createElement('p');
    text.textContent = labels.ask;
    const button = (label: string, allowed: boolean) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => {
        write(ANSWER, allowed ? 'yes' : 'no');
        state = allowed ? 'on' : 'off';
        if (!allowed) queue = [];
        bar.remove();
        void flush();
      });
      return b;
    };
    bar.append(text, button(labels.askNo, false), button(labels.askYes, true));
    before.before(bar);
  }

  function body(events: Event[]): string {
    if (!visitor) {
      visitor = read(VISITOR) ?? '';
      if (!/^[\w-]{16,64}$/.test(visitor)) write(VISITOR, (visitor = randomId()));
    }
    tick();
    return JSON.stringify({
      token: settings.token,
      visitor,
      now: Date.now() - opened,
      active: Math.round(active),
      touch: navigator.maxTouchPoints > 1,
      events,
    });
  }

  function tick() {
    const now = Date.now();
    const used = autoplay || now - lastAction < IDLE;
    // A long gap means the computer slept, not that someone was watching.
    if (document.visibilityState === 'visible' && used) active += Math.min(now - lastTick, 3000);
    lastTick = now;
  }

  function flush(): Promise<void> {
    if (state !== 'on') return Promise.resolve();
    if (sending) return sending.then(() => (queue.length ? flush() : undefined));
    if (!queue.length && Math.round(active) === reported) return Promise.resolve();
    const batch = queue.slice(0, 50);
    const text = body(batch);
    const upTo = Math.round(active);
    sending = fetch(settings.url, { method: 'POST', body: text, keepalive: true })
      .then((response) => {
        if (response.ok) {
          reported = upTo;
          queue = queue.filter((e) => !batch.includes(e));
        } else if (response.status < 500 && response.status !== 429) {
          state = 'off'; // The server won't take these; asking again won't help.
          queue = [];
        }
      })
      .catch(() => undefined) // No connection: they stay in the queue.
      .then(() => {
        sending = null;
      });
    return sending;
  }

  if (state !== 'off') {
    setInterval(tick, 1000);
    setInterval(() => void flush(), EVERY);
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'scroll', 'touchstart'])
      window.addEventListener(
        type,
        () => {
          tick();
          lastAction = Date.now();
        },
        { passive: true, capture: true },
      );
    // The last chance to send: the page may be closed without another event.
    const leave = () => {
      if (state !== 'on') return;
      const text = body(queue.slice(0, 50));
      if (navigator.sendBeacon) navigator.sendBeacon(settings.url, text);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') leave();
      lastTick = Date.now();
    });
    window.addEventListener('pagehide', leave);
  }

  const event = (type: string, step?: string, choice?: string) => {
    if (state === 'off') return;
    count += 1;
    queue.push({
      n: count,
      t: type,
      at: Date.now() - opened,
      ...(step ? { step } : {}),
      ...(choice ? { choice } : {}),
    });
    if (type !== 'step_completed') void flush();
  };
  event('view');

  return {
    event,
    async submit(place, answers): Promise<FormResult> {
      // So the server knows this visit before the answers arrive.
      await flush();
      const response = await fetch(settings.formUrl, {
        method: 'POST',
        body: JSON.stringify({ id: randomId(), token: settings.token, place, answers }),
      });
      if (response.ok) return { ok: true };
      const result = (await response.json().catch(() => ({}))) as FormResult;
      return { ok: false, problems: result.problems };
    },
  };
}
