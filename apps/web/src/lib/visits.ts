import 'server-only';
import { randomUUID } from 'node:crypto';
import { db, type Prisma } from '@kliki/db';
import {
  checkAnswers,
  DemoContent,
  type AnswerProblem,
  type DemoForm,
  type FormAnswer,
  type FormInput,
  type TrackInput,
} from '@kliki/schema';
import { getEnv } from '@/env';
import { keyedHash, sign, unsign } from './secrets';
import { deviceOf } from './visitor';
import { queueWebhooks } from './webhooks';

/**
 * Visits to published demos. The page carries a signed token saying which
 * demo and version it shows, so a visitor can only report about that visit.
 * No IP address is stored anywhere here.
 */

/** A page left open longer than this stops reporting. */
const TOKEN_HOURS = 24;
const RESPONSES_PER_VISIT = 20;

type Token = {
  /** visit */
  s: string;
  /** demo */
  d: string;
  /** version */
  v: string;
  /** tracked link */
  l: string | null;
  /** referring site */
  r: string | null;
  /** embedded */
  e: boolean;
  /** page sent at */
  t: number;
};

export function visitToken(input: {
  demoId: string;
  versionId: string;
  linkId: string | null;
  referrer: string | null;
  embedded: boolean;
  now?: Date;
}): string {
  const token: Token = {
    s: randomUUID(),
    d: input.demoId,
    v: input.versionId,
    l: input.linkId,
    r: input.referrer,
    e: input.embedded,
    t: (input.now ?? new Date()).getTime(),
  };
  return sign('visit-token', token);
}

function readToken(text: string, now: Date): Token | null {
  const token = unsign('visit-token', text) as Token | null;
  if (!token || now.getTime() - token.t > TOKEN_HOURS * 3_600_000) return null;
  return token;
}

/** Demo and version named by a token, if both still exist. */
async function shown(token: Token) {
  const version = await db.demoVersion.findFirst({
    where: { id: token.v, demoId: token.d, demo: { deletedAt: null } },
    include: { demo: { select: { id: true, publicId: true, title: true, workspaceId: true } } },
  });
  return version ? { demo: version.demo, content: DemoContent.parse(version.content) } : null;
}

type ShownDemo = NonNullable<Awaited<ReturnType<typeof shown>>>['demo'];

const demoPayload = (demo: ShownDemo) => ({
  id: demo.id,
  title: demo.title,
  url: `${getEnv().APP_URL}/d/${demo.publicId}`,
});

async function linkOf(tx: Prisma.TransactionClient, token: Token) {
  if (!token.l) return null;
  return tx.shareLink.findFirst({
    where: { id: token.l, demoId: token.d },
    select: { id: true, name: true },
  });
}

/** Stores a batch of events. False: this page should stop sending. */
export async function recordEvents(
  input: TrackInput,
  userAgent: string | null,
  now = new Date(),
): Promise<boolean> {
  const token = readToken(input.token, now);
  const page = token ? await shown(token) : null;
  if (!token || !page) return false;
  const { demo, content } = page;
  const choicesOf = new Map(content.steps.map((s) => [s.id, new Set(s.choices.map((c) => c.id))]));

  return db.$transaction(async (tx) => {
    let isNew = false;
    // Only the first event makes a visit. A page still open after its visit
    // was deleted must not bring it back.
    if (input.events.some((e) => e.t === 'view')) {
      const link = await linkOf(tx, token);
      const { count } = await tx.viewSession.createMany({
        data: {
          id: token.s,
          workspaceId: demo.workspaceId,
          demoId: demo.id,
          versionId: token.v,
          visitorId: keyedHash('visitor', `${demo.workspaceId}\n${input.visitor}`)
            .toString('base64url')
            .slice(0, 27),
          linkId: link?.id ?? null,
          referrer: token.r,
          device: deviceOf(userAgent, input.touch),
          embedded: token.e,
          startedAt: new Date(Math.max(token.t, now.getTime() - input.now)),
        },
        skipDuplicates: true,
      });
      isNew = count === 1;
    }
    const visit = await tx.viewSession.findUnique({
      where: { id: token.s },
      include: { link: { select: { id: true, name: true } } },
    });
    if (!visit) return false;

    const started = visit.startedAt.getTime();
    const time = (at: number) => new Date(Math.min(now.getTime(), started + at));
    const onStep = (type: string) => type.startsWith('step_') || type === 'choice_made';
    const events = input.events.filter((e) => {
      if (!onStep(e.t)) return true;
      const choices = choicesOf.get(e.step ?? '');
      return !!choices && (e.t !== 'choice_made' || choices.has(e.choice ?? ''));
    });
    await tx.viewEvent.createMany({
      data: events.map((e) => ({
        sessionId: visit.id,
        seq: e.n,
        type: e.t,
        stepId: onStep(e.t) ? e.step! : null,
        choiceId: e.t === 'choice_made' ? e.choice! : null,
        at: time(e.at),
      })),
      skipDuplicates: true,
    });
    // Never longer than the page has been open.
    const active = Math.min(input.active, now.getTime() - started);
    await tx.viewSession.updateMany({
      where: { id: visit.id, activeMs: { lt: active } },
      data: { activeMs: active },
    });
    const finished = events.find((e) => e.t === 'finished');
    const newlyFinished = finished
      ? (
          await tx.viewSession.updateMany({
            where: { id: visit.id, finishedAt: null },
            data: { finishedAt: time(finished.at) },
          })
        ).count === 1
      : false;

    const about = {
      demo: demoPayload(demo),
      visit: {
        id: visit.id,
        startedAt: visit.startedAt.toISOString(),
        device: visit.device,
        referrer: visit.referrer,
        embedded: visit.embedded,
        link: visit.link,
      },
    };
    if (isNew)
      await queueWebhooks(tx, demo.workspaceId, 'demo.viewed', about, { sessionId: visit.id });
    if (newlyFinished)
      await queueWebhooks(
        tx,
        demo.workspaceId,
        'demo.finished',
        { ...about, finishedAt: time(finished!.at).toISOString() },
        { sessionId: visit.id },
      );
    return true;
  });
}

