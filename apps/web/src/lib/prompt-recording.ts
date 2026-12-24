import 'server-only';
import { randomUUID } from 'node:crypto';
import {
  askForPlan,
  Changes,
  CostLimit,
  estimateTokens,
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
import { AiError } from '@kliki/ai';
import { hotspotFor } from '@kliki/capture';
import { db, type Prisma } from '@kliki/db';
import { docFromUpdate, readSteps, setHotspot, setStepImage, Y } from '@kliki/doc';
import { BlockedAddress, checkUrl } from '@kliki/netguard';
import { RecordedStep, RECORDING_LIMITS } from '@kliki/schema';
import { z } from 'zod';
import { getEnv } from '@/env';
import { aiFor, aiMessages, aiSummary, OverBudget, spentOnRun } from './ai';
import { EDITOR_LINK_SECONDS, signAssets } from './assets';
import { audit } from './audit';
import { applyDocUpdate, demoFor, readDocState } from './demos';
import { rateLimit } from './rate-limit';
import { addRecordedStep, finishRecording, startRecording } from './recorder';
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
  /** Log entries and the last writes, in order. */
  writes: Promise<unknown>;
  done: Promise<void>;
};
const shared = globalThis as unknown as { __recordings?: Map<string, Live> };
const live = (shared.__recordings ??= new Map());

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
) {
  const ai = await aiFor(run.workspaceId, { userId: run.userId, purpose: 'plan', runId: run.id });
  try {
    const { value } = await askForPlan(ai, request, answers, AbortSignal.timeout(180_000));
    if (!value.plan && !value.questions.length) throw new RuleError('recordings.errors.noPlan');
    return value;
  } catch (error) {
    throw asRule(error);
  }
}

