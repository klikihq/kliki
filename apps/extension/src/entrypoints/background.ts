import { scrub, suggestCaption } from '@kliki/capture';
import type { Captured } from '@kliki/page/capture';
import { RECORDING_LIMITS } from '@kliki/schema';
import { defineBackground } from 'wxt/utils/define-background';
import { connect, disconnect, getAccount } from '../lib/api';
import {
  clearFrames,
  deleteRecording,
  deleteStep,
  getFrame,
  getRecording,
  getStep,
  savePage,
  saveFrame,
  saveRecording,
  saveStep,
  stepsOf,
  type StoredFrame,
} from '../lib/store';
import { forgetFetched, makeReady } from '../lib/pages';
import { t } from '../lib/text';
import type {
  Active,
  ControlAction,
  Options,
  PageState,
  Prepared,
  Press,
  ToBackground,
  ToPage,
} from '../lib/types';

/**
 * Runs the recording: takes pictures as pages settle, joins each click to the
 * picture from before it, and keeps everything in IndexedDB.
 *
 * Chrome may stop this script after 30 quiet seconds. Whatever must survive
 * that is in session storage (`Active`) or IndexedDB (pictures and steps).
 */

/** Chrome allows two captures a second. */
const CAPTURE_GAP = 550;
/** A picture this recent is right even if something small moved since. */
const RECENT = 1200;
const SCRIPT = 'recorder-page';

type Tab = {
  /** Goes up each time the page changes. */
  generation: number;
  frame: StoredFrame | null | undefined;
  capturing: Promise<StoredFrame | null> | null;
  lastCommit: number;
};

type Pending = {
  tabId: number;
  frame: Promise<{ frame: StoredFrame | null; uncertain: boolean }>;
  press: Press;
  placed: Promise<void>;
  place: () => void;
  committed: boolean;
};

const tabs = new Map<number, Tab>();
const pending = new Map<string, Pending>();
/** Copies of pages that belong to clicks not saved yet, and copies of embedded pages. */
type Copy = { captured: Captured; frames: string[] };
const copies = new Map<string, Copy>();
const frameCopies = new Map<string, Captured>();
/** Pages whose pictures and fonts are being fetched. */
const preparing = new Set<Promise<unknown>>();
let active: Active | null | undefined;
let lastCapture = 0;
let captureQueue: Promise<unknown> = Promise.resolve();
let saving: Promise<unknown> = Promise.resolve();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function load(): Promise<Active | null> {
  if (active === undefined) {
    const stored = await chrome.storage.session.get<{ active?: Active }>('active');
    // Another event may have loaded or changed it while we waited.
    if (active === undefined) active = stored.active ?? null;
  }
  return active;
}

async function save() {
  if (active) await chrome.storage.session.set({ active });
  else await chrome.storage.session.remove('active');
  await badge();
}

async function badge() {
  const text = !active ? '' : active.blocked ? '!' : active.paused ? 'II' : String(active.count);
  await chrome.action.setBadgeBackgroundColor({ color: active?.blocked ? '#b42318' : '#17161c' });
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title: '' });
}

const strings = {
  count: t('extension.count'),
  recording: t('extension.recording'),
  paused: t('extension.paused'),
  pause: t('extension.pause'),
  resume: t('extension.resume'),
  undo: t('extension.undo'),
  hide: t('extension.hide'),
  hideDone: t('extension.hideDone'),
  hideHint: t('extension.hideHint'),
  finish: t('extension.finish'),
  cancel: t('extension.cancel'),
  cancelConfirm: t('extension.cancelConfirm'),
  keep: t('extension.keep'),
  intro: t('extension.intro'),
  failed: t('extension.captureFailed'),
  full: t('extension.full'),
};

function pageState(rec: Active): PageState {
  const { options, count, paused, typed, hidden, channel } = rec;
  return { options, count, paused, typed, hidden, channel, strings };
}

function tabState(tabId: number): Tab {
  let tab = tabs.get(tabId);
  if (!tab) {
    tab = { generation: 0, frame: undefined, capturing: null, lastCommit: 0 };
    tabs.set(tabId, tab);
  }
  return tab;
}

const toTab = <T>(tabId: number, message: ToPage, frameId?: number) =>
  chrome.tabs.sendMessage<ToPage, T>(tabId, message, frameId === undefined ? {} : { frameId });

