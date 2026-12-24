import { ApiError, call, sendWith, serverAddress, uploadRecording } from '@kliki/capture/send';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  screen,
  session as sessions,
  shell,
  systemPreferences,
  Tray,
  type DesktopCapturerSource,
  type Display,
} from 'electron';
import { randomUUID } from 'node:crypto';
import { appendFile, copyFile, open as openFile, readFile } from 'node:fs/promises';
import { release } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { monitorOf, overlap, type Monitor, type Rect } from '../shared/geometry';
import {
  asks,
  shortcutNames,
  type Asked,
  type CaptureOrder,
  type ControlState,
  type HomeState,
  type Page,
  type PercentRect,
  type Permission,
  type Source,
  type SourceList,
  type UploadState,
} from '../shared/ipc';
import { placeControl } from '../shared/place';
import { productName, t } from '../shared/text';
import { connectInBrowser } from './connect';
import { Listener } from './listener';
import { Session } from './session';
import { SettingsFile } from './settings';
import { Store } from './store';
import { watchForUpdates } from './update';

const { platform } = process;
const mac = platform === 'darwin';
// Tests give every run a folder of its own.
const testFolder = process.env['RECORDER_TEST_FOLDER'];
if (testFolder && !app.isPackaged) app.setPath('userData', testFolder);
app.setName(productName);

const pagesDir = join(__dirname, 'pages');
const preload = join(__dirname, 'preload.cjs');
const listenerPath = join(
  app.isPackaged ? process.resourcesPath : __dirname,
  platform === 'win32' ? 'listener.exe' : 'listener',
);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);
app.enableSandbox();
if (!app.requestSingleInstanceLock()) app.quit();

let home: BrowserWindow | null = null;
let control: BrowserWindow | null = null;
let tray: Tray | null = null;
let watcher: BrowserWindow | null = null;
let settings: SettingsFile;
let store: Store;
let running: {
  session: Session;
  listener: Listener;
  id: string;
  video: boolean;
  saved: Promise<unknown>;
} | null = null;
let starting = false;
let connecting: AbortController | null = null;
let upload: AbortController | null = null;
let account: HomeState['account'] = null;
let problem: HomeState['problem'] = null;
let openNext: string | null = null;
let notice: string | null = null;
let taken: HomeState['taken'] = [];
let update: string | null = null;
let askedForScreen = false;

// ---------------------------------------------------------------------------
// Pages

const only = (page: Page) => `app://ui/${page}.html`;
/** The page a message came from; null for anything that isn't one of ours. */
function pageOf(frame: Electron.WebFrameMain | null): Page | null {
  if (!frame || frame.parent) return null;
  return (Object.keys(asks) as Page[]).find((p) => frame.url === only(p)) ?? null;
}

function open(page: Page, options: Electron.BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    title: productName,
    ...options,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      backgroundThrottling: page !== 'capture',
    },
  });
  window.setMenuBarVisibility(false);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  void window.loadURL(only(page));
  return window;
}

const tell = (window: BrowserWindow | null, name: string, value: unknown) => {
  if (window && !window.isDestroyed()) window.webContents.send('tell', name, value);
};

