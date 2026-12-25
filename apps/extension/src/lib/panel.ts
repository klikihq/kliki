import type { ControlAction, PageState } from './types';

const STYLE = `
:host { all: initial; }
.bar, .toast { font: 500 14px/1.3 ui-sans-serif, system-ui, sans-serif; color: #17161c; background: #fff; border: 1px solid #c9c9d2; box-shadow: 0 12px 32px rgba(23,22,28,.24); }
.bar { display: flex; align-items: center; gap: 4px; padding: 6px; border-radius: 12px; }
.count { display: flex; align-items: center; gap: 8px; min-width: 84px; padding: 0 10px; white-space: nowrap; }
.dot { width: 9px; height: 9px; border-radius: 50%; background: #ff5a1f; }
.paused .dot { background: transparent; border: 2px solid #ff5a1f; }
button { font: inherit; color: inherit; background: transparent; border: 0; border-radius: 8px; min-height: 36px; padding: 0 12px; cursor: pointer; }
button:hover { background: #f2f2f5; }
button:focus-visible { outline: 3px solid #2f6bff; outline-offset: -1px; }
button:disabled { opacity: .45; cursor: default; }
.main { background: #17161c; color: #fff; }
.main:hover { background: #33313c; }
.wrap { animation: come .16s ease-out; }
@keyframes come { from { opacity: 0; transform: translateY(6px); } }
@media (prefers-reduced-motion: reduce) { .wrap { animation: none; } }
.toast { margin-bottom: 8px; padding: 10px 14px; border-radius: 12px; max-width: 420px; }
[hidden] { display: none !important; }
`;

/**
 * The small control on the page. In a closed shadow root, so pages can't read or restyle it.
 *
 * Pictures must never show it. Hiding it around each picture made it blink with every
 * click, so it stays away while somebody works in the page. It comes when the mouse
 * rests in its corner, and stays while it is being used; then no pictures are taken.
 */
export class Panel {
  readonly host = document.createElement('div');
  private readonly root = this.host.attachShadow({ mode: 'closed' });
  private readonly toast = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly wrap = document.createElement('div');
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private restTimer: ReturnType<typeof setTimeout> | undefined;
  private shown = false;
  /** The mouse is in its corner. */
  private near = false;
  /** Something is being said, at least until then. */
  private until = 0;
  private leaving = false;
  /** A picture is being taken: whatever happens, not now. */
  private held: ReturnType<typeof setTimeout> | undefined;
  private confirming = false;
  private picking = false;
  private state: PageState;

  constructor(
    state: PageState,
    private readonly send: (action: ControlAction) => void,
    /** It is gone: pictures can be taken again. */
    private readonly onAway: () => void,
  ) {
    this.state = state;
    const style = new CSSStyleSheet();
    style.replaceSync(STYLE);
    this.root.adoptedStyleSheets = [style];
    this.host.setAttribute('popover', 'manual');
    for (const [name, value] of Object.entries({
      position: 'fixed',
      inset: 'auto auto 20px 20px',
      margin: '0',
      padding: '0',
      border: '0',
      width: 'auto',
      height: 'auto',
      background: 'transparent',
      overflow: 'visible',
      'z-index': '2147483647',
    }))
      this.host.style.setProperty(name, value, 'important');
    this.toast.className = 'toast';
    this.toast.setAttribute('role', 'status');
    this.toast.hidden = true;
    this.wrap.className = 'wrap';
    this.wrap.append(this.toast, this.bar);
    this.root.append(this.wrap);
    this.host.style.setProperty('visibility', 'hidden', 'important');
    this.attach();
    this.update(state);
  }

  /** Some pages replace the whole document; put the control back. */
  attach() {
    if (this.host.isConnected) return;
    document.documentElement.append(this.host);
    try {
      // The top layer, so page dialogs don't cover it.
      this.host.showPopover();
    } catch {
      // Still visible as a fixed element.
    }
  }

  update(state: PageState) {
    this.state = state;
    this.draw();
    this.look();
  }

