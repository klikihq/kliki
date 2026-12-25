'use server';

import { fieldErrors } from '@kliki/schema';
import { refresh } from 'next/cache';
import { toActionError, type ActionState } from '@/lib/action-state';
import {
  AssistantInput,
  deleteQuestion,
  saveAssistant,
  setHandled,
  type AssistantInput as Input,
} from '@/lib/assistant';
import { requireUser } from '@/lib/session';

async function change(work: (userId: string) => Promise<void>, success?: ActionState['success']) {
  const user = await requireUser();
  try {
    await work(user.id);
  } catch (error) {
    return toActionError(error);
  }
  refresh();
  return { ok: true, ...(success ? { success } : {}) } satisfies ActionState;
}

export async function saveAssistantAction(workspaceId: string, input: Input): Promise<ActionState> {
  const parsed = AssistantInput.safeParse(input);
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  return change((userId) => saveAssistant(userId, workspaceId, parsed.data), 'assistant.saved');
}

export async function questionDoneAction(questionId: string): Promise<ActionState> {
  return change((userId) => setHandled(userId, questionId));
}

export async function deleteQuestionAction(questionId: string): Promise<ActionState> {
  return change((userId) => deleteQuestion(userId, questionId));
}
