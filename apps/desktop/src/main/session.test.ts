import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Monitor, OpenWindow } from '../shared/geometry';
import type { CaptureOrder, Source } from '../shared/ipc';
import type { Press, PressedElement } from './listener';
import { Session, type SessionParts } from './session';
import { Store } from './store';

const png = new Uint8Array([0x89, 0x50, 1, 2, 3, 4, 5, 6, 7]);
const left: Monitor = { id: '1', area: { x: 0, y: 0, w: 1000, h: 500 }, scale: 1 };
const right: Monitor = { id: '2', area: { x: 1000, y: 0, w: 2000, h: 1000 }, scale: 2 };
const win = (id: number, app: string, x: number, more: Partial<OpenWindow> = {}): OpenWindow => ({
  id,
  pid: id,
  app,
  title: `${app} of ada@example.com`,
  x,
  y: 100,
  w: 400,
  h: 200,
  solid: true,
  ...more,
});

let root = '';
let store: Store;
let id = '';
let windows: OpenWindow[] = [];
let element: Partial<PressedElement> | null = null;
let orders: CaptureOrder[] = [];
let watched: string[] = [];
let clock = 0;
let late = false;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'recordings-'));
  store = new Store(root);
  id = randomUUID();
  windows = [];
  element = null;
  orders = [];
  watched = [];
  clock = 1_000_000;
  late = false;
  await store.create({
    id,
    remote: randomUUID(),
    uploading: false,
    workspaceId: randomUUID(),
    createdAt: clock,
    steps: [],
    video: false,
    url: null,
  });
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function begin(source: Source, more: Partial<SessionParts> = {}) {
  const session = new Session({
    id,
    source,
    store,
    listener: {
      windows: () => windows,
      during: () => [windows],
      element: (press) =>
        Promise.resolve(
          element && {
            t: 'element',
            n: press.n,
            name: '',
            role: '',
            secret: false,
            x: 0,
            y: 0,
            w: 0,
            h: 0,
            ...element,
          },
        ),
    },
    monitors: () => [left, right],
    own: (w) => w.app === 'Recorder',
    excluded: ['Slack'],
    contacts: true,
    video: false,
    microphone: false,
    watch: async (m) => void watched.push(m.id),
    order: async (order) => {
      orders.push(order);
      return order.t === 'grab' ? { png, width: 10, height: 10, late } : undefined;
    },
    onChange: () => {},
    now: () => clock,
    ...more,
  });
  await session.start();
  return session;
}
let presses = 0;
const press = (x: number, y: number, more: Partial<Press> = {}): Press => {
  clock += 1000;
  return { t: 'press', n: ++presses, x, y, button: 'left', at: clock, ...more };
};
const steps = async () => (await store.read(id)).steps.map((s) => s.details);
const screen: Source = { kind: 'screen', monitor: '1' };

describe('a recording', () => {
  it('saves each click with its place, name and caption, and asks for the picture before it', async () => {
    windows = [win(5, 'Notes', 100)];
    const session = await begin(screen);
    element = { name: 'Save\n draft', role: 'button', x: 200, y: 100, w: 100, h: 50 };
    session.press(press(250, 125));
    element = null;
    session.press(press(500, 250, { button: 'right' }));
    expect(await session.end()).toBe(2);
    expect(await steps()).toMatchObject([
      {
        action: 'click',
        click: { x: 25, y: 25 },
        box: { x: 20, y: 20, w: 10, h: 10 },
        label: 'Save draft',
        role: 'button',
        caption: 'Click Save draft.',
        // Not the window's title, which has someone's address in it.
        pageTitle: 'Notes',
        uncertain: false,
      },
      { action: 'right_click', caption: 'Right-click here.', box: null },
    ]);
    expect(orders.filter((o) => o.t === 'grab')).toHaveLength(2);
  });

  it('measures on the monitor that is recorded, whatever its scaling', async () => {
    const session = await begin({ kind: 'screen', monitor: '2' });
    session.press(press(2000, 500));
    session.press(press(500, 250)); // on the other monitor
    await session.end();
    expect(await steps()).toMatchObject([{ click: { x: 50, y: 50 }, viewport: { scale: 2 } }]);
  });

  it('follows a window to another monitor', async () => {
    windows = [win(5, 'Notes', 100)];
    const session = await begin({ kind: 'window', id: 5 });
    session.press(press(300, 200));
    windows = [win(5, 'Notes', 1500)];
    session.windowsChanged();
    session.press(press(1700, 200));
    await session.end();
    expect(watched).toEqual(['1', '2']);
    expect((await steps()).map((s) => s.click)).toEqual([
      { x: 50, y: 50 },
      { x: 50, y: 50 },
    ]);
    expect(orders.filter((o) => o.t === 'grab').map((o) => o.crop.x)).toEqual([10, 25]);
  });

  it('turns two quick presses into a double click, and keeps slower ones apart', async () => {
    const session = await begin(screen);
    const one = press(100, 100);
    session.press(one);
    session.press({ ...one, n: 900, at: one.at + 200, x: 102 });
    session.press(press(100, 100));
    await session.end();
    expect((await steps()).map((s) => s.action)).toEqual(['double_click', 'click']);
    expect(session.count).toBe(2);
  });

  it('marks pictures that may not fit', async () => {
    const session = await begin(screen);
    const one = press(100, 100);
    session.press(one);
    session.press({ ...one, n: 901, at: one.at + 200, x: 700 });
    await vi.waitFor(async () => expect(await steps()).toHaveLength(2));
    late = true;
    session.press(press(300, 100));
    await session.end();
    expect((await steps()).map((s) => s.uncertain)).toEqual([false, true, true]);
  });

  it('pauses, undoes, and takes the screen without a click', async () => {
    const session = await begin(screen);
    session.press(press(100, 100));
    await session.pause(true);
    session.press(press(200, 100));
    session.capture();
    await session.pause(false);
    session.capture();
    session.press(press(300, 100));
    session.undo();
    expect(await session.end()).toBe(2);
    expect(await steps()).toMatchObject([
      { action: 'click' },
      { action: 'manual', click: null, caption: '' },
    ]);
    // The undone picture is gone from the disk as well.
    expect((await readdir(store.folder(id))).filter((f) => f.endsWith('.png'))).toHaveLength(2);
  });

  it('counts the time without the pauses', async () => {
    const session = await begin(screen);
    session.press(press(100, 100));
    await session.pause(true);
    clock += 60_000;
    await session.pause(false);
    session.press(press(300, 100));
    await session.end();
    expect((await store.read(id)).steps.map((s) => s.time)).toEqual([1000, 2000]);
  });
});

