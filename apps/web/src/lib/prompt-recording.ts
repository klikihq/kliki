import 'server-only';
import { randomUUID } from 'node:crypto';
import {
  askForPlan,
  Changes,
  CostLimit,
  estimateTokens,
  Exploration,
  NoBrowser,
  openBrowser,
  Recording,
  RecordingPlan,
  RecordingRequest,
  sharedProxy,
  type Reply,
  type SavedSession,
  type UserInput,
} from '@kliki/autopilot';
import { AiError, type AiErrorCode } from '@kliki/ai';
import { recordedHotspot } from '@kliki/capture';
import { db, type Prisma } from '@kliki/db';
import {
  captionText,
  docFromUpdate,
  readSteps,
  setHotspot,
  setStepImage,
  setPageAside,
  setStepPage,
  updateText,
  type DraftStep,
  Y,
} from '@kliki/doc';
import { BlockedAddress, checkUrl } from '@kliki/netguard';
import { PAGE_LIMITS, sameEdits, sameElement } from '@kliki/page';
import { RecordedStep, RECORDING_LIMITS, type StepPage } from '@kliki/schema';
import { z } from 'zod';
import { getEnv } from '@/env';
import { aiFor, aiMessages, aiSummary, OverBudget, spentOnRun } from './ai';
import { EDITOR_LINK_SECONDS, signAssets } from './assets';
import { audit } from './audit';
import { applyDocUpdate, demoFor, readDocState } from './demos';
import { PageUpload, pageOf } from './page-assets';
import { rateLimit } from './rate-limit';
import {
  addPageFile,
  addRecordedPage,
  addRecordedStep,
  finishRecording,
  missingFiles,
  startRecording,
} from './recorder';
import { type RunEnd, type RunState, type RunStatus } from './recording-view';
import { RuleError } from './rule-error';
import { seal, unseal } from './secrets';
import { requireAccess, WorkspaceError } from './workspaces';

/**
 * Prompt-based recording: a person describes a demo, approves the plan and
 * watches a browser record it. Only the person who started a recording can
 * see or control it. The browser lives in this server's memory; what has been
 * recorded so far is stored step by step, so a restart loses nothing.
 */

/** Each one is a whole browser. */
export const MAX_AT_ONCE = 2;
export const SESSION_DAYS = 30;
const HEARTBEAT_MS = 15_000;
const STALE_MS = 60_000;
/** How long a request waits for news. Shorter than the usual limits of proxies in front. */
const WAIT_MS = 15_000;

type Live = {
  recording: Recording | null;
  /** Something the page shows is different now. */
  changes: Changes;
  userId: string;
  /** Asked to stop before the browser was open. */
  stopped: boolean;
  /** Also ends the making of the plan, which comes after the browser. */
  stop: AbortController;
  /** Log entries and the last writes, in order. */
  writes: Promise<unknown>;
  done: Promise<void>;
};
const shared = globalThis as unknown as {
  __recordings?: Map<string, Live>;
  __keptSignIns?: Map<string, Kept>;
};
const live = (shared.__recordings ??= new Map());
/** What is going on has a browser, or is being planned. */
const GOING = ['exploring', 'active'];
const isGoing = (status: string) => GOING.includes(status);

/**
 * The sign-in from looking around, for the recording that follows it. In memory only and
 * for an hour: nothing is stored unless the person asks for it.
 */
type Kept = {
  session: SavedSession;
  sites: string[];
  signedIn: boolean;
  timer?: NodeJS.Timeout;
};
const kept = (shared.__keptSignIns ??= new Map());
const KEPT_MS = 3_600_000;

function forget(runId: string) {
  clearTimeout(kept.get(runId)?.timer);
  kept.delete(runId);
}
function keep(runId: string, what: Kept) {
  forget(runId);
  kept.set(runId, { ...what, timer: setTimeout(() => kept.delete(runId), KEPT_MS).unref() });
}

const browserSettings = () => {
  const env = getEnv();
  return {
    serverUrl: env.BROWSER_SERVER_URL,
    proxyHost: env.BROWSER_PROXY_HOST,
    proxyPort: env.BROWSER_PROXY_PORT,
    sandbox: env.BROWSER_SANDBOX === 'on',
  };
};

const json = (value: unknown) => value as Prisma.InputJsonValue;

/** The run, for the person who started it and still may edit demos there. */
async function runFor(actorId: string, runId: string) {
  if (!z.uuid().safeParse(runId).success) throw new WorkspaceError('not_found');
  const run = await db.recordingRun.findUnique({ where: { id: runId } });
  if (!run || run.userId !== actorId) throw new WorkspaceError('not_found');
  await requireAccess(run.workspaceId, actorId, 'demos.edit');
  return run;
}

