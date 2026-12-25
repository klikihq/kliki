import 'server-only';
import { db, type Prisma } from '@kliki/db';
import type { PrivacyInput } from '@kliki/schema';
import { audit } from './audit';
import { requireAccess, WorkspaceError } from './workspaces';
import { DELIVERY_DAYS } from './webhooks';

/** Rules about viewers' personal data: what is asked, how long it is kept, and deleting it. */

type Tx = Prisma.TransactionClient;

/** Deletes visits and answers, and every webhook message about them. */
export async function deleteVisits(
  tx: Tx,
  visits: Prisma.ViewSessionWhereInput,
  responses: Prisma.FormResponseWhereInput,
) {
  const sessions = await tx.viewSession.findMany({ where: visits, select: { id: true } });
  const answers = await tx.formResponse.findMany({ where: responses, select: { id: true } });
  const sessionIds = sessions.map((s) => s.id);
  const responseIds = answers.map((a) => a.id);
  await tx.webhookDelivery.deleteMany({
    where: { OR: [{ sessionId: { in: sessionIds } }, { responseId: { in: responseIds } }] },
  });
  await tx.formResponse.deleteMany({ where: { id: { in: responseIds } } });
  await tx.viewSession.deleteMany({ where: { id: { in: sessionIds } } });
  return { visits: sessionIds.length, answers: responseIds.length };
}

/** Deletes questions to the assistant, and every webhook message about them. */
export async function deleteQuestions(tx: Tx, where: Prisma.AssistantQuestionWhereInput) {
  const ids = (await tx.assistantQuestion.findMany({ where, select: { id: true } })).map(
    (q) => q.id,
  );
  await tx.webhookDelivery.deleteMany({ where: { questionId: { in: ids } } });
  await tx.assistantQuestion.deleteMany({ where: { id: { in: ids } } });
}

/**
 * Deletes everything known about the person behind a visit or an answer: all
 * visits from the same browsers and all answers with the same email address.
 * People who share a browser can't be told apart, so theirs goes too.
 */
export async function deletePerson(
  actorId: string,
  workspaceId: string,
  target: { visitId: string } | { responseId: string },
) {
  await requireAccess(workspaceId, actorId, 'people.delete');
  return db.$transaction(
    async (tx) => {
      const start =
        'visitId' in target
          ? await tx.viewSession.findFirst({
              where: { id: target.visitId, workspaceId },
              select: { visitorId: true, responses: { select: { email: true } } },
            })
          : await tx.formResponse
              .findFirst({
                where: { id: target.responseId, workspaceId },
                select: { visitorId: true, email: true },
              })
              .then((r) => r && { visitorId: r.visitorId, responses: [{ email: r.email }] });
      if (!start) throw new WorkspaceError('not_found');

      const emails = new Set(start.responses.flatMap((r) => (r.email ? [r.email] : [])));
      const visitors = new Set(start.visitorId ? [start.visitorId] : []);
      // Follow browsers to emails and back until nothing new turns up.
      for (let known = -1; known !== emails.size + visitors.size;) {
        known = emails.size + visitors.size;
        const linked = await tx.formResponse.findMany({
          where: {
            workspaceId,
            OR: [{ email: { in: [...emails] } }, { visitorId: { in: [...visitors] } }],
          },
          select: { email: true, visitorId: true },
        });
        for (const row of linked) {
          if (row.email) emails.add(row.email);
          if (row.visitorId) visitors.add(row.visitorId);
        }
      }
      const deleted = await deleteVisits(
        tx,
        { workspaceId, visitorId: { in: [...visitors] } },
        {
          workspaceId,
          OR: [
            { email: { in: [...emails] } },
            { visitorId: { in: [...visitors] } },
            ...('responseId' in target ? [{ id: target.responseId }] : []),
          ],
        },
      );
      await deleteQuestions(tx, { workspaceId, email: { in: [...emails] } });
      // The log says that someone was deleted, never who.
      await audit(tx, { action: 'person.delete', actorId, workspaceId, metadata: deleted });
      return deleted;
    },
    { timeout: 30_000 },
  );
}

export async function getPrivacy(actorId: string, workspaceId: string): Promise<PrivacyInput> {
  const { workspace } = await requireAccess(workspaceId, actorId, 'privacy.manage');
  return {
    askFirst: workspace.askFirst,
    keepVisitsDays: workspace.keepVisitsDays,
    keepLeadsDays: workspace.keepLeadsDays,
  };
}

export async function updatePrivacy(actorId: string, workspaceId: string, input: PrivacyInput) {
  await requireAccess(workspaceId, actorId, 'privacy.manage');
  await db.$transaction(async (tx) => {
    await tx.workspace.update({ where: { id: workspaceId }, data: input });
    await audit(tx, { action: 'privacy.update', actorId, workspaceId, metadata: { ...input } });
  });
}

/** Deletes what is past its time, a workspace at a time. */
export async function runRetention(now = new Date()) {
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const workspaces = await db.workspace.findMany({
    where: { OR: [{ keepVisitsDays: { not: null } }, { keepLeadsDays: { not: null } }] },
    select: { id: true, keepVisitsDays: true, keepLeadsDays: true },
  });
  const none = { id: { in: [] } };
  for (const w of workspaces) {
    await db.$transaction(
      async (tx) => {
        // A question with an address is a request to be called back, so it counts as an answer.
        if (w.keepVisitsDays !== null)
          await deleteQuestions(tx, {
            workspaceId: w.id,
            email: null,
            createdAt: { lt: before(w.keepVisitsDays) },
          });
        if (w.keepLeadsDays !== null)
          await deleteQuestions(tx, {
            workspaceId: w.id,
            email: { not: null },
            createdAt: { lt: before(w.keepLeadsDays) },
          });
        await deleteVisits(
          tx,
          w.keepVisitsDays === null
            ? none
            : { workspaceId: w.id, startedAt: { lt: before(w.keepVisitsDays) } },
          w.keepLeadsDays === null
            ? none
            : { workspaceId: w.id, createdAt: { lt: before(w.keepLeadsDays) } },
        );
      },
      { timeout: 60_000 },
    );
  }
  await db.webhookDelivery.deleteMany({ where: { createdAt: { lt: before(DELIVERY_DAYS) } } });
  // Counters nobody has used for a day, so nothing about visitors lingers.
  await db.rateLimit.deleteMany({
    where: { lastRequest: { lt: BigInt(now.getTime() - 86_400_000) } },
  });
}
