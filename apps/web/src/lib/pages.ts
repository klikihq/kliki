import 'server-only';
import { db } from '@kliki/db';
import {
  pageProblem,
  RoutingContent,
  ShowcaseContent,
  type PageInput,
  type PageKind,
} from '@kliki/schema';
import { signAssets, type SignedImage } from './assets';
import { audit } from './audit';
import { newPublicId } from './demos';
import { pageProblemMessages } from './page-problems';
import type { Action } from './permissions';
import { RuleError } from './rule-error';
import { requireAccess, WorkspaceError } from './workspaces';

/** Showcases, demo hubs and routing pages. */

const PER_WORKSPACE = 200;
const PAGE_LINK_SECONDS = 6 * 60 * 60;

type Stored = { kind: string; title: string; content: unknown };

/** Reads what the database holds. A page always has a kind and a content that fit each other. */
function readPage(row: Stored): PageInput {
  return row.kind === 'routing'
    ? { kind: 'routing', title: row.title, content: RoutingContent.parse(row.content) }
    : { kind: 'showcase', title: row.title, content: ShowcaseContent.parse(row.content) };
}

/** Keeps only demos for which `keep` is true. */
function filterDemos(page: PageInput, keep: (id: string) => boolean): PageInput {
  if (page.kind === 'showcase')
    return {
      ...page,
      content: {
        ...page.content,
        sections: page.content.sections.map((s) => ({ ...s, demos: s.demos.filter(keep) })),
      },
    };
  return {
    ...page,
    content: {
      ...page.content,
      rules: page.content.rules.map((r) => ({ ...r, demos: r.demos.filter(keep) })),
      otherwise: page.content.otherwise.filter(keep),
    },
  };
}

export function demosOn(page: PageInput): string[] {
  const lists =
    page.kind === 'showcase'
      ? page.content.sections.map((s) => s.demos)
      : [...page.content.rules.map((r) => r.demos), page.content.otherwise];
  return [...new Set(lists.flat())];
}

async function pageFor(actorId: string, id: string, action: Action) {
  const row = await db.demoPage.findUnique({ where: { id } });
  if (!row) throw new WorkspaceError('not_found');
  await requireAccess(row.workspaceId, actorId, action);
  return row;
}