/** Videos are asked for in parts, so that one can jump around in them. */
async function partOf(file: string, range: string | null): Promise<Response> {
  const handle = await openFile(file);
  try {
    const { size } = await handle.stat();
    const asked = /^bytes=(\d+)-(\d*)$/.exec(range ?? 'bytes=0-');
    const start = Number(asked?.[1] ?? size);
    if (start >= size)
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const end = Math.min(size, asked![2] ? Number(asked![2]) + 1 : size, start + 4 * 1024 * 1024);
    const part = new Uint8Array(end - start);
    const { bytesRead } = await handle.read(part, 0, part.length, start);
    return new Response(part.subarray(0, bytesRead), {
      status: 206,
      headers: {
        'Content-Type': 'video/webm',
        'Content-Length': String(bytesRead),
        'Content-Range': `bytes ${start}-${start + bytesRead - 1}/${size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      },
    });
  } finally {
    await handle.close();
  }
}

function servePages() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').slice(1);
    try {
      let file: string;
      if (url.host !== 'ui') return new Response(null, { status: 404 });
      if (parts.length === 1 && /^[a-z-]+\.(html|js|css|png)$/.test(parts[0]!))
        file = join(pagesDir, parts[0]!);
      else if (parts[0] === 'recording' && parts.length === 3)
        // Both check that the names are ids, so nothing else can be read.
        file =
          parts[2] === 'video.webm'
            ? store.video(parts[1]!)
            : store.picture(parts[1]!, parts[2]!.replace(/\.png$/, ''));
      else return new Response(null, { status: 404 });
      if (parts[2] === 'video.webm') return await partOf(file, request.headers.get('Range'));
      const found = await net.fetch(pathToFileURL(file).href);
      const headers = new Headers(found.headers);
      headers.set('Cache-Control', 'no-store');
      headers.set(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      );
      return new Response(found.body, { status: found.status, headers });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function guardPermissions() {
  const { defaultSession } = sessions;
  const allowed = (page: Page | null, permission: string) =>
    page === 'capture' && ['media', 'display-capture'].includes(permission);
  defaultSession.setPermissionRequestHandler((contents, permission, done) =>
    done(allowed(pageOf(contents.mainFrame), permission)),
  );
  defaultSession.setPermissionCheckHandler((contents, permission) =>
    allowed(contents ? pageOf(contents.mainFrame) : null, permission),
  );
  defaultSession.setDisplayMediaRequestHandler((request, give) => {
    if (pageOf(request.frame) === 'capture' && nextSource) give({ video: nextSource });
    else give({});
  });
}

// ---------------------------------------------------------------------------
// Monitors and windows

const displays = () => screen.getAllDisplays();
const monitors = (): Monitor[] => displays().map((d) => monitorOf(d, platform));

/** From the listener's coordinates to those Electron places windows in. */
function toElectron(r: Rect): Electron.Rectangle {
  let best: { d: Display; m: Monitor; size: number } | null = null;
  for (const d of displays()) {
    const m = monitorOf(d, platform);
    const o = overlap(m.area, r);
    const size = o ? o.w * o.h : 0;
    if (!best || size > best.size) best = { d, m, size };
  }
  const { d, m } = best!;
  const s = mac ? 1 : m.scale;
  return {
    x: Math.round(d.bounds.x + (r.x - m.area.x) / s),
    y: Math.round(d.bounds.y + (r.y - m.area.y) / s),
    width: Math.round(r.w / s),
    height: Math.round(r.h / s),
  };
}

const ownPids = () => new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]);

/** Windows and macOS up to 14 keep a protected window out of every recording. */
const controlLeftOut =
  (platform === 'win32' && Number(release().split('.')[2]) >= 19041) ||
  (mac && Number(release().split('.')[0]) < 24);

let nextSource: DesktopCapturerSource | null = null;
async function sourceFor(monitor: Monitor) {
  const all = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 0, height: 0 },
  });
  const found = all.find((s) => s.display_id === monitor.id) ?? (all.length === 1 ? all[0] : null);
  if (!found) throw new Error('no_screen');
  return found;
}

const order = (o: CaptureOrder) =>
  watcher!.webContents.executeJavaScript(`order(${JSON.stringify(o)})`, true) as Promise<unknown>;

async function watch(monitor: Monitor) {
  nextSource = await sourceFor(monitor);
  await watcher!.webContents.executeJavaScript('watch()', true);
}

async function listSources(): Promise<SourceList> {
  const pictures = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 480, height: 300 },
  });
  const all = displays();
  const listener = new Listener(listenerPath);
  try {
    await listener.ready;
    const own = ownPids();
    const seen = new Set<number>();
    return {
      monitors: all.map((d, i) => {
        const picture =
          pictures.find((p) => p.display_id === String(d.id)) ??
          (all.length === 1 ? pictures[0] : undefined);
        const name =
          all.length === 1 ? t('desktop.wholeScreen') : t('desktop.screenN', { n: i + 1 });
        return {
          id: String(d.id),
          name: d.label ? `${name} (${d.label})` : name,
          picture: picture && !picture.thumbnail.isEmpty() ? picture.thumbnail.toDataURL() : '',
        };
      }),
      windows: (await listener.firstWindows())
        .filter((w) => !own.has(w.pid) && !w.shell && w.w > 120 && w.h > 80 && (w.solid || w.title))
        .filter((w) => !seen.has(w.id) && seen.add(w.id))
        .map(({ id, app: name, title }) => ({ id, app: name, title })),
    };
  } finally {
    listener.stop();
  }
}

// ---------------------------------------------------------------------------
// What is recorded, shown before it starts

async function showOutline(source: Source): Promise<void> {
  const listener = new Listener(listenerPath);
  let area: Rect | null = null;
  try {
    await listener.ready;
    const windows = await listener.firstWindows();
    if (source.kind === 'window') area = windows.find((w) => w.id === source.id) ?? null;
    else {
      const m = monitors().find((x) => x.id === source.monitor)?.area;
      const a = source.kind === 'area' ? source.area : { x: 0, y: 0, w: 100, h: 100 };
      if (m)
        area = {
          x: m.x + (a.x / 100) * m.w,
          y: m.y + (a.y / 100) * m.h,
          w: (a.w / 100) * m.w,
          h: (a.h / 100) * m.h,
        };
    }
  } finally {
    listener.stop();
  }
  if (!area) throw new Error('source_gone');
  const window = open('outline', {
    ...toElectron(area),
    frame: false,
    transparent: true,
    hasShadow: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    enableLargerThanScreen: true,
  });
  window.setIgnoreMouseEvents(true);
  window.setAlwaysOnTop(true, 'screen-saver');
  window.webContents.once('did-finish-load', () => window.showInactive());
  await new Promise((r) => setTimeout(r, 1500));
  window.destroy();
}

let areaPicked: ((area: PercentRect | null) => void) | null = null;
async function pickArea(monitor: string): Promise<PercentRect | null> {
  const display = displays().find((d) => String(d.id) === monitor);
  if (!display) throw new Error('source_gone');
  const window = open('area', {
    ...display.bounds,
    frame: false,
    transparent: true,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    enableLargerThanScreen: true,
  });
  window.setAlwaysOnTop(true, 'screen-saver');
  window.webContents.once('did-finish-load', () => {
    window.setBounds(display.bounds);
    window.show();
    window.focus();
  });
  const picked = await new Promise<PercentRect | null>((resolve) => {
    areaPicked = resolve;
    window.once('closed', () => resolve(null));
  });
  areaPicked = null;
  if (!window.isDestroyed()) window.destroy();
  home?.show();
  return picked;
}

// ---------------------------------------------------------------------------
// Recording

const CONTROL = { width: 460, height: 56 };

const controlState = (): ControlState => ({
  count: running?.session.count ?? 0,
  paused: running?.session.paused ?? false,
  notice: running?.session.notice ?? null,
  video: running?.video ?? false,
  shortcuts: settings.value.shortcuts,
});

function showControl(target: Rect) {
  const at = placeControl(
    ((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))(toElectron(target)),
    displays().map((d) => ({
      work: { x: d.workArea.x, y: d.workArea.y, w: d.workArea.width, h: d.workArea.height },
      main: d.id === screen.getPrimaryDisplay().id,
    })),
    { w: CONTROL.width, h: CONTROL.height },
    controlLeftOut,
  );
  if (at) {
    const mine = open('control', {
      ...CONTROL,
      x: Math.round(at.x),
      y: Math.round(at.y),
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      ...(mac ? { type: 'panel' } : {}),
    });
    mine.setContentProtection(true);
    mine.setAlwaysOnTop(true, 'screen-saver');
    if (mac) mine.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mine.webContents.once('did-finish-load', () => mine.showInactive());
    mine.on('closed', () => {
      if (control === mine) control = null;
    });
    control = mine;
  } else {
    const icon = nativeImage
      .createFromPath(join(pagesDir, 'icon.png'))
      .resize({ width: 18, height: 18 });
    tray = new Tray(icon);
  }
  changed();
}

function changed() {
  const state = controlState();
  tell(control, 'state', state);
  if (!tray || !running) return;
  const item = (label: string, click: () => void) => ({ label, click });
  tray.setToolTip(t('extension.count', { count: state.count }));
  if (mac) tray.setTitle(` ${state.count}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('extension.count', { count: state.count }), enabled: false },
      item(
        t(state.paused ? 'extension.resume' : 'extension.pause'),
        () => void controlled(state.paused ? 'resume' : 'pause'),
      ),
      item(t('extension.undo'), () => void controlled('undo')),
      item(t('extension.finish'), () => void controlled('finish')),
      item(t('extension.cancel'), () => void controlled('cancel')),
    ]),
  );
}

