import { anthropicProvider, openaiProvider, type AiProvider } from '@kliki/ai';
import {
  openBrowser,
  Recording,
  sharedProxy,
  type Ask,
  type EndReason,
  type Exploration,
  type LogEntry,
  type PlanStep,
  type RecordedShot,
  type RecordingRequest,
  type Reply,
  type SavedSession,
} from '@kliki/autopilot';
import { FAKE_KEY, startFakeAi } from '@kliki/sample-app/fake-ai';
import { startSampleApp } from '@kliki/sample-app';

export type Step = [kind: PlanStep['kind'], text: string, value?: string, effect?: string];

export const real = process.env.RECORDING_CHECK === 'real';

export async function start(model = 'stand-in') {
  const app = await startSampleApp();
  const fake = await startFakeAi();
  const usage = { input: 0, output: 0 };
  let ai: AiProvider;
  if (real) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('Put ANTHROPIC_API_KEY in .env to run this check with a real model.');
    ai = anthropicProvider({ key, model: process.env.RECORDING_CHECK_MODEL || 'claude-opus-5-6' });
  } else {
    ai = openaiProvider({ key: FAKE_KEY, model, baseURL: fake.url, allowPrivate: true });
  }
  const effects = async () =>
    (await (await fetch(`${app.url}/__effects`)).json()) as { effect: string; detail: string }[];
  return {
    app,
    fake,
    ai,
    usage,
    effects,
    close: () => Promise.all([app.close(), fake.close()]),
  };
}
export type World = Awaited<ReturnType<typeof start>>;

export const planOf = (steps: Step[], over: Partial<PlanStep> = {}): PlanStep[] =>
  steps.map(([kind, text, value], i) => ({
    id: `s${i + 1}`,
    kind,
    text,
    value: value ?? null,
    risk: null,
    allowed: false,
    ...over,
  }));

export const request = (url: string, over: Partial<RecordingRequest> = {}): RecordingRequest => ({
  url,
  prompt: 'A demo of the sample product',
  audience: '',
  language: 'English',
  screen: 'desktop',
  maxSteps: 20,
  signIn: false,
  hideWords: [],
  ...over,
});

export type Result = {
  end: EndReason;
  asks: Ask[];
  log: LogEntry[];
  shots: RecordedShot[];
  /** The saved pages, by the id of their step. */
  pages: Map<string, { json: string; files: Map<string, Uint8Array> }>;
  /** What the last recorded screen says, fields included. */
  lastScreen: string;
  /** Without a plan: what was seen, and the sign-in for the recording that follows. */
  seen: Exploration;
  kept: SavedSession | null;
};

export async function record(
  world: World,
  options: {
    start: string;
    /** null: only look around. */
    steps: PlanStep[] | null;
    request?: Partial<RecordingRequest>;
    session?: SavedSession | null;
    allowPrivate?: boolean;
    onAsk?: (ask: Ask, recording: Recording) => Reply | Promise<Reply> | null;
    onStep?: (shot: RecordedShot, recording: Recording) => void;
    limits?: { activeMs?: number; waitMs?: number };
    enough?: () => Promise<boolean>;
  },
): Promise<Result> {
  const settings = { sandbox: process.env.BROWSER_SANDBOX === 'on' };
  const browser = await openBrowser(settings);
  const proxy = await sharedProxy(settings);
  const asks: Ask[] = [];
  const log: LogEntry[] = [];
  const shots: RecordedShot[] = [];
  const pages: Result['pages'] = new Map();
  let lastScreen = '';
  let answered: Ask | null = null;
  const recording: Recording = new Recording({
    browser,
    proxy,
    proxyUrl: `http://127.0.0.1:${proxy.port}`,
    allowPrivate: options.allowPrivate ?? true,
    ai: world.ai,
    request: request(
      options.start.startsWith('http') ? options.start : world.app.url + options.start,
      options.request,
    ),
    plan: options.steps && { title: 'Test', steps: options.steps, endText: '' },
    session: options.session ?? null,
    limits: options.limits,
    enough: options.enough,
    hooks: {
      onStep: async (shot) => {
        shots.push(shot);
        const page = browser.contexts()[0]?.pages().at(-1);
        lastScreen =
          (await page?.evaluate(() =>
            [
              document.body.innerText,
              ...[...document.querySelectorAll('input,textarea')].map(
                (e) => (e as HTMLInputElement).value,
              ),
            ].join('\n'),
          )) ?? '';
        options.onStep?.(shot, recording);
      },
      onPage: async (id, page) => void pages.set(id, page),
      onLog: (entry) => log.push(entry),
      onUsage: (usage) => {
        world.usage.input += usage.input;
        world.usage.output += usage.output;
      },
      onChange: () => {
        const { ask } = recording;
        if (!ask || ask === answered) return;
        answered = ask;
        asks.push(ask);
        // Not during the change itself: the recording is still getting ready to wait.
        setTimeout(() => {
          void (async () => {
            const reply = options.onAsk
              ? await options.onAsk(ask, recording)
              : ({ do: 'skip' } as const);
            if (reply) recording.reply(reply);
          })();
        }, 20);
      },
    },
  });
  try {
    const end = await recording.run();
    return { end, asks, log, shots, pages, lastScreen, seen: recording.seen, kept: recording.kept };
  } finally {
    await browser.close();
  }
}