  private draw() {
    const { state } = this;
    const s = state.strings;
    const button = (label: string, run: () => void, main = false) => {
      const node = document.createElement('button');
      node.type = 'button';
      node.textContent = label;
      if (main) node.className = 'main';
      node.addEventListener('click', run);
      return node;
    };
    const count = document.createElement('span');
    count.className = 'count';
    count.setAttribute('role', 'status');
    const dot = document.createElement('span');
    dot.className = 'dot';
    const total = (s['count'] ?? '').replace('{count}', String(state.count));
    count.append(dot, state.paused ? `${s['paused']} · ${total}` : total);
    this.bar.className = `bar${state.paused ? ' paused' : ''}`;
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', s['recording'] ?? '');

    if (this.confirming) {
      this.bar.replaceChildren(
        count,
        button(s['cancelConfirm'] ?? '', () => this.send('cancel')),
        button(
          s['keep'] ?? '',
          () => {
            this.confirming = false;
            this.update(this.state);
          },
          true,
        ),
      );
      return;
    }
    if (this.picking) {
      this.bar.replaceChildren(
        count,
        button(s['hideDone'] ?? '', () => this.send('pick-end'), true),
      );
      return;
    }
    const undo = button(s['undo'] ?? '', () => this.send('undo'));
    undo.disabled = !state.count;
    this.bar.replaceChildren(
      count,
      state.paused
        ? button(s['resume'] ?? '', () => this.send('resume'))
        : button(s['pause'] ?? '', () => this.send('pause')),
      undo,
      button(s['hide'] ?? '', () => this.send('pick')),
      button(s['cancel'] ?? '', () => {
        if (!state.count) return this.send('cancel');
        this.confirming = true;
        this.update(this.state);
      }),
      button(s['finish'] ?? '', () => this.send('finish'), true),
    );
  }

  setPicking(on: boolean) {
    this.picking = on;
    this.update(this.state);
    if (on) this.say(this.state.strings['hideHint'] ?? '');
    else this.toast.hidden = true;
    this.look();
  }

  private say(text: string) {
    clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.hidden = false;
  }

  /** Comes by itself to say something, and leaves again. */
  notice(text: string, ms = 4000) {
    this.say(text);
    this.until = Date.now() + ms;
    this.toastTimer = setTimeout(() => {
      this.toast.hidden = true;
      this.until = 0;
      this.look();
    }, ms);
    this.look();
  }

  /** In use, or saying something. Pictures wait. */
  get busy(): boolean {
    return (
      this.state.paused || this.picking || this.confirming || this.near || Date.now() < this.until
    );
  }

  /** The mouse moved. Resting in the corner brings the control, leaving it lets it go. */
  pointer(x: number, y: number) {
    const area = this.shown ? this.host.getBoundingClientRect() : null;
    const inside = area
      ? x < area.right + 32 && y > area.top - 32
      : x < 150 && y > innerHeight - 90;
    if (inside === this.near || !inside) {
      // Already on its way out: more movement must not put that off.
      if (!inside && this.near && this.leaving) return;
      clearTimeout(this.restTimer);
      this.leaving = false;
      if (inside === this.near) return;
    } else clearTimeout(this.restTimer);
    this.leaving = !inside;
    // A moment each way: passing by brings nothing, and a slip of the hand loses nothing.
    this.restTimer = setTimeout(
      () => {
        this.leaving = false;
        this.near = inside;
        this.look();
      },
      inside ? 250 : 500,
    );
  }

  /** Makes way at once, for someone clicking in the page. */
  leave() {
    this.leaving = false;
    if (this.confirming) {
      this.confirming = false;
      this.draw();
    }
    clearTimeout(this.restTimer);
    clearTimeout(this.toastTimer);
    this.near = false;
    this.until = 0;
    if (!this.picking) this.toast.hidden = true;
    this.show(false);
  }

  /** Stays away until `free`, or for ten seconds if that never comes. */
  hold() {
    this.leave();
    clearTimeout(this.held);
    this.held = setTimeout(() => this.free(), 10_000);
  }

  free() {
    clearTimeout(this.held);
    this.held = undefined;
    this.look();
  }

  private look() {
    if (!this.held) this.show(this.busy);
  }

  private show(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    this.host.style.setProperty('visibility', on ? 'visible' : 'hidden', 'important');
    if (!on) return this.onAway();
    // Starts its short entrance again.
    this.wrap.remove();
    this.root.append(this.wrap);
  }

  remove() {
    clearTimeout(this.toastTimer);
    clearTimeout(this.restTimer);
    clearTimeout(this.held);
    this.host.remove();
  }
}