async function start(wish: Asked<'home', 'start'>) {
  if (running || starting) return;
  starting = true;
  const listener = new Listener(listenerPath);
  const id = randomUUID();
  try {
    if (!(await listener.ready) && clicksWork()) throw new Error('no_clicks');
    await listener.firstWindows();
    const pids = ownPids();
    watcher ??= open('capture', { width: 200, height: 200 });
    if (watcher.webContents.isLoading())
      await new Promise<void>((r) => watcher!.webContents.once('did-finish-load', () => r()));
    home?.hide();
    // The window has to be gone from the screen before the first picture.
    await new Promise((r) => setTimeout(r, 400));
    const video = wish.mode === 'video';
    const session = new Session({
      id,
      source: wish.source,
      store,
      listener,
      monitors,
      own: (w) => pids.has(w.pid),
      excluded: settings.value.excluded,
      contacts: settings.value.contacts,
      video,
      microphone: video && wish.microphone,
      watch,
      order,
      onChange: changed,
    });
    await store.create({
      id,
      remote: randomUUID(),
      uploading: false,
      workspaceId: wish.workspaceId,
      createdAt: Date.now(),
      steps: [],
      video,
      url: null,
    });
    running = { session, listener, id, video, saved: Promise.resolve() };
    await session.start();
    listener.onPress = (press) => session.press(press);
    listener.onWindows = () => session.windowsChanged();
    listener.onEnd = () => void finish(t('desktop.listenerEnded'));
    setShortcuts(true);
    const target = session.area();
    if (!target) throw new Error('source_gone');
    showControl(target);
  } catch (error) {
    listener.stop();
    running = null;
    closeWatcher();
    setShortcuts(false);
    await store.remove(id);
    showHome();
    throw error;
  } finally {
    starting = false;
  }
}

