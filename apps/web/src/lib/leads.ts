import 'server-only';
import { db, Prisma } from '@kliki/db';
import type { FormAnswer } from '@kliki/schema';
import { audit } from './audit';
import type { Cell } from './csv';
import { requireAccess } from './workspaces';

/** Answers people sent through forms in demos. */

export const LEADS_PER_PAGE = 25;
export type LeadsFilter = { demoId: string | null; search: string };

const where = (workspaceId: string, f: LeadsFilter): Prisma.FormResponseWhereInput => ({
  workspaceId,
  ...(f.demoId ? { demoId: f.demoId } : {}),
  ...(f.search
    ? {
        OR: [
          { email: { contains: f.search, mode: 'insensitive' } },
          { name: { contains: f.search, mode: 'insensitive' } },
        ],
      }
    : {}),
});

export async function listLeads(
  actorId: string,
  workspaceId: string,
  filter: LeadsFilter,
  page: number,
) {
  await requireAccess(workspaceId, actorId, 'leads.view');
  const [total, rows, demos] = await Promise.all([
    db.formResponse.count({ where: where(workspaceId, filter) }),
    db.formResponse.findMany({
      where: where(workspaceId, filter),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { demo: { select: { title: true } }, link: { select: { name: true } } },
      skip: (page - 1) * LEADS_PER_PAGE,
      take: LEADS_PER_PAGE,
    }),
    db.demo.findMany({
      where: { workspaceId, responses: { some: {} } },
      select: { id: true, title: true },
      orderBy: { title: 'asc' },
    }),
  ]);
  return {
    total,
    demos,
    leads: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      demoId: r.demoId,
      demoTitle: r.demo.title,
      link: r.link?.name ?? null,
      visitId: r.sessionId,
      createdAt: r.createdAt.toISOString(),
      answers: r.answers as FormAnswer[],
    })),
  };
}

export async function exportLeads(actorId: string, workspaceId: string, filter: LeadsFilter) {
  await requireAccess(workspaceId, actorId, 'leads.view');
  await audit(db, { action: 'leads.export', actorId, workspaceId });
  // One column per question, in the order the questions first appeared.
  const questions = await db.$queryRaw<{ label: string }[]>`
    SELECT a->>'label' AS label FROM "FormResponse" r, jsonb_array_elements(r.answers) WITH ORDINALITY AS x(a, place)
    WHERE r."workspaceId" = ${workspaceId}
      ${filter.demoId ? Prisma.sql`AND r."demoId" = ${filter.demoId}` : Prisma.empty}
    GROUP BY 1 ORDER BY min(r."createdAt"), min(x.place)`;
  const labels = questions.map((q) => q.label);
  async function* rows(): AsyncGenerator<Cell[]> {
    yield ['Sent (UTC)', 'Demo', 'Name', 'Email', 'Tracked link', ...labels];
    let cursor: string | undefined;
    for (;;) {
      const batch = await db.formResponse.findMany({
        where: where(workspaceId, filter),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: { demo: { select: { title: true } }, link: { select: { name: true } } },
        take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const r of batch) {
        const answers = r.answers as FormAnswer[];
        yield [
          r.createdAt.toISOString(),
          r.demo.title,
          r.name,
          r.email,
          r.link?.name,
          ...labels.map((label) => answers.find((a) => a.label === label)?.value),
        ];
      }
      if (batch.length < 500) return;
      cursor = batch.at(-1)!.id;
    }
  }
  return rows();
}
