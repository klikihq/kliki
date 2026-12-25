import type { MessageKey } from '@kliki/i18n';
import {
  shortcutNames,
  type HomeState,
  type Permission,
  type RecordingInfo,
  type ShortcutName,
  type Source,
  type SourceList,
  type StoredRecording,
  type UploadState,
} from '../shared/ipc';
import { productName, t } from '../shared/text';
import { asker, h } from './common';
import { showReview } from './review';

const ask = asker<'home'>();
export type AskHome = typeof ask;
const root = document.getElementById('app')!;
document.title = productName;

let state: HomeState;
let view: 'start' | 'settings' | 'review' | 'upload' = 'start';
let error = '';

const messages: Record<string, MessageKey> = {
  bad_address: 'extension.badAddress',
  signed_out: 'extension.signedOut',
  rate_limited: 'common.rateLimited',
  timeout: 'desktop.connectTimeout',
  no_browser: 'desktop.noBrowser',
  source_gone: 'desktop.sourceGone',
  no_screen: 'desktop.noScreen',
  no_picture: 'desktop.noScreen',
  no_clicks: 'desktop.noClicks',
  bad_code: 'desktop.connectFailed',
  empty: 'desktop.nothing',
};
export function messageFor(problem: unknown): string {
  const code = problem instanceof Error ? problem.message : String(problem);
  const key = messages[code];
  if (key) return t(key);
  if (/ERR_|fetch/i.test(code)) return t('common.errorOffline');
  return t('common.errorGeneric');
}

async function run(work: () => Promise<unknown>) {
  error = '';
  for (const b of root.querySelectorAll('button')) b.disabled = true;
  try {
    await work();
  } catch (problem) {
    if (!(problem instanceof Error && problem.message === 'stopped')) error = messageFor(problem);
  }
  await reload();
}

async function reload() {
  receive(await ask('state'));
}

function receive(next: HomeState) {
  const notice = next.notice ?? (next.open ? null : state?.notice);
  state = { ...next, notice };
  if (next.open) void review(next.open);
  else if (view === 'start' || view === 'settings') draw();
}

function draw() {
  // Something that was still being looked up when the person went on.
  if (view === 'review' || view === 'upload') return;
  const active = document.activeElement?.id;
  root.className = 'home';
  root.replaceChildren(
    h(
      'header',
      {},
      h('img', { src: 'icon.png', alt: '' }),
      h('h1', {}, productName),
      view === 'start' && state.account
        ? h('button', { onclick: () => go('settings') }, t('desktop.settings'))
        : null,
      view === 'settings' ? h('button', { onclick: () => go('start') }, t('desktop.back')) : null,
    ),
    ...(state.update
      ? [h('p', { className: 'box' }, t('desktop.updateReady', { version: state.update }))]
      : []),
    ...(state.notice ? [h('p', { className: 'box', role: 'status' }, state.notice)] : []),
    ...(error ? [h('p', { className: 'error', role: 'alert' }, error)] : []),
    ...(view === 'settings' ? settingsView() : startView()).filter((n) => !!n),
  );
  if (active) document.getElementById(active)?.focus();
}
function go(next: 'start' | 'settings') {
  view = next;
  error = '';
  state.notice = null;
  draw();
}

// ---------------------------------------------------------------------------
// Start

let sources: SourceList | null = null;
let chosen: Source | null = null;
let area: { monitor: string; area: Extract<Source, { kind: 'area' }>['area'] } | null = null;
let mode: 'clicks' | 'video' = 'clicks';
let microphone = false;

function startView() {
  const saved = savedView();
  if (!state.account) return [...connectView(), ...saved];
  const missing = permissionsView();
  return [
    ...saved,
    ...missing.nodes,
    ...(missing.blocked ? [] : setupView()),
    h(
      'footer',
      {},
      t('desktop.account', { name: state.account.name, server: state.account.server }),
    ),
  ];
}

// Kept while the window is drawn again.
let typed: string | null = null;