/** A page of its own for each recording, so nothing of the last one stays in memory. */
function closeWatcher() {
  watcher?.destroy();
  watcher = null;
  nextSource = null;
}

async function endRunning() {
  const { session, listener, id, saved } = running!;
  setShortcuts(false);
  const count = await session.end();
  await saved;
  listener.stop();
  running = null;
  control?.destroy();
  control = null;
  tray?.destroy();
  tray = null;
  closeWatcher();
  return { id, count };
}

async function finish(because: string | null = null) {
  if (!running) return;
  const { video } = running;
  const { id, count } = await endRunning();
  if (count || video) openNext = id;
  else await store.remove(id);
  notice = because ?? (count || video ? null : t('desktop.nothing'));
  showHome();
  await refreshHome();
}

async function controlled(action: Asked<'control', 'control'>['action']) {
  if (!running) return;
  const { session } = running;
  if (action === 'pause' || action === 'resume') await session.pause(action === 'pause');
  else if (action === 'undo') session.undo();
  else if (action === 'capture') session.capture();
  else if (action === 'finish') await finish();
  else {
    await session.pause(true);
    const { response } = await dialog.showMessageBox({
      type: 'question',
      message: t('desktop.cancelQuestion'),
      buttons: [t('extension.keep'), t('extension.cancelConfirm')],
      defaultId: 0,
      cancelId: 0,
    });
    if (response === 0) return void (await session.pause(false));
    const { id } = await endRunning();
    await store.remove(id);
    showHome();
    await refreshHome();
  }
}

