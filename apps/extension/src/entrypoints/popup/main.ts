import type { MessageKey } from '@kliki/i18n';
import '../../lib/ui.css';
import { ApiError, call, getAccount, serverAddress, type Account } from '../../lib/api';
import { countSteps, deleteRecording, listRecordings } from '../../lib/store';
import { t } from '../../lib/text';
import type { ControlAction, Options } from '../../lib/types';
import { ask, h } from '../../lib/ui';

const app = document.getElementById('app')!;
app.className = 'popup';
document.title = t('extension.title');

type Status = { id: string; count: number; paused: boolean; blocked: boolean; tabs: number[] };
type Me = { name: string; workspaces: { id: string; name: string }[] };

/** The tab behind the popup. Tests open this page as a tab and name the other one. */
const named = Number(new URLSearchParams(location.search).get('tab'));
const currentTab = async () =>
  named || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;

async function show(error?: string) {
  const status = await ask<Status | null>({ t: 'status' });
  const account = await getAccount();
  app.replaceChildren(
    h(
      'header',
      {},
      h('img', { src: '/icons/48.png', alt: '' }),
      h('h1', {}, t('extension.title')),
      status
        ? h(
            'span',
            { className: status.paused ? 'badge off' : 'badge' },
            t(status.paused ? 'extension.paused' : 'extension.recording'),
          )
        : null,
    ),
    ...(error ? [h('p', { className: 'error', role: 'alert' }, error)] : []),
    ...(status
      ? await recordingView(status)
      : account
        ? [...(await unfinishedView()), ...(await startView(account))]
        : [...(await unfinishedView()), ...(await connectView())]),
  );
}

async function run(work: () => Promise<unknown>, close = false) {
  for (const b of app.querySelectorAll('button')) b.disabled = true;
  try {
    await work();
    if (close) window.close();
    else await show();
  } catch (error) {
    await show(messageFor(error));
  }
}

function messageFor(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  const known: Record<string, MessageKey> = {
    bad_address: 'extension.badAddress',
    blocked_page: 'extension.blockedPage',
    signed_out: 'extension.signedOut',
    rate_limited: 'common.rateLimited',
  };
  const key = known[code];
  if (key) return t(key);
  if (error instanceof TypeError || /fetch/i.test(code)) return t('common.errorOffline');
  return t('common.errorGeneric');
}

// ---------------------------------------------------------------------------

async function connectView() {
  const { lastServer } = await chrome.storage.local.get<{ lastServer?: string }>('lastServer');
  const input = h('input', {
    type: 'text',
    value: lastServer ?? '',
    placeholder: 'https://demos.example.com',
    autocomplete: 'off',
    spellcheck: false,
  });
  return [
    h('p', {}, t('extension.connectIntro')),
    h(
      'form',
      {
        onsubmit: (event) => {
          event.preventDefault();
          void run(async () => {
            const server = serverAddress(input.value);
            if (!server) throw new Error('bad_address');
            await chrome.storage.local.set({ lastServer: server });
            await ask({ t: 'connect', server });
          });
        },
      },
      h('label', {}, t('extension.server'), input),
      h('button', { className: 'main wide', type: 'submit' }, t('extension.connect')),
    ),
  ];
}

