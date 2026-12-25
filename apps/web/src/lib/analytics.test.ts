import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { db } from '@kliki/db';
import { hashContent } from '@kliki/doc/server';
import { DemoContent, emptyContent, type FormField } from '@kliki/schema';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset } from './assets';
import { createDemoFromContent, publishDemo } from './demos';
import { csvCell } from './csv';
import { exportLeads, listLeads } from './leads';
import { createShareLink, deleteShareLink, findShareLink, listShareLinks } from './links';
import { deletePerson, runRetention, updatePrivacy } from './people';
import {
  dayStart,
  exportVisits,
  getResults,
  getVisit,
  linkResults,
  listVisits,
  readFilter,
} from './results';
import { deviceOf, isBot, referringSite } from './visitor';
import { recordEvents, submitForm, visitToken } from './visits';
import {
  addConnection,
  addWebhook,
  deliverDue,
  listWebhooks,
  RETRY_AFTER,
  testWebhook,
} from './webhooks';
import { createWorkspace, WorkspaceError } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1';
const all = { from: null, to: null, linkId: null };
const field = (id: string, more: Partial<FormField> = {}): FormField => ({
  id,
  type: 'text',
  label: id,
  required: true,
  options: [],
  variable: null,
  ...more,
});

async function setup() {
  const owner = await makeUser('Owner');
  const workspace = await createWorkspace(owner.id, 'Team');
  const image = await createImageAsset(owner.id, workspace.id, await makePng());
  const content = DemoContent.parse({
    ...emptyContent('Tour'),
    steps: ['a', 'b', 'c'].map((id) => ({
      id,
      kind: 'image',
      assetId: image.id,
      caption: `Step ${id}`,
      hotspot: null,
      buttonText: null,
      form:
        id === 'b'
          ? {
              title: 'You',
              submitText: null,
              required: false,
              fields: [
                field('name', { label: 'Your name' }),
                field('mail', { type: 'email', label: 'Work email' }),
                field('ok', { type: 'consent', label: 'You may call me', required: false }),
              ],
            }
          : null,
    })),
  });
  const demo = await createDemoFromContent(owner.id, workspace.id, content);
  await publishDemo(owner.id, demo.id);
  const { publishedVersionId } = await db.demo.findUniqueOrThrow({ where: { id: demo.id } });
  return { owner, workspace, demo, versionId: publishedVersionId! };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** One scripted visit. `steps` are seen in order; each but the last is completed. */
async function visit(
  s: Setup,
  o: {
    who: string;
    steps: string[];
    finish?: boolean;
    clicks?: number;
    seconds?: number;
    linkId?: string;
    site?: string;
    ua?: string;
    at?: Date;
  },
) {
  const opened = o.at ?? new Date(Date.now() - 3_600_000);
  const token = visitToken({
    demoId: s.demo.id,
    versionId: s.versionId,
    linkId: o.linkId ?? null,
    referrer: o.site ?? null,
    embedded: false,
    now: opened,
  });
  let n = 0;
  const seconds = o.seconds ?? 10;
  const event = (
    t: 'view' | 'step_seen' | 'step_completed' | 'button_clicked' | 'finished',
    step?: string,
  ) => ({
    n: ++n,
    t,
    at: n * 100,
    ...(step ? { step } : {}),
  });
  const events = [
    event('view'),
    ...o.steps.flatMap((id, i) => [
      event('step_seen', id),
      ...(i < o.steps.length - 1 || o.finish ? [event('step_completed', id)] : []),
    ]),
    ...(o.finish ? [event('finished')] : []),
    ...Array.from({ length: o.clicks ?? 0 }, () => event('button_clicked')),
  ];
  const input = {
    token,
    visitor: o.who.padEnd(20, '_'),
    now: 60_000,
    active: seconds * 1000,
    touch: false,
    events,
  };
  const when = new Date(opened.getTime() + 60_000);
  expect(await recordEvents(input, o.ua ?? CHROME, when)).toBe(true);
  return { token, input, when };
}

const fill = (token: string, email: string, name = 'Maya') => ({
  id: randomUUID(),
  token,
  place: 'b',
  answers: { name, mail: email, ok: true },
});

describe('results', () => {
  it('gives exactly the expected numbers for a scripted set of visits', async () => {
    const s = await setup();
    const link = await createShareLink(s.owner.id, { demoId: s.demo.id, name: 'Acme', values: {} });
    // Nothing yet: rates are unknown, not zero.
    expect(await getResults(s.owner.id, s.demo.id, all)).toMatchObject({
      views: 0,
      completionRate: null,
      averageSeconds: null,
    });

    const first = await visit(s, {
      who: 'ann',
      steps: ['a', 'b', 'c'],
      finish: true,
      clicks: 2,
      seconds: 30,
      site: 'news.example',
    });
    await visit(s, { who: 'ann', steps: ['a'], seconds: 10 });
    await visit(s, { who: 'bob', steps: ['a', 'b'], seconds: 20, linkId: link.id, ua: IPHONE });
    // Back to the first step, then gone: it ended on step a.
    await visit(s, { who: 'cat', steps: ['a', 'b', 'a'], seconds: 20, linkId: link.id });
    // The same batch again, as after a lost answer: nothing may change.
    await recordEvents(first.input, CHROME, first.when);
    const answers = fill(first.token, 'ann@example.com');
    await submitForm(answers);
    await submitForm(answers);

    const r = await getResults(s.owner.id, s.demo.id, all);
    expect(r).toEqual({
      views: 4,
      visitors: 3,
      choices: [],
      finished: 1,
      completionRate: 0.25,
      averageSeconds: 20,
      buttonClicks: 2,
      formsSent: 1,
      steps: [
        { id: 'a', number: 1, caption: 'Step a', seen: 4, left: 2 },
        { id: 'b', number: 2, caption: 'Step b', seen: 3, left: 1 },
        { id: 'c', number: 3, caption: 'Step c', seen: 1, left: 0 },
      ],
      devices: [
        { device: 'computer', views: 3 },
        { device: 'phone', views: 1 },
      ],
      sites: [
        { site: null, views: 3 },
        { site: 'news.example', views: 1 },
      ],
    });
    // Everyone who saw a step either finished or ended somewhere.
    expect(r.finished + r.steps.reduce((sum, x) => sum + x.left, 0)).toBe(r.views);

    expect(await getResults(s.owner.id, s.demo.id, { ...all, linkId: link.id })).toMatchObject({
      views: 2,
      visitors: 2,
      finished: 0,
      completionRate: 0,
      formsSent: 0,
    });
    expect(await linkResults(s.owner.id, s.demo.id, all)).toMatchObject([
      { name: 'Acme', views: 2, finished: 0 },
    ]);
    const { total, visits } = await listVisits(s.owner.id, s.demo.id, all, 1);
    expect(total).toBe(4);
    expect(visits.map((v) => v.email).filter(Boolean)).toEqual(['ann@example.com']);
    expect(visits.filter((v) => v.link === 'Acme')).toHaveLength(2);
    const detail = await getVisit(s.owner.id, s.demo.id, visits.find((v) => v.email)!.id);
    expect(detail.visit.events.map((e) => e.type)).toEqual([
      'view',
      'step_seen',
      'step_seen',
      'step_seen',
      'finished',
      'button_clicked',
      'button_clicked',
      'form_sent',
    ]);
    expect(detail.visit.otherVisits).toBe(1);
  });

  it('counts a visit once when its first two batches arrive together', async () => {
    const s = await setup();
    const token = visitToken({
      demoId: s.demo.id,
      versionId: s.versionId,
      linkId: null,
      referrer: null,
      embedded: false,
    });
    const batch = {
      token,
      visitor: 'x'.repeat(20),
      now: 10,
      active: 5,
      touch: false,
      events: [
        { n: 1, t: 'view' as const, at: 0 },
        { n: 2, t: 'finished' as const, at: 5 },
      ],
    };
    await Promise.all([1, 2, 3, 4].map(() => recordEvents(batch, CHROME)));
    expect(await getResults(s.owner.id, s.demo.id, all)).toMatchObject({ views: 1, finished: 1 });
    expect(await db.viewEvent.count()).toBe(2);
  });

  it('filters by date in the time zone of the person looking', async () => {
    expect(dayStart('2026-07-01', 'Asia/Kolkata')!.toISOString()).toBe('2026-06-30T18:30:00.000Z');
    // The day clocks go back in New York is 25 hours long.
    expect(dayStart('2026-11-01', 'America/New_York')!.toISOString()).toBe(
      '2026-11-01T04:00:00.000Z',
    );
    expect(dayStart('2026-11-01', 'America/New_York', 1)!.toISOString()).toBe(
      '2026-11-02T05:00:00.000Z',
    );
    expect(dayStart('2026-02-30', 'UTC')).toBeNull();
    expect(readFilter({ period: 'custom', from: 'x' }).period).toBe('30');

    const s = await setup();
    await visit(s, { who: 'ann', steps: ['a'], at: new Date('2026-06-30T18:20:00Z') });
    await visit(s, { who: 'bob', steps: ['a'], at: new Date('2026-06-30T18:40:00Z') });
    const day = (tz: string) =>
      readFilter({ period: 'custom', from: '2026-07-01', to: '2026-07-01', tz }).filter;
    expect((await getResults(s.owner.id, s.demo.id, day('Asia/Kolkata'))).views).toBe(1);
    expect((await getResults(s.owner.id, s.demo.id, day('UTC'))).views).toBe(0);
  });

  it('refuses made-up tokens, unknown steps and pages open for over a day', async () => {
    const s = await setup();
    const { token, input } = await visit(s, { who: 'ann', steps: ['a'] });
    const [body, signature] = token.split('.');
    const changed = Buffer.from(
      Buffer.from(body!, 'base64url').toString().replace(s.demo.id, randomUUID()),
    ).toString('base64url');
    expect(await recordEvents({ ...input, token: `${changed}.${signature}` }, CHROME)).toBe(false);
    expect(await recordEvents(input, CHROME, new Date(Date.now() + 25 * 3_600_000))).toBe(false);
    await recordEvents(
      { ...input, events: [{ n: 9, t: 'step_seen', at: 1, step: 'other-demo' }] },
      CHROME,
    );
    expect(await db.viewEvent.count({ where: { stepId: 'other-demo' } })).toBe(0);
    // A visit can't claim more time than the page has been open.
    await recordEvents({ ...input, active: 6 * 86_400_000 }, CHROME);
    expect((await db.viewSession.findFirstOrThrow()).activeMs).toBeLessThan(3_700_000);
  });

  it('keeps every number and every person inside the workspace', async () => {
    const s = await setup();
    const { token } = await visit(s, { who: 'ann', steps: ['a'] });
    await submitForm(fill(token, 'ann@example.com'));
    const stranger = await makeUser('Stranger');
    const viewer = await makeUser('Viewer');
    await db.member.create({
      data: { workspaceId: s.workspace.id, userId: viewer.id, role: 'viewer' },
    });
    const visitId = (await db.viewSession.findFirstOrThrow()).id;
    const tries = (id: string) => [
      () => getVisit(id, s.demo.id, visitId),
      () => listVisits(id, s.demo.id, all, 1),
      () => linkResults(id, s.demo.id, all),
      () => exportVisits(id, s.demo.id, all),
      () => listLeads(id, s.workspace.id, { demoId: null, search: '' }, 1),
      () => exportLeads(id, s.workspace.id, { demoId: null, search: '' }),
      () => listShareLinks(id, s.demo.id),
      () => deletePerson(id, s.workspace.id, { visitId }),
      () => listWebhooks(id, s.workspace.id),
    ];
    for (const attempt of [() => getResults(stranger.id, s.demo.id, all), ...tries(stranger.id)])
      await expect(attempt()).rejects.toMatchObject({ code: 'not_found' });
    for (const attempt of tries(viewer.id))
      await expect(attempt()).rejects.toMatchObject({ code: 'forbidden' });
    expect((await getResults(viewer.id, s.demo.id, all)).views).toBe(1);
    // Someone else's visit can't be deleted through one's own workspace.
    const own = await createWorkspace(stranger.id, 'Other');
    await expect(deletePerson(stranger.id, own.id, { visitId })).rejects.toThrow(WorkspaceError);
  });
});

describe('forms and exports', () => {
  it('checks answers on the server and stores what was asked', async () => {
    const s = await setup();
    const { token } = await visit(s, { who: 'ann', steps: ['a', 'b'] });
    expect(await submitForm({ ...fill(token, 'nonsense'), answers: { mail: 'nonsense' } })).toEqual(
      {
        status: 'problems',
        problems: { name: 'required', mail: 'email' },
      },
    );
    expect(await submitForm({ ...fill(token, 'a@b.co'), place: 'a' })).toEqual({ status: 'gone' });
    await submitForm(fill(token, 'Maya@Example.com', '=HYPERLINK("http://x")'));
    const row = await db.formResponse.findFirstOrThrow();
    expect(row).toMatchObject({ email: 'maya@example.com', place: 'b' });
    expect(row.answers).toContainEqual({
      id: 'ok',
      type: 'consent',
      label: 'You may call me',
      value: true,
    });

    let csv = '';
    for await (const line of await exportLeads(s.owner.id, s.workspace.id, {
      demoId: null,
      search: '',
    }))
      csv += line.map(csvCell).join(',') + '\n';
    expect(csv).toContain('Your name,Work email,You may call me');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(await db.auditLog.count({ where: { action: 'leads.export' } })).toBe(1);
  });

  it('accepts a form without a visit, and then links it to nothing', async () => {
    const s = await setup();
    const token = visitToken({
      demoId: s.demo.id,
      versionId: s.versionId,
      linkId: null,
      referrer: 'a.example',
      embedded: false,
    });
    expect(await submitForm(fill(token, 'dnt@example.com'))).toEqual({ status: 'ok' });
    expect(await db.viewSession.count()).toBe(0);
    expect(await db.formResponse.findFirst()).toMatchObject({ sessionId: null, visitorId: null });
  });

  it('defuses formulas in spreadsheets', () => {
    for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', ' =1'])
      expect(csvCell(bad).replace(/^"/, '')[0]).toBe("'");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(-5)).toBe('-5');
  });
});

describe('privacy', () => {
  it('deletes everything about one person and nobody else', async () => {
    const s = await setup();
    await addWebhook(s.owner.id, s.workspace.id, {
      url: 'https://example.com/hook',
      events: ['demo.viewed', 'form.submitted'],
    });
    const a = await visit(s, { who: 'ann-laptop', steps: ['a', 'b'] });
    const b = await visit(s, { who: 'ann-phone', steps: ['a'] });
    await visit(s, { who: 'ann-phone', steps: ['a'] });
    const c = await visit(s, { who: 'bob', steps: ['a'] });
    await submitForm(fill(a.token, 'ann@example.com'));
    await submitForm(fill(b.token, 'ANN@example.com'));
    await submitForm(fill(c.token, 'bob@example.com', 'Bob'));
    const target = await db.formResponse.findFirstOrThrow({ where: { email: 'ann@example.com' } });
    expect(await deletePerson(s.owner.id, s.workspace.id, { responseId: target.id })).toEqual({
      visits: 3,
      answers: 2,
    });
    expect(await db.viewSession.count()).toBe(1);
    expect(await db.webhookDelivery.count()).toBe(2);
    const everything = JSON.stringify([
      await db.formResponse.findMany(),
      await db.webhookDelivery.findMany(),
      await db.auditLog.findMany(),
    ]);
    expect(everything).not.toMatch(/ann@example/i);
    expect(everything).toContain('bob@example.com');
    // Her page is still open and reports again: she must not come back.
    expect(
      await recordEvents({ ...a.input, events: [{ n: 50, t: 'finished', at: 1 }] }, CHROME),
    ).toBe(false);
  });

  it('deletes visits and answers when their time is up', async () => {
    const s = await setup();
    const old = new Date(Date.now() - 40 * 86_400_000);
    const { token } = await visit(s, { who: 'ann', steps: ['a'], at: old });
    await submitForm(fill(token, 'ann@example.com'), new Date(old.getTime() + 60_000));
    await visit(s, { who: 'bob', steps: ['a'] });
    await updatePrivacy(s.owner.id, s.workspace.id, {
      askFirst: false,
      keepVisitsDays: 30,
      keepLeadsDays: null,
    });
    await runRetention();
    expect(await db.viewSession.count()).toBe(1);
    expect(await db.formResponse.count()).toBe(1); // Answers have their own limit.
    await updatePrivacy(s.owner.id, s.workspace.id, {
      askFirst: false,
      keepVisitsDays: 30,
      keepLeadsDays: 90,
    });
    await runRetention(new Date(Date.now() + 60 * 86_400_000));
    expect(await db.formResponse.count()).toBe(0);
  });

  it('knows bots, devices and referring sites', () => {
    for (const ua of [
      null,
      'Googlebot/2.1',
      'Slackbot-LinkExpanding 1.0',
      'curl/8.0',
      'HeadlessChrome/140',
    ])
      expect(isBot(ua)).toBe(true);
    expect(isBot(CHROME)).toBe(false);
    expect(isBot('Mozilla/5.0 (Linux; Android 14; CUBOT X70) Mobile Safari/537.36')).toBe(false);
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', true)).toBe('tablet');
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', false)).toBe('computer');
    expect(referringSite('https://www.news.example/a?email=x', 'https://demo.example')).toBe(
      'news.example',
    );
    expect(referringSite('https://demo.example/d/x', 'https://demo.example')).toBeNull();
  });
});

describe('tracked links', () => {
  it('fills values, belongs to one demo, and leaves visits when deleted', async () => {
    const s = await setup();
    const link = await createShareLink(s.owner.id, {
      demoId: s.demo.id,
      name: 'Maya at Acme',
      values: { first_name: 'Maya', company: '' },
    });
    expect(await findShareLink(s.demo.id, link.code)).toEqual({
      id: link.id,
      values: { first_name: 'Maya' },
    });
    expect(await findShareLink(randomUUID(), link.code)).toBeNull();
    await visit(s, { who: 'maya', steps: ['a'], linkId: link.id });
    await deleteShareLink(s.owner.id, link.id, false);
    expect(await db.viewSession.findFirst()).toMatchObject({ linkId: null });
  });
});

describe('demos from before forms existed', () => {
  it('still open and do not look changed', () => {
    const old = {
      title: 'T',
      steps: [
        {
          id: 'a',
          kind: 'image',
          assetId: randomUUID(),
          caption: '',
          hotspot: null,
          buttonText: null,
        },
      ],
      end: { message: '', button: null },
      settings: { autoplay: false, autoplaySeconds: 5 },
    };
    const now = DemoContent.parse(old);
    expect(now.steps[0]!.form).toBeNull();
    expect(hashContent(now)).toBe(hashContent(old as unknown as DemoContent));
  });
});

describe('webhooks', () => {
  let server: Server;
  let url: string;
  let answer = 200;
  const got: { headers: Record<string, string>; body: string }[] = [];
  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (c: Buffer) => (body += c.toString()));
      request.on('end', () => {
        got.push({ headers: request.headers as Record<string, string>, body });
        response.writeHead(answer).end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  });
  afterAll(() => {
    server.close();
  });
  beforeEach(() => {
    got.length = 0;
    answer = 200;
  });

  /** A webhook to the local server, past the check that would refuse its address. */
  async function localHook(s: Setup) {
    const secret = await addWebhook(s.owner.id, s.workspace.id, {
      url: 'https://example.com/hook',
      events: ['demo.finished'],
    });
    await db.webhook.updateMany({ data: { url } });
    return secret;
  }

  it('refuses private addresses when saving and again when sending', async () => {
    const s = await setup();
    for (const [bad, key] of [
      ['https://127.0.0.1/x', 'webhooks.private'],
      ['https://169.254.169.254/latest', 'webhooks.private'],
      ['http://example.com/', 'webhooks.notHttps'],
      ['nonsense', 'webhooks.badUrl'],
    ] as const)
      await expect(
        addWebhook(s.owner.id, s.workspace.id, { url: bad, events: ['demo.viewed'] }),
      ).rejects.toMatchObject({ key });
    await localHook(s);
    const [hook] = await listWebhooks(s.owner.id, s.workspace.id);
    expect(await testWebhook(s.owner.id, hook!.id)).toMatchObject({
      ok: false,
      error: 'not_https',
    });
    await db.webhook.updateMany({ data: { url: url.replace('http:', 'https:') } });
    expect(await testWebhook(s.owner.id, hook!.id)).toMatchObject({ error: 'private_address' });
    expect(got).toHaveLength(0);
  });

  it('keeps the secrets of other tools and only tells them about people it can', async () => {
    const s = await setup();
    const url = 'https://hooks.slack.com/services/T0/B0/verysecret';
    await addConnection(s.owner.id, s.workspace.id, {
      kind: 'slack',
      url,
      events: ['form.submitted'],
    });
    await addConnection(s.owner.id, s.workspace.id, {
      kind: 'hubspot',
      token: 'pat-verysecret',
      events: ['form.submitted'],
    });
    const { token } = await visit(s, { who: 'ann', steps: ['a', 'b'] });
    await submitForm(fill(token, 'ann@example.com'));
    expect(await db.webhookDelivery.count()).toBe(2);
    const seen = [
      await listWebhooks(s.owner.id, s.workspace.id),
      await db.webhook.findMany(),
      await db.auditLog.findMany(),
    ];
    expect(JSON.stringify(seen)).not.toContain('verysecret');
    expect(seen[0]!.map((h) => 'label' in h && h.label)).toEqual(['…cret', '…cret']);
    const other = await makeUser('Other');
    await expect(
      addConnection(other.id, s.workspace.id, { kind: 'slack', url, events: ['form.submitted'] }),
    ).rejects.toThrow(WorkspaceError);
  });

  describe('with private addresses allowed', () => {
    beforeAll(async () => {
      const env = await import('@/env');
      vi.spyOn(env, 'getEnv').mockReturnValue({ ...env.readEnv(), ALLOW_PRIVATE_NETWORK: true });
    });
    afterAll(() => {
      vi.restoreAllMocks();
    });

    it('signs messages, sends each once, and retries until it gives up', async () => {
      const s = await setup();
      const secret = await localHook(s);
      expect((await db.webhook.findFirstOrThrow()).secret).not.toContain(secret);
      await visit(s, { who: 'ann', steps: ['a'], finish: true });
      // Two servers at once: one message.
      await Promise.all([deliverDue(), deliverDue()]);
      expect(got).toHaveLength(1);
      const { headers, body } = got[0]!;
      const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
        .update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`)
        .digest('base64');
      expect(headers['webhook-signature']).toBe(`v1,${expected}`);
      expect(JSON.parse(body)).toMatchObject({
        type: 'demo.finished',
        data: { demo: { title: 'Tour' }, visit: { device: 'computer' } },
      });
      expect(await db.webhookDelivery.findFirst()).toMatchObject({
        status: 'sent',
        httpStatus: 200,
      });

      answer = 500;
      got.length = 0;
      await visit(s, { who: 'bob', steps: ['a'], finish: true });
      let now = Date.now();
      for (let i = 0; i <= RETRY_AFTER.length + 2; i++) {
        await deliverDue(new Date(now));
        now += 2 * 86_400_000;
      }
      expect(got).toHaveLength(RETRY_AFTER.length + 1);
      expect(new Set(got.map((g) => g.headers['webhook-id'])).size).toBe(1);
      expect(await db.webhookDelivery.findFirst({ where: { status: 'failed' } })).toMatchObject({
        attempts: RETRY_AFTER.length + 1,
        httpStatus: 500,
        error: 'status',
      });
    });
  });
});