// ---------------------------------------------------------------------------
// Asking for a plan
// ---------------------------------------------------------------------------

const Questions = z.array(z.string());

function checkStart(address: string): string {
  try {
    return checkUrl(address, getEnv().ALLOW_PRIVATE_NETWORK).href;
  } catch (error) {
    if (error instanceof BlockedAddress) throw new RuleError('recordings.errors.badAddress');
    throw error;
  }
}

/** Known AI and money problems, as messages. */
function asRule(error: unknown): unknown {
  if (error instanceof AiError) return new RuleError(aiMessages[error.code]);
  if (error instanceof OverBudget)
    return new RuleError(
      error.which === 'month' ? 'recordings.errors.monthLimit' : 'recordings.errors.costLimit',
    );
  return error;
}

async function plan(
  run: { id: string; workspaceId: string; userId: string },
  request: RecordingRequest,
  answers: { question: string; answer: string }[],
  seen: Exploration | null,
  signal?: AbortSignal,
) {
  const ai = await aiFor(run.workspaceId, { userId: run.userId, purpose: 'plan', runId: run.id });
  const limit = AbortSignal.timeout(180_000);
  try {
    const { value } = await askForPlan(
      ai,
      request,
      answers,
      seen,
      signal ? AbortSignal.any([limit, signal]) : limit,
    );
    if (!value.plan && !value.questions.length) throw new RuleError('recordings.errors.noPlan');
    return value;
  } catch (error) {
    throw asRule(error);
  }
}

/** Opens the site and looks around. The plan is made from what was seen there. */
export async function createRun(actorId: string, workspaceId: string, input: RecordingRequest) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const request = RecordingRequest.parse({ ...input, url: checkStart(input.url) });
  if (!(await rateLimit(`plan:${actorId}`, 30, 3600))) throw new RuleError('common.rateLimited');
  await aiReady(workspaceId);
  const run = { id: randomUUID(), workspaceId, userId: actorId };
  await launch(run, request, null, async () => {
    await db.recordingRun.create({
      data: { ...run, request: json(request), status: 'exploring', heartbeatAt: new Date() },
    });
    return true;
  }).catch(async (error: unknown) => {
    await db.recordingRun.deleteMany({ where: { id: run.id } });
    throw error;
  });
  return run.id;
}

/** Looks around once more, after that ended without a plan. */
export async function exploreAgain(actorId: string, runId: string) {
  const run = await runFor(actorId, runId);
  if (run.status !== 'ended' || run.plan) return;
  const request = RecordingRequest.parse(run.request);
  checkStart(request.url);
  if (!(await rateLimit(`plan:${actorId}`, 30, 3600))) throw new RuleError('common.rateLimited');
  await aiReady(run.workspaceId);
  await launch(run, request, null, async () => {
    const { count } = await db.recordingRun.updateMany({
      where: { id: runId, status: 'ended' },
      data: { status: 'exploring', endReason: null, endedAt: null, heartbeatAt: new Date() },
    });
    return count > 0;
  }).catch(async (error: unknown) => {
    await db.recordingRun.updateMany({
      where: { id: runId, status: 'exploring' },
      data: { status: 'ended', endReason: 'failed', endedAt: new Date() },
    });
    throw error;
  });
}

/** After looking around: the plan, or a question, or why there is neither. */
async function endExploring(
  run: { id: string; workspaceId: string; userId: string },
  request: RecordingRequest,
  recording: Recording,
  entry: Live,
  reason: RunEnd,
) {
  let end: RunEnd = reason;
  if (reason === 'finished') {
    if (recording.kept)
      keep(run.id, {
        session: recording.kept,
        sites: recording.allowedSites,
        signedIn: recording.signedIn,
      });
    try {
      const made = await plan(run, request, [], recording.seen, entry.stop.signal);
      await db.recordingRun.updateMany({
        where: { id: run.id, status: 'exploring' },
        data: {
          status: made.plan ? 'review' : 'questions',
          explored: json(recording.seen),
          // From now on it is known that this site needs it.
          request: json({ ...request, signIn: request.signIn || recording.signedIn }),
          ...(made.plan ? { plan: json(made.plan) } : { questions: json(made.questions) }),
        },
      });
      return;
    } catch (error) {
      end = entry.stopped
        ? 'stopped'
        : error instanceof RuleError
          ? (planEnds[error.message] ?? 'ai_failed')
          : 'failed';
      if (end === 'failed')
        console.error('Making a plan:', error instanceof Error ? error.message : error);
    }
  }
  await db.recordingRun.updateMany({
    where: { id: run.id, status: 'exploring' },
    data: { status: 'ended', endReason: end, endedAt: new Date() },
  });
}
const planEnds: Record<string, RunEnd> = {
  ...Object.fromEntries(
    Object.entries(aiMessages)
      .filter(([code]) => code !== 'stopped')
      .map(([code, message]) => [message, `ai_${code as AiErrorCode}` as const]),
  ),
  'recordings.errors.noPlan': 'no_plan',
  'recordings.errors.monthLimit': 'month_limit',
  'recordings.errors.costLimit': 'cost_limit',
};

