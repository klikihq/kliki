import { capturePage } from '@kliki/page/capture';
import { findPrivate, scrub } from '@kliki/capture';
import { interactiveTarget, isTextField, nameOf, roleOf, shorten } from '@kliki/capture/dom';
import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import {
  frameIsMasked,
  HIDDEN_PARTS,
  isOurAttribute,
  markFrame,
  Masks,
  selectorFor,
} from '../lib/masks';
import { Panel } from '../lib/panel';
import type { Box, PageState, Prepared, Press, ToBackground, ToPage } from '../lib/types';

/**
 * Runs in every page and embedded page of the recording. Hides private
 * details, tells the background script when the page changes and settles, and
 * describes each click. Only the outermost page shows the control.
 */

const QUIET = 250;
/** Pages that never stop moving still get a picture this often. */
const LONGEST = 1000;
const MOVED = 10;
/** A page that hasn't drawn itself by then gets no picture: something private might still show. */
const DRAWN = 8000;

type FrameMessage = {
  recorder: string;
  kind: 'here' | 'ask' | 'place' | 'copy';
  id?: string;
  click?: Press['click'];
  box?: Press['box'];
};

export default defineUnlistedScript(() => {
  const flag = '__demoRecorderPage';
  const own = globalThis as unknown as Record<string, (() => void) | undefined>;
  if (own[flag]) return own[flag]?.();

  const top = window.top === window;
  const doc = crypto.randomUUID();
  let running: ReturnType<typeof run> | null = null;

  const send = async <T>(message: ToBackground): Promise<T | undefined> => {
    try {
      const reply = await chrome.runtime.sendMessage<
        ToBackground,
        { ok: boolean; value?: T } | undefined
      >(message);
      return reply?.ok ? reply.value : undefined;
    } catch {
      // The extension was updated or removed under us.
      if (!chrome.runtime?.id) running?.stop();
      return undefined;
    }
  };

  const apply = (state: PageState | null | undefined) => {
    if (!state) {
      running?.stop();
      running = null;
    } else if (running) running.update(state);
    else running = run(state);
  };
  const hello = () => void send<PageState | null>({ t: 'hello' }).then(apply);
  own[flag] = () => {
    if (!running) hello();
  };

  chrome.runtime.onMessage.addListener((message: ToPage, _sender, reply) => {
    switch (message.t) {
      case 'state':
        apply(message.state);
        return;
      case 'prepare':
        if (!running) return;
        void running.prepare(message.now).then(reply);
        return true;
      case 'release':
        reply(running?.release());
        return;
      case 'copy':
        running?.copy(message.id);
        return;
      case 'notice':
        running?.notice(message.key);
        return;
      case 'pick':
        running?.pick(message.on);
        return;
    }
  });
  // A page restored from the back button keeps its script but missed the news.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) hello();
  });
  hello();

  // -------------------------------------------------------------------------

  function run(first: PageState) {
    let state = first;
    const stop = new AbortController();
    const on = { capture: true, passive: true, signal: stop.signal } as const;
    const observer = new MutationObserver(onMutations);
    const masks = new Masks(state.options, (root) =>
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      }),
    );
    masks.update(state.options, state.typed, state.hidden);
    const panel = top
      ? new Panel(
          state,
          (action) => void send({ t: 'control', action }),
          () => {
            if (!missed) return;
            missed = false;
            changed();
          },
        )
      : null;
    /** A picture was due while the control was in use. */
    let missed = false;
    let intro = state.intro ?? false;

    // ---- Changing and settling ----------------------------------------------
    let dirtySince = 0;
    /** When we last said so. Said again after each picture, or the picture would count as current. */
    let reported = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function changed() {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      dirtySince ||= now;
      if (now - reported > 100) {
        reported = now;
        void send({ t: 'dirty' });
      }
      clearTimeout(timer);
      timer = setTimeout(settled, Math.max(0, Math.min(QUIET, dirtySince + LONGEST - now)));
    }
    function settled() {
      dirtySince = 0;
      reported = 0;
      masks.tidy();
      void send({ t: 'settled' });
    }

    function onMutations(records: MutationRecord[]) {
      const real = records.filter(
        (r) => r.target !== panel?.host && !isOurAttribute(r.attributeName) && !onlyPanel(r),
      );
      if (!real.length) {
        panel?.attach();
        return;
      }
      for (const r of real) {
        if (r.type === 'characterData') masks.scan(r.target);
        for (const node of r.addedNodes) if (node !== panel?.host) masks.scan(node);
      }
      masks.keepStyles();
      masks.hideParts();
      checkFrames();
      panel?.attach();
      changed();
    }
    const onlyPanel = (r: MutationRecord) =>
      r.type === 'childList' &&
      !!panel &&
      [...r.addedNodes, ...r.removedNodes].every((n) => n === panel.host);

    for (const type of [
      'scroll',
      'input',
      'load',
      'transitionend',
      'animationend',
      'toggle',
      'focusin',
    ])
      window.addEventListener(type, (e) => e.target !== panel?.host && changed(), on);
    window.addEventListener('resize', changed, on);
    // The second one also tells when the mouse goes into an embedded page.
    for (const type of ['pointermove', 'pointerover'] as const)
      window.addEventListener(
        type,
        (event) => event.isTrusted && panel?.pointer(event.clientX, event.clientY),
        on,
      );
    document.documentElement.addEventListener(
      'pointerleave',
      () => panel?.pointer(innerWidth, 0),
      on,
    );
    document.addEventListener('visibilitychange', changed, on);

    // ---- Typed text: remembered in memory only, to keep it out of the demo ----
    /** Fields someone typed in, with what the page said before that. */
    const fields = new Map<Element, string>();
    const secret = (el: Element) =>
      el instanceof HTMLInputElement &&
      (el.type === 'password' || /password|one-time-code|cc-/.test(el.autocomplete));
    window.addEventListener(
      'input',
      (event) => {
        const el = event.composedPath()[0];
        if (el instanceof Element && isTextField(el) && !secret(el) && !fields.has(el))
          fields.set(el, masks.allText(el));
      },
      on,
    );
    /** Everything typed on this page so far. */
    function typedHere(): string[] {
      return [...fields].flatMap(([el, before]) =>
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
          ? el.value
          : (el as HTMLElement).innerText
        )
          .split('\n')
          .map((line) => line.trim().slice(0, 200))
          // A word the page showed already isn't what the person told it: hiding "Marketing"
          // everywhere because someone searched for it would hide the page itself.
          .filter(
            (line) =>
              line.length >= 3 &&
              (state.typed.includes(line) ||
                !findPrivate(before, { contacts: false, typed: [line], whole: true }).length),
          ),
      );
    }
    const shareTyped = () => {
      const values = typedHere().filter((v) => !state.typed.includes(v));
      if (values.length) void send({ t: 'typed', values });
    };
    for (const type of ['change', 'focusout', 'submit', 'pagehide'])
      window.addEventListener(type, shareTyped, on);
    const clean = (text: string) =>
      scrub(text, {
        contacts: state.options.contacts,
        typed: [...state.typed, ...typedHere()],
        whole: true,
      });

    // ---- Copies of the page --------------------------------------------------
    function copy(clicked: Element | null) {
      const frames: string[] = [];
      const captured = capturePage(
        {
          hidden: HIDDEN_PARTS,
          text: masks.cover,
          ownElement: panel?.host ?? null,
          ownSheet: masks.ownSheet,
          frame: frameIsMasked,
          askFrame(frame) {
            const id = crypto.randomUUID();
            frames.push(id);
            frame.contentWindow?.postMessage({ recorder: state.channel, kind: 'copy', id }, '*');
            return id;
          },
        },
        clicked,
      );
      return { captured, frames };
    }
    /** Taken at once: a moment later the page may already show what the click did. */
    function copyFor(id: string, clicked: Element | null) {
      if (!state.options.pages || !top) return;
      try {
        void send({ t: 'copy', id, ...copy(clicked) });
      } catch (error) {
        console.warn('This page could not be copied; the step shows its picture.', error);
      }
    }

    // ---- Clicks --------------------------------------------------------------
    type Current = { id: string; x: number; y: number; at: number; el: Element; sent: boolean };
    let current: Current | null = null;
    let previous: Current | null = null;
    let picking = false;

    function press(event: MouseEvent, el: Element, x: number, y: number): Current {
      panel?.leave();
      const id = crypto.randomUUID();
      const view = window.visualViewport;
      const zoom = view?.scale ?? 1;
      const across = (n: number) => (((n - (view?.offsetLeft ?? 0)) * zoom) / innerWidth) * 100;
      const down = (n: number) => (((n - (view?.offsetTop ?? 0)) * zoom) / innerHeight) * 100;
      const rect = el.getBoundingClientRect();
      const place = top
        ? inView({
            click: { x: across(x), y: down(y) },
            box: {
              x: across(rect.left),
              y: down(rect.top),
              w: across(rect.right) - across(rect.left),
              h: down(rect.bottom) - down(rect.top),
            },
          })
        : { click: null, box: null };
      shareTyped();
      void send({
        t: 'press',
        press: {
          id,
          action: 'click',
          ...place,
          label: shorten(clean(nameOf(el))),
          role: roleOf(el),
        },
      });
      if (!top)
        // Only the outer page knows where this frame sits, so positions go up through it.
        toParent({
          kind: 'place',
          id,
          click: { x, y },
          box: { x: rect.left, y: rect.top, w: rect.width, h: rect.height },
        });
      copyFor(id, el);
      return { id, x, y, at: event.timeStamp, el, sent: false };
    }

    function commit(c: Current) {
      if (c.sent) return;
      c.sent = true;
      previous = c;
      void send({ t: 'commit', id: c.id });
    }

    const ours = (event: Event) => event.composedPath().includes(panel?.host as EventTarget);

    window.addEventListener(
      'pointerdown',
      (event) => {
        if (ours(event) || picking || !event.isTrusted || event.button !== 0 || state.paused)
          return;
        const el = interactiveTarget(event.composedPath());
        if (!el) return;
        current = press(event, el, event.clientX, event.clientY);
        // Its own list takes over the pointer, so no "up" follows.
        if (el.tagName === 'SELECT') commit(current);
      },
      on,
    );
    window.addEventListener(
      'pointerup',
      (event) => {
        if (!current || event.button !== 0) return;
        if (Math.hypot(event.clientX - current.x, event.clientY - current.y) <= MOVED)
          commit(current);
        else current = null; // A drag or text selection.
      },
      on,
    );
    window.addEventListener('pointercancel', () => (current = null), on);
    window.addEventListener(
      'click',
      (event) => {
        if (ours(event) || picking || !event.isTrusted || state.paused) return;
        if (current && event.timeStamp - current.at < 5000) {
          commit(current);
          current = null;
          return;
        }
        // Browsers follow a click on a label with one on its field.
        if (previous && event.timeStamp - previous.at < 700) return;
        // A button pressed with the keyboard.
        const el = interactiveTarget(event.composedPath());
        if (!el) return;
        // Choosing from an opened list ends with a click on it, however long it took.
        if (el.tagName === 'SELECT' && previous?.el === el) return;
        const r = el.getBoundingClientRect();
        commit(press(event, el, r.left + r.width / 2, r.top + r.height / 2));
      },
      on,
    );
    let last: Current | null = null;
    window.addEventListener(
      'pointerup',
      () => {
        if (previous && previous !== last) {
          const [first, second] = [last, previous];
          last = second;
          if (first) lastPair = [first, second];
        }
      },
      on,
    );
    let lastPair: [Current, Current] | null = null;
    window.addEventListener(
      'dblclick',
      (event) => {
        if (!lastPair || ours(event) || !event.isTrusted) return;
        const [first, second] = lastPair;
        // Two quick presses of a button are two steps; on anything else it's a double-click.
        const control = /^(button|link|tab|checkbox|radio|switch|menuitem|textbox|combobox)/;
        if (first.el !== second.el || control.test(roleOf(second.el))) return;
        lastPair = null;
        void send({ t: 'double', first: first.id, second: second.id });
      },
      on,
    );

    // ---- Embedded pages ------------------------------------------------------
    function toParent(message: Omit<FrameMessage, 'recorder'>) {
      window.parent.postMessage({ recorder: state.channel, ...message }, '*');
    }
    const framesIn = () => {
      const found: HTMLIFrameElement[] = [];
      const look = (root: Document | ShadowRoot) =>
        found.push(...root.querySelectorAll<HTMLIFrameElement>('iframe, frame'));
      look(document);
      return found;
    };
    const known = new WeakSet<HTMLIFrameElement>();
    function ask(frame: HTMLIFrameElement) {
      markFrame(frame, false); // Left out of pictures until its script says it is masked.
      frame.contentWindow?.postMessage({ recorder: state.channel, kind: 'ask' }, '*');
      if (top) void send({ t: 'frame' });
    }
    function checkFrames() {
      for (const frame of framesIn()) {
        if (known.has(frame)) continue;
        known.add(frame);
        frame.addEventListener('load', () => ask(frame), { signal: stop.signal });
        ask(frame);
      }
    }
    window.addEventListener(
      'message',
      (event) => {
        const data = event.data as FrameMessage | null;
        if (!data || typeof data !== 'object' || data.recorder !== state.channel) return;
        event.stopImmediatePropagation(); // Nothing the page needs to hear.
        if (data.kind === 'ask' && event.source === window.parent && !top) {
          toParent({ kind: 'here' });
          return;
        }
        if (data.kind === 'copy' && event.source === window.parent && !top && data.id) {
          try {
            void send({ t: 'frame-copy', id: data.id, captured: copy(null).captured });
          } catch {
            // It stays empty in the copy, which says so.
          }
          return;
        }
        const frame = framesIn().find((f) => f.contentWindow === event.source);
        if (!frame) return;
        if (data.kind === 'here') {
          markFrame(frame, true);
          changed();
        }
        if (data.kind === 'place' && data.id && data.click && data.box) {
          const r = frame.getBoundingClientRect();
          const dx = r.left + frame.clientLeft;
          const dy = r.top + frame.clientTop;
          const click = { x: data.click.x + dx, y: data.click.y + dy };
          const box = { ...data.box, x: data.box.x + dx, y: data.box.y + dy };
          if (!top) return toParent({ kind: 'place', id: data.id, click, box });
          const percent = inView({
            click: { x: (click.x / innerWidth) * 100, y: (click.y / innerHeight) * 100 },
            box: {
              x: (box.x / innerWidth) * 100,
              y: (box.y / innerHeight) * 100,
              w: (box.w / innerWidth) * 100,
              h: (box.h / innerHeight) * 100,
            },
          });
          void send({ t: 'place', id: data.id, ...percent });
          copyFor(data.id, frame);
        }
      },
      { capture: true, signal: stop.signal },
    );
    checkFrames();
    if (!top) toParent({ kind: 'here' });

    // ---- Picking parts to hide -----------------------------------------------
    let outlined: HTMLElement | null = null;
    const outline = (el: Element | null) => {
      outlined?.style.removeProperty('outline');
      outlined = el instanceof HTMLElement ? el : null;
      outlined?.style.setProperty('outline', '3px solid #ff5a1f', 'important');
    };
    const pickListeners = { capture: true, signal: stop.signal } as const;
    window.addEventListener(
      'pointermove',
      (e) => {
        if (picking) outline(ours(e) ? null : ((e.composedPath()[0] as Element) ?? null));
      },
      pickListeners,
    );
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      window.addEventListener(
        type,
        (event) => {
          if (!picking || ours(event)) return;
          // While picking, the page must not react.
          event.preventDefault();
          event.stopImmediatePropagation();
          const el = event.composedPath()[0];
          if (type !== 'click' || !(el instanceof Element) || el === document.documentElement)
            return;
          outline(null);
          const part = { origin: location.origin, ...selectorFor(el) };
          masks.hideNow(el, part);
          void send({ t: 'hide', part });
        },
        pickListeners,
      );
    window.addEventListener(
      'keydown',
      (event) => {
        if (picking && event.key === 'Escape') void send({ t: 'control', action: 'pick-end' });
      },
      pickListeners,
    );

    changed();

    return {
      update(next: PageState) {
        state = next;
        masks.update(next.options, next.typed, next.hidden);
        panel?.update(next);
      },
      async prepare(now: boolean): Promise<Prepared | undefined> {
        if (panel?.busy && !now) {
          missed = true;
          return;
        }
        missed = false;
        panel?.hold();
        masks.coverFrames();
        // Two frames: one to apply the change, one to be sure it is on screen.
        const drawn = await Promise.race([
          new Promise<boolean>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r(true))),
          ),
          new Promise<boolean>((r) => setTimeout(() => r(false), DRAWN)),
        ]);
        if (!drawn) {
          this.release();
          changed(); // Tries again.
          return;
        }
        reported = 0;
        return describe([]);
      },
      release(): Prepared {
        const covers = masks.uncoverFrames();
        panel?.free();
        if (intro) {
          // After the first picture, so that one is there when the first click comes.
          intro = false;
          panel?.notice(state.strings['intro'] ?? '', 5000);
        }
        return describe(covers);
      },
      copy: (id: string) => copyFor(id, null),
      notice(key: string) {
        panel?.notice(state.strings[key] ?? '');
      },
      pick(value: boolean) {
        picking = value;
        if (!value) outline(null);
        panel?.setPicking(value);
      },
      stop() {
        stop.abort();
        clearTimeout(timer);
        observer.disconnect();
        outline(null);
        masks.remove();
        panel?.remove();
      },
    };

    function describe(covers: Box[]): Prepared {
      return {
        covers,
        doc,
        title: clean(document.title),
        width: innerWidth,
        height: innerHeight,
        scale: devicePixelRatio,
      };
    }
  }
});

/** Keeps positions inside the picture; an element partly off screen is cut at the edge. */
function inView(place: { click: { x: number; y: number }; box: NonNullable<Press['box']> }) {
  const clamp = (n: number) => Math.round(Math.max(0, Math.min(100, n)) * 100) / 100;
  const { click, box } = place;
  const x = clamp(box.x);
  const y = clamp(box.y);
  const w = clamp(box.x + box.w) - x;
  const h = clamp(box.y + box.h) - y;
  return {
    click: { x: clamp(click.x), y: clamp(click.y) },
    box: w > 0 && h > 0 ? { x, y, w, h } : null,
  };
}