function connectView() {
  if (state.connecting)
    return [
      h('p', { role: 'status' }, t('desktop.connecting')),
      h('button', { onclick: () => void ask('cancel-connect') }, t('common.cancel')),
    ];
  const input = h('input', {
    type: 'text',
    id: 'server',
    value: typed ?? state.settings.server,
    placeholder: 'https://demos.example.com',
    autocomplete: 'off',
    oninput: () => {
      typed = input.value;
    },
  });
  return [
    h('p', {}, t('desktop.intro')),
    ...(state.problem
      ? [
          h(
            'p',
            { className: 'error', role: 'alert' },
            t(state.problem === 'signed_out' ? 'extension.signedOut' : 'common.errorOffline'),
          ),
        ]
      : []),
    ...(state.problem === 'offline'
      ? [h('button', { onclick: () => void run(async () => {}) }, t('errors.retry'))]
      : []),
    h(
      'form',
      {
        onsubmit: (event: Event) => {
          event.preventDefault();
          void run(() => ask('connect', { server: input.value }));
        },
      },
      h('label', {}, t('extension.server'), input),
      h('button', { className: 'main', type: 'submit' }, t('extension.connect')),
      h('p', { className: 'muted' }, t('desktop.connectNote')),
    ),
  ];
}

/** Each permission in plain words, before the system asks for it. */
function permissionsView() {
  const { screen, names } = state.permissions;
  const row = (name: 'screen' | 'names', title: MessageKey, why: MessageKey, now: Permission) =>
    h(
      'div',
      { className: 'box' },
      h('h2', {}, t(title)),
      h('p', {}, t(now === 'restart' ? 'desktop.screenRestart' : why)),
      h(
        'div',
        { className: 'row' },
        h(
          'button',
          {
            className: now === 'restart' ? '' : 'main',
            onclick: () => void run(() => ask('permission', { name })),
          },
          t(now === 'ask' ? 'desktop.allow' : 'desktop.openSettings'),
        ),
        now === 'restart'
          ? h(
              'button',
              { className: 'main', onclick: () => void ask('restart') },
              t('desktop.restart'),
            )
          : null,
      ),
    );
  const nodes: HTMLElement[] = [];
  if (screen !== 'granted')
    nodes.push(row('screen', 'desktop.screenTitle', 'desktop.screenWhy', screen));
  else if (names === 'ask')
    nodes.push(row('names', 'desktop.namesTitle', 'desktop.namesWhy', names));
  if (!state.clicksWork) nodes.push(h('p', { className: 'box' }, t('desktop.wayland')));
  return { nodes, blocked: screen !== 'granted' };
}

async function loadSources() {
  sources = await ask('sources');
  const c = chosen;
  const still =
    c &&
    (c.kind === 'window'
      ? sources.windows.some((w) => w.id === c.id)
      : sources.monitors.some((m) => m.id === c.monitor));
  if (!still)
    chosen = sources.monitors[0] ? { kind: 'screen', monitor: sources.monitors[0].id } : null;
}

const same = (a: Source | null, b: Source) => JSON.stringify(a) === JSON.stringify(b);