export async function answerQuestions(actorId: string, runId: string, answers: string[]) {
  const run = await runFor(actorId, runId);
  if (run.status !== 'questions') return;
  if (!(await rateLimit(`plan:${actorId}`, 30, 3600))) throw new RuleError('common.rateLimited');
  const questions = Questions.parse(run.questions);
  const { plan: made } = await plan(
    run,
    RecordingRequest.parse(run.request),
    questions.map((question, i) => ({
      question,
      answer: answers[i]?.trim().slice(0, 500) || 'Decide for me.',
    })),
    run.explored ? Exploration.parse(run.explored) : null,
  );
  if (!made) throw new RuleError('recordings.errors.noPlan');
  await db.recordingRun.updateMany({
    where: { id: runId, status: 'questions' },
    data: { plan: json(made), status: 'review' },
  });
}

/** "Record again": the same approved plan, for the person to look over and start. */
export async function startAgain(actorId: string, demoId: string) {
  const { demo } = await demoFor(actorId, demoId, 'demos.edit');
  const first = await planOfDemo(demo.id);
  if (!first) throw new WorkspaceError('not_found');
  if (!(await db.aiSettings.count({ where: { workspaceId: demo.workspaceId } })))
    throw new RuleError('ai.errors.notSetUp');
  const run = await db.recordingRun.create({
    data: {
      workspaceId: demo.workspaceId,
      userId: actorId,
      request: json(first.request),
      plan: json(first.plan),
      status: 'review',
      updatesDemoId: demo.id,
    },
  });
  return { runId: run.id, workspaceId: demo.workspaceId };
}

const planOfDemo = (demoId: string) =>
  db.recordingRun.findFirst({ where: { demoId, approvedAt: { not: null } } });

export const canRecordAgain = async (demoId: string) => !!(await planOfDemo(demoId));

// ---------------------------------------------------------------------------
// Saved sign-ins
// ---------------------------------------------------------------------------

async function savedSession(
  run: { workspaceId: string; userId: string },
  site: string,
): Promise<SavedSession | null> {
  const row = await db.browserSession.findUnique({
    where: { workspaceId_userId_site: { workspaceId: run.workspaceId, userId: run.userId, site } },
  });
  if (!row || row.expiresAt <= new Date()) return null;
  return JSON.parse(unseal('browser-session', row.state)) as SavedSession;
}

async function saveSession(
  run: { id: string; workspaceId: string; userId: string },
  site: string,
  session: SavedSession,
) {
  const data = {
    state: seal('browser-session', JSON.stringify(session)),
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
  };
  const key = { workspaceId: run.workspaceId, userId: run.userId, site };
  await db.$transaction(async (tx) => {
    await tx.browserSession.upsert({
      where: { workspaceId_userId_site: key },
      create: { ...key, ...data },
      update: data,
    });
    await audit(tx, {
      action: 'session.save',
      actorId: run.userId,
      workspaceId: run.workspaceId,
      metadata: { site },
    });
  });
}

/** The person's own saved sign-ins in this workspace. Nobody else can see that they exist. */
export async function listSessions(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const rows = await db.browserSession.findMany({
    where: { workspaceId, userId: actorId, expiresAt: { gt: new Date() } },
    orderBy: { site: 'asc' },
    select: { id: true, site: true, expiresAt: true },
  });
  return rows.map((r) => ({ ...r, expiresAt: r.expiresAt.toISOString() }));
}