async function broadcast() {
  if (!active) return;
  const message: ToPage = { t: 'state', state: pageState(active) };
  await Promise.allSettled(active.tabs.map((id) => toTab(id, message)));
}

const notice = (tabId: number, key: keyof typeof strings) =>
  toTab(tabId, { t: 'notice', key }, 0).catch(() => undefined);

// ---------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------

/** Takes a picture of the tab, one at a time and never faster than Chrome allows. */
function capture(tabId: number, now = false): Promise<StoredFrame | null> {
  const tab = tabState(tabId);
  tab.capturing ??= (captureQueue = captureQueue.then(async () => {
    try {
      const wait = lastCapture + CAPTURE_GAP - Date.now();
      if (wait > 0) await sleep(wait);
      return await takePicture(tabId, tab, now);
    } catch {
      return null;
    } finally {
      tab.capturing = null;
    }
  })) as Promise<StoredFrame | null>;
  return tab.capturing;
}

async function takePicture(tabId: number, tab: Tab, now: boolean): Promise<StoredFrame | null> {
  const rec = await load();
  if (!rec) return null;
  const info = await chrome.tabs.get(tabId);
  if (!info.active) return null;
  // The page confirms its masks are on and our control is away. No answer, no picture.
  const before = await toTab<Prepared | undefined>(tabId, { t: 'prepare', now }, 0);
  if (!before) return null;
  const generation = tab.generation;
  const at = Date.now();
  lastCapture = at;
  let data: string;
  let after: Prepared | undefined;
  try {
    data = await chrome.tabs.captureVisibleTab(info.windowId, { format: 'png' });
  } finally {
    after = await toTab<Prepared | undefined>(tabId, { t: 'release' }, 0).catch(() => undefined);
  }
  // Another page took over while the picture was taken: it may not be masked, so drop it.
  if (!after || after.doc !== before.doc) return null;
  if (!(await chrome.tabs.get(tabId)).active) return null;
  const frame: StoredFrame = {
    tabId,
    recordingId: rec.id,
    image: await paintOver(await (await fetch(data)).blob(), after),
    at,
    generation,
    clean: tab.generation === generation,
    title: before.title,
    width: before.width,
    height: before.height,
    scale: before.scale,
  };
  if (active?.id !== rec.id) return null;
  tab.frame = frame;
  await saveFrame(frame);
  return frame;
}