function setupView() {
  const { workspaces } = state.account!;
  if (!workspaces.length) return [h('p', {}, t('extension.noWorkspace'))];
  if (!sources) {
    void loadSources().then(draw, () => {
      error = t('desktop.noScreen');
      sources = { monitors: [], windows: [] };
      draw();
    });
    return [h('p', { role: 'status' }, t('desktop.looking'))];
  }
  const pick = (source: Source) => () => {
    chosen = source;
    draw();
  };
  const workspace = h(
    'select',
    { id: 'workspace', onchange: () => void ask('settings', { workspaceId: workspace.value }) },
    ...workspaces.map((w) =>
      h('option', { value: w.id, selected: w.id === state.settings.workspaceId }, w.name),
    ),
  );
  const microphoneOff = state.permissions.microphone !== 'granted';
  return [
    h('h2', {}, t('desktop.what')),
    h(
      'div',
      { className: 'monitors' },
      ...sources.monitors.flatMap((m) => {
        const whole: Source = { kind: 'screen', monitor: m.id };
        const part: Source | null = area?.monitor === m.id ? { kind: 'area', ...area } : null;
        const on = same(chosen, whole) || (!!part && same(chosen, part));
        return h(
          'div',
          { className: on ? 'monitor on' : 'monitor' },
          m.picture
            ? h(
                'div',
                { className: 'shot' },
                h('img', { src: m.picture, alt: '' }),
                part && same(chosen, part) ? areaBox(part.area) : null,
              )
            : null,
          h(
            'div',
            { className: 'row' },
            h('button', { ariaPressed: String(same(chosen, whole)), onclick: pick(whole) }, m.name),
            h(
              'button',
              {
                ariaPressed: String(!!part && same(chosen, part)),
                onclick: () =>
                  void run(async () => {
                    const drawn = await ask('pick-area', {
                      monitor: m.id,
                    });
                    if (!drawn) return;
                    area = { monitor: m.id, area: drawn };
                    chosen = { kind: 'area', ...area };
                  }),
              },
              t('desktop.area'),
            ),
          ),
        );
      }),
    ),
    sources.windows.length
      ? h(
          'label',
          {},
          t('desktop.oneWindow'),
          (() => {
            const select = h(
              'select',
              {
                id: 'window',
                onchange: () => {
                  chosen = select.value
                    ? { kind: 'window', id: Number(select.value) }
                    : { kind: 'screen', monitor: sources!.monitors[0]!.id };
                  draw();
                },
              },
              h('option', { value: '' }, t('desktop.noWindow')),
              ...sources.windows.map((w) =>
                h(
                  'option',
                  {
                    value: String(w.id),
                    selected: chosen?.kind === 'window' && chosen.id === w.id,
                  },
                  w.title && w.title !== w.app ? `${w.app}: ${w.title}` : w.app,
                ),
              ),
            );
            return select;
          })(),
        )
      : null,
    chosen?.kind === 'window' ? h('p', { className: 'muted' }, t('desktop.windowNote')) : null,
    h(
      'div',
      { className: 'row' },
      h(
        'button',
        {
          onclick: () =>
            void run(async () => {
              await loadSources();
            }),
        },
        t('desktop.refresh'),
      ),
      chosen
        ? h(
            'button',
            { onclick: () => void run(() => ask('show-source', chosen!)) },
            t('desktop.showSource'),
          )
        : null,
    ),
    h('h2', {}, t('desktop.how')),
    ...(['clicks', 'video'] as const).map((m) =>
      h(
        'label',
        { className: 'check choice' },
        h('input', {
          type: 'radio',
          name: 'mode',
          id: `mode-${m}`,
          checked: mode === m,
          onchange: () => {
            mode = m;
            draw();
          },
        }),
        h('span', {}, t(m === 'clicks' ? 'desktop.modeClicks' : 'desktop.modeVideo')),
      ),
    ),
    mode === 'video'
      ? h(
          'div',
          { className: 'indent' },
          h(
            'label',
            { className: 'check' },
            h('input', {
              type: 'checkbox',
              id: 'microphone',
              checked: microphone && !microphoneOff,
              onchange: (event: Event) => {
                const on = (event.target as HTMLInputElement).checked;
                microphone = on;
                if (on && microphoneOff)
                  void run(async () => {
                    await ask('permission', { name: 'microphone' });
                  });
              },
            }),
            h('span', {}, t('desktop.microphone')),
          ),
          microphoneOff ? h('p', { className: 'muted' }, t('desktop.microphoneWhy')) : null,
        )
      : null,
    h('label', {}, t('extension.workspace'), workspace),
    h('p', { className: 'box' }, t('desktop.before')),
    h(
      'button',
      {
        className: 'record',
        disabled: !chosen,
        onclick: () =>
          void run(async () => {
            await ask('settings', { workspaceId: workspace.value });
            await ask('show-source', chosen!);
            sources = null;
            await ask('start', {
              source: chosen!,
              mode,
              microphone: microphone && !microphoneOff,
              workspaceId: workspace.value,
            });
          }),
      },
      t('extension.start'),
    ),
    h(
      'p',
      { className: 'muted' },
      t('desktop.shortcutsNote', {
        finish: shortcutText(state.settings.shortcuts.finish),
        capture: shortcutText(state.settings.shortcuts.capture),
      }),
    ),
  ];
}

function areaBox(r: { x: number; y: number; w: number; h: number }) {
  const box = h('span', { className: 'part' });
  Object.assign(box.style, {
    left: `${r.x}%`,
    top: `${r.y}%`,
    width: `${r.w}%`,
    height: `${r.h}%`,
  });
  return box;
}

