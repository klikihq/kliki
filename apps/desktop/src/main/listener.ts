/** Runs the small native program that reports mouse presses and windows. See native/README.md. */
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import type { OpenWindow } from '../shared/geometry';

const n = z.number();
const Line = z.discriminatedUnion('t', [
  z.object({ t: z.literal('ready'), names: z.boolean() }),
  z.object({ t: z.literal('failed') }),
  z.object({
    t: z.literal('press'),
    n,
    x: n,
    y: n,
    button: z.enum(['left', 'right', 'middle']),
    at: n,
  }),
  z.object({
    t: z.literal('element'),
    n,
    name: z.string(),
    role: z.string(),
    secret: z.boolean(),
    x: n,
    y: n,
    w: n,
    h: n,
  }),
  z.object({
    t: z.literal('windows'),
    at: n,
    list: z.array(
      z.object({
        id: n,
        pid: n,
        app: z.string(),
        title: z.string(),
        x: n,
        y: n,
        w: n,
        h: n,
        solid: z.boolean(),
        shell: z.boolean().default(false),
      }),
    ),
  }),
]);
type Line = z.infer<typeof Line>;
export type Press = Extract<Line, { t: 'press' }>;
export type PressedElement = Extract<Line, { t: 'element' }>;

const ELEMENT_WAIT = 600;
const HISTORY = 5000;

export class Listener {
  onPress: ((press: Press) => void) | null = null;
  onWindows: (() => void) | null = null;
  onEnd: (() => void) | null = null;
  /** The last few seconds of open windows, oldest first. */
  private history: { at: number; list: OpenWindow[] }[] = [];
  private elements = new Map<number, PressedElement>();
  private waiting = new Map<number, (found: PressedElement | null) => void>();
  private child: ChildProcess;
  private stopped = false;
  readonly ready: Promise<boolean>;

  constructor(program: string) {
    this.child = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    this.ready = new Promise((resolve) => {
      this.child.on('error', () => resolve(false));
      this.child.on('exit', () => {
        resolve(false);
        if (!this.stopped) this.onEnd?.();
      });
      createInterface({ input: this.child.stdout! }).on('line', (text) => {
        let line: Line;
        try {
          line = Line.parse(JSON.parse(text));
        } catch {
          return;
        }
        if (line.t === 'ready' || line.t === 'failed') resolve(line.t === 'ready');
        else if (line.t === 'press') this.onPress?.(line);
        else if (line.t === 'element') this.found(line);
        else {
          this.history.push({ at: line.at, list: line.list });
          while (this.history.length > 1 && this.history[1]!.at < line.at - HISTORY)
            this.history.shift();
          this.onWindows?.();
        }
      });
    });
    this.child.stdin!.on('error', () => {});
  }

  private found(element: PressedElement) {
    const waiting = this.waiting.get(element.n);
    if (waiting) waiting(element);
    else this.elements.set(element.n, element);
    if (this.elements.size > 20) this.elements.delete([...this.elements.keys()][0]!);
  }

  /** What was pressed. null if the system won't say, or not in time. */
  element(press: Press): Promise<PressedElement | null> {
    const known = this.elements.get(press.n);
    if (known) return Promise.resolve(known);
    return new Promise((resolve) => {
      const done = (found: PressedElement | null) => {
        clearTimeout(timer);
        this.waiting.delete(press.n);
        resolve(found);
      };
      const timer = setTimeout(() => done(null), ELEMENT_WAIT);
      this.waiting.set(press.n, done);
    });
  }

  /** The windows open at a moment, front to back. */
  windows(at = Date.now()): OpenWindow[] {
    return (this.history.findLast((h) => h.at <= at) ?? this.history[0])?.list ?? [];
  }

  /** Every arrangement of windows between two moments. */
  during(from: number, to: number): OpenWindow[][] {
    const start = this.history.findLastIndex((h) => h.at <= from);
    return this.history.filter((h, i) => i >= start && h.at <= to).map((h) => h.list);
  }

  /** Waits for the first list. */
  async firstWindows() {
    for (let i = 0; i < 40 && !this.history.length; i++)
      await new Promise((r) => setTimeout(r, 50));
    return this.windows();
  }

  stop() {
    this.stopped = true;
    this.child.stdin!.end();
    setTimeout(() => this.child.kill(), 1000).unref();
  }
}