/** Embedded pages we can't look into are covered here, so nothing blinks in the page itself. */
async function paintOver(picture: Blob, { covers, width }: Prepared): Promise<Blob> {
  if (!covers.length) return picture;
  const image = await createImageBitmap(picture);
  const canvas = new OffscreenCanvas(image.width, image.height);
  const c = canvas.getContext('2d')!;
  c.drawImage(image, 0, 0);
  c.fillStyle = '#c9c9d2';
  const scale = image.width / width;
  // A pixel more on each side, for what rounding leaves.
  for (const { x, y, w, h } of covers)
    c.fillRect(x * scale - 1, y * scale - 1, w * scale + 2, h * scale + 2);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** The newest picture of the tab, also after this script was restarted. */
async function newestFrame(tabId: number, recordingId: string): Promise<StoredFrame | null> {
  const tab = tabState(tabId);
  if (tab.frame === undefined) {
    const stored = await getFrame(tabId);
    if (tab.frame === undefined) {
      tab.frame = stored?.recordingId === recordingId ? stored : null;
      // The page tells us about every change, which would have started this script again.
      if (tab.frame) tab.generation = Math.max(tab.generation, tab.frame.generation);
    }
  }
  return tab.frame ?? null;
}

/** The screen as it was when the button went down. */
async function frameForPress(tabId: number, rec: Active) {
  const tab = tabState(tabId);
  const pressed = Date.now();
  const lastCommit = tab.lastCommit;
  const newest = await newestFrame(tabId, rec.id);
  const generation = tab.generation;
  if (newest?.clean && newest.generation === generation) return { frame: newest, uncertain: false };

  // The page changed since. A picture under way, or one taken right now, still
  // counts if the page hadn't changed by the time it was done.
  const quick = tab.capturing || Date.now() - lastCapture >= CAPTURE_GAP;
  const fresh = quick ? await capture(tabId, true) : null;
  if (fresh?.clean && fresh.generation === generation) return { frame: fresh, uncertain: false };
  if (newest) {
    const close = pressed - newest.at < RECENT && newest.at > lastCommit;
    return { frame: newest, uncertain: !close };
  }
  return { frame: fresh ?? (await capture(tabId, true)), uncertain: true };
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function onPress(tabId: number, press: Press, framed: boolean) {
  if (!active || active.paused || !active.tabs.includes(tabId)) return;
  let place = () => {};
  const placed = framed ? new Promise<void>((resolve) => (place = resolve)) : Promise.resolve();
  pending.set(press.id, {
    tabId,
    press,
    placed,
    place,
    committed: false,
    frame: frameForPress(tabId, active),
  });
  setTimeout(() => pending.delete(press.id), 10_000);
}

/** Runs one at a time, so steps keep the order of the clicks. */
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const run = saving.then(work, work);
  saving = run.catch(() => undefined);
  return run;
}

function commit(id: string) {
  const entry = pending.get(id);
  if (!entry || entry.committed || !active) return Promise.resolve();
  // Kept until the step is saved: a position from an embedded page can arrive after this.
  entry.committed = true;
  const rec = active;
  tabState(entry.tabId).lastCommit = Date.now();
  return inOrder(async () => {
    await Promise.race([entry.placed, sleep(500)]);
    const { frame, uncertain } = await entry.frame;
    pending.delete(id);
    await addStep(rec, entry.tabId, entry.press, frame, uncertain);
  });
}

async function addStep(
  rec: Active,
  tabId: number,
  press: Press,
  frame: StoredFrame | null,
  uncertain: boolean,
) {
  if (active?.id !== rec.id) return;
  if (!frame) {
    // Never lose a step silently: say so while the person can still repeat it.
    await notice(tabId, 'failed');
    return;
  }
  if (active.count >= RECORDING_LIMITS.steps) {
    await notice(tabId, 'full');
    return;
  }
  // The page has already masked these; this also catches text typed on earlier pages.
  const clean = (text: string) =>
    scrub(text, { contacts: rec.options.contacts, typed: active?.typed ?? [], whole: true });
  const label = clean(press.label).slice(0, RECORDING_LIMITS.label);
  await saveStep({
    id: press.id,
    recordingId: rec.id,
    index: active.nextIndex++,
    action: press.action,
    click: press.click,
    box: press.box,
    label,
    role: press.role,
    pageTitle: clean(frame.title).slice(0, RECORDING_LIMITS.pageTitle),
    viewport: { width: frame.width, height: frame.height, scale: frame.scale },
    caption: suggestCaption(press.action, label, press.role),
    uncertain,
    image: frame.image,
  });
  if (rec.options.pages) await keepCopy(rec.id, press.id);
  active.count += 1;
  await save();
  await broadcast();
  if (uncertain) await doubt();
}

/** Says on the toolbar button that the person was quick. In the page it would be in the way. */
async function doubt() {
  await chrome.action.setBadgeBackgroundColor({ color: '#b54708' });
  await chrome.action.setTitle({ title: t('extension.tooQuick') });
  setTimeout(() => void badge(), 3000);
}

/** Waits a moment for something a page is still sending. */
async function arrived<T>(from: Map<string, T>, id: string): Promise<T | undefined> {
  for (let i = 0; i < 30 && !from.has(id); i++) await sleep(100);
  const found = from.get(id);
  from.delete(id);
  return found;
}

/** Stores the copy of the page with its step, then fetches what it shows. */
async function keepCopy(recordingId: string, id: string) {
  const copy = await arrived(copies, id);
  if (!copy) return;
  const frames: [string, Captured][] = [];
  for (const name of copy.frames) {
    const found = await arrived(frameCopies, name);
    if (found) frames.push([name, found]);
  }
  const page = { id, recordingId, captured: copy.captured, frames };
  await savePage(page);
  // The upload page does it again for any that fail here.
  const work = makeReady(page).catch(() => undefined);
  preparing.add(work);
  void work.then(() => preparing.delete(work));
}

/** The keyboard shortcut: saves the screen right now, such as an open hover menu. */
async function captureNow() {
  const rec = await load();
  if (!rec || rec.paused) return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !rec.tabs.includes(tab.id)) return;
  const tabId = tab.id;
  await tabState(tabId).capturing;
  const frame = await capture(tabId, true);
  const id = crypto.randomUUID();
  if (rec.options.pages) await toTab(tabId, { t: 'copy', id }, 0).catch(() => undefined);
  await inOrder(() =>
    addStep(
      rec,
      tabId,
      { id, action: 'manual', click: null, box: null, label: '', role: '' },
      frame,
      false,
    ),
  );
}

