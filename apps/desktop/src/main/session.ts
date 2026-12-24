/** One recording, from the first click to the last. Knows nothing of Electron. */
import { scrub, suggestCaption } from '@kliki/capture';
import { RECORDING_LIMITS, type RecordedAction, type RecordedStep } from '@kliki/schema';
import { randomUUID } from 'node:crypto';
import { windowExcluded } from '../shared/apps';
import {
  contains,
  hiddenParts,
  monitorAt,
  overlap,
  percent,
  windowAt,
  type Monitor,
  type OpenWindow,
  type Point,
  type Rect,
} from '../shared/geometry';
import type { CaptureOrder, Grabbed, PercentRect, Source } from '../shared/ipc';
import { t } from '../shared/text';
import type { Press, PressedElement } from './listener';
import type { Store } from './store';

/** Two presses this close together are one double click. */
const DOUBLE = { time: 500, distance: 6 };
/** Faster than this and the screen may not have been drawn again. */
const QUICK = 300;
/** Pictures are a moment old, so windows count where they were a moment ago too. */
const MOMENT = 500;

type Windows = {
  windows: (at?: number) => OpenWindow[];
  during: (from: number, to: number) => OpenWindow[][];
  element: (press: Press) => Promise<PressedElement | null>;
};
export type SessionParts = {
  id: string;
  source: Source;
  store: Store;
  listener: Windows;
  monitors: () => Monitor[];
  /** The recorder's own windows. */
  own: (w: OpenWindow) => boolean;
  excluded: readonly string[];
  contacts: boolean;
  video: boolean;
  microphone: boolean;
  /** Turns to another monitor. */
  watch: (monitor: Monitor) => Promise<void>;
  order: (order: CaptureOrder) => Promise<unknown>;
  onChange: () => void;
  now?: () => number;
};

const clamp = (n: number) => Math.min(100, Math.max(0, n));
const tidy = (r: Rect): PercentRect => {
  const x = clamp(r.x);
  const y = clamp(r.y);
  return { x, y, w: Math.min(100 - x, clamp(r.w)), h: Math.min(100 - y, clamp(r.h)) };
};

export class Session {
  count = 0;
  paused = false;
  notice: string | null = null;
  private ended = false;
  private monitor: Monitor;
  private turning: Promise<void> = Promise.resolve();
  private queue: Promise<unknown> = Promise.resolve();
  private last: (Point & { at: number; step: string; double: boolean }) | null = null;
  private pid: number | null;
  private started = 0;
  private pausedAt = 0;
  private now: () => number;

  constructor(private readonly parts: SessionParts) {
    this.now = parts.now ?? Date.now;
    const { source } = parts;
    this.pid =
      source.kind === 'window'
        ? (parts.listener.windows().find((w) => w.id === source.id)?.pid ?? null)
        : null;
    const monitor = this.findMonitor();
    if (!monitor) throw new Error('source_gone');
    this.monitor = monitor;
  }

  private findMonitor(at?: number): Monitor | null {
    const { source, listener } = this.parts;
    const monitors = this.parts.monitors();
    if (source.kind !== 'window') return monitors.find((m) => m.id === source.monitor) ?? null;
    const w = listener.windows(at).find((x) => x.id === source.id);
    return w ? monitorAt(monitors, w) : null;
  }

  /** What is recorded, as far as it is on the monitor being watched. */
  area(at?: number): Rect | null {
    const { source, listener } = this.parts;
    const all = this.monitor.area;
    if (source.kind === 'screen') return all;
    if (source.kind === 'area') {
      const { x, y, w, h } = source.area;
      return {
        x: all.x + (x / 100) * all.w,
        y: all.y + (y / 100) * all.h,
        w: (w / 100) * all.w,
        h: (h / 100) * all.h,
      };
    }
    const found = listener.windows(at).find((w) => w.id === source.id);
    return found ? overlap(found, all) : null;
  }

  async start() {
    await this.parts.watch(this.monitor);
    const area = this.area();
    if (!area) throw new Error('source_gone');
    this.started = this.now();
    if (this.parts.video) {
      await this.layout();
      await this.parts.order({
        t: 'video',
        width: Math.round(area.w),
        height: Math.round(area.h),
        microphone: this.parts.microphone,
      });
    }
  }

  /** Milliseconds recorded so far, without the pauses. */
  private time(at: number) {
    return Math.max(0, (this.paused ? this.pausedAt : at) - this.started);
  }

  /** Windows that must not be seen: private apps, and in a window's recording all other programs. */
  private hide = (w: OpenWindow): boolean => {
    if (this.parts.own(w)) return false;
    if (windowExcluded(w, this.parts.excluded)) return true;
    return this.pid !== null && w.pid !== this.pid && !w.shell;
  };

  private view(
    from: number,
    to: number,
  ): { area: Rect; crop: PercentRect; masks: PercentRect[] } | null {
    const area = this.area(to);
    if (!area || area.w < 1 || area.h < 1) return null;
    const lists = this.parts.listener.during(from, to);
    const masks = (lists.length ? lists : [this.parts.listener.windows(to)])
      .flatMap((list) => hiddenParts(list, this.hide, area))
      .map((r) => tidy(percent(r, area)));
    // The same part in several lists is still one part.
    const once = [...new Map(masks.map((m) => [JSON.stringify(m), m])).values()];
    return { area, crop: tidy(percent(area, this.monitor.area)), masks: once };
  }

  private async layout() {
    const now = this.now();
    const view = this.view(now - MOMENT, now);
    if (view) await this.parts.order({ t: 'layout', crop: view.crop, masks: view.masks });
  }