export async function createRun(actorId: string, workspaceId: string, input: RecordingRequest) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const request = RecordingRequest.parse({ ...input, url: checkStart(input.url) });
  if (!(await rateLimit(`plan:${actorId}`, 30, 3600))) throw new RuleError('common.rateLimited');
  const run = { id: randomUUID(), workspaceId, userId: actorId };
  const { plan: made, questions } = await plan(run, request, []);
  await db.recordingRun.create({
    data: {
      ...run,
      request: json(request),
      status: made ? 'review' : 'questions',
      ...(made ? { plan: json(made) } : { questions: json(questions) }),
    },
  });
  return run.id;
}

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
  const ai = await aiFor(run.workspaceId, { userId: actorId, purpose: 'record', runId });
  const summary = await aiSummary(run.workspaceId);
  if (
    summary &&
    summary.inputPrice + summary.outputPrice > 0 &&
    summary.spent >= summary.monthlyLimit
  )
    throw new RuleError('recordings.errors.monthLimit');

  // No waiting between these checks and taking the place.
  for (const other of live.values())
    if (other.userId === actorId) throw new RuleError('recordings.errors.oneAtATime');
  if (live.size >= MAX_AT_ONCE) throw new RuleError('recordings.errors.busy');
  const entry: Live = {
    recording: null,
    changes: new Changes(),
    userId: actorId,
    stopped: false,
    writes: Promise.resolve(),
    done: Promise.resolve(),
  };
  live.set(runId, entry);

  let browser;
  try {
    const { count } = await db.recordingRun.updateMany({
      where: { id: runId, status: 'review' },
      data: {
        status: 'active',
        plan: json(approved),
        approvedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });
    if (!count) {
      live.delete(runId);
      return;
    }
    const settings = browserSettings();
    const proxy = await sharedProxy(settings);
    browser = await openBrowser(settings);
    const site = new URL(request.url).host;
    const actor = { userId: actorId, deviceId: null };
    await startRecording(actor, {
      id: runId,
      workspaceId: run.workspaceId,
      title: approved.title,
    });
    await audit(db, {
      action: 'recording.start',
      actorId,
      workspaceId: run.workspaceId,
      targetType: 'recording',
      targetId: runId,
      metadata: { site },
    });
    let n = 0;
    let overMonth = false;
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
      session: request.signIn ? await savedSession(run, site) : null,
      hooks: {
        onStep: ({ step, image, planKey }) => addRecordedStep(actor, runId, step, image, planKey),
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
        await endRun(run, overMonth ? 'month_limit' : reason, approved.endText);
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
    await db.recordingRun.updateMany({
      where: { id: runId, status: 'active' },
      data: { status: 'review', approvedAt: null },
    });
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
  if (run.status === 'active' || run.demoId) throw new WorkspaceError('not_found');
  await db.$transaction([
    db.recording.deleteMany({ where: { id: runId, demoId: null } }),
    db.recordingRun.delete({ where: { id: runId } }),
  ]);
}

/** Runs whose server stopped. Their steps are kept, for the person to decide. */
export async function endStaleRuns(now = new Date()) {
  await db.recordingRun.updateMany({
    where: {
      status: 'active',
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
      status: { not: 'active' },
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
  if (news && run.status === 'active') {
    const changes = live.get(runId)?.changes;
    await (changes ? changes.after(news.after, WAIT_MS, news.signal) : pause(1000));
    run = await runFor(actorId, runId);
  }
  const entry = live.get(runId);
  // Read before the rest: a change from here on counts as news next time.
  const version = entry?.changes.version ?? 0;
  if (run.status === 'active' && !entry) {
    await endStaleRuns();
    run = await runFor(actorId, runId);
  }
  const log = await db.recordingAction.findMany({
    where: { runId },
    orderBy: { n: 'desc' },
    take: 200,
  });
  const recording = run.status === 'active' ? entry?.recording : null;
  return {
    version,
    status: run.status as RunStatus,
    mode: recording?.mode ?? (run.status === 'active' ? 'starting' : null),
    ask: recording?.ask ?? null,
    askId: recording?.askId ?? 0,
    thinking: recording?.thinking ?? false,
    current: recording?.current ?? 0,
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
  if (control.type === 'stop' && entry && !entry.recording) entry.stopped = true;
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
  const byId = new Map(images.map((i) => [i.id, i]));
  const src = (id: string) => {
    const image = byId.get(id);
    return image ? { src: image.src, srcset: image.srcset } : null;
  };
  return {
    demoId,
    steps: steps.map(({ step, index, fresh, edited }) => ({
      id: step.id,
      number: index + 1,
      caption: step.heading || step.caption,
      before: step.assetId ? src(step.assetId) : null,
      after: fresh && src(fresh.assetId),
      /** The picture was blurred or replaced after recording. The new one wouldn't have that. */
      edited,
    })),
  };
}

/** Puts the chosen new pictures into the draft. Captions, forms and styling stay. */
export async function applyRun(actorId: string, runId: string, stepIds: string[]) {
  const { run, demoId, doc, steps } = await pairs(actorId, runId);
  const chosen = new Set(stepIds);
  const before = Y.encodeStateVector(doc);
  const replaced: { id: string; assetId: string }[] = [];
  for (const { step, origin, fresh } of steps) {
    if (!origin || !fresh || !chosen.has(step.id)) continue;
    const data = RecordedStep.parse(fresh.data);
    const spot = hotspotFor(data.click, data.box);
    setStepImage(doc, step.id, fresh.assetId);
    // A hotspot someone removed stays removed; a moved one follows the new picture.
    if (step.hotspot && spot)
      setHotspot(doc, step.id, { ...spot, style: step.hotspot.style, side: step.hotspot.side });
    replaced.push({ id: origin.id, assetId: fresh.assetId });
  }
  const count = replaced.length;
  if (count) await applyDocUpdate(actorId, demoId, Y.encodeStateAsUpdate(doc, before), null);
  await db.$transaction(async (tx) => {
    // So the next "Record again" doesn't take these for pictures changed by hand.
    for (const { id, assetId } of replaced)
      await tx.recordingStep.update({ where: { id }, data: { assetId } });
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