const NAME_VARIABLES = ['full_name', 'name', 'first_name'];
const NAME_LABEL = /^(your |full |first |your full |your first )?name\W*$/i;

/** The name and email someone gave, for lists. Only from fields that clearly ask for them. */
export function personIn(form: DemoForm, answers: FormAnswer[]) {
  const text = (id: string | undefined) => {
    const value = answers.find((a) => a.id === id)?.value;
    return typeof value === 'string' && value ? value : null;
  };
  const byVariable = (name: string) =>
    form.fields.find((f) => f.type === 'text' && f.variable === name)?.id;
  const nameField =
    NAME_VARIABLES.map(byVariable).find((id) => id !== undefined) ??
    form.fields.find((f) => f.type === 'text' && NAME_LABEL.test(f.label.trim()))?.id;
  const last = text(byVariable('last_name'));
  const name = text(nameField);
  return {
    name: name && last && !name.endsWith(last) ? `${name} ${last}` : name,
    email: text(form.fields.find((f) => f.type === 'email')?.id)?.toLowerCase() ?? null,
  };
}

export type FormOutcome =
  | { status: 'ok' }
  | { status: 'gone' }
  | { status: 'too_many' }
  | { status: 'problems'; problems: Record<string, AnswerProblem> };

/** Stores one form's answers. Works without a visit, for people who don't want theirs stored. */
export async function submitForm(input: FormInput, now = new Date()): Promise<FormOutcome> {
  const token = readToken(input.token, now);
  const page = token ? await shown(token) : null;
  if (!token || !page) return { status: 'gone' };
  const { demo, content } = page;
  const form =
    input.place === 'end'
      ? content.end.form
      : (content.steps.find((s) => s.id === input.place)?.form ?? null);
  if (!form) return { status: 'gone' };
  const checked = checkAnswers(form, input.answers);
  if ('problems' in checked) return { status: 'problems', problems: checked.problems };
  const person = personIn(form, checked.answers);

  return db.$transaction(async (tx): Promise<FormOutcome> => {
    const visit = await tx.viewSession.findUnique({
      where: { id: token.s },
      include: {
        link: { select: { id: true, name: true } },
        _count: { select: { responses: true } },
      },
    });
    if (visit && visit._count.responses >= RESPONSES_PER_VISIT) return { status: 'too_many' };
    const { count } = await tx.formResponse.createMany({
      data: {
        id: input.id,
        workspaceId: demo.workspaceId,
        demoId: demo.id,
        sessionId: visit?.id ?? null,
        visitorId: visit?.visitorId ?? null,
        linkId: visit?.linkId ?? null,
        place: input.place,
        answers: checked.answers,
        ...person,
        createdAt: now,
      },
      skipDuplicates: true,
    });
    if (!count) return { status: 'ok' }; // The same answers, sent again.
    if (visit)
      await tx.viewEvent.create({
        data: { sessionId: visit.id, type: 'form_sent', stepId: input.place, at: now },
      });
    await queueWebhooks(
      tx,
      demo.workspaceId,
      'form.submitted',
      {
        demo: demoPayload(demo),
        response: {
          id: input.id,
          sentAt: now.toISOString(),
          place: input.place,
          ...person,
          answers: checked.answers.map(({ label, type, value }) => ({ label, type, value })),
        },
        visit: visit ? { id: visit.id, link: visit.link } : null,
      },
      { sessionId: visit?.id ?? null, responseId: input.id },
    );
    return { status: 'ok' };
  });
}
