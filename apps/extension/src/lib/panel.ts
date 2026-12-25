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
.toast { margin-bottom: 8px; padding: 10px 14px; border-radius: 12px; max-width: 420px; }
[hidden] { display: none !important; }
`;

/** The small control on the page. In a closed shadow root, so pages can't read or restyle it. */
export class Panel {
  readonly host = document.createElement('div');
  private readonly root = this.host.attachShadow({ mode: 'closed' });
  private readonly toast = document.createElement('div');
  private readonly bar = document.createElement('div');
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private confirming = false;
  private picking = false;
  private state: PageState;

  constructor(
    state: PageState,
    private readonly send: (action: ControlAction) => void,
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
    this.root.append(this.toast, this.bar);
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
    if (on) this.notice(this.state.strings['hideHint'] ?? '', 0);
    else this.toast.hidden = true;
  }

  notice(text: string, ms = 4000) {
    clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.hidden = false;
    if (ms) this.toastTimer = setTimeout(() => (this.toast.hidden = true), ms);
  }

  setVisible(visible: boolean) {
    this.host.style.setProperty('visibility', visible ? 'visible' : 'hidden', 'important');
  }

  remove() {
    clearTimeout(this.toastTimer);
    this.host.remove();
  }
}
