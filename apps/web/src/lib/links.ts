import 'server-only';
import { randomBytes } from 'node:crypto';
import { db } from '@kliki/db';
import { TRACKING_LIMITS, type ShareLinkInput } from '@kliki/schema';
import { audit } from './audit';
import { demoFor } from './demos';
import { deleteVisits } from './people';
import { RuleError } from './rule-error';
import { WorkspaceError } from './workspaces';

/** Links made for one person or place. The address holds only a random code. */

export async function listShareLinks(actorId: string, demoId: string) {
  await demoFor(actorId, demoId, 'links.manage');
  const links = await db.shareLink.findMany({
    where: { demoId },
    orderBy: { createdAt: 'desc' },
    take: TRACKING_LIMITS.links,
  });
  return links.map((l) => ({
    id: l.id,
    name: l.name,
    code: l.code,
    values: l.values as Record<string, string>,
    createdAt: l.createdAt.toISOString(),
  }));
}

export async function createShareLink(actorId: string, input: ShareLinkInput) {
  const { demo } = await demoFor(actorId, input.demoId, 'links.manage');
  if ((await db.shareLink.count({ where: { demoId: demo.id } })) >= TRACKING_LIMITS.links)
    throw new RuleError('links.tooMany');
  const values = Object.fromEntries(Object.entries(input.values).filter(([, v]) => v));
  return db.$transaction(async (tx) => {
    const link = await tx.shareLink.create({
      data: {
        workspaceId: demo.workspaceId,
        demoId: demo.id,
        code: randomBytes(9).toString('base64url'),
        name: input.name,
        values,
        createdById: actorId,
      },
    });
    await audit(tx, {
      action: 'link.create',
      actorId,
      workspaceId: demo.workspaceId,
      targetType: 'link',
      targetId: link.id,
    });
    return { id: link.id, code: link.code };
  });
}

/** The address keeps opening the demo afterwards, but as an ordinary link. */
export async function deleteShareLink(actorId: string, linkId: string, withVisits: boolean) {
  const link = await db.shareLink.findUnique({ where: { id: linkId } });
  if (!link) throw new WorkspaceError('not_found');
  await demoFor(actorId, link.demoId, 'links.manage');
  if (withVisits) await demoFor(actorId, link.demoId, 'people.delete');
  await db.$transaction(async (tx) => {
    if (withVisits) await deleteVisits(tx, { linkId }, { linkId });
    await tx.shareLink.delete({ where: { id: linkId } });
    await audit(tx, {
      action: 'link.delete',
      actorId,
      workspaceId: link.workspaceId,
      targetType: 'link',
      targetId: linkId,
      metadata: { withVisits },
    });
  });
}

/** For visitors: the link behind a code, if it belongs to this demo. */
export async function findShareLink(demoId: string, code: string | null) {
  if (!code || !/^[A-Za-z0-9_-]{8,32}$/.test(code)) return null;
  const link = await db.shareLink.findUnique({ where: { code } });
  return link?.demoId === demoId
    ? { id: link.id, values: link.values as Record<string, string> }
    : null;
}