/** Recordings that weren't sent, such as after a crash, and kept ones. */
function savedView() {
  const line = (r: RecordingInfo) =>
    h(
      'li',
      { className: 'row' },
      h(
        'span',
        {},
        t(r.url ? 'desktop.keptOne' : 'extension.unfinished', {
          count: r.steps,
          date: new Date(r.createdAt).toLocaleString(),
        }),
      ),
      r.url
        ? h(
            'button',
            { onclick: () => void ask('open-demo', { url: r.url! }) },
            t('extension.openDemo'),
          )
        : h('button', { onclick: () => void review(r.id) }, t('desktop.review')),
      h(
        'button',
        {
          onclick: (event: Event) => {
            const button = event.target as HTMLButtonElement;
            if (button.dataset['sure'])
              return void run(() => ask('delete-recording', { id: r.id }));
            button.dataset['sure'] = '1';
            button.textContent = t('extension.cancelConfirm');
          },
        },
        t('extension.deleteIt'),
      ),
    );
  const open = state.recordings.filter((r) => !r.url);
  const kept = state.recordings.filter((r) => r.url);
  return [
    ...(open.length ? [h('ul', { className: 'box' }, ...open.map(line))] : []),
    ...(kept.length && state.account
      ? [h('details', {}, h('summary', {}, t('desktop.keptTitle')), h('ul', {}, ...kept.map(line)))]
      : []),
  ];
}

// ---------------------------------------------------------------------------
// Settings

const shortcutLabels: Record<ShortcutName, MessageKey> = {
  capture: 'desktop.shortcutCapture',
  pause: 'extension.pause',
  undo: 'extension.undo',
  finish: 'extension.finish',
};
const shortcutText = (s: string) =>
  state.platform === 'darwin'
    ? s
        .replace('CommandOrControl', '⌘')
        .replace('Command', '⌘')
        .replace('Control', '⌃')
        .replace('Alt', '⌥')
        .replace('Shift', '⇧')
        .replaceAll('+', ' ')
    : s.replace('CommandOrControl', 'Ctrl').replace('Control', 'Ctrl').replaceAll('+', ' + ');

function shortcutFrom(e: KeyboardEvent): string | null {
  const key = /^Key[A-Z]$/.test(e.code)
    ? e.code.slice(3)
    : /^Digit\d$/.test(e.code)
      ? e.code.slice(5)
      : /^F\d{1,2}$/.test(e.code)
        ? e.code
        : null;
  const held = [
    e.metaKey && 'Command',
    e.ctrlKey && 'Control',
    e.altKey && 'Alt',
    e.shiftKey && 'Shift',
  ].filter(Boolean);
  // Shift alone would swallow ordinary typing.
  if (!key || !held.length || (held.length === 1 && held[0] === 'Shift')) return null;
  return [...held, key]
    .join('+')
    .replace('Command', state.platform === 'darwin' ? 'Command' : 'Super');
}