async function startView(account: Account) {
  let me: Me;
  try {
    me = await call<Me>(account.server, account.token, '/me');
  } catch (error) {
    const ended = error instanceof ApiError && error.status === 401;
    return [
      h(
        'p',
        { className: 'error', role: 'alert' },
        t(ended ? 'extension.signedOut' : 'common.errorOffline'),
      ),
      ended
        ? h(
            'button',
            {
              className: 'main',
              onclick: () => void run(() => ask({ t: 'connect', server: account.server })),
            },
            t('extension.connect'),
          )
        : h('button', { onclick: () => void show() }, t('errors.retry')),
      footer(account, null),
    ];
  }
  if (!me.workspaces.length)
    return [h('p', {}, t('extension.noWorkspace')), footer(account, me.name)];

  const saved = (
    await chrome.storage.local.get<{ choices?: Partial<Options> & { workspaceId?: string } }>(
      'choices',
    )
  ).choices;
  const workspace = h(
    'select',
    {},
    ...me.workspaces.map((w) =>
      h('option', { value: w.id, selected: w.id === saved?.workspaceId }, w.name),
    ),
  );
  const check = (label: string, checked: boolean) => {
    const input = h('input', { type: 'checkbox', checked });
    return { input, label: h('label', { className: 'check' }, input, label) };
  };
  const contacts = check(t('extension.maskContacts'), saved?.contacts ?? true);
  const typed = check(t('extension.maskTyped'), saved?.typed ?? true);
  const follow = check(t('extension.follow'), saved?.follow ?? false);
  const pages = check(t('extension.pages'), saved?.pages ?? false);
  const begin = h(
    'button',
    {
      className: 'record',
      onclick: () => {
        const options: Options = {
          contacts: contacts.input.checked,
          typed: typed.input.checked,
          follow: follow.input.checked,
          pages: pages.input.checked,
        };
        // Must be the first thing after the click, or Chrome won't show its question.
        const allowed =
          options.follow || options.pages
            ? chrome.permissions.request({ origins: ['<all_urls>'] })
            : Promise.resolve(true);
        void run(async () => {
          if (!(await allowed)) options.follow = options.pages = false;
          await chrome.storage.local.set({ choices: { ...options, workspaceId: workspace.value } });
          const tabId = await currentTab();
          if (tabId === undefined) throw new Error('blocked_page');
          await ask({ t: 'start', tabId, workspaceId: workspace.value, options });
        }, true);
      },
    },
    t('extension.start'),
  );
  return [
    h('label', {}, t('extension.workspace'), workspace),
    contacts.label,
    typed.label,
    h(
      'details',
      { open: !!(saved?.follow || saved?.pages) },
      h('summary', {}, t('extension.moreOptions')),
      follow.label,
      pages.label,
      h('p', { className: 'muted' }, t('extension.pagesNote')),
    ),
    h('p', { className: 'muted' }, t('extension.fieldsNote')),
    begin,
    footer(account, me.name),
  ];
}

function footer(account: Account, name: string | null) {
  return h(
    'footer',
    {},
    h('div', { className: 'muted' }, `${name ? `${name} · ` : ''}${new URL(account.server).host}`),
    h(
      'button',
      { className: 'link', onclick: () => void run(() => ask({ t: 'disconnect' })) },
      t('recorder.disconnect'),
    ),
  );
}

async function recordingView(status: Status) {
  const tabId = await currentTab();
  const here = tabId !== undefined && status.tabs.includes(tabId) && !status.blocked;
  const act = (action: ControlAction, label: string, className = '', close = false) =>
    h(
      'button',
      {
        className,
        onclick: () => void run(() => ask({ t: 'control', action }), close),
      },
      label,
    );
  return [
    h('p', { className: 'count', role: 'status' }, t('extension.count', { count: status.count })),
    ...(here
      ? []
      : [
          h('p', {}, t('extension.newSite')),
          h(
            'div',
            {},
            h(
              'button',
              {
                className: 'main wide',
                onclick: () =>
                  void run(async () => {
                    if (tabId === undefined) throw new Error('blocked_page');
                    await ask({ t: 'resume-tab', tabId }).catch(() => {
                      throw new Error('blocked_page');
                    });
                  }, true),
              },
              t('extension.recordHere'),
            ),
          ),
        ]),
    h(
      'div',
      { className: 'pair' },
      status.paused ? act('resume', t('extension.resume')) : act('pause', t('extension.pause')),
      act('undo', t('extension.undo')),
    ),
    ...(here && !status.paused ? [act('pick', t('extension.hide'), 'wide', true)] : []),
    act('finish', t('extension.finish'), here ? 'main wide' : 'wide', true),
    act('cancel', t('extension.cancelConfirm'), 'danger wide'),
  ];
}

/** Recordings left over from a crash or a failed upload. */
async function unfinishedView() {
  const out: Node[] = [];
  for (const recording of await listRecordings()) {
    const count = await countSteps(recording.id);
    if (!count) {
      await deleteRecording(recording.id);
      continue;
    }
    out.push(
      h(
        'div',
        { className: 'box' },
        h(
          'p',
          {},
          t('extension.unfinished', {
            count,
            date: new Date(recording.createdAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          }),
        ),
        h(
          'div',
          { className: 'row' },
          h(
            'button',
            {
              onclick: () =>
                void chrome.tabs.create({
                  url: chrome.runtime.getURL(`/upload.html?id=${recording.id}`),
                }),
            },
            t('extension.uploadIt'),
          ),
          h(
            'button',
            { onclick: () => void run(() => deleteRecording(recording.id)) },
            t('extension.deleteIt'),
          ),
        ),
      ),
    );
  }
  return out;
}

void show();
