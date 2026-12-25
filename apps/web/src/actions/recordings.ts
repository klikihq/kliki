'use server';

import { RecordingPlan, RecordingRequest } from '@kliki/autopilot/plan';
import { fieldErrors } from '@kliki/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { text, toActionError, type ActionState } from '@/lib/action-state';
import { AiSettingsInput, removeAiSettings, saveAiSettings } from '@/lib/ai';
import {
  answerQuestions,
  applyRun,
  approveRun,
  createRun,
  deleteSession,
  discardRun,
  exploreAgain,
  makeDemo,
  startAgain,
} from '@/lib/prompt-recording';
import { requireUser } from '@/lib/session';

/** Runs the work, then goes where it says. Broken rules become messages. */
async function change(
  work: (userId: string) => Promise<string | void>,
  success?: ActionState['success'],
): Promise<ActionState> {
  const user = await requireUser();
  let next: string | void;
  try {
    next = await work(user.id);
  } catch (error) {
    return toActionError(error);
  }
  if (next) redirect(next);
  refresh();
  return { ok: true, success };
}

const texts = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

export async function saveAiAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = AiSettingsInput.safeParse(texts(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  return change(
    (userId) => saveAiSettings(userId, text(form, 'workspaceId'), parsed.data),
    'ai.saved',
  );
}

export async function removeAiAction(workspaceId: string): Promise<ActionState> {
  return change((userId) => removeAiSettings(userId, workspaceId), 'ai.removed');
}

export async function createRunAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const values = texts(form);
  const workspaceId = text(form, 'workspaceId');
  const parsed = RecordingRequest.safeParse({
    ...values,
    maxSteps: Number(text(form, 'maxSteps')),
    signIn: text(form, 'signIn') === 'on',
    hideWords: text(form, 'hideWords')
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean),
  });
  const fields: Record<string, string> = {};
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const name = String(issue.path[0]);
      fields[name] =
        name === 'url'
          ? 'recordings.badUrl'
          : name === 'prompt'
            ? 'recordings.shortPrompt'
            : name === 'hideWords'
              ? 'recordings.hideShort'
              : 'common.errorGeneric';
    }
  if (parsed.success && !URL.canParse(parsed.data.url)) fields['url'] = 'recordings.badUrl';
  if (text(form, 'allowed') !== 'on') fields['allowed'] = 'recordings.mustAllow';
  if (!parsed.success || Object.keys(fields).length) return { fields };
  return change(
    async (userId) =>
      `/w/${workspaceId}/record/${await createRun(userId, workspaceId, parsed.data)}`,
  );
}

export async function answerAction(runId: string, answers: string[]): Promise<ActionState> {
  return change((userId) => answerQuestions(userId, runId, answers.slice(0, 2).map(String)));
}

export async function exploreAgainAction(runId: string): Promise<ActionState> {
  return change((userId) => exploreAgain(userId, runId));
}

export async function approveAction(runId: string, plan: RecordingPlan): Promise<ActionState> {
  const parsed = RecordingPlan.safeParse(plan);
  if (!parsed.success) return { error: 'recordings.planBad' };
  return change((userId) => approveRun(userId, runId, parsed.data));
}

export async function makeDemoAction(workspaceId: string, runId: string): Promise<ActionState> {
  return change(async (userId) => `/w/${workspaceId}/demos/${await makeDemo(userId, runId)}`);
}

export async function discardAction(workspaceId: string, runId: string): Promise<ActionState> {
  return change(async (userId) => {
    await discardRun(userId, runId);
    return `/w/${workspaceId}/record`;
  });
}

export async function recordAgainAction(demoId: string): Promise<ActionState> {
  return change(async (userId) => {
    const { workspaceId, runId } = await startAgain(userId, demoId);
    return `/w/${workspaceId}/record/${runId}`;
  });
}

export async function applyRunAction(
  workspaceId: string,
  runId: string,
  stepIds: string[],
): Promise<ActionState> {
  return change(async (userId) => {
    const { demoId } = await applyRun(userId, runId, stepIds.map(String));
    return `/w/${workspaceId}/demos/${demoId}`;
  });
}

export async function deleteSessionAction(sessionId: string): Promise<ActionState> {
  return change((userId) => deleteSession(userId, sessionId), 'recordings.deletedSession');
}