export async function listPages(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.view');
  const rows = await db.demoPage.findMany({
    where: { workspaceId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, publicId: true, kind: true, title: true, live: true, updatedAt: true },
  });
  return rows.map((r) => ({
    ...r,
    kind: r.kind as PageKind,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createPage(
  actorId: string,
  workspaceId: string,
  kind: PageKind,
  title: string,
) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  if ((await db.demoPage.count({ where: { workspaceId } })) >= PER_WORKSPACE)
    throw new RuleError('pages.tooMany');
  const content =
    kind === 'showcase'
      ? { intro: '', sections: [{ id: 'first', title: '', demos: [] }] }
      : { intro: '', questions: [], rules: [], otherwise: [] };
  return db.$transaction(async (tx) => {
    const page = await tx.demoPage.create({
      data: { publicId: newPublicId(), workspaceId, kind, title, content, createdById: actorId },
    });
    await audit(tx, {
      action: 'page.create',
      actorId,
      workspaceId,
      targetType: 'page',
      targetId: page.id,
    });
    return page.id;
  });
}

export async function getPage(actorId: string, id: string) {
  const row = await pageFor(actorId, id, 'demos.edit');
  const page = readPage(row);
  const demos = await db.demo.findMany({
    where: { workspaceId: row.workspaceId, deletedAt: null },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, title: true, publishedVersionId: true },
  });
  const exists = new Set(demos.map((d) => d.id));
  return {
    id: row.id,
    publicId: row.publicId,
    workspaceId: row.workspaceId,
    live: row.live,
    page: filterDemos(page, (d) => exists.has(d)),
    demos: demos.map((d) => ({ id: d.id, title: d.title, published: !!d.publishedVersionId })),
  };
}

/** Saves a page. A live page changes at once, so it must stay complete. */
export async function savePage(actorId: string, id: string, given: PageInput) {
  const row = await pageFor(actorId, id, 'demos.edit');
  if (row.live) await requireAccess(row.workspaceId, actorId, 'demos.publish');
  if (given.kind !== row.kind) throw new WorkspaceError('forbidden');
  const own = await db.demo.findMany({
    where: { workspaceId: row.workspaceId, id: { in: demosOn(given) } },
    select: { id: true },
  });
  const ids = new Set(own.map((d) => d.id));
  const page = filterDemos(given, (d) => ids.has(d));
  const problem = row.live ? pageProblem(page) : null;
  if (problem) throw new RuleError(pageProblemMessages[problem]);
  await db.demoPage.update({
    where: { id: row.id },
    data: { title: page.title, content: page.content },
  });
}

export async function setPageLive(actorId: string, id: string, live: boolean) {
  const row = await pageFor(actorId, id, 'demos.publish');
  const problem = live ? pageProblem(readPage(row)) : null;
  if (problem) throw new RuleError(pageProblemMessages[problem]);
  await db.$transaction(async (tx) => {
    await tx.demoPage.update({ where: { id: row.id }, data: { live } });
    await audit(tx, {
      action: live ? 'page.live' : 'page.off',
      actorId,
      workspaceId: row.workspaceId,
      targetType: 'page',
      targetId: row.id,
    });
  });
}

export async function deletePage(actorId: string, id: string) {
  const row = await pageFor(actorId, id, 'demos.delete');
  await db.$transaction(async (tx) => {
    await tx.demoPage.deleteMany({ where: { id: row.id } });
    await audit(tx, {
      action: 'page.delete',
      actorId,
      workspaceId: row.workspaceId,
      targetType: 'page',
      targetId: row.id,
    });
  });
  return row.workspaceId;
}

// ---------------------------------------------------------------------------
// For visitors
// ---------------------------------------------------------------------------

export type DemoCard = {
  id: string;
  publicId: string;
  title: string;
  steps: number;
  cover: SignedImage | null;
};

/** A live page with the demos on it that visitors can open now. */
export async function publicPage(publicId: string, now = new Date()) {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(publicId)) return null;
  const row = await db.demoPage.findUnique({ where: { publicId } });
  if (!row?.live) return null;
  const page = readPage(row);
  // Title and picture of the live version, never of the draft.
  const demos = await db.$queryRaw<
    {
      id: string;
      publicId: string;
      title: string;
      steps: number;
      cover: string | null;
      limited: boolean;
    }[]
  >`
    SELECT d.id, d."publicId", v.content->>'title' AS title,
      jsonb_array_length(v.content->'steps') AS steps,
      (d."passwordHash" IS NOT NULL OR cardinality(d."allowedEmails") > 0) AS limited,
      (SELECT s.step->>'assetId'
        FROM jsonb_array_elements(v.content->'steps') WITH ORDINALITY AS s(step, n)
        WHERE s.step->>'assetId' IS NOT NULL ORDER BY s.n LIMIT 1) AS cover
    FROM "Demo" d JOIN "DemoVersion" v ON v.id = d."publishedVersionId"
    WHERE d."deletedAt" IS NULL AND d."workspaceId" = ${row.workspaceId} AND d.id = ANY(${demosOn(page)})
      AND (d."expiresAt" IS NULL OR d."expiresAt" > ${now})`;
  // A demo that asks for a password or an email shows no picture beforehand.
  const covers = await signAssets(
    row.workspaceId,
    demos.flatMap((d) => (d.cover && !d.limited ? [d.cover] : [])),
    PAGE_LINK_SECONDS,
  );
  const byId = new Map(covers.map((c) => [c.id, c]));
  const cards = new Map<string, DemoCard>(
    demos.map((d) => [
      d.id,
      {
        id: d.id,
        publicId: d.publicId,
        title: d.title,
        steps: d.steps,
        cover: d.cover && !d.limited ? (byId.get(d.cover) ?? null) : null,
      },
    ]),
  );
  return { workspaceId: row.workspaceId, publicId, page, cards };
}