function setShortcuts(on: boolean) {
  globalShortcut.unregisterAll();
  taken = [];
  if (!on) return;
  const { shortcuts } = settings.value;
  const act = {
    capture: () => controlled('capture'),
    pause: () => controlled(running?.session.paused ? 'resume' : 'pause'),
    undo: () => controlled('undo'),
    finish: () => controlled('finish'),
  };
  for (const name of shortcutNames)
    if (!globalShortcut.register(shortcuts[name], () => void act[name]())) taken.push(name);
}

// ---------------------------------------------------------------------------
// The main window

const clicksWork = () =>
  platform !== 'linux' ||
  (!process.env['WAYLAND_DISPLAY'] && process.env['XDG_SESSION_TYPE'] !== 'wayland');

function permission(name: 'screen' | 'microphone'): Permission {
  if (platform === 'linux') return 'granted';
  const status = systemPreferences.getMediaAccessStatus(name);
  if (status === 'granted') return 'granted';
  if (name === 'screen') return !mac ? 'granted' : askedForScreen ? 'restart' : 'ask';
  return status === 'denied' || status === 'restricted' ? 'denied' : 'ask';
}

const settingsPages = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  names: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  microphone: mac
    ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
    : 'ms-settings:privacy-microphone',
};

async function askPermission(name: keyof typeof settingsPages) {
  if (platform === 'linux') return;
  if (name === 'names') systemPreferences.isTrustedAccessibilityClient(true);
  else if (name === 'screen') {
    askedForScreen = true;
    // Asking for a picture is what makes macOS show its question and list the recorder.
    await desktopCapturer.getSources({ types: ['screen'] }).catch(() => []);
    await shell.openExternal(settingsPages.screen);
  } else if (!mac || !(await systemPreferences.askForMediaAccess('microphone')))
    await shell.openExternal(settingsPages.microphone);
}

type Me = { name: string; workspaces: { id: string; name: string }[] };
async function loadAccount() {
  const token = settings.getToken();
  const { server } = settings.value;
  account = null;
  problem = null;
  if (!token || !server) return;
  try {
    account = { server, ...(await call<Me>(server, token, '/me')) };
  } catch (error) {
    problem = error instanceof ApiError && error.status === 401 ? 'signed_out' : 'offline';
  }
}

async function homeState(): Promise<HomeState> {
  const state: HomeState = {
    platform,
    account,
    problem,
    connecting: !!connecting,
    settings: settings.value,
    permissions: {
      screen: permission('screen'),
      names: !mac
        ? platform === 'win32'
          ? 'granted'
          : 'none'
        : systemPreferences.isTrustedAccessibilityClient(false)
          ? 'granted'
          : 'ask',
      microphone: permission('microphone'),
    },
    clicksWork: clicksWork(),
    recordings: await store.list(),
    open: openNext,
    notice,
    taken,
    version: app.getVersion(),
    update,
  };
  openNext = null;
  notice = null;
  return state;
}
async function refreshHome() {
  tell(home, 'state', await homeState());
}