  /** Windows were opened, moved or closed. */
  windowsChanged() {
    if (this.ended) return;
    const monitor = this.findMonitor();
    if (monitor && monitor.id !== this.monitor.id) {
      this.monitor = monitor;
      this.turning = this.parts.watch(monitor).catch(() => {});
    }
    if (this.parts.video) void this.layout().catch(() => {});
  }

  private say(notice: string | null) {
    this.notice = notice;
    this.parts.onChange();
  }

  press(press: Press) {
    if (this.ended || press.button === 'middle') return;
    const windows = this.parts.listener.windows(press.at);
    const under = windowAt(windows, press);
    if (under && this.parts.own(under)) return;
    if (this.paused) return;
    const last = this.last;
    if (
      last &&
      !last.double &&
      press.button === 'left' &&
      press.at - last.at < DOUBLE.time &&
      Math.hypot(press.x - last.x, press.y - last.y) <= DOUBLE.distance * this.monitor.scale
    ) {
      last.double = true;
      this.inTurn(() => this.makeDouble(last.step));
      return;
    }
    const area = this.area(press.at);
    if (!area || !contains(area, press)) return;
    if (under && this.hide(under)) {
      this.say(t('desktop.leftOut', { app: under.app || under.title }));
      return;
    }
    this.take(press.button === 'right' ? 'right_click' : 'click', press.at, press, under?.app);
  }

  /** Saves the screen without a click. */
  capture() {
    if (this.ended || this.paused) return;
    this.take('manual', this.now(), null, undefined);
  }

  private take(action: RecordedAction, at: number, press: Press | null, app: string | undefined) {
    if (this.count >= RECORDING_LIMITS.steps) return this.say(t('extension.full'));
    const view = this.view(at - MOMENT, at);
    if (!view) return this.say(t('desktop.sourceHidden'));
    const id = randomUUID();
    const quick = !!this.last && at - this.last.at < QUICK;
    const time = this.time(at);
    const scale = this.monitor.scale;
    this.last = press ? { x: press.x, y: press.y, at, step: id, double: false } : null;
    this.count += 1;
    this.say(quick ? t('extension.tooQuick') : null);
    // Asked for at once: the page only keeps the last moments.
    const picture = this.turning.then(() =>
      this.parts.order({ t: 'grab', at, crop: view.crop, masks: view.masks }),
    ) as Promise<Grabbed>;
    const element = press ? this.parts.listener.element(press) : Promise.resolve(null);
    picture.catch(() => {});
    this.inTurn(async () => {
      const shot = await picture.catch(() => null);
      if (!shot) {
        this.count -= 1;
        this.say(t('extension.captureFailed'));
        return;
      }
      const found = await element;
      const details = this.describe(id, action, view.area, press, found, app, scale);
      details.uncertain = shot.late || quick;
      await this.parts.store.addStep(this.parts.id, { details, time, picture: 0 }, shot.png);
    });
  }

  private describe(
    id: string,
    action: RecordedAction,
    area: Rect,
    press: Press | null,
    found: PressedElement | null,
    app = '',
    scale: number,
  ): RecordedStep {
    const { contacts } = this.parts;
    const clean = (text: string, max: number) =>
      scrub(text.replace(/\s+/g, ' ').trim().slice(0, 300), { contacts }).slice(0, max);
    const label = found?.secret ? 'password' : clean(found?.name ?? '', RECORDING_LIMITS.label);
    const role = (found?.role ?? '').slice(0, RECORDING_LIMITS.role);
    const box = found && found.w > 0 && found.h > 0 ? overlap(found, area) : null;
    // macOS counts in points, the others in pixels.
    const points = process.platform === 'darwin' ? 1 : scale;
    const at = press && percent({ x: press.x, y: press.y, w: 0, h: 0 }, area);
    return {
      id,
      index: 0,
      action,
      click: at && { x: clamp(at.x), y: clamp(at.y) },
      box: box && tidy(percent(box, area)),
      label,
      role,
      // The name of the program. Titles of windows often hold names of people and files.
      pageTitle: clean(app, RECORDING_LIMITS.pageTitle),
      viewport: {
        width: Math.max(1, Math.round(area.w / points)),
        height: Math.max(1, Math.round(area.h / points)),
        scale,
      },
      caption: suggestCaption(action, label, role),
      uncertain: false,
    };
  }

  private makeDouble(step: string) {
    return this.parts.store.change(this.parts.id, (r) => {
      for (const { details: d } of r.steps)
        if (d.id === step && d.action === 'click') {
          d.action = 'double_click';
          d.caption = suggestCaption('double_click', d.label, d.role);
        }
    });
  }

  private inTurn(work: () => Promise<unknown>) {
    this.queue = this.queue.then(work).catch((error: unknown) => {
      console.error('A step could not be saved:', error);
      this.say(t('desktop.diskFailed'));
    });
  }

  undo() {
    if (this.ended || !this.count) return;
    this.count -= 1;
    this.last = null;
    this.say(null);
    this.inTurn(async () => {
      const last = (await this.parts.store.read(this.parts.id)).steps.at(-1);
      if (last) await this.parts.store.removeStep(this.parts.id, last.details.id);
    });
  }

  async pause(on: boolean) {
    if (this.ended || on === this.paused) return;
    const now = this.now();
    if (on) this.pausedAt = now;
    else this.started += now - this.pausedAt;
    this.paused = on;
    this.last = null;
    this.say(null);
    await this.parts.order({ t: 'pause', on });
  }

  /** Takes nothing more, and waits until everything is on disk. */
  async end(): Promise<number> {
    this.ended = true;
    await this.queue;
    await this.parts.order({ t: 'stop' }).catch(() => {});
    return this.count;
  }
}
