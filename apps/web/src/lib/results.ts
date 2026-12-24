import 'server-only';
import { db, Prisma } from '@kliki/db';
import { DemoContent } from '@kliki/schema';
import type { Cell } from './csv';
import { audit } from './audit';
import { demoFor } from './demos';
import type { Device } from './visitor';
import { WorkspaceError } from './workspaces';

/**
 * Numbers about one demo, counted from the stored visits each time. Nothing
 * is kept as a running total, so a number can always be checked by hand.
 */

export type ResultsFilter = { from: Date | null; to: Date | null; linkId: string | null };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const periods = ['7', '30', '90', 'all', 'custom'] as const;
export type Period = (typeof periods)[number];

/** Midnight at the start of a day in a time zone, or null for a date that doesn't exist. */
export function dayStart(date: string, timeZone: string, addDays = 0): Date | null {
  if (!DATE.test(date)) return null;
  const wall = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(wall.getTime()) || wall.toISOString().slice(0, 10) !== date) return null;
  wall.setUTCDate(wall.getUTCDate() + addDays);
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch {
    return dayStart(date, 'UTC', addDays);
  }
  const shownAt = (utc: number) => {
    const p = Object.fromEntries(format.formatToParts(utc).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p['year']!, p['month']! - 1, p['day'], p['hour'], p['minute'], p['second']);
  };
  // Twice: the first guess can land on the other side of a clock change.
  let utc = wall.getTime();
  for (let i = 0; i < 2; i++) utc -= shownAt(utc) - wall.getTime();
  return new Date(utc);
}

/** Reads the filters in a page address. Anything odd falls back to the last 30 days. */
export function readFilter(
  query: Record<string, string | string[] | undefined>,
  now = new Date(),
): { filter: ResultsFilter; period: Period; from: string; to: string } {
  const one = (name: string) => {
    const value = query[name];
    return (Array.isArray(value) ? value[0] : value) ?? '';
  };
  const linkId = one('link') || null;
  const zone = one('tz') || 'UTC';
  let period = periods.find((p) => p === one('period')) ?? '30';
  if (period === 'custom') {
    const from = dayStart(one('from'), zone);
    const to = dayStart(one('to'), zone, 1); // The last day counts in full.
    if (from || to)
      return { filter: { from, to, linkId }, period, from: one('from'), to: one('to') };
    period = '30';
  }
  const from = period === 'all' ? null : new Date(now.getTime() - Number(period) * 86_400_000);
  return { filter: { from, to: null, linkId }, period, from: '', to: '' };
}

const sessionsWhere = (demoId: string, f: ResultsFilter) =>
  Prisma.join(
    [
      Prisma.sql`s."demoId" = ${demoId}`,
      ...(f.from ? [Prisma.sql`s."startedAt" >= ${f.from}`] : []),
      ...(f.to ? [Prisma.sql`s."startedAt" < ${f.to}`] : []),
      ...(f.linkId ? [Prisma.sql`s."linkId" = ${f.linkId}`] : []),
    ],
    ' AND ',
  );

const range = (f: ResultsFilter) =>
  f.from || f.to
    ? { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) }
    : undefined;

const visitsWhere = (demoId: string, f: ResultsFilter): Prisma.ViewSessionWhereInput => {
  const startedAt = range(f);
  return { demoId, ...(startedAt ? { startedAt } : {}), ...(f.linkId ? { linkId: f.linkId } : {}) };
};

export type StepResult = {
  id: string;
  /** Place in the demo from 1, or null for a step that is no longer in it. */
  number: number | null;
  caption: string;
  seen: number;
  /** Visits that ended on this step. */
  left: number;
};

export type ChoiceResult = {
  stepId: string;
  number: number | null;
  caption: string;
  /** null: a button that is no longer there. */
  options: { text: string | null; count: number }[];
};