function showHome() {
  if (home) {
    home.show();
    home.focus();
    return;
  }
  home = open('home', { width: 960, height: 720, minWidth: 640, minHeight: 480 });
  home.once('ready-to-show', () => home?.show());
  home.on('closed', () => (home = null));
  // Permissions change in the system's settings, not here.
  home.on('focus', () => void refreshHome());
}

// ---------------------------------------------------------------------------
// Review and upload

/** Steps that change after an upload began would no longer match what the server has. */
async function edited(id: string): Promise<void> {
  const before = await store.read(id);
  if (!before.uploading) return;
  await store.change(id, (r) => {
    r.remote = randomUUID();
    r.uploading = false;
  });
  const token = settings.getToken();
  if (token)
    await call(settings.value.server, token, `/recordings/${before.remote}`, {
      method: 'DELETE',
    }).catch(() => {});
}

async function sendRecording(id: string) {
  if (upload) return;
  const token = settings.getToken();
  const state = (s: UploadState) => tell(home, 'upload', s);
  const recording = await store.read(id);
  if (!token) return state({ t: 'failed', code: 'signed_out' });
  if (!recording.steps.length) return state({ t: 'failed', code: 'empty' });
  const stop = new AbortController();
  upload = stop;
  const stopped = new Promise<never>((_, reject) =>
    stop.signal.addEventListener('abort', () => reject(new ApiError('stopped', 0))),
  );
  stopped.catch(() => {});
  try {
    await store.change(id, (r) => {
      r.uploading = true;
    });
    const url = await uploadRecording(
      { id: recording.remote, server: settings.value.server, workspaceId: recording.workspaceId },
      recording.steps.map(({ details }, index) => ({
        details: { ...details, index },
        image: async () => new Blob([await readFile(store.picture(id, details.id))]),
      })),
      token,
      (p) => {
        if (stop.signal.aborted) throw new ApiError('stopped', 0);
        state({ t: 'progress', ...p });
      },
      (ms) => Promise.race([new Promise((r) => setTimeout(r, ms)), stopped]),
    );
    const check = recording.steps.flatMap((s, i) => (s.details.uncertain ? [i + 1] : []));
    if (settings.value.keep)
      await store.change(id, (r) => {
        r.url = url;
        r.uploading = false;
      });
    else await store.remove(id);
    state({ t: 'done', url, check });
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'failed';
    if (error instanceof ApiError && error.status === 401) await loadAccount();
    state({ t: 'failed', code });
  } finally {
    upload = null;
  }
}