async function undo() {
  await inOrder(async () => {
    if (!active) return;
    const last = (await stepsOf(active.id)).at(-1);
    if (!last) return;
    await deleteStep(last.id);
    active.count -= 1;
    await save();
    await broadcast();
  });
}

/** The second click of a double-click becomes part of the first. */
async function joinDouble(first: string, second: string) {
  await commit(second);
  await inOrder(async () => {
    const [a, b] = [await getStep(first), await getStep(second)];
    if (!active || !a || !b) return;
    await saveStep({
      ...a,
      action: 'double_click',
      caption: suggestCaption('double_click', a.label, a.role),
    });
    await deleteStep(second);
    active.count -= 1;
    await save();
    await broadcast();
  });
}

// ---------------------------------------------------------------------------
// Start, follow, stop
// ---------------------------------------------------------------------------

const everywhere = () => chrome.permissions.contains({ origins: ['<all_urls>'] });

async function inject(tabId: number) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ['page.js'],
    injectImmediately: true,
  });
}

async function start(tabId: number, workspaceId: string, options: Options) {
  const account = await getAccount();
  if (!account) throw new Error('not_connected');
  if (await load()) throw new Error('busy');
  const id = crypto.randomUUID();
  const allowed = await everywhere();
  const follow = options.follow && allowed;
  // Pictures and fonts of a page often come from other addresses.
  const pages = options.pages && allowed;
  const next: Active = {
    id,
    options: { ...options, follow, pages },
    tabs: [tabId],
    count: 0,
    nextIndex: 0,
    paused: false,
    blocked: false,
    typed: [],
    hidden: [],
    channel: crypto.randomUUID(),
  };
  tabs.clear();
  copies.clear();
  frameCopies.clear();
  forgetFetched();
  await clearFrames();
  active = next;
  try {
    await inject(tabId);
  } catch {
    active = null;
    throw new Error('blocked_page');
  }
  await saveRecording({
    id,
    server: account.server,
    workspaceId,
    createdAt: Date.now(),
    finished: false,
    pages,
  });
  if (follow) {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT] }).catch(() => undefined);
    // Early enough that private details are covered before the page is first drawn.
    await chrome.scripting.registerContentScripts([
      {
        id: SCRIPT,
        js: ['page.js'],
        matches: ['http://*/*', 'https://*/*'],
        allFrames: true,
        matchOriginAsFallback: true,
        runAt: 'document_start',
        persistAcrossSessions: false,
      },
    ]);
  }
  await save();
}

async function stop() {
  const rec = active;
  active = null;
  pending.clear();
  tabs.clear();
  await save();
  await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT] }).catch(() => undefined);
  if (rec) await Promise.allSettled(rec.tabs.map((id) => toTab(id, { t: 'state', state: null })));
  return rec;
}

async function control(action: ControlAction) {
  const rec = await load();
  if (!rec) return;
  switch (action) {
    case 'pause':
    case 'resume':
      rec.paused = action === 'pause';
      await save();
      return broadcast();
    case 'undo':
      return undo();
    case 'pick':
    case 'pick-end':
      await Promise.allSettled(
        rec.tabs.map((id) => toTab(id, { t: 'pick', on: action === 'pick' })),
      );
      return;
    case 'finish': {
      await saving;
      await Promise.race([Promise.allSettled([...preparing]), sleep(15_000)]);
      if (!rec.count) {
        await stop();
        return deleteRecording(rec.id);
      }
      const stored = await getRecording(rec.id);
      if (stored) await saveRecording({ ...stored, finished: true });
      await stop();
      await clearFrames();
      await chrome.tabs.create({ url: chrome.runtime.getURL(`/upload.html?id=${rec.id}`) });
      return;
    }
    case 'cancel':
      await stop();
      await saving;
      return deleteRecording(rec.id);
  }
}

async function setBlocked(blocked: boolean) {
  if (!active || active.blocked === blocked) return;
  active.blocked = blocked;
  await save();
}

