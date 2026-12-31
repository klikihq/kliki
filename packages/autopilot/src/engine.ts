/**
 * Carries out an approved plan in a browser and records each step. Without a plan it
 * looks around first, so that one can be made from what the product really has: then
 * nothing is typed, saved, sent or recorded.
 *
 * What the engine guarantees, whatever the AI or the page says:
 * - only the plan's own text is ever typed;
 * - passwords, codes and card details are never typed;
 * - anything that sends, buys, pays, deletes, invites, publishes or changes
 *   settings waits for the person, unless they allowed exactly that step;
 * - it stays on the sites the person approved;
 * - pictures are masked before they are stored or sent to the AI;
 * - a step is recorded only after the page showed that it worked.
 */
import { randomUUID } from 'node:crypto';
import { AiError, type AiErrorCode, type AiProvider, type Answer, type Usage } from '@kliki/ai';
import { hotspotFor, scrub, suggestCaption } from '@kliki/capture';
import { RECORDING_LIMITS, type RecordedStep } from '@kliki/schema';
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Dialog,
  ElementHandle,
  Locator,
  Page,
} from 'playwright-core';
import type { GuardProxy, ProxyPass } from '@kliki/netguard/proxy';
import type { Prepared } from '@kliki/page/prepare';
import { copyPage, fileFetcher, prepareCopy, type PageCopy } from './copy';
import { judge, mayLook, neverTyped, riskInText, wouldChange } from './guard';
import { LiveScreen } from './live';
import {
  atPoint,
  brief,
  byRef,
  CantMask,
  maskedShot,
  readFacts,
  readPage,
  restingPlace,
  samePlace,
  selectorAt,
  settle,
  wallOn,
  type Box,
  type Named,
  type Shot,
  type View,
} from './page';
import {
  EXPLORE_LIMITS,
  PLAN_LIMITS,
  screens,
  start,
  type Exploration,
  type PlanStep,
  type RecordingPlan,
  type RecordingRequest,
  type Risk,
} from './plan';
import { askForCheck, askForChoice, askForLook, askForPart, sameText } from './questions';

export type SavedSession = Exclude<BrowserContextOptions['storageState'], string | undefined>;

/** Something only the person can answer. */
export type Ask =
  | { kind: 'sign_in' }
  | { kind: 'captcha' }
  | { kind: 'risk'; risk: Risk; label: string }
  | { kind: 'payment' }
  | { kind: 'site'; host: string }
  | { kind: 'dialog'; message: string }
  | { kind: 'stuck'; step: string; expected: string; found: string };

/** `continue`: go on from the page as it is now. `skip`: leave this step out. */
export type Reply =
  | { do: 'allow' }
  | { do: 'deny' }
  | { do: 'continue' }
  | { do: 'skip' }
  | { do: 'retry'; text?: string };

export type LogEntry = {
  code:
    | 'opened'
    | 'clicked'
    | 'typed'
    | 'chose'
    | 'shown'
    | 'pointed_out'
    | 'same_screen'
    | 'by_hand'
    | 'already_done'
    | 'retrying'
    | 'not_worked'
    | 'asked'
    | 'answered'
    | 'skipped'
    | 'site_blocked'
    | 'address_blocked'
    | 'delete_blocked'
    | 'change_blocked'
    | 'looked'
    | 'left_alone'
    | 'new_tab'
    | 'message'
    | 'hidden'
    | 'took_over'
    | 'resumed'
    | 'paused'
    | 'finished'
    | 'stopped';
  /** Short, masked details: a label, a host, a kind of risk. Never typed text. */
  detail?: string;
};

export type Mode = 'starting' | 'running' | 'paused' | 'waiting' | 'takeover' | 'ended';
export type EndReason =
  | 'finished'
  | 'stopped'
  | 'time_limit'
  | 'step_limit'
  | 'cost_limit'
  | 'waited_too_long'
  /** Why the AI could not go on. */
  | `ai_${AiErrorCode}`
  /** The same without a reason, in recordings from before 0.8.1. */
  | 'ai_failed'
  | 'cant_mask'
  | 'cant_open'
  | 'browser_lost'
  /** Something that isn't the page's fault, such as a full disk. */
  | 'failed';

export type RecordedShot = {
  step: RecordedStep;
  image: Buffer;
  /** Which plan step it belongs to, and which picture of that step. Used by "Record again". */
  planKey: string;
};

/** A step on its way. The page goes separately, because fetching what it shows takes a while. */
type Draft = Omit<RecordedShot, 'planKey'> & { copy?: PageCopy | null };

/** Lit up, more than this much of the screen points at nothing. In percent of it. */
const MAX_PART = 60;

/** How long a finished recording waits for the pictures and fonts of its pages. */
const COPIES_MS = 45_000;

export type EngineHooks = {
  onStep: (shot: RecordedShot) => Promise<void>;
  /** The page of a step that was handed over before, to be stored beside its picture. */
  onPage?: (stepId: string, page: Prepared) => Promise<void>;
  onLog: (entry: LogEntry) => void;
  onChange: () => void;
  /** Called with what each question cost. */
  onUsage?: (usage: Usage) => void;
};

/** Thrown by the AI handed in when the money is used up. Ends the recording. */
export class CostLimit extends Error {
  constructor(message = 'cost_limit') {
    super(message);
    this.name = 'CostLimit';
  }
}

class Ended extends Error {
  constructor(public readonly reason: EndReason) {
    super(reason);
  }
}
/** The step can't be done as asked. Retried once, then the person is asked. */
class Problem extends Error {
  constructor(
    public readonly expected: string,
    public readonly found: string,
    /** Never try again by itself: it may have had an effect. */
    public readonly final = false,
  ) {
    super(found);
  }
}
class Skipped extends Error {}