type Handlers = {
  [P in Page]: {
    [N in keyof (typeof asks)[P] & string]: (value: Asked<P, N>) => unknown;
  };
};
const handlers: Handlers = {
  home: {
    state: homeState,
    async connect({ server: typed }) {
      const server = serverAddress(typed);
      if (!server) throw new Error('bad_address');
      connecting?.abort();
      const mine = new AbortController();
      connecting = mine;
      settings.change({ server });
      await refreshHome();
      try {
        settings.setToken(await connectInBrowser(server, mine.signal));
        await loadAccount();
        showHome();
      } finally {
        if (connecting === mine) connecting = null;
        await refreshHome();
      }
    },
    'cancel-connect': () => connecting?.abort(),
    async disconnect() {
      const token = settings.getToken();
      settings.setToken('');
      account = null;
      problem = null;
      await refreshHome();
      // It is gone from here either way; this also ends it on the server.
      if (token)
        await call(settings.value.server, token, '/session', { method: 'DELETE' }).catch(() => {});
    },
    settings: (change) => settings.change(change),
    sources: listSources,
    'pick-area': ({ monitor }) => pickArea(monitor),
    'show-source': showOutline,
    start,
    permission: ({ name }) => askPermission(name),
    restart() {
      app.relaunch();
      app.exit(0);
    },
    recording: ({ id }) => store.read(id),
    async 'delete-step'({ id, step }) {
      await edited(id);
      return store.removeStep(id, step);
    },
    async caption({ id, step, caption }) {
      await edited(id);
      return store.change(id, (r) => {
        for (const { details } of r.steps)
          if (details.id === step && details.caption !== caption) {
            details.caption = caption;
            // Rewritten perhaps because of what the name gives away.
            details.label = '';
          }
      });
    },
    async picture({ id, step, png }) {
      await edited(id);
      return store.setPicture(id, step, png);
    },
    async 'video-step'({ id, png, time, width, height }) {
      await edited(id);
      const details = {
        id: randomUUID(),
        index: 0,
        action: 'manual' as const,
        click: null,
        box: null,
        label: '',
        role: '',
        pageTitle: '',
        viewport: { width, height, scale: 1 },
        caption: '',
        uncertain: false,
      };
      return store.addStep(id, { details, time, picture: 0 }, png);
    },
    async 'save-video'({ id }) {
      const { canceled, filePath } = await dialog.showSaveDialog(home!, {
        defaultPath: 'recording.webm',
        filters: [{ name: 'WebM', extensions: ['webm'] }],
      });
      if (canceled || !filePath) return false;
      await copyFile(store.video(id), filePath);
      return true;
    },
    upload: ({ id }) => void sendRecording(id),
    'stop-upload': () => upload?.abort(),
    async 'open-demo'({ url }) {
      // Only ever the server this recorder is connected to.
      if (new URL(url).origin === settings.value.server) await shell.openExternal(url);
    },
    async 'delete-recording'({ id }) {
      await edited(id).catch(() => {});
      await store.remove(id);
      await refreshHome();
    },
  },
  control: {
    state: controlState,
    control: ({ action }) => controlled(action),
  },
  area: { area: ({ area }) => areaPicked?.(area) },
  outline: {},
  capture: {
    async chunk(bytes) {
      if (!running) return;
      const file = store.video(running.id);
      running.saved = running.saved.then(() => appendFile(file, bytes, { mode: 0o600 }));
      await running.saved;
    },
    lost: () => finish(t('desktop.screenLost')),
  },
};

function answerPages() {
  ipcMain.handle('ask', async (event, name: unknown, value: unknown) => {
    const page = pageOf(event.senderFrame);
    if (!page || typeof name !== 'string' || !Object.hasOwn(asks[page], name))
      return { ok: false, error: 'refused' };
    const parsed = (asks[page] as Record<string, (typeof asks)['home']['connect']>)[
      name
    ]!.safeParse(value);
    if (!parsed.success) return { ok: false, error: 'refused' };
    try {
      const work = (handlers[page] as Record<string, (v: unknown) => unknown>)[name]!;
      return { ok: true, value: await work(parsed.data) };
    } catch (error) {
      const known =
        error instanceof ApiError || (error instanceof Error && /^[a-z_]+$/.test(error.message));
      if (!known) console.error(`${page}: ${name}:`, error);
      return { ok: false, error: known ? (error as Error).message : 'failed' };
    }
  });
}

// ---------------------------------------------------------------------------

app.on('second-instance', () => {
  if (!running) showHome();
});
app.on('activate', () => {
  if (!running) showHome();
});
app.on('window-all-closed', () => {
  if (!running && !starting) app.quit();
});
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

void app.whenReady().then(async () => {
  settings = new SettingsFile(join(app.getPath('userData'), 'settings.json'));
  store = new Store(join(app.getPath('userData'), 'recordings'));
  // The system's own network settings, proxies and certificates count.
  sendWith((url, init) => net.fetch(url, init));
  servePages();
  guardPermissions();
  answerPages();
  if (mac)
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]),
    );
  else Menu.setApplicationMenu(null);
  screen.on('display-removed', () => {
    if (running && !running.session.area()) void finish(t('desktop.screenLost'));
  });
  await loadAccount();
  showHome();
  watchForUpdates((version) => {
    update = version;
    void refreshHome();
  });
});
