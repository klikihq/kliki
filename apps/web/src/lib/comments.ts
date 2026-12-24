import 'server-only';
import { db } from '@kliki/db';
import type { CommentInput } from '@kliki/schema';
import { demoFor } from './demos';
import { can } from './permissions';
import { RuleError } from './rule-error';
import { WorkspaceError } from './workspaces';

/** Notes on steps, for the people who make a demo. They are never part of the demo itself. */

const PER_DEMO = 2000;

export type CommentView = {
  id: string;
  place: string;
  body: string;
  /** null when that person's account is gone. */
  author: string | null;
  createdAt: string;
  resolved: boolean;
  canDelete: boolean;
};

export async function listComments(actorId: string, demoId: string): Promise<CommentView[]> {
  const { member } = await demoFor(actorId, demoId, 'demos.edit');
  const rows = await db.comment.findMany({
    where: { demoId },
    include: { author: { select: { name: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: PER_DEMO,
  });
  return rows.map((c) => ({
    id: c.id,
    place: c.place,
    body: c.body,
    author: c.author?.name ?? null,
    createdAt: c.createdAt.toISOString(),
    resolved: c.resolvedAt !== null,
    canDelete: c.authorId === actorId || can(member.role, 'members.manage'),
  }));
}

export async function addComment(actorId: string, input: CommentInput) {
  const { demo } = await demoFor(actorId, input.demoId, 'demos.edit');
  if ((await db.comment.count({ where: { demoId: demo.id } })) >= PER_DEMO)
    throw new RuleError('comments.tooMany');
  await db.comment.create({
    data: {
      workspaceId: demo.workspaceId,
      demoId: demo.id,
      place: input.place,
      body: input.body,
      authorId: actorId,
    },
  });
}

async function commentFor(actorId: string, id: string) {
  const comment = await db.comment.findUnique({ where: { id } });
  if (!comment) throw new WorkspaceError('not_found');
  const { member } = await demoFor(actorId, comment.demoId, 'demos.edit');
  return { comment, member };
}

export async function resolveComment(actorId: string, id: string, resolved: boolean) {
  const { comment } = await commentFor(actorId, id);
  await db.comment.update({
    where: { id: comment.id },
    data: { resolvedAt: resolved ? new Date() : null },
  });
  return comment.demoId;
}

/** Your own, or anyone's for an admin. */
export async function deleteComment(actorId: string, id: string) {
  const { comment, member } = await commentFor(actorId, id);
  if (comment.authorId !== actorId && !can(member.role, 'members.manage'))
    throw new WorkspaceError('forbidden');
  await db.comment.deleteMany({ where: { id: comment.id } });
  return comment.demoId;
}