export default defineBackground(() => {
  // Page scripts must not be able to read the token or the recording.
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

  chrome.runtime.onMessage.addListener((message: ToBackground, sender, reply) => {
    void handle(message, sender).then(
      (value) => reply({ ok: true, value }),
      (error: unknown) => reply({ ok: false, error: error instanceof Error ? error.message : '' }),
    );
    return true;
  });

  async function handle(message: ToBackground, sender: chrome.runtime.MessageSender) {
    const rec = await load();
    const tabId = sender.tab?.id;
    // Pages only get the recording's own messages; connecting and starting need our own pages.
    const own = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false;
    if (own) {
      switch (message.t) {
        case 'connect':
          return connect(message.server);
        case 'disconnect':
          return disconnect();
        case 'start':
          return start(message.tabId, message.workspaceId, message.options);
        case 'resume-tab':
          if (rec && !rec.tabs.includes(message.tabId)) rec.tabs.push(message.tabId);
          await inject(message.tabId);
          return setBlocked(false);
        case 'status':
          return rec
            ? {
                id: rec.id,
                count: rec.count,
                paused: rec.paused,
                blocked: rec.blocked,
                tabs: rec.tabs,
              }
            : null;
        case 'control':
          return control(message.action);
        default:
          return;
      }
    }
    if (tabId === undefined || !rec?.tabs.includes(tabId)) return null;
    const tab = tabState(tabId);
    switch (message.t) {
      case 'hello':
        if (sender.frameId === 0) {
          await newestFrame(tabId, rec.id);
          tab.generation += 1;
          await setBlocked(false);
        }
        if (sender.frameId === 0 && !rec.greeted) {
          rec.greeted = true;
          await save();
          return { ...pageState(rec), intro: true };
        }
        return pageState(rec);
      case 'dirty':
        await newestFrame(tabId, rec.id);
        tab.generation += 1;
        return;
      case 'settled':
        if (!rec.paused) await capture(tabId);
        return;
      case 'press':
        onPress(tabId, message.press, (sender.frameId ?? 0) !== 0);
        return;
      case 'place': {
        const entry = pending.get(message.id);
        if (!entry || sender.frameId !== 0) return;
        entry.press.click = message.click;
        entry.press.box = message.box;
        entry.place();
        return;
      }
      case 'copy':
        if (sender.frameId !== 0 || !rec.options.pages) return;
        copies.set(message.id, { captured: message.captured, frames: message.frames });
        setTimeout(() => copies.delete(message.id), 15_000);
        return;
      case 'frame-copy':
        if (!rec.options.pages) return;
        frameCopies.set(message.id, message.captured);
        setTimeout(() => frameCopies.delete(message.id), 15_000);
        return;
      case 'commit':
        return commit(message.id);
      case 'double':
        return joinDouble(message.first, message.second);
      case 'typed': {
        const known = new Set(rec.typed);
        const added = message.values.filter((v) => v.length >= 3 && !known.has(v));
        if (!added.length) return;
        rec.typed = [...rec.typed, ...added].slice(-500);
        await save();
        return broadcast();
      }
      case 'hide':
        rec.hidden = [...rec.hidden, message.part].slice(-100);
        await save();
        return broadcast();
      case 'frame':
        // An embedded page loaded: make sure it is masked too.
        return inject(tabId).catch(() => undefined);
      case 'control':
        return control(message.action);
      default:
        return;
    }
  }

  chrome.commands.onCommand.addListener((command) => {
    if (command === 'capture') void captureNow();
  });

  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status !== 'loading') return;
    void load().then(async (rec) => {
      if (!rec?.tabs.includes(tabId)) return;
      if (rec.options.follow) return; // The registered script is already there.
      // The picture we have shows the old page: right for the click that led here, not for the next.
      try {
        await inject(tabId);
      } catch {
        // Another site, and we weren't given access. The toolbar button gives it again.
        await setBlocked(true);
      }
    });
  });

  chrome.tabs.onCreated.addListener((created) => {
    void load().then(async (rec) => {
      if (!rec?.options.follow || created.id === undefined) return;
      if (created.openerTabId === undefined || !rec.tabs.includes(created.openerTabId)) return;
      rec.tabs.push(created.id);
      await save();
      // Its script may have asked before we knew this tab belongs to the recording.
      await toTab(created.id, { t: 'state', state: pageState(rec) }).catch(() => undefined);
    });
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    tabs.delete(tabId);
    void load().then(async (rec) => {
      if (!rec?.tabs.includes(tabId)) return;
      rec.tabs = rec.tabs.filter((id) => id !== tabId);
      await save();
    });
  });

  // For the browser tests, which can't press the keyboard shortcut.
  Object.assign(globalThis, { captureNow });
});