export async function deleteSession(actorId: string, sessionId: string) {
  await db.$transaction(async (tx) => {
    const row = await tx.browserSession.findUnique({ where: { id: sessionId } });
    if (!row || row.userId !== actorId) throw new WorkspaceError('not_found');
    await tx.browserSession.delete({ where: { id: sessionId } });
    await audit(tx, {
      action: 'session.delete',
      actorId,
      workspaceId: row.workspaceId,
      metadata: { site: row.site },
    });
  });
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/** Saves the plan as the person approved it and starts the browser. */
export async function approveRun(actorId: string, runId: string, input: RecordingPlan) {
  const run = await runFor(actorId, runId);
  const approved = RecordingPlan.parse(input);
  if (new Set(approved.steps.map((s) => s.id)).size !== approved.steps.length)
    throw new WorkspaceError('not_found');
  if (run.status !== 'review') return;
  const request = RecordingRequest.parse(run.request);
  // The rules may have changed since the plan was made.
  checkStart(request.url);
  if (!(await rateLimit(`record:${actorId}`, 20, 3600))) throw new RuleError('common.rateLimited');
  await aiReady(run.workspaceId);
  await launch(run, request, approved, async () => {
    const { count } = await db.recordingRun.updateMany({
      where: { id: runId, status: 'review' },
      data: {
        status: 'active',
        plan: json(approved),
        approvedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });
    return count > 0;
  }).catch(async (error: unknown) => {
    await db.recordingRun.updateMany({
      where: { id: runId, status: 'active' },
      data: { status: 'review', approvedAt: null },
    });
    throw error;
  });
}

/** Set up, and the month's money isn't used up. */
async function aiReady(workspaceId: string) {
  const summary = await aiSummary(workspaceId);
  if (!summary) throw new RuleError('ai.errors.notSetUp');
  if (summary.inputPrice + summary.outputPrice > 0 && summary.spent >= summary.monthlyLimit)
    throw new RuleError('recordings.errors.monthLimit');
}

/** Of what one recording may cost, at most this part goes to looking around. */
const EXPLORE_SHARE = 0.4;

/**
 * Starts the browser, with an approved plan or, without one, to look around. `begin`
 * writes that down and says whether it may go on. Throws when nothing was started.
 */
async function launch(
  run: { id: string; workspaceId: string; userId: string; updatesDemoId?: string | null },
  request: RecordingRequest,
  approved: RecordingPlan | null,
  begin: () => Promise<boolean>,
) {
  const { id: runId, userId } = run;
  // No waiting between these checks and taking the place.
  for (const other of live.values())
    if (other.userId === userId) throw new RuleError('recordings.errors.oneAtATime');
  if (live.size >= MAX_AT_ONCE) throw new RuleError('recordings.errors.busy');
  const entry: Live = {
    recording: null,
    changes: new Changes(),
    userId,
    stopped: false,
    stop: new AbortController(),
    writes: Promise.resolve(),
    done: Promise.resolve(),
  };
  live.set(runId, entry);

  let browser;
  try {
    if (!(await begin())) {
      live.delete(runId);
      return;
    }
    const purpose = approved ? 'record' : 'explore';
    const ai = await aiFor(run.workspaceId, { userId, purpose, runId });
    const settings = browserSettings();
    const proxy = await sharedProxy(settings);
    browser = await openBrowser(settings);
    const site = new URL(request.url).host;
    const actor = { userId, deviceId: null };
    if (approved)
      await startRecording(actor, {
        id: runId,
        workspaceId: run.workspaceId,
        title: approved.title,
      });
    await audit(db, {
      action: approved ? 'recording.start' : 'recording.explore',
      actorId: userId,
      workspaceId: run.workspaceId,
      targetType: 'recording',
      targetId: runId,
      metadata: { site },
    });
    // The log goes on where looking around left off.
    let n = await db.recordingAction.count({ where: { runId } });
    let overMonth = false;
    const now = kept.get(runId);
    const recording = new Recording({
      browser,
      proxy,
      proxyUrl: `http://${settings.serverUrl ? settings.proxyHost : '127.0.0.1'}:${proxy.port}`,
      allowPrivate: getEnv().ALLOW_PRIVATE_NETWORK,
      ai: {
        ask: (question) =>
          ai.ask(question).catch((error: unknown) => {
            if (error instanceof OverBudget && error.which === 'month') overMonth = true;
            // Settings taken away halfway: no more questions may be asked.
            throw error instanceof RuleError ? new CostLimit() : error;
          }),
      },
      request,
      plan: approved,
      // Signed in while looking around: not again a minute later.
      session: now?.session ?? (request.signIn ? await savedSession(run, site) : null),
      sites: now?.sites,
      enough: async () => {
        const limit = (await aiSummary(run.workspaceId))?.recordingLimit ?? 0;
        return limit > 0 && (await spentOnRun(runId)) >= limit * EXPLORE_SHARE;
      },
      hooks: {
        onStep: ({ step, image, planKey }) => addRecordedStep(actor, runId, step, image, planKey),
        onPage: async (stepId, { json, files }) => {
          if (json.length > PAGE_LIMITS.bytes) return;
          const missing = new Set(await missingFiles(actor, runId, [...files.keys()]));
          for (const [hash, bytes] of files)
            if (missing.has(hash)) await addPageFile(actor, runId, bytes);
          await addRecordedPage(actor, runId, stepId, PageUpload.parse(JSON.parse(json)));
        },
        onLog: ({ code, detail }) => {
          const data = { runId, n: n++, code, detail: detail ?? null };
          entry.writes = entry.writes
            .then(() => db.recordingAction.create({ data }))
            .then(() => entry.changes.bump())
            .catch(() => undefined); // The demo's workspace may be gone.
        },
        onChange: () => entry.changes.bump(),
      },
    });
    entry.recording = recording;
    entry.changes.bump();
    if (entry.stopped) recording.stop();
    const opened = browser;
    entry.done = (async () => {
      const beat = setInterval(() => {
        db.recordingRun
          .updateMany({ where: { id: runId }, data: { heartbeatAt: new Date() } })
          .catch(() => undefined);
      }, HEARTBEAT_MS);
      try {
        const reason = await recording.run();
        await entry.writes;
        const end = overMonth ? 'month_limit' : reason;
        if (approved) {
          forget(runId);
          await endRun({ updatesDemoId: null, ...run }, end, approved.endText);
        } else {
          // The plan needs no browser, and someone else may be waiting for one.
          await opened.close().catch(() => undefined);
          await endExploring(run, request, recording, entry, end);
        }
      } catch (error) {
        console.error('Prompt recording:', error instanceof Error ? error.message : error);
      } finally {
        clearInterval(beat);
        live.delete(runId);
        entry.changes.bump();
        await opened.close().catch(() => undefined);
      }
    })();
  } catch (error) {
    live.delete(runId);
    await browser?.close().catch(() => undefined);
    if (error instanceof NoBrowser) {
      console.error('The recording browser did not start:', error.reason);
      throw new RuleError('recordings.errors.noBrowser');
    }
    throw error;
  }
}

/** A finished recording becomes a draft by itself. An unfinished one waits for the person. */
async function endRun(
  run: { id: string; userId: string; updatesDemoId: string | null },
  reason: RunEnd,
  endText: string,
) {
  let demoId: string | null = null;
  if (reason === 'finished' && !run.updatesDemoId)
    try {
      demoId = await toDemo(run, endText);
    } catch (error) {
      // The person can still press "Make a demo".
      console.error('Making a demo:', error instanceof Error ? error.message : error);
    }
  await db.recordingRun.updateMany({
    where: { id: run.id },
    data: { status: 'ended', endReason: reason, endedAt: new Date(), ...(demoId && { demoId }) },
  });
}

async function toDemo(run: { id: string; userId: string }, endText: string) {
  const steps = await db.recordingStep.count({ where: { recordingId: run.id } });
  if (!steps) return null;
  const actor = { userId: run.userId, deviceId: null };
  return (await finishRecording(actor, run.id, steps, endText)).demoId;
}

/** Makes a draft from the steps of a recording that ended early. */
export async function makeDemo(actorId: string, runId: string) {
  const run = await runFor(actorId, runId);
  if (run.demoId) return run.demoId;
  if (run.status !== 'ended' || run.updatesDemoId) throw new WorkspaceError('not_found');
  const demoId = await toDemo(run, RecordingPlan.parse(run.plan).endText);
  if (!demoId) throw new RuleError('recordings.errors.noSteps');
  await db.recordingRun.update({ where: { id: runId }, data: { demoId } });
  return demoId;
}

/** Throws a recording away, with its pictures. A demo made from it stays. */
export async function discardRun(actorId: string, runId: string) {
  const run = await runFor(actorId, runId);
  if (isGoing(run.status) || run.demoId) throw new WorkspaceError('not_found');
  forget(runId);
  await db.$transaction([
    db.recording.deleteMany({ where: { id: runId, demoId: null } }),
    db.recordingRun.delete({ where: { id: runId } }),
  ]);
}

/** Runs whose server stopped. Their steps are kept, for the person to decide. */
export async function endStaleRuns(now = new Date()) {
  await db.recordingRun.updateMany({
    where: {
      status: { in: GOING },
      heartbeatAt: { lt: new Date(now.getTime() - STALE_MS) },
      id: { notIn: [...live.keys()] },
    },
    data: { status: 'ended', endReason: 'server_stopped', endedAt: now },
  });
}

/** Old unfinished work and expired sign-ins. */
export async function cleanRuns(now = new Date()) {
  await endStaleRuns(now);
  await db.browserSession.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.recordingRun.deleteMany({
    where: {
      demoId: null,
      status: { notIn: GOING },
      createdAt: { lt: new Date(now.getTime() - RECORDING_LIMITS.keepDays * 86_400_000) },
    },
  });
}

// ---------------------------------------------------------------------------
// Watching and controlling
// ---------------------------------------------------------------------------

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How it is going. With `news`, waits until something is newer than `news.after`. */
export async function runState(
  actorId: string,
  runId: string,
  news?: { after: number; signal?: AbortSignal },
): Promise<RunState> {
  let run = await runFor(actorId, runId);
  if (news && isGoing(run.status)) {
    const changes = live.get(runId)?.changes;
    await (changes ? changes.after(news.after, WAIT_MS, news.signal) : pause(1000));
    run = await runFor(actorId, runId);
  }
  const entry = live.get(runId);
  // Read before the rest: a change from here on counts as news next time.
  const version = entry?.changes.version ?? 0;
  if (isGoing(run.status) && !entry) {
    await endStaleRuns();
    run = await runFor(actorId, runId);
  }
  const log = await db.recordingAction.findMany({
    where: { runId },
    orderBy: { n: 'desc' },
    take: 200,
  });
  const recording = isGoing(run.status) ? entry?.recording : null;
  return {
    version,
    status: run.status as RunStatus,
    mode: recording?.mode ?? (isGoing(run.status) ? 'starting' : null),
    ask: recording?.ask ?? null,
    askId: recording?.askId ?? 0,
    thinking: recording?.thinking ?? false,
    current: recording?.current ?? 0,
    seen: recording?.seen.pages.length ?? 0,
    recorded:
      recording?.recorded ?? (await db.recordingStep.count({ where: { recordingId: runId } })),
    endReason: run.endReason as RunEnd | null,
    spent: await spentOnRun(runId),
    demoId: run.demoId,
    log: log.map((l) => ({ n: l.n, code: l.code, detail: l.detail, at: l.at.toISOString() })),
  };
}

/** The browser's screen, once it is newer than picture number `after`. */
export async function runScreen(
  actorId: string,
  runId: string,
  after: number,
  signal?: AbortSignal,
) {
  await runFor(actorId, runId);
  const recording = live.get(runId)?.recording;
  if (!recording) {
    await pause(300);
    return null;
  }
  return recording.live.next(after, WAIT_MS, signal);
}

const Percent = z.number().min(0).max(100);
const Scroll = z.number().min(-5000).max(5000);
const Input = z.discriminatedUnion('type', [
  z.object({ type: z.literal('click'), x: Percent, y: Percent, double: z.boolean().optional() }),
  z.object({ type: z.literal('hide'), x: Percent, y: Percent }),
  z.object({ type: z.literal('scroll'), x: Percent, y: Percent, dx: Scroll, dy: Scroll }),
  z.object({ type: z.literal('text'), text: z.string().min(1).max(5000) }),
  z.object({ type: z.literal('key'), key: z.string().max(20) }),
  z.object({ type: z.literal('back') }),
]) satisfies z.ZodType<UserInput>;

const AnswerInput = z.discriminatedUnion('do', [
  z.object({ do: z.literal('allow') }),
  z.object({ do: z.literal('deny') }),
  z.object({ do: z.literal('continue') }),
  z.object({ do: z.literal('skip') }),
  z.object({ do: z.literal('retry'), text: z.string().max(300).optional() }),
]) satisfies z.ZodType<Reply>;

export const ControlInput = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['pause', 'take_over', 'resume', 'stop']) }),
  /** `askId` is the question the person saw, so a late click can't answer a newer one. */
  z.object({
    type: z.literal('reply'),
    askId: z.number().int(),
    reply: AnswerInput,
    remember: z.boolean().optional(),
  }),
  z.object({ type: z.literal('input'), input: Input }),
]);
export type ControlInput = z.infer<typeof ControlInput>;