export type UserInput =
  | { type: 'click'; x: number; y: number; double?: boolean }
  | { type: 'hide'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { type: 'text'; text: string }
  | { type: 'key'; key: string }
  | { type: 'back' };

const KEYS = new Set([
  'Enter',
  'Tab',
  'Shift+Tab',
  'Backspace',
  'Delete',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Control+a',
]);

const MAX_ACTIONS_PER_STEP = 5;
const MASKED = { contacts: true } as const;

type Target = {
  locator: Locator | ElementHandle<Element>;
  facts: Named;
};

export class Recording {
  mode: Mode = 'starting';
  ask: Ask | null = null;
  /** Which question `ask` is. The same question asked again gets a new number. */
  askId = 0;
  /** The AI is working on an answer. */
  thinking = false;
  /** For the person only. Not masked, not stored. */
  readonly live: LiveScreen;
  endReason: EndReason | null = null;
  /** Position in the plan, from 0. */
  current = 0;
  recorded = 0;
  /** What was seen while looking around. */
  readonly seen: Exploration = { pages: [], notes: [] };
  /** The sign-in, for the recording that follows. Never stored by this class. */
  kept: SavedSession | null = null;
  /** The person signed in by hand. */
  signedIn = false;
  /** A button was just pressed while looking around. */
  private pressing = false;

  private context!: BrowserContext;
  private pages: Page[] = [];
  private pass: ProxyPass | null = null;
  private readonly sites: Set<string>;
  private readonly steps: PlanStep[];
  private readonly stopper = new AbortController();
  private asks = 0;
  private answer: ((reply: Reply) => void) | null = null;
  private wake: (() => void) | null = null;
  private pauseAsked = false;
  private takeoverAsked = false;
  private index = 0;
  private counts = new Map<string, number>();
  private readonly doneNotes: string[] = [];
  /** What the person typed by hand. In memory only, so it can be hidden in pictures. */
  private readonly typedByHand = new Set<string>();
  private readonly hiddenParts: { origin: string; selector: string }[] = [];
  private readonly passedWalls = new Set<string>();
  private activeMs = 0;
  private activeSince: number | null = null;
  /** The approved risk that may happen right now, if any. */
  private allowedNow: Risk | null = null;
  private inputQueue: Promise<unknown> = Promise.resolve();
  /** The screen of the last step, if it was only shown, and what was pointed out on it. */
  private shown: { view: View; parts: Map<string, string> } | null = null;
  /** The page's own message box, while someone decides. The page stands still until then. */
  private box: Promise<boolean> | null = null;

  constructor(
    private readonly options: {
      browser: Browser;
      proxy: GuardProxy;
      /** How the browser reaches the proxy, such as http://127.0.0.1:4000. */
      proxyUrl: string;
      allowPrivate: boolean;
      ai: AiProvider;
      request: RecordingRequest;
      /** null: only look around. */
      plan: RecordingPlan | null;
      /** Other sites the person allowed while looking around. */
      sites?: string[];
      /** Asked before each look: whether that was enough, such as for the money. */
      enough?: () => Promise<boolean>;
      session: SavedSession | null;
      hooks: EngineHooks;
      /** For tests. */
      limits?: { activeMs?: number; waitMs?: number };
    },
  ) {
    this.sites = new Set([new URL(options.request.url).host, ...(options.sites ?? [])]);
    this.steps = (options.plan?.steps ?? []).map((step) => ({ ...step }));
    this.live = new LiveScreen(screens[options.request.screen]);
  }

  private copies: Promise<void> = Promise.resolve();
  /** What the page showed after the last click, in words for viewers. */
  private shows = '';
  private fetchBytes: ReturnType<typeof fileFetcher> | null = null;

  private get exploring() {
    return !this.options.plan;
  }
  get allowedSites() {
    return [...this.sites];
  }
  private get page(): Page {
    const page = this.pages.at(-1);
    if (!page) throw new Ended('browser_lost');
    return page;
  }
  private get mask() {
    return {
      words: [...this.options.request.hideWords, ...this.typedByHand],
      parts: this.hiddenParts,
    };
  }
  private get known() {
    return this.steps.flatMap((s) => (s.value ? [s.value] : []));
  }
  private clean(text: string, max = 200) {
    const plain = scrub(text, { ...MASKED, typed: this.mask.words }).replace(/\s+/g, ' ');
    return start(plain.trim(), max);
  }
  private log(code: LogEntry['code'], detail?: string) {
    // Host names are shown as they are; an IP address looks like a phone number to the mask.
    const host = [
      'opened',
      'site_blocked',
      'address_blocked',
      'delete_blocked',
      'change_blocked',
    ].includes(code);
    this.options.hooks.onLog({ code, detail: host ? detail : detail && this.clean(detail) });
  }

  // -------------------------------------------------------------------------
  // The run
  // -------------------------------------------------------------------------

  /** Runs to the end. Never throws: the outcome is in `endReason`. */
  async run(): Promise<EndReason> {
    let reason: EndReason;
    try {
      await this.open();
      if (this.options.request.signIn && !this.options.session) await this.signInByHand();
      if (this.exploring) {
        await this.explore();
        this.kept = await this.session();
      }
      for (this.current = 0; this.current < this.steps.length; this.current++) {
        this.options.hooks.onChange();
        await this.doStep(this.steps[this.current]!);
      }
      // The last picture shows the result, not the button before it.
      if (!this.shown && this.recorded)
        await this.show({
          id: 'end',
          text: this.shows || this.options.plan?.endText || '',
          kind: 'show',
          value: null,
          risk: null,
          allowed: false,
        });
      reason = 'finished';
    } catch (error) {
      reason = this.reasonFor(error);
    }
    this.pauseClock();
    // Pictures and fonts of the last pages may still be on their way.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.copies,
      new Promise((resolve) => {
        timer = setTimeout(resolve, reason === 'browser_lost' ? 0 : COPIES_MS);
      }),
    ]);
    clearTimeout(timer);
    this.mode = 'ended';
    this.ask = null;
    this.endReason = reason;
    this.log(reason === 'finished' ? 'finished' : 'stopped', reason);
    this.pass?.close();
    this.live.follow(null);
    await this.context?.close().catch(() => undefined);
    this.options.hooks.onChange();
    return reason;
  }

  private reasonFor(error: unknown): EndReason {
    if (this.stopper.signal.aborted) return 'stopped';
    if (error instanceof Ended) return error.reason;
    if (error instanceof CostLimit) return 'cost_limit';
    if (error instanceof AiError) return `ai_${error.code}`;
    if (error instanceof CantMask) return 'cant_mask';
    if (!this.options.browser.isConnected()) return 'browser_lost';
    console.error(
      'Prompt recording:',
      error instanceof Error ? error.message.split('\n')[0] : error,
    );
    return 'browser_lost';
  }

  private async open() {
    const { request, proxy } = this.options;
    const screen = screens[request.screen];
    this.pass = proxy.open({
      allowPrivate: this.options.allowPrivate,
      onBlocked: (host, reason) => {
        if (reason === 'private_address') this.log('address_blocked', host);
        this.blocked.add(host);
      },
    });
    this.context = await this.options.browser.newContext({
      viewport: { width: screen.width, height: screen.height },
      deviceScaleFactor: 2,
      isMobile: screen.mobile,
      hasTouch: screen.mobile,
      acceptDownloads: false,
      serviceWorkers: 'block',
      permissions: [],
      proxy: {
        server: this.options.proxyUrl,
        username: this.pass.username,
        password: this.pass.password,
      },
      storageState: this.options.session ?? undefined,
    });
    this.context.setDefaultTimeout(10_000);
    await this.context.route('**/*', async (route) => {
      const req = route.request();
      if (this.mode !== 'takeover') {
        const page = this.pages.at(-1);
        if (
          req.isNavigationRequest() &&
          page &&
          req.frame() === page.mainFrame() &&
          !this.onSite(req.url())
        ) {
          this.offSite = new URL(req.url()).host;
          this.log('site_blocked', this.offSite);
          // "Nothing to show": the browser stays on the page it was on.
          return route.fulfill({ status: 204 });
        }
        if (
          this.exploring &&
          wouldChange(
            { method: req.method(), url: req.url(), body: req.postData() },
            this.pressing || req.isNavigationRequest(),
          )
        ) {
          this.log('change_blocked', new URL(req.url()).host);
          return route.abort('blockedbyclient');
        }
        if (req.method() === 'DELETE' && this.allowedNow !== 'delete') {
          this.log('delete_blocked', new URL(req.url()).host);
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    });
    this.context.on('page', (page) => this.addPage(page));
    await this.context.newPage();
    this.startClock();
    this.setMode('running');
    try {
      await this.page.goto(request.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    } catch {
      if (!this.offSite) throw new Ended('cant_open');
    }
    if (this.blocked.has(new URL(request.url).hostname)) throw new Ended('cant_open');
    await settle(this.page);
    await this.stayOnSite();
    this.log('opened', new URL(request.url).host);
  }

  private offSite: string | null = null;
  /** Hosts the proxy refused. Their pages are empty, not real. */
  private readonly blocked = new Set<string>();

  private onSite(address: string): boolean {
    if (address === 'about:blank' || address.startsWith('blob:') || address.startsWith('data:'))
      return true;
    try {
      return this.sites.has(new URL(address).host);
    } catch {
      return false;
    }
  }

  private addPage(page: Page) {
    this.pages.push(page);
    this.live.follow(page);
    if (this.pages.length > 1) this.log('new_tab');
    page.on('close', () => {
      this.pages = this.pages.filter((p) => p !== page);
      this.live.follow(this.pages.at(-1) ?? null);
    });
    page.on('dialog', (dialog) => void this.handleDialog(dialog));
  }

  /** The page's own message boxes. Yes-or-no ones are for the person. */
  private async handleDialog(dialog: Dialog) {
    const message = this.clean(dialog.message());
    this.log('message', message);
    if (dialog.type() === 'alert' || dialog.type() === 'beforeunload')
      return dialog.accept().catch(() => undefined);
    // Nobody approved anything yet, so the answer is no.
    if (this.exploring) return dialog.dismiss().catch(() => undefined);
    const risk = riskInText(dialog.message());
    if (dialog.type() === 'confirm' && risk && risk === this.allowedNow)
      return dialog.accept().catch(() => undefined);
    this.box = (async () => {
      try {
        const reply = await this.askPerson({ kind: 'dialog', message });
        const yes = reply.do === 'allow';
        await (yes ? dialog.accept() : dialog.dismiss());
        return yes;
      } catch {
        await dialog.dismiss().catch(() => undefined);
        return false;
      }
    })();
    await this.box;
  }

  // -------------------------------------------------------------------------
  // Looking around
  // -------------------------------------------------------------------------

  private async signInByHand() {
    const reply = await this.askPerson({ kind: 'sign_in' });
    if (reply.do !== 'continue') return;
    this.signedIn = true;
    if (!this.exploring) return;
    // The recording starts at this address, so that is the page to see first.
    await this.page
      .goto(this.options.request.url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      .catch(() => undefined);
  }

  /** Opens the pages the demo is about, one at a time, and keeps what they say. */
  private async explore() {
    const { request, ai } = this.options;
    const { pages, notes } = this.seen;
    const known = new Set<string>();
    const trail: string[] = [];
    let via = 'the start page';
    let problem: string | null = null;
    let failed = 0;
    let signInAsked = 0;
    const step: PlanStep = {
      id: 'look',
      text: 'Look around',
      kind: 'click',
      value: null,
      risk: null,
      allowed: false,
    };
    for (let left = EXPLORE_LIMITS.looks; left > 0 && failed < 4; left--) {
      try {
        await this.ready();
        const view = await this.look();
        const text = brief(view, EXPLORE_LIMITS.pageText);
        const path = new URL(view.url).pathname;
        if (!known.has(path + text)) {
          known.add(path + text);
          pages.push({ path, title: view.title, via, text });
          this.log('looked', view.title || path);
          this.options.hooks.onChange();
        }
        if (await this.options.enough?.()) return;
        // The outline is enough when a busy page can't be masked for a picture.
        const shot = await this.shot().catch((error: unknown) => {
          if (error instanceof CantMask) return null;
          throw error;
        });
        const choice = await this.paid(
          askForLook(
            ai,
            { request, view, jpeg: shot?.jpeg ?? null, trail: trail.slice(-20), left, problem },
            this.stopper.signal,
          ),
        );
        await this.gate();
        problem = null;
        if (choice.note) notes.push(this.clean(choice.note, 300));
        if (choice.action === 'enough') return;
        if (choice.action === 'sign_in') {
          if (signInAsked++) {
            problem = 'The person was asked already. Go on with what is there.';
            continue;
          }
          await this.signInByHand();
          via = 'signing in';
          trail.push('signed in');
          continue;
        }
        if (choice.action === 'back') {
          await this.page.goBack({ timeout: 10_000 }).catch(() => undefined);
          via = 'going back';
          trail.push(via);
          continue;
        }
        const pressed = await this.openPart(choice.ref, view);
        via = `pressing ${pressed}`;
        trail.push(pressed);
      } catch (error) {
        // The person passed over a sign-in: go on with what can be seen without.
        if (error instanceof Skipped) continue;
        // Out of time, but there is something to make a plan from.
        if (error instanceof Ended && error.reason === 'time_limit' && pages.length) return;
        problem = this.asProblem(error, step).found;
        // Remembered, so that it isn't tried over and over.
        trail.push(problem);
        failed++;
      }
    }
  }

  /** Presses one thing that only opens something. Returns what it was. */
  private async openPart(ref: string | null, view: View): Promise<string> {
    const { locator, facts } = await this.find({ ref, x: null, y: null }, view);
    const what = `${facts.role || 'part'} "${this.clean(facts.label, 80)}"`;
    if (!mayLook(facts)) {
      this.log('left_alone', facts.label || facts.role);
      throw new Problem('', `${what} was left alone: it could change something. Pick another way.`);
    }
    this.offSite = null;
    this.pressing = !facts.link && facts.role !== 'tab';
    try {
      await (locator as Locator).click({ timeout: 8000 });
      await settle(this.page);
    } finally {
      this.pressing = false;
    }
    // Many products have their app on a second address of the same name. Others are elsewhere.
    const host = this.offSite as string | null;
    if (host && !this.sameOwner(host)) {
      this.offSite = null;
      throw new Problem('', `${what} leads to another site, ${host}, which is not part of this.`);
    }
    await this.stayOnSite();
    const after = await this.look();
    if (sameText(view, after)) throw new Problem('', `${what} opened nothing.`);
    return what;
  }

  private sameOwner(host: string) {
    const name = (h: string) => h.split(':')[0]!.split('.').slice(-2).join('.');
    return [...this.sites].some((site) => name(site) === name(host));
  }

  // -------------------------------------------------------------------------
  // One step
  // -------------------------------------------------------------------------

  private async doStep(step: PlanStep) {
    let tries = 0;
    let problem: string | null = null;
    let allowance = step.allowed ? step.risk : null;
    for (let actions = 0; ;) {
      try {
        await this.ready();
        if (step.kind === 'show') return await this.show(step);
        const used = await this.act(step, problem, allowance);
        if (used.risky) allowance = null; // Allowed once, not for ever.
        problem = null;
        if (used.finished) {
          this.doneNotes.push(step.text);
          return;
        }
        if (++actions >= MAX_ACTIONS_PER_STEP)
          throw new Problem(step.text, 'It took too many clicks.', true);
      } catch (error) {
        if (error instanceof Skipped) {
          this.log('skipped', step.text);
          return;
        }
        const stuck = this.asProblem(error, step);
        if (!stuck.final && ++tries <= 1) {
          this.log('retrying', stuck.found);
          problem = stuck.found;
          continue;
        }
        this.log('not_worked', stuck.found);
        const reply = await this.askPerson({
          kind: 'stuck',
          step: step.text,
          expected: this.clean(stuck.expected || step.text, 300),
          found: this.clean(stuck.found, 300),
        });
        if (reply.do !== 'retry' && reply.do !== 'allow') {
          // "Continue" after doing it by hand: those clicks were recorded already.
          if (reply.do !== 'continue') this.log('skipped', step.text);
          this.doneNotes.push(step.text);
          return;
        }
        if (reply.do === 'retry' && reply.text?.trim())
          step.text = reply.text.trim().slice(0, PLAN_LIMITS.text);
        tries = 0;
        actions = 0;
        problem = null;
      }
    }
  }

  /** Turns "the browser couldn't do that" into a problem; lets everything else through. */
  private asProblem(error: unknown, step: PlanStep): Problem {
    if (error instanceof Problem) return error;
    if (this.stopper.signal.aborted || error instanceof Ended || error instanceof CostLimit)
      throw error;
    if (error instanceof CantMask) throw error;
    if (error instanceof AiError) {
      // These can pass. A wrong key or an empty account can't.
      if (['unreadable', 'refused', 'busy', 'unreachable'].includes(error.code))
        return new Problem(step.text, `The AI gave no usable answer (${error.code}).`);
      throw error;
    }
    if (!this.options.browser.isConnected() || !this.pages.length) throw new Ended('browser_lost');
    return new Problem(step.text, 'The page did not respond as expected.');
  }

  private async act(step: PlanStep, problem: string | null, allowance: Risk | null) {
    const { ai, request, plan } = this.options;
    const before = await this.look();
    const shot = await this.shot();
    const choice = await this.paid(
      askForChoice(
        ai,
        {
          step,
          goal: request.prompt || (plan?.title ?? ''),
          language: request.language,
          done: this.doneNotes,
          problem,
          view: before,
          jpeg: shot.jpeg,
        },
        this.stopper.signal,
      ),
    );
    await this.gate();

    if (choice.action === 'done') {
      this.log('already_done', step.text);
      return { finished: true, risky: false };
    }
    if (choice.action === 'stuck') throw new Problem(choice.expected, choice.found || step.text);

    const target = await this.find(choice, before);
    const { facts } = target;
    const typing = choice.action === 'type';
    if (typing && step.kind !== 'type')
      throw new Problem(step.text, 'The AI wanted to type something that is not in the plan.');
    const never = typing || facts.role === 'textbox' ? neverTyped(facts) : null;
    if (never === 'payment') {
      await this.leaveToPerson({ kind: 'payment' });
      return { finished: true, risky: false };
    }
    if (never) {
      await this.leaveToPerson({ kind: 'sign_in' });
      return { finished: false, risky: false };
    }

    let risky = false;
    if (!typing) {
      // The AI can add a warning but never take one away.
      const risk = judge(facts).risk ?? (choice.effect === 'none' ? null : choice.effect);
      if (risk) {
        risky = true;
        if (risk !== allowance) {
          const reply = await this.askPerson({
            kind: 'risk',
            risk,
            label: this.clean(facts.label, 120),
          });
          if (reply.do === 'skip' || reply.do === 'deny') throw new Skipped();
          if (reply.do !== 'allow') return { finished: true, risky: false };
        }
        this.allowedNow = risk;
      }
    }

    try {
      return { ...(await this.perform(step, choice, target, before)), risky };
    } catch (error) {
      if (risky && !(error instanceof Problem && error.final)) {
        const known = this.asProblem(error, step);
        // It may have been sent. Trying again could send it twice.
        throw new Problem(known.expected, known.found, true);
      }
      throw error;
    } finally {
      this.allowedNow = null;
    }
  }

  private async find(
    choice: { ref: string | null; x: number | null; y: number | null },
    view: View,
  ): Promise<Target> {
    if (choice.ref) {
      const item = view.items.find((i) => i.ref === choice.ref);
      if (!item) throw new Problem('', 'The chosen element is not on the page.');
      const locator = byRef(this.page, item.ref);
      return { locator, facts: await readFacts(locator, item) };
    }
    if (choice.x === null || choice.y === null)
      throw new Problem('', 'The AI did not say what to press.');
    const { width, height } = this.page.viewportSize()!;
    const handle = await atPoint(this.page, (choice.x / 100) * width, (choice.y / 100) * height);
    if (!handle) throw new Problem('', 'There is nothing at that place.');
    return { locator: handle, facts: await readFacts(handle) };
  }

  /** The picture, and where the element stands in it. The page may still be moving. */
  private async shotOf(target: Locator | ElementHandle<Element>) {
    for (let tries = 0; ; tries++) {
      const before = await restingPlace(target);
      const shot = await this.shot();
      const place = await target.boundingBox();
      // Otherwise the hotspot would point at whatever stands there now.
      if (samePlace(before, place) || tries === 3) return { shot, place };
      await settle(this.page, 2000);
    }
  }

  private async perform(
    step: PlanStep,
    choice: { action: string; caption: string },
    target: Target,
    before: View,
  ): Promise<{ finished: boolean }> {
    const { facts } = target;
    const locator = target.locator as Locator;
    await locator.scrollIntoViewIfNeeded();
    const { shot, place } = await this.shotOf(locator);
    if (!place) throw new Problem(step.text, `${facts.label || 'It'} can't be seen on the page.`);
    // The page may have swapped it for something else while we were looking.
    const now = await readFacts(locator);
    if (now.path !== facts.path || !facts.name.includes(now.name))
      if (now.tag !== facts.tag || judge(now).risk !== judge(facts).risk)
        throw new Problem(step.text, 'The page changed just before the click.');
    const draft = this.draft(shot, place, facts, choice.caption);
    draft.copy = await this.copy(locator);
    const label = facts.label || facts.role;

    if (choice.action === 'type') {
      await locator.fill(step.value!);
      const kept = await locator
        .inputValue()
        .catch(() => locator.evaluate((el) => (el as HTMLElement).innerText));
      if (kept.trim() !== step.value!.trim())
        throw new Problem(step.text, 'The field did not keep the text.');
      await this.commit(step.id, draft);
      this.shows = '';
      this.log('typed', label);
      return { finished: true };
    }
    if (choice.action === 'choose' && facts.tag === 'SELECT') {
      const chosen = await locator
        .selectOption({ label: step.value ?? '' }, { timeout: 3000 })
        .catch(() => []);
      if (!chosen.length) throw new Problem(step.text, `"${step.value}" is not in the list.`);
      await this.commit(step.id, draft);
      this.shows = '';
      this.log('chose', label);
      await settle(this.page);
      return { finished: true };
    }

    this.offSite = null;
    this.box = null;
    try {
      await locator.click({ timeout: 8000 });
    } catch (error) {
      // A message box holds the click up for as long as the person thinks.
      if (!this.box) throw error;
    }
    // Set by the page while we clicked, which the type checker can't see.
    const box = this.box as Promise<boolean> | null;
    if (box && !(await box)) throw new Skipped();
    await settle(this.page);
    if (this.offSite || !this.onSite(this.page.url())) {
      await this.stayOnSite();
      const after = await this.look();
      if (sameText(before, after)) throw new Problem(step.text, 'It leads to another site.', true);
    }
    const after = await this.look();
    const { jpeg } = await this.shot();
    if (sameText(before, after) && jpeg.equals(shot.jpeg))
      throw new Problem(step.text, 'Nothing on the page changed.');
    const check = await this.paid(
      askForCheck(
        this.options.ai,
        {
          step,
          pressed: `${facts.role} "${this.clean(facts.label)}"`,
          language: this.options.request.language,
          before,
          after,
          jpeg,
        },
        this.stopper.signal,
      ),
    );
    if (!check.worked) throw new Problem(step.text, check.found || 'It did not work.');
    await this.commit(step.id, draft);
    this.shows = check.found;
    this.log('clicked', label);
    return { finished: check.finished };
  }

  // -------------------------------------------------------------------------
  // Recording
  // -------------------------------------------------------------------------

  private draft(
    shot: Shot,
    box: { x: number; y: number; width: number; height: number } | null,
    facts: { label: string; role: string } | null,
    caption: string,
    click?: { x: number; y: number },
  ): Draft {
    const { width, height } = this.page.viewportSize()!;
    const pct = (n: number, of: number) =>
      Math.round(Math.max(0, Math.min(100, (n / of) * 100)) * 100) / 100;
    const area = box && {
      x: pct(box.x, width),
      y: pct(box.y, height),
      w: pct(Math.min(box.width, width - Math.max(box.x, 0)), width),
      h: pct(Math.min(box.height, height - Math.max(box.y, 0)), height),
    };
    const point = click
      ? { x: pct(click.x, width), y: pct(click.y, height) }
      : area && { x: area.x + area.w / 2, y: area.y + area.h / 2 };
    const label = this.clean(facts?.label ?? '', RECORDING_LIMITS.label);
    const role = (facts?.role ?? '').slice(0, RECORDING_LIMITS.role);
    const step: RecordedStep = {
      id: randomUUID(),
      index: this.index++,
      action: facts ? 'click' : 'manual',
      click: facts ? point : null,
      // Without a click, it is what the step points out.
      box: !facts || hotspotFor(point, area) ? area : null,
      label,
      role,
      pageTitle: '',
      viewport: { width, height, scale: 2 },
      caption: this.clean(caption, 1000) || (facts ? suggestCaption('click', label, role) : ''),
      uncertain: false,
    };
    return { step, image: shot.png };
  }

  /** Taken right after the picture, before the click changes the page. */
  private async copy(clicked: Locator | ElementHandle<Element> | null) {
    if (!this.options.hooks.onPage) return null;
    const element =
      clicked && 'elementHandle' in clicked
        ? await clicked.elementHandle({ timeout: 2000 }).catch(() => null)
        : clicked;
    return copyPage(
      this.page,
      { ...this.mask, known: this.known },
      element as ElementHandle<Element> | null,
    );
  }

  /** Stored while the recording goes on, one after the other. */
  private keep(stepId: string, copy: PageCopy) {
    const { onPage } = this.options.hooks;
    this.fetchBytes ??= fileFetcher(this.context!);
    const fetchBytes = this.fetchBytes;
    this.copies = this.copies
      .then(async () => onPage!(stepId, await prepareCopy(copy, fetchBytes)))
      .catch((error: unknown) => {
        // The step still has its picture.
        console.warn(
          'Prompt recording, saving a page:',
          error instanceof Error ? error.message.split('\n')[0] : error,
        );
      });
  }

  private async commit(key: string, { copy, ...draft }: Draft) {
    if (this.recorded >= Math.min(RECORDING_LIMITS.steps, this.options.request.maxSteps * 3))
      throw new Ended('step_limit');
    const n = this.counts.get(key) ?? 0;
    this.counts.set(key, n + 1);
    draft.step.pageTitle = this.clean(await this.page.title().catch(() => ''));
    try {
      await this.options.hooks.onStep({ ...draft, planKey: `${key}.${n}` });
    } catch (error) {
      console.error('Prompt recording, saving a step:', error);
      throw new Ended('failed');
    }
    if (copy) this.keep(draft.step.id, copy);
    this.recorded++;
    if (draft.step.action !== 'manual') this.shown = null;
    this.options.hooks.onChange();
  }

  /** The screen as it is, with the part the step is about lit up. */
  private async show(step: PlanStep) {
    await this.ready();
    const view = await this.look();
    const same = this.shown && sameText(this.shown.view, view) ? this.shown : null;
    const parts = same?.parts ?? new Map<string, string>();
    const part = await this.findPart(step, view, parts);
    if (!part?.place && same) {
      // The same picture again, with nothing new to point at, teaches nobody anything.
      this.log('same_screen', step.text);
      return;
    }
    const caption = part?.caption || step.text;
    const draft = this.draft(part?.shot ?? (await this.shot()), part?.place ?? null, null, caption);
    draft.copy = await this.copy(part?.element ?? null);
    await this.commit(step.id, draft);
    if (part?.place) parts.set(part.key, caption);
    this.shown = { view, parts };
    this.log(part?.place ? 'pointed_out' : 'shown', caption);
  }

  /** Which part that is, where it stands, and the picture to go with it. null: nothing fits. */
  private async findPart(step: PlanStep, view: View, already: Map<string, string>) {
    const { ai, request, plan } = this.options;
    let problem: string | null = null;
    for (let tries = 0; tries < 2; tries++) {
      try {
        const choice = await this.paid(
          askForPart(
            ai,
            {
              about: step.text || 'the result',
              goal: request.prompt || (plan?.title ?? ''),
              language: request.language,
              done: this.doneNotes,
              already: [...already.values()],
              problem,
              view,
              jpeg: (await this.shot()).jpeg,
            },
            this.stopper.signal,
          ),
        );
        await this.gate();
        if (!choice.ref && (choice.x === null || choice.y === null))
          return { caption: choice.caption, place: null };
        const key = `${choice.ref ?? `${choice.x} ${choice.y}`} ${choice.last ?? ''}`;
        if (already.has(key)) throw new Problem('', 'That was pointed out already.');
        const first = (await this.find(choice, view)).locator;
        const last =
          choice.last && choice.last !== choice.ref
            ? (await this.find({ ref: choice.last, x: null, y: null }, view)).locator
            : null;
        await first.scrollIntoViewIfNeeded();
        const { shot, place } = await this.shotOf(first);
        const area = this.visible([place, last && (await last.boundingBox())]);
        if (!area) throw new Problem('', "That can't be seen on the page.");
        const { width, height } = this.page.viewportSize()!;
        if ((area.width * area.height) / (width * height) > MAX_PART / 100)
          throw new Problem('', 'That covers nearly the whole screen. Pick a smaller part.');
        return {
          key,
          caption: choice.caption,
          shot,
          place: area,
          // Between two elements there is no single one to follow.
          element: last ? null : first,
        };
      } catch (error) {
        if (
          !this.stopper.signal.aborted &&
          (error instanceof CostLimit || (error instanceof AiError && tries > 0))
        )
          return null; // The picture is worth keeping without a highlight too.
        problem = this.asProblem(error, step).found;
      }
    }
    return null;
  }

  /** The box around all of them, as far as it is on the screen. */
  private visible(boxes: (Box | null)[]): Box | null {
    const all = boxes.filter((b) => b !== null);
    const { width, height } = this.page.viewportSize()!;
    const x = Math.max(0, Math.min(...all.map((b) => b.x)));
    const y = Math.max(0, Math.min(...all.map((b) => b.y)));
    const right = Math.min(width, Math.max(...all.map((b) => b.x + b.width)));
    const bottom = Math.min(height, Math.max(...all.map((b) => b.y + b.height)));
    return right - x > 4 && bottom - y > 4 ? { x, y, width: right - x, height: bottom - y } : null;
  }

  private shot(): Promise<Shot> {
    return this.live.covered(() => maskedShot(this.page, this.mask));
  }

  private look(): Promise<View> {
    return readPage(this.page, this.known, this.mask.words);
  }

  private async paid<T>(question: Promise<Answer<T>>): Promise<T> {
    this.thinking = true;
    this.options.hooks.onChange();
    try {
      const { value, usage } = await question;
      this.options.hooks.onUsage?.(usage);
      return value;
    } catch (error) {
      if (error instanceof AiError) this.options.hooks.onUsage?.(error.usage);
      throw error;
    } finally {
      this.thinking = false;
      this.options.hooks.onChange();
    }
  }

  // -------------------------------------------------------------------------
  // Waiting for the person
  // -------------------------------------------------------------------------

  /** Everything that must be true before the AI looks at the page. */
  private async ready() {
    await this.gate();
    await settle(this.page);
    await this.stayOnSite();
    const wall = await wallOn(this.page);
    const place = `${wall} ${new URL(this.page.url()).host}${new URL(this.page.url()).pathname}`;
    if (wall && !this.passedWalls.has(place)) {
      // Whoever passes over a sign-in while we look around isn't asked again.
      if (this.exploring) this.passedWalls.add(place);
      await this.leaveToPerson({ kind: wall });
      this.passedWalls.add(place);
      await settle(this.page);
      await this.stayOnSite();
    }
  }

  private async stayOnSite() {
    for (;;) {
      const here = this.page.url();
      const host = this.onSite(here) ? this.offSite : new URL(here).host;
      this.offSite = null;
      if (!host) return;
      const reply = await this.askPerson({ kind: 'site', host });
      if (reply.do === 'allow') {
        this.sites.add(host);
        if (this.onSite(here)) return; // The step is tried again and now gets through.
      } else if (!this.onSite(this.page.url())) {
        if (this.pages.length > 1) await this.page.close();
        else await this.page.goBack({ timeout: 10_000 }).catch(() => undefined);
        if (!this.onSite(this.page.url()))
          await this.page.goto(this.options.request.url).catch(() => undefined);
        await settle(this.page);
      } else return;
    }
  }

  private async leaveToPerson(ask: Ask) {
    const reply = await this.askPerson(ask);
    if (reply.do === 'skip') throw new Skipped();
    if (ask.kind === 'sign_in') this.signedIn = true;
  }

  /** Stops the clock, asks, and waits. The person can use the browser meanwhile. */
  private async askPerson(ask: Ask): Promise<Reply> {
    this.log('asked', ask.kind === 'risk' ? `${ask.risk}: ${ask.label}` : ask.kind);
    const outer = { ask: this.ask, askId: this.askId, answer: this.answer, mode: this.mode };
    this.ask = ask;
    this.askId = ++this.asks;
    this.pauseClock();
    // Signing in and "do it yourself" need the browser right away.
    this.setMode(['sign_in', 'captcha', 'payment'].includes(ask.kind) ? 'takeover' : 'waiting');
    try {
      return await this.waitFor<Reply>((resolve) => {
        this.answer = resolve;
      });
    } finally {
      this.ask = outer.ask;
      this.askId = outer.askId;
      this.answer = outer.answer;
      if (!outer.ask) this.startClock();
      this.setMode(outer.ask ? outer.mode : 'running');
    }
  }

  private async waitFor<T>(start: (resolve: (value: T) => void) => void): Promise<T> {
    const { signal } = this.stopper;
    if (signal.aborted) throw new Ended('stopped');
    let timer: NodeJS.Timeout | undefined;
    let stop: (() => void) | undefined;
    try {
      return await new Promise<T>((resolve, reject) => {
        start(resolve);
        stop = () => reject(new Ended('stopped'));
        signal.addEventListener('abort', stop, { once: true });
        timer = setTimeout(
          () => reject(new Ended('waited_too_long')),
          this.options.limits?.waitMs ?? PLAN_LIMITS.waitMinutes * 60_000,
        );
      });
    } finally {
      clearTimeout(timer);
      if (stop) signal.removeEventListener('abort', stop);
    }
  }

  /** Where a pause or stop takes effect: between actions, never halfway through one. */
  private async gate() {
    if (this.stopper.signal.aborted) throw new Ended('stopped');
    const minutes = this.exploring ? EXPLORE_LIMITS.minutes : PLAN_LIMITS.minutes;
    if (this.activeTime() > (this.options.limits?.activeMs ?? minutes * 60_000))
      throw new Ended('time_limit');
    if (!this.pauseAsked && !this.takeoverAsked) return;
    this.pauseClock();
    while (this.pauseAsked || this.takeoverAsked) {
      this.setMode(this.takeoverAsked ? 'takeover' : 'paused');
      await this.waitFor<void>((resolve) => {
        this.wake = resolve;
      });
    }
    this.log('resumed');
    this.startClock();
    this.setMode('running');
  }

  private setMode(mode: Mode) {
    this.mode = mode;
    this.options.hooks.onChange();
  }
  private startClock() {
    this.activeSince ??= Date.now();
  }
  private pauseClock() {
    this.activeMs = this.activeTime();
    this.activeSince = null;
  }
  private activeTime() {
    return this.activeMs + (this.activeSince === null ? 0 : Date.now() - this.activeSince);
  }

  // -------------------------------------------------------------------------
  // What the person can do
  // -------------------------------------------------------------------------

  pause() {
    if (this.mode === 'ended' || this.pauseAsked) return;
    this.pauseAsked = true;
    this.log('paused');
  }

  /** Lets the person use the browser: at once while waiting, else after the current action. */
  takeOver() {
    if (this.mode === 'ended' || this.mode === 'takeover') return;
    this.log('took_over');
    if (this.ask) return this.setMode('takeover');
    this.takeoverAsked = true;
    this.wake?.();
  }

  /** Ends a pause or a takeover that wasn't started by a question. */
  resume() {
    this.pauseAsked = false;
    this.takeoverAsked = false;
    if (this.ask && this.mode === 'takeover') this.setMode('waiting');
    this.wake?.();
  }

  reply(reply: Reply) {
    if (!this.answer || !this.ask) return false;
    const answer = this.answer;
    this.answer = null;
    this.log('answered', reply.do);
    answer(reply);
    return true;
  }

  stop() {
    this.stopper.abort();
    // Frees whatever the browser is in the middle of.
    void this.context?.close().catch(() => undefined);
  }

  /** The person's own mouse and keyboard, in order. Only while they have taken over. */
  input(event: UserInput): Promise<void> {
    const next = this.inputQueue.then(async () => {
      if (this.mode !== 'takeover') return;
      await this.handleInput(event);
    });
    this.inputQueue = next.catch(() => undefined);
    return next.catch(() => undefined);
  }

  private async handleInput(event: UserInput) {
    const { page } = this;
    const { width, height } = page.viewportSize()!;
    const at = (e: { x: number; y: number }) =>
      [(e.x / 100) * width, (e.y / 100) * height] as const;
    switch (event.type) {
      case 'click': {
        const [x, y] = at(event);
        await this.recordByHand(x, y);
        await (event.double ? page.mouse.dblclick(x, y) : page.mouse.click(x, y));
        return;
      }
      case 'hide': {
        const [x, y] = at(event);
        const selector = await selectorAt(page, x, y);
        if (selector) this.hiddenParts.push({ origin: new URL(page.url()).origin, selector });
        this.log('hidden');
        return;
      }
      case 'scroll':
        await page.mouse.move(...at(event));
        await page.mouse.wheel(event.dx, event.dy);
        return;
      case 'text':
        await page.keyboard.insertText(event.text);
        await this.rememberTyped();
        return;
      case 'key':
        if (KEYS.has(event.key)) await page.keyboard.press(event.key);
        await this.rememberTyped();
        return;
      case 'back':
        await page.goBack({ timeout: 10_000 }).catch(() => undefined);
    }
  }

  /** Clicks made by hand become steps too, except while signing in or paying. */
  private async recordByHand(x: number, y: number) {
    if (this.exploring) return;
    if (this.ask && ['sign_in', 'captcha', 'payment'].includes(this.ask.kind)) return;
    if (!this.onSite(this.page.url()) || (await wallOn(this.page))) return;
    try {
      const handle = await atPoint(this.page, x, y);
      if (!handle) return;
      const facts = await readFacts(handle);
      if (neverTyped(facts)) return;
      const { shot, place: box } = await this.shotOf(handle);
      const key = this.steps[this.current]?.id ?? 'end';
      const draft = this.draft(shot, box, facts, '', { x, y });
      draft.copy = await this.copy(handle);
      await this.commit(key, draft);
      this.log('by_hand', facts.label || facts.role);
    } catch (error) {
      if (error instanceof Ended) throw error;
      // The person's click matters more than its picture.
    }
  }

  private async rememberTyped() {
    const value = await this.page
      .evaluate(() => {
        const el = document.activeElement as HTMLInputElement | null;
        if (!el || el.type === 'password' || el.autocomplete === 'one-time-code') return '';
        return el.value ?? (el.isContentEditable ? el.innerText : '');
      })
      .catch(() => '');
    for (const old of this.typedByHand) if (value.startsWith(old)) this.typedByHand.delete(old);
    if (value.trim().length > 2) this.typedByHand.add(value.trim().slice(0, 500));
  }

  /** The sign-in state for the approved sites only, to be encrypted by the caller. */
  async session(): Promise<SavedSession | null> {
    if (this.mode === 'ended') return null;
    const all = await this.context.storageState({ indexedDB: true });
    const hosts = [...this.sites].map((site) => site.split(':')[0]!);
    const covers = (domain: string) =>
      hosts.some(
        (host) =>
          host === domain.replace(/^\./, '') ||
          host.endsWith(domain.startsWith('.') ? domain : `.${domain}`),
      );
    return {
      cookies: all.cookies.filter((c) => covers(c.domain)),
      origins: all.origins.filter((o) => this.sites.has(new URL(o.origin).host)),
    };
  }
}