function settingsView() {
  const { settings } = state;
  const save = (change: Partial<HomeState['settings']>) => void run(() => ask('settings', change));
  const list = h('textarea', {
    id: 'excluded',
    rows: 8,
    value: settings.excluded.join('\n'),
    spellcheck: false,
    onchange: () =>
      save({
        excluded: [...new Set(list.value.split('\n').map((l) => l.trim().slice(0, 80)))]
          .filter(Boolean)
          .slice(0, 200),
      }),
  });
  return [
    h('h2', {}, t('desktop.excludedTitle')),
    h('label', {}, t('desktop.excludedLabel'), list),
    h('h2', {}, t('desktop.privacyTitle')),
    h(
      'label',
      { className: 'check' },
      h('input', {
        type: 'checkbox',
        id: 'contacts',
        checked: settings.contacts,
        onchange: (e: Event) => save({ contacts: (e.target as HTMLInputElement).checked }),
      }),
      h('span', {}, t('desktop.contacts')),
    ),
    h(
      'label',
      { className: 'check' },
      h('input', {
        type: 'checkbox',
        id: 'keep',
        checked: settings.keep,
        onchange: (e: Event) => save({ keep: (e.target as HTMLInputElement).checked }),
      }),
      h('span', {}, t('desktop.keep')),
    ),
    h('h2', {}, t('desktop.shortcutsTitle')),
    h('p', { className: 'muted' }, t('desktop.shortcutsHelp')),
    ...shortcutNames.map((name) =>
      h(
        'label',
        { className: 'shortcut' },
        t(shortcutLabels[name]),
        h('input', {
          type: 'text',
          id: `shortcut-${name}`,
          readOnly: true,
          value: shortcutText(settings.shortcuts[name]),
          onkeydown: (event: KeyboardEvent) => {
            if (event.key === 'Tab') return;
            event.preventDefault();
            const keys = shortcutFrom(event);
            if (keys) save({ shortcuts: { ...settings.shortcuts, [name]: keys } });
          },
        }),
        state.taken.includes(name)
          ? h('span', { className: 'error' }, t('desktop.shortcutTaken'))
          : null,
      ),
    ),
    h('h2', {}, t('desktop.accountTitle')),
    h('p', {}, t('desktop.account', { name: state.account?.name ?? '', server: settings.server })),
    h(
      'button',
      {
        onclick: () =>
          void run(async () => {
            await ask('disconnect');
            view = 'start';
          }),
      },
      t('recorder.disconnect'),
    ),
    h('footer', {}, t('desktop.version', { version: state.version })),
  ];
}

// ---------------------------------------------------------------------------
// Review and upload

async function review(id: string) {
  view = 'review';
  let recording: StoredRecording;
  try {
    recording = await ask('recording', { id });
  } catch {
    view = 'start';
    return void reload();
  }
  await showReview(root, recording, {
    ask,
    connected: !!state.account,
    notice: state.notice,
    later() {
      view = 'start';
      state.notice = null;
      void reload();
    },
    upload() {
      view = 'upload';
      drawUpload(id, { t: 'progress', sent: 0, total: recording.steps.length, waiting: false });
      void ask('upload', { id });
    },
  });
  state.notice = null;
}

let uploading = '';
function drawUpload(id: string, now: UploadState) {
  uploading = id;
  root.className = 'home';
  const back = () => {
    view = 'start';
    void reload();
  };
  const failed: Record<string, MessageKey> = {
    signed_out: 'extension.uploadSignedOut',
    forbidden: 'extension.uploadNoAccess',
    not_found: 'extension.uploadNoAccess',
  };
  root.replaceChildren(
    h('h1', {}, t(now.t === 'done' ? 'extension.uploadDone' : 'extension.uploadTitle')),
    ...(now.t === 'progress'
      ? [
          h('progress', { max: now.total, value: now.sent, label: t('extension.uploadTitle') }),
          h(
            'p',
            { role: 'status' },
            now.waiting
              ? t('extension.uploadWaiting')
              : t('desktop.uploadProgress', { done: now.sent, total: now.total }),
          ),
          h('button', { onclick: () => void ask('stop-upload') }, t('desktop.uploadLater')),
        ]
      : now.t === 'done'
        ? [
            now.check.length
              ? h('p', {}, t('extension.uploadCheck', { steps: now.check.join(', ') }))
              : null,
            h(
              'div',
              { className: 'row' },
              h(
                'button',
                { className: 'main', onclick: () => void ask('open-demo', { url: now.url }) },
                t('extension.openDemo'),
              ),
              h('button', { onclick: back }, t('desktop.another')),
            ),
          ]
        : [
            h(
              'p',
              { className: 'error', role: 'alert' },
              t(failed[now.code] ?? 'extension.uploadFailed'),
            ),
            h(
              'div',
              { className: 'row' },
              h(
                'button',
                { className: 'main', onclick: () => void ask('upload', { id }) },
                t('errors.retry'),
              ),
              h('button', { onclick: back }, t('desktop.back')),
            ),
          ]
    ).filter((n) => !!n),
  );
}

window.app.on('state', (next) => receive(next as HomeState));
window.app.on('upload', (now) => {
  const s = now as UploadState;
  if (view !== 'upload') return;
  if (s.t === 'failed' && s.code === 'stopped') {
    view = 'start';
    return void reload();
  }
  drawUpload(uploading, s);
});
void reload();