export async function controlRun(actorId: string, runId: string, control: ControlInput) {
  const run = await runFor(actorId, runId);
  const entry = live.get(runId);
  if (control.type === 'stop' && entry) {
    entry.stopped = true;
    entry.stop.abort();
  }
  const recording = entry?.recording;
  if (!recording) return;
  switch (control.type) {
    case 'pause':
      return recording.pause();
    case 'take_over':
      return recording.takeOver();
    case 'resume':
      return recording.resume();
    case 'stop':
      return recording.stop();
    case 'input':
      return recording.input(control.input);
    case 'reply': {
      const { ask } = recording;
      if (!ask || recording.askId !== control.askId) return;
      if (control.remember && ask.kind === 'sign_in' && control.reply.do === 'continue') {
        const session = await recording.session();
        const request = RecordingRequest.parse(run.request);
        if (session) await saveSession(run, new URL(request.url).host, session);
      }
      recording.reply(control.reply);
    }
  }
}

// ---------------------------------------------------------------------------
// The pages
// ---------------------------------------------------------------------------

/** Everything the page of one recording needs. */
export async function getRun(actorId: string, runId: string) {
  const run = await runFor(actorId, runId);
  const summary = await aiSummary(run.workspaceId);
  const approved = run.plan ? RecordingPlan.parse(run.plan) : null;
  const request = RecordingRequest.parse(run.request);
  const site = new URL(request.url).host;
  return {
    id: run.id,
    workspaceId: run.workspaceId,
    status: run.status as RunStatus,
    request,
    site,
    questions: run.questions ? Questions.parse(run.questions) : [],
    plan: approved,
    /** The pages the plan was made from. One that was seen with a menu or form open counts once. */
    seen: run.explored
      ? [
          ...new Map(
            Exploration.parse(run.explored).pages.map(({ path, title }) => [
              path + title,
              { path, title },
            ]),
          ).values(),
        ]
      : [],
    /** Signed in just now, for this recording only. */
    staysSignedIn: kept.get(run.id)?.signedIn ?? false,
    updatesDemoId: run.updatesDemoId,
    ai: summary && {
      recipient: summary.recipient,
      model: summary.model,
      recordingLimit: summary.recordingLimit,
      left: Math.max(0, summary.monthlyLimit - summary.spent),
      /** Dollars for one step. */
      perStep:
        (estimateTokens(1).input * summary.inputPrice +
          estimateTokens(1).output * summary.outputPrice) /
        1e6,
    },
    hasSession:
      request.signIn &&
      (await db.browserSession.count({
        where: {
          workspaceId: run.workspaceId,
          userId: actorId,
          site,
          expiresAt: { gt: new Date() },
        },
      })) > 0,
  };
}