export type Results = {
  views: number;
  visitors: number;
  finished: number;
  /** 0 to 1. null when there are no views: that is unknown, not zero. */
  completionRate: number | null;
  averageSeconds: number | null;
  buttonClicks: number;
  formsSent: number;
  steps: StepResult[];
  /** Steps with choices, and how often each button was used. */
  choices: ChoiceResult[];
  devices: { device: Device; views: number }[];
  sites: { site: string | null; views: number }[];
};

export async function getResults(
  actorId: string,
  demoId: string,
  filter: ResultsFilter,
): Promise<Results> {
  const { demo } = await demoFor(actorId, demoId, 'results.view');
  const where = sessionsWhere(demoId, filter);
  const sentAt = range(filter);
  const [totals, clicks, formsSent, seen, left, devices, sites, versions, chosen] =
    await Promise.all([
      db.$queryRaw<{ views: number; visitors: number; finished: number; active: number | null }[]>`
      SELECT count(*)::int AS views, count(DISTINCT s."visitorId")::int AS visitors,
        count(s."finishedAt")::int AS finished, avg(s."activeMs")::float8 AS active
      FROM "ViewSession" s WHERE ${where}`,
      db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM "ViewEvent" e JOIN "ViewSession" s ON s.id = e."sessionId"
      WHERE e.type = 'button_clicked' AND ${where}`,
      db.formResponse.count({
        where: {
          demoId,
          ...(sentAt ? { createdAt: sentAt } : {}),
          ...(filter.linkId ? { linkId: filter.linkId } : {}),
        },
      }),
      db.$queryRaw<{ stepId: string; n: number }[]>`
      SELECT e."stepId", count(DISTINCT s.id)::int AS n
      FROM "ViewEvent" e JOIN "ViewSession" s ON s.id = e."sessionId"
      WHERE e.type = 'step_seen' AND ${where} GROUP BY 1`,
      db.$queryRaw<{ stepId: string; n: number }[]>`
      SELECT last."stepId", count(*)::int AS n FROM (
        SELECT DISTINCT ON (s.id) e."stepId"
        FROM "ViewEvent" e JOIN "ViewSession" s ON s.id = e."sessionId"
        WHERE e.type = 'step_seen' AND s."finishedAt" IS NULL AND ${where}
        ORDER BY s.id, e.seq DESC) last
      GROUP BY 1`,
      db.$queryRaw<{ device: Device; views: number }[]>`
      SELECT s.device, count(*)::int AS views FROM "ViewSession" s WHERE ${where}
      GROUP BY 1 ORDER BY 2 DESC, 1`,
      db.$queryRaw<{ site: string | null; views: number }[]>`
      SELECT s.referrer AS site, count(*)::int AS views FROM "ViewSession" s WHERE ${where}
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`,
      db.demoVersion.findMany({
        where: { demoId },
        orderBy: { number: 'desc' },
        select: { id: true, content: true },
      }),
      db.$queryRaw<{ stepId: string; choiceId: string; n: number }[]>`
      SELECT e."stepId", e."choiceId", count(*)::int AS n
      FROM "ViewEvent" e JOIN "ViewSession" s ON s.id = e."sessionId"
      WHERE e.type = 'choice_made' AND ${where} GROUP BY 1, 2`,
    ]);

  // Steps of the live version in order, then steps people saw that are gone now.
  const current = versions.find((v) => v.id === demo.publishedVersionId) ?? versions[0];
  const seenBy = new Map(seen.map((r) => [r.stepId, r.n]));
  const leftOn = new Map(left.map((r) => [r.stepId, r.n]));
  const steps: StepResult[] = [];
  const choices: ChoiceResult[] = [];
  const listed = new Set<string>();
  for (const version of current ? [current, ...versions] : []) {
    DemoContent.parse(version.content).steps.forEach((step, i) => {
      if (listed.has(step.id) || (version !== current && !seenBy.has(step.id))) return;
      listed.add(step.id);
      steps.push({
        id: step.id,
        number: version === current ? i + 1 : null,
        caption: step.heading || step.caption,
        seen: seenBy.get(step.id) ?? 0,
        left: leftOn.get(step.id) ?? 0,
      });
      const used = chosen.filter((c) => c.stepId === step.id);
      if (!step.choices.length && !used.length) return;
      const gone = used.filter((c) => !step.choices.some((x) => x.id === c.choiceId));
      choices.push({
        stepId: step.id,
        number: version === current ? i + 1 : null,
        caption: step.heading || step.caption,
        options: [
          ...step.choices.map((x) => ({
            text: x.text as string | null,
            count: used.find((c) => c.choiceId === x.id)?.n ?? 0,
          })),
          ...(gone.length ? [{ text: null, count: gone.reduce((sum, c) => sum + c.n, 0) }] : []),
        ],
      });
    });
  }

  const { views, visitors, finished, active } = totals[0]!;
  return {
    views,
    visitors,
    finished,
    completionRate: views ? finished / views : null,
    averageSeconds: active === null ? null : active / 1000,
    buttonClicks: clicks[0]!.n,
    formsSent,
    steps,
    choices,
    devices,
    sites,
  };
}

/** Views per tracked link in the chosen period. Links without views are listed too. */
export async function linkResults(actorId: string, demoId: string, filter: ResultsFilter) {
  await demoFor(actorId, demoId, 'leads.view');
  const [links, counts] = await Promise.all([
    db.shareLink.findMany({
      where: { demoId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true },
    }),
    db.$queryRaw<{ linkId: string; views: number; finished: number; last: Date }[]>`
      SELECT s."linkId", count(*)::int AS views, count(s."finishedAt")::int AS finished,
        max(s."startedAt") AS last
      FROM "ViewSession" s
      WHERE s."linkId" IS NOT NULL AND ${sessionsWhere(demoId, filter)} GROUP BY 1`,
  ]);
  const byLink = new Map(counts.map((c) => [c.linkId, c]));
  return links.map((l) => {
    const c = byLink.get(l.id);
    return {
      ...l,
      views: c?.views ?? 0,
      finished: c?.finished ?? 0,
      lastViewAt: c?.last.toISOString() ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Single visits
// ---------------------------------------------------------------------------

export const VISITS_PER_PAGE = 25;

const visitInclude = {
  link: { select: { name: true } },
  responses: { orderBy: { createdAt: 'desc' }, select: { name: true, email: true } },
  events: { where: { type: 'step_seen' }, distinct: ['stepId'], select: { stepId: true } },
} satisfies Prisma.ViewSessionInclude;

type VisitRow = Prisma.ViewSessionGetPayload<{ include: typeof visitInclude }>;

/** Who it was, only if they said so in a form or came by a named link. */
function identity(row: Pick<VisitRow, 'link' | 'responses'>) {
  return {
    name: row.responses.find((r) => r.name)?.name ?? null,
    email: row.responses.find((r) => r.email)?.email ?? null,
    link: row.link?.name ?? null,
  };
}

async function stepCounts(versionIds: string[]) {
  const versions = await db.demoVersion.findMany({
    where: { id: { in: [...new Set(versionIds)] } },
    select: { id: true, content: true },
  });
  return new Map(
    versions.map((v) => [v.id, (v.content as { steps?: unknown[] }).steps?.length ?? 0]),
  );
}

const summary = (row: VisitRow, totals: Map<string, number>) => ({
  id: row.id,
  ...identity(row),
  startedAt: row.startedAt.toISOString(),
  device: row.device as Device,
  site: row.referrer,
  embedded: row.embedded,
  activeSeconds: row.activeMs / 1000,
  stepsSeen: row.events.length,
  stepsTotal: totals.get(row.versionId) ?? 0,
  finished: row.finishedAt !== null,
});

export async function listVisits(
  actorId: string,
  demoId: string,
  filter: ResultsFilter,
  page: number,
) {
  await demoFor(actorId, demoId, 'leads.view');
  const where = visitsWhere(demoId, filter);
  const [total, rows] = await Promise.all([
    db.viewSession.count({ where }),
    db.viewSession.findMany({
      where,
      include: visitInclude,
      orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * VISITS_PER_PAGE,
      take: VISITS_PER_PAGE,
    }),
  ]);
  const totals = await stepCounts(rows.map((r) => r.versionId));
  return { total, visits: rows.map((r) => summary(r, totals)) };
}

/** One visit, event by event. */
export async function getVisit(actorId: string, demoId: string, visitId: string) {
  const { demo } = await demoFor(actorId, demoId, 'leads.view');
  const row = await db.viewSession.findFirst({
    where: { id: visitId, demoId },
    include: {
      ...visitInclude,
      events: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
      responses: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!row) throw new WorkspaceError('not_found');
  const version = await db.demoVersion.findUnique({ where: { id: row.versionId } });
  const steps = version ? DemoContent.parse(version.content).steps : [];
  const numbers = new Map(
    steps.map((s, i) => [s.id, { number: i + 1, caption: s.heading || s.caption }]),
  );
  const choiceText = new Map(steps.flatMap((s) => s.choices.map((c) => [c.id, c.text])));
  const seen = new Set(row.events.flatMap((e) => (e.type === 'step_seen' ? [e.stepId] : [])));
  const others = await db.viewSession.count({
    where: { demoId, visitorId: row.visitorId, id: { not: row.id } },
  });
  return {
    demo,
    visit: {
      id: row.id,
      ...identity(row),
      startedAt: row.startedAt.toISOString(),
      device: row.device as Device,
      site: row.referrer,
      embedded: row.embedded,
      activeSeconds: row.activeMs / 1000,
      stepsSeen: seen.size,
      stepsTotal: steps.length,
      finished: row.finishedAt !== null,
      otherVisits: others,
      answers: row.responses.map((r) => ({
        id: r.id,
        answers: r.answers as { label: string; value: string | boolean }[],
      })),
      events: row.events
        .filter((e) => e.type !== 'step_completed')
        .map((e) => ({
          id: String(e.id),
          type: e.type as
            'view' | 'step_seen' | 'choice_made' | 'button_clicked' | 'finished' | 'form_sent',
          choice: e.choiceId ? (choiceText.get(e.choiceId) ?? '') : null,
          step: e.stepId ? (numbers.get(e.stepId) ?? null) : null,
          at: e.at.toISOString(),
        })),
    },
  };
}

/** Checks access and notes the export, then reads the rows in parts. */
export async function exportVisits(actorId: string, demoId: string, filter: ResultsFilter) {
  const { demo } = await demoFor(actorId, demoId, 'leads.view');
  await audit(db, {
    action: 'visits.export',
    actorId,
    workspaceId: demo.workspaceId,
    targetType: 'demo',
    targetId: demoId,
  });
  async function* rows(): AsyncGenerator<Cell[]> {
    yield [
      'Started (UTC)',
      'Name',
      'Email',
      'Tracked link',
      'Device',
      'Referring site',
      'Embedded',
      'Seconds on screen',
      'Steps seen',
      'Steps in demo',
      'Finished',
      'Visit',
    ];
    let cursor: string | undefined;
    for (;;) {
      const batch = await db.viewSession.findMany({
        where: visitsWhere(demoId, filter),
        include: visitInclude,
        orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
        take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const totals = await stepCounts(batch.map((r) => r.versionId));
      for (const v of batch.map((r) => summary(r, totals)))
        yield [
          v.startedAt,
          v.name,
          v.email,
          v.link,
          v.device,
          v.site,
          v.embedded,
          Math.round(v.activeSeconds),
          v.stepsSeen,
          v.stepsTotal,
          v.finished,
          v.id,
        ];
      if (batch.length < 500) return;
      cursor = batch.at(-1)!.id;
    }
  }
  return { title: demo.title, rows: rows() };
}