const masks = (order: CaptureOrder) =>
  order.t === 'grab' &&
  order.masks.map((m) =>
    Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
  );

describe('what is left out', () => {
  it('ignores clicks in private apps and in the recorder, and covers private apps', async () => {
    windows = [win(9, 'Recorder', 700), win(6, 'Slack', 0), win(5, 'Notes', 200)];
    const session = await begin(screen);
    session.press(press(800, 200));
    session.press(press(50, 200));
    expect(session.notice).toContain('Slack');
    session.press(press(500, 200));
    await session.end();
    expect(await steps()).toHaveLength(1);
    const grab = orders.find((o) => o.t === 'grab')!;
    expect(masks(grab)).toEqual([{ x: 0, y: 19.8, w: 40.1, h: 40.4 }]);
  });

  it('covers other programs in front of a window, but not its own menus', async () => {
    windows = [
      win(7, 'Mail list', 0),
      win(8, 'Notes', 300, { pid: 5, solid: false }),
      win(9, 'Chat bubble', 550, { solid: false }),
      win(10, 'Menu bar', 0, { solid: false, shell: true, w: 1000 }),
      win(5, 'Notes', 200),
    ];
    const session = await begin({ kind: 'window', id: 5 });
    session.press(press(350, 200)); // under the other program
    session.press(press(450, 200)); // in the menu
    await session.end();
    expect(await steps()).toHaveLength(1);
    const grab = orders.find((o) => o.t === 'grab')!;
    // The bubble is see-through, and still not for the picture.
    expect(masks(grab)).toEqual([
      { x: 0, y: 0, w: 50.25, h: 100 },
      { x: 87.25, y: 0, w: 12.75, h: 100 },
    ]);
  });

  it('hides addresses and numbers in names, and says nothing about password fields', async () => {
    const session = await begin(screen);
    element = { name: 'Write to ada@example.com', role: 'button', x: 1, y: 1, w: 9, h: 9 };
    session.press(press(100, 100));
    element = { name: 'hunter2', role: 'textbox', secret: true, x: 1, y: 1, w: 9, h: 9 };
    session.press(press(300, 100));
    await session.end();
    const all = JSON.stringify(await steps());
    expect(all).not.toContain('ada@');
    expect(all).not.toContain('hunter2');
    expect((await steps())[1]?.caption).toBe('Click the password field.');
  });
});

describe('recordings on disk', () => {
  it('are all there after a crash, and a half-written one harms nothing', async () => {
    const session = await begin(screen);
    session.press(press(100, 100));
    await vi.waitFor(async () => expect(await steps()).toHaveLength(1));
    await writeFile(join(root, 'something-else'), 'x');
    // A new start of the program.
    expect(await new Store(root).list()).toMatchObject([{ id, steps: 1, url: null }]);
  });

  it('refuses names that lead elsewhere', () => {
    for (const bad of ['../x', '..', 'a/b', ''])
      expect(() => store.picture(id, bad), bad).toThrow();
    expect(() => store.folder('../..')).toThrow();
  });
});