/** The person's recordings that still need something, newest first. */
export async function listOpenRuns(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  await endStaleRuns();
  const runs = await db.recordingRun.findMany({
    where: { workspaceId, userId: actorId, demoId: null },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return runs.map((run) => {
    const request = RecordingRequest.parse(run.request);
    return {
      id: run.id,
      title: (run.plan && RecordingPlan.parse(run.plan).title) || request.prompt.slice(0, 80),
      site: new URL(request.url).host,
      status: run.status as RunStatus,
      again: !!run.updatesDemoId,
      createdAt: run.createdAt.toISOString(),
    };
  });
}

// ---------------------------------------------------------------------------
// "Record again": comparing and replacing pictures
// ---------------------------------------------------------------------------

async function pairs(actorId: string, runId: string) {
  const run = await runFor(actorId, runId);
  if (!run.updatesDemoId || run.status !== 'ended') throw new WorkspaceError('not_found');
  const demoId = run.updatesDemoId;
  const state = await readDocState(actorId, demoId);
  const doc = docFromUpdate(state);
  // A demo's step keeps the id of the recorded step it was made from.
  const first = await planOfDemo(demoId);
  const before = await db.recordingStep.findMany({ where: { recordingId: first?.id ?? '' } });
  const after = await db.recordingStep.findMany({ where: { recordingId: runId } });
  const beforeById = new Map(before.map((s) => [s.id, s]));
  const afterByKey = new Map(after.flatMap((s) => (s.planKey ? [[s.planKey, s] as const] : [])));
  const steps = readSteps(doc).map((step, index) => {
    const origin = beforeById.get(step.id);
    const fresh = (origin?.planKey && afterByKey.get(origin.planKey)) || null;
    return { step, index, origin, fresh, edited: !!origin && origin.assetId !== step.assetId };
  });
  return { run, demoId, doc, steps };
}

/**
 * The newly recorded page for a step, with the changes and links of the old one wherever the
 * same element is there again. null if the step only has a picture, by choice or for want of a page.
 */
async function nextPage(
  workspaceId: string,
  { step, origin, fresh }: Awaited<ReturnType<typeof pairs>>['steps'][number],
): Promise<{ page: StepPage; lost: boolean } | null> {
  if (!fresh?.pageAssetId || (origin?.pageAssetId && !step.page && !step.pageAside)) return null;
  const page = { assetId: fresh.pageAssetId, edits: [], links: [], guide: true };
  const old: DraftStep['page'] = step.page ?? step.pageAside ?? null;
  if (!old) return { page, lost: false };
  if (!old.edits.length && !old.links.length)
    return { page: { ...page, guide: old.guide }, lost: false };
  const [from, to] = [
    await pageOf(workspaceId, old.assetId),
    await pageOf(workspaceId, fresh.pageAssetId),
  ];
  const edits = sameEdits(from, old.edits, to);
  const links = old.links.flatMap((link) => {
    const k = sameElement(from, link.k, to);
    return k === null ? [] : [{ ...link, k }];
  });
  return {
    page: { ...page, guide: old.guide, edits, links },
    lost: edits.length < old.edits.length || links.length < old.links.length,
  };
}

/**
 * What a new recording points out in a step that pointed at nothing when it was recorded. A
 * caption goes with it, unless someone wrote their own.
 */
function newHighlight({ step, origin, fresh }: Awaited<ReturnType<typeof pairs>>['steps'][number]) {
  if (!origin || !fresh || step.hotspot || step.kind !== 'image') return null;
  const [old, now] = [RecordedStep.parse(origin.data), RecordedStep.parse(fresh.data)];
  const spot = recordedHotspot(now);
  // If it had one, somebody took it away.
  if (spot?.style !== 'spotlight' || recordedHotspot(old)) return null;
  const own = step.caption.trim() && step.caption !== old.caption;
  return { spot, caption: own || now.caption === step.caption ? null : now.caption || null };
}

/** Old and new pictures side by side. */
export async function compareRun(actorId: string, runId: string) {
  const { run, demoId, steps } = await pairs(actorId, runId);
  const images = await signAssets(
    run.workspaceId,
    [
      ...new Set(
        steps.flatMap(({ step, fresh }) => [
          ...(step.assetId ? [step.assetId] : []),
          ...(fresh ? [fresh.assetId] : []),
        ]),
      ),
    ],
    EDITOR_LINK_SECONDS,
  );
  const lost = new Set<string>();
  for (const pair of steps)
    if (pair.fresh && (await nextPage(run.workspaceId, pair))?.lost) lost.add(pair.step.id);
  const byId = new Map(images.map((i) => [i.id, i]));
  const src = (id: string) => {
    const image = byId.get(id);
    return image ? { src: image.src, srcset: image.srcset } : null;
  };
  return {
    demoId,
    steps: steps
      .map((pair) => ({ ...pair, light: newHighlight(pair) }))
      .map(({ step, index, fresh, edited, light }) => ({
        id: step.id,
        highlight: light && { caption: light.caption },
        number: index + 1,
        caption: step.heading || step.caption,
        before: step.assetId ? src(step.assetId) : null,
        after: fresh && src(fresh.assetId),
        /** Changed by hand after recording, in a way the new one wouldn't have. */
        edited: edited || lost.has(step.id),
      })),
  };
}

/** Puts the chosen new pictures into the draft. Captions people wrote, forms and styling stay. */
export async function applyRun(actorId: string, runId: string, stepIds: string[]) {
  const { run, demoId, doc, steps } = await pairs(actorId, runId);
  const chosen = new Set(stepIds);
  const before = Y.encodeStateVector(doc);
  const replaced: {
    id: string;
    assetId: string;
    pageAssetId: string | null;
    pageElement: number | null;
    data: Prisma.InputJsonValue;
  }[] = [];
  for (const pair of steps) {
    const { step, origin, fresh } = pair;
    if (!origin || !fresh || !chosen.has(step.id)) continue;
    const data = RecordedStep.parse(fresh.data);
    const made = await nextPage(run.workspaceId, pair);
    // Someone chose the picture: the new page is only there for the way back.
    const aside = !step.page && !!step.pageAside;
    const next = aside ? null : made;
    const spot = recordedHotspot(data);
    const light = newHighlight(pair);
    setStepImage(doc, step.id, fresh.assetId);
    if (next) setStepPage(doc, step.id, next.page);
    // Without a new page the old one would go on showing the old look.
    else if (step.page || (aside && !made)) setStepPage(doc, step.id, null);
    else if (aside) setPageAside(doc, step.id, { ...made!.page, spot: null });
    // A hotspot someone removed stays removed; a moved one follows the new picture.
    if (step.hotspot && spot)
      setHotspot(doc, step.id, {
        ...spot,
        k: next ? fresh.pageElement : null,
        style: step.hotspot.style,
        side: step.hotspot.side,
      });
    if (light) setHotspot(doc, step.id, { ...light.spot, k: next ? fresh.pageElement : null });
    if (light?.caption) updateText(captionText(doc, step.id)!, light.caption);
    replaced.push({
      id: origin.id,
      assetId: fresh.assetId,
      pageAssetId: fresh.pageAssetId,
      pageElement: fresh.pageElement,
      // Tells the next one what was recorded and what somebody changed.
      data: json({
        ...data,
        id: origin.id,
        index: origin.index,
        caption: light?.caption ?? RecordedStep.parse(origin.data).caption,
      }),
    });
  }
  const count = replaced.length;
  if (count) await applyDocUpdate(actorId, demoId, Y.encodeStateAsUpdate(doc, before), null);
  await db.$transaction(async (tx) => {
    // So the next "Record again" doesn't take these for pictures changed by hand.
    for (const { id, ...data } of replaced) await tx.recordingStep.update({ where: { id }, data });
    await tx.recordingRun.delete({ where: { id: runId } });
    await tx.recording.deleteMany({ where: { id: runId } });
    await audit(tx, {
      action: 'recording.update_demo',
      actorId,
      workspaceId: run.workspaceId,
      targetType: 'demo',
      targetId: demoId,
      metadata: { pictures: count },
    });
  });
  return { demoId, count };
}
