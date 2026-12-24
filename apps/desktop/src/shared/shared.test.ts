import { describe, expect, it } from 'vitest';
import { isExcluded, privateApps, windowExcluded } from './apps';
import {
  hiddenParts,
  monitorAt,
  monitorOf,
  overlap,
  percent,
  windowAt,
  type OpenWindow,
  type Rect,
} from './geometry';
import { placeControl } from './place';

const win = (id: number, x: number, y: number, w: number, h: number, more = {}): OpenWindow => ({
  id,
  pid: id,
  app: `App ${id}`,
  title: '',
  solid: true,
  x,
  y,
  w,
  h,
  ...more,
});

describe('several monitors with different scaling', () => {
  // A 4K monitor at 200% with a small one at 100% to its right, as Windows reports them.
  const big = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    nativeOrigin: { x: 0, y: 0 },
    scaleFactor: 2,
  };
  const small = {
    id: 2,
    bounds: { x: 1920, y: 0, width: 1280, height: 1024 },
    nativeOrigin: { x: 3840, y: 0 },
    scaleFactor: 1,
  };
  const monitors = [big, small].map((s) => monitorOf(s, 'win32'));

  it('knows where each one is, in pixels', () => {
    expect(monitors.map((m) => m.area)).toEqual([
      { x: 0, y: 0, w: 3840, h: 2160 },
      { x: 3840, y: 0, w: 1280, h: 1024 },
    ]);
  });

  it('puts the same place on both at the same percentage', () => {
    for (const m of monitors) {
      const middle = { x: m.area.x + m.area.w / 2, y: m.area.y + m.area.h / 4, w: 0, h: 0 };
      expect(percent(middle, m.area)).toMatchObject({ x: 50, y: 25 });
    }
  });

  it('follows a window to the monitor that shows most of it', () => {
    expect(monitorAt(monitors, win(1, 3500, 0, 600, 400))?.id).toBe('1');
    expect(monitorAt(monitors, win(1, 3700, 0, 600, 400))?.id).toBe('2');
    expect(monitorAt(monitors, win(1, 9000, 0, 600, 400))).toBeNull();
  });

  it('uses points on macOS, also left of the main monitor', () => {
    const left = { id: 3, bounds: { x: -1440, y: 100, width: 1440, height: 900 }, scaleFactor: 2 };
    expect(monitorOf(left, 'darwin').area).toEqual({ x: -1440, y: 100, w: 1440, h: 900 });
  });
});

describe('windows that stay out of the picture', () => {
  const area: Rect = { x: 0, y: 0, w: 1000, h: 800 };
  const secret = (w: OpenWindow) => w.app === 'Secret';
  const covered = (parts: Rect[], x: number, y: number) =>
    parts.some((p) => x >= p.x && y >= p.y && x < p.x + p.w && y < p.y + p.h);

  it('covers what can be seen of them and nothing else', () => {
    const windows = [win(1, 200, 100, 300, 300), win(2, 100, 50, 600, 500, { app: 'Secret' })];
    const parts = hiddenParts(windows, secret, area);
    for (let x = 5; x < 1000; x += 10)
      for (let y = 5; y < 800; y += 10) {
        const seen =
          x >= 100 &&
          x < 700 &&
          y >= 50 &&
          y < 550 &&
          !(x >= 200 && x < 500 && y >= 100 && y < 400);
        expect(covered(parts, x, y), `${x},${y}`).toBe(seen);
      }
  });

  it('covers them behind see-through windows, and not behind solid ones', () => {
    const hidden = win(2, 100, 100, 200, 200, { app: 'Secret' });
    expect(hiddenParts([win(1, 0, 0, 1000, 800), hidden], secret, area)).toEqual([]);
    expect(
      hiddenParts([win(1, 0, 0, 1000, 800, { solid: false }), hidden], secret, area),
    ).toHaveLength(1);
    expect(hiddenParts([{ ...hidden, x: 5000 }], secret, area)).toEqual([]);
  });

  it('finds the front window under the pointer', () => {
    const windows = [win(1, 0, 0, 100, 100), win(2, 0, 0, 500, 500)];
    expect(windowAt(windows, { x: 50, y: 50 })?.id).toBe(1);
    expect(windowAt(windows, { x: 150, y: 50 })?.id).toBe(2);
    expect(windowAt(windows, { x: 900, y: 50 })).toBeUndefined();
  });

  it('recognises programs whatever their version, and store apps by their title', () => {
    for (const name of ['1Password', '1password 8', 'KeePassXC', 'Slack.exe', 'WhatsApp Beta'])
      expect(isExcluded(name, privateApps), name).toBe(true);
    for (const name of ['', 'Mailchimp', 'Notes', 'Signalling Tool'])
      expect(isExcluded(name, privateApps), name).toBe(false);
    expect(windowExcluded({ app: 'Application Frame Host', title: 'WhatsApp' }, privateApps)).toBe(
      true,
    );
    expect(windowExcluded({ app: 'Notes', title: 'WhatsApp' }, privateApps)).toBe(false);
  });
});

describe('the control', () => {
  const size = { w: 460, h: 56 };
  const desk = (x: number, main = true) => ({ work: { x, y: 0, w: 1920, h: 1040 }, main });
  it.each<[string, Rect, ReturnType<typeof desk>[], boolean]>([
    ['below a window', { x: 100, y: 100, w: 800, h: 600 }, [desk(0)], true],
    ['above one at the bottom', { x: 100, y: 200, w: 800, h: 840 }, [desk(0)], true],
    ['beside a tall one', { x: 0, y: 0, w: 1000, h: 1040 }, [desk(0)], true],
    ['on the other monitor', { x: 0, y: 0, w: 1920, h: 1080 }, [desk(0), desk(1920, false)], true],
    ['nowhere on a single one', { x: 0, y: 0, w: 1920, h: 1080 }, [desk(0)], false],
  ])('is %s', (_, target, desks, found) => {
    const at = placeControl(target, desks, size, false);
    expect(at !== null).toBe(found);
    if (at) {
      expect(overlap({ ...at, ...size }, target)).toBeNull();
      expect(desks.some((d) => overlap({ ...at, ...size }, d.work)?.w === size.w)).toBe(true);
    }
  });
  it('can be anywhere when the system leaves it out by itself', () => {
    expect(placeControl({ x: 0, y: 0, w: 1920, h: 1080 }, [desk(0)], size, true)).toEqual({
      x: 730,
      y: 972,
    });
  });
});
