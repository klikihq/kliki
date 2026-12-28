import 'server-only';
import { db } from '@kliki/db';
import { Board, boardImages } from '@kliki/studio/board';
import { templateOf } from '@kliki/studio/template';
import { z } from 'zod';
import { RuleError } from './rule-error';
import { requireAccess } from './workspaces';

/** Styles of videos that a workspace uses again. */
const MOST = 50;
export const SaveTemplate = z.object({
  name: z.string().trim().min(1, 'video.errors.templateName').max(60),
  board: Board,
});
export type VideoTemplate = { id: string; name: string; board: Board };

export async function listTemplates(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const rows = await db.videoTemplate.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'asc' },
  });
  return rows.flatMap((r): VideoTemplate[] => {
    const board = Board.safeParse(r.board);
    return board.success ? [{ id: r.id, name: r.name, board: board.data }] : [];
  });
}

export async function saveTemplate(actorId: string, workspaceId: string, raw: unknown) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const { name, board: whole } = SaveTemplate.parse(raw);
  const board = templateOf(whole);
  const assetIds = boardImages(board);
  const known = await db.asset.count({
    where: { workspaceId, kind: 'img', id: { in: assetIds } },
  });
  if (known !== assetIds.length) throw new RuleError('demoErrors.foreignAsset');
  if ((await db.videoTemplate.count({ where: { workspaceId } })) >= MOST)
    throw new RuleError('video.errors.templatesFull');
  const { id } = await db.videoTemplate.create({
    data: { workspaceId, name, board, assetIds, createdById: actorId },
  });
  return { id, name, board };
}

export async function deleteTemplate(actorId: string, workspaceId: string, id: string) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  await db.videoTemplate.deleteMany({ where: { id, workspaceId } });
}
