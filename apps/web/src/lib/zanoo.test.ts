import { db } from '@kliki/db';
import type * as Netguard from '@kliki/netguard';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startZanooStandIn, type ZanooStandIn } from '../../../../e2e/zanoo-stand-in.mjs';
import { makeUser, resetDatabase } from '../../test/db';
import { zanooLead } from './connections';
import { RuleError } from './rule-error';
import { deliverDue, listWebhooks, queueWebhooks, removeWebhook, testWebhook } from './webhooks';
import { createWorkspace, WorkspaceError } from './workspaces';
import { zanooClient } from './zanoo';
import { finishZanoo, saveZanoo, startZanoo, zanooOptions } from './zanoo-connection';

let zanoo: ZanooStandIn;
vi.mock('@kliki/netguard', async (original) => {
  const real = await original<typeof Netguard>();
  return {
    ...real,
    guardedRequest: (url: string, options: Parameters<typeof real.guardedRequest>[1]) =>
      real.guardedRequest(url.replace(/^https:\/\/(api|mcp)\.zanoo\.in/, zanoo.origin), options),
  };
});

beforeAll(async () => {
  zanoo = await startZanooStandIn();
  const env = await import('@/env');
  vi.spyOn(env, 'getEnv').mockReturnValue({
    ...env.readEnv(),
    ALLOW_PRIVATE_NETWORK: true,
    APP_URL: 'https://demos.example.com',
  });
});
afterAll(() => {
  zanoo.close();
  vi.restoreAllMocks();
});
beforeEach(async () => {
  await resetDatabase();
  Object.assign(zanoo.state, { calls: [], revoked: [], renewals: 0, scope: null, refuse: null });
});

const query = (address: string) => new URL(address).searchParams;
const alert = { to: '+16505550111', from: '100000000001', template: 'new_lead', language: 'en' };
const lead = {
  demo: { title: 'Tour', url: 'https://demos.example.com/d/abc' },
  response: {
    name: 'Maya de Wit',
    email: 'maya@example.com',
    answers: [
      { label: 'Company', type: 'text', value: 'Acme' },
      { label: 'Phone', type: 'phone', value: '+31 6 1234 5678' },
    ],
  },
  visit: null,
};

async function setup() {
  const owner = await makeUser('Owner');
  const workspace = await createWorkspace(owner.id, 'Team');
  return { owner, workspace };
}
async function connect({ owner, workspace }: Awaited<ReturnType<typeof setup>>) {
  const { url, cookie } = await startZanoo(owner.id, workspace.id, null);
  const done = await finishZanoo(owner.id, cookie, query(zanoo.agree(url)));
  expect(done).toEqual({ workspaceId: workspace.id, result: 'connected' });
  return db.webhook.findFirstOrThrow();
}
const send = (workspaceId: string, data = lead) =>
  db.$transaction((tx) => queueWebhooks(tx, workspaceId, 'form.submitted', data, {}));

describe('signing in to Zanoo', () => {
  it('says who is asking, for as little as is needed', async () => {
    const s = await setup();
    const { url } = await startZanoo(s.owner.id, s.workspace.id, null);
    const q = query(url);
    expect(url).toMatch(/^https:\/\/api\.zanoo\.in\/oauth\/authorize\?/);
    expect(q.get('client_id')).toBe(zanooClient().client_id);
    expect(zanooClient().redirect_uris).toEqual([q.get('redirect_uri')]);
    expect(q.get('scope')).toBe('zanoo.read leads.write inbox.reply');
    expect(q.get('code_challenge_method')).toBe('S256');
  });

  it('keeps the keys sealed', async () => {
    const s = await setup();
    const hook = await connect(s);
    const seen = [
      hook,
      await listWebhooks(s.owner.id, s.workspace.id),
      await db.auditLog.findMany(),
    ];
    expect(JSON.stringify(seen)).not.toMatch(/(access|refresh)-/);
  });

  it('only finishes what the same person began in the same browser, once', async () => {
    const s = await setup();
    const other = await makeUser('Other');
    const { url, cookie } = await startZanoo(s.owner.id, s.workspace.id, null);
    const back = query(zanoo.agree(url));
    const second = await startZanoo(s.owner.id, s.workspace.id, null);
    expect(await finishZanoo(other.id, cookie, back)).toEqual({
      workspaceId: null,
      result: 'expired',
    });
    for (const wrong of [undefined, 'nonsense', second.cookie])
      expect(await finishZanoo(s.owner.id, wrong, back)).toMatchObject({ result: 'expired' });
    const strange = new URLSearchParams(back);
    strange.set('state', 'é'.repeat(back.get('state')!.length));
    expect(await finishZanoo(s.owner.id, cookie, strange)).toMatchObject({ result: 'expired' });
    const elsewhere = new URLSearchParams(back);
    elsewhere.set('iss', 'https://evil.example');
    expect(await finishZanoo(s.owner.id, cookie, elsewhere)).toMatchObject({ result: 'failed' });
    expect(await db.webhook.count()).toBe(0);
    expect(await finishZanoo(s.owner.id, cookie, back)).toMatchObject({ result: 'connected' });
    expect(await finishZanoo(s.owner.id, cookie, back)).toMatchObject({ result: 'failed' });
    expect(await db.webhook.count()).toBe(1);
    await expect(startZanoo(other.id, s.workspace.id, null)).rejects.toThrow(WorkspaceError);
  });

  it('adds nothing when access is refused or too small', async () => {
    const s = await setup();
    const { url, cookie } = await startZanoo(s.owner.id, s.workspace.id, null);
    const no = query(zanoo.agree(url, { error: 'access_denied' }));
    expect(await finishZanoo(s.owner.id, cookie, no)).toMatchObject({ result: 'denied' });
    zanoo.state.scope = 'zanoo.read';
    const little = query(zanoo.agree(url));
    expect(await finishZanoo(s.owner.id, cookie, little)).toMatchObject({ result: 'rights' });
    expect(zanoo.state.revoked).toHaveLength(1);
    expect(await db.webhook.count()).toBe(0);
  });
});

describe('what Zanoo gets', () => {
  it('a lead for each form, and an alert if wanted', async () => {
    const s = await setup();
    const hook = await connect(s);
    await send(s.workspace.id);
    await deliverDue();
    expect(zanoo.state.calls).toEqual([
      {
        name: 'create_lead',
        args: expect.objectContaining({
          name: 'Maya de Wit',
          email: 'maya@example.com',
          phone: '+31612345678',
          company: 'Acme',
        }),
      },
    ]);
    zanoo.state.calls = [];
    await saveZanoo(s.owner.id, hook.id, { leads: true, alert });
    await send(s.workspace.id);
    await deliverDue();
    expect(zanoo.state.calls.map((c) => c.name)).toEqual(['send_template', 'create_lead']);
    expect(zanoo.state.calls[0]!.args).toMatchObject({
      to: '+16505550111',
      body_values: ['Maya de Wit, maya@example.com', 'Tour'],
    });
    expect(await db.webhookDelivery.count({ where: { status: 'sent' } })).toBe(2);
  });

  it('a test leaves no made-up lead', async () => {
    const s = await setup();
    const hook = await connect(s);
    expect(await testWebhook(s.owner.id, hook.id)).toMatchObject({ ok: true });
    expect(zanoo.state.calls.map((c) => c.name)).toEqual(['get_workspace_overview']);
  });

  it('says why Zanoo refused, and repeats an alert with the same mark', async () => {
    const s = await setup();
    const hook = await connect(s);
    await saveZanoo(s.owner.id, hook.id, { leads: true, alert });
    zanoo.state.refuse = { name: 'create_lead', text: 'Your plan is full.' };
    await send(s.workspace.id);
    await deliverDue();
    expect(await db.webhookDelivery.findFirst()).toMatchObject({
      status: 'waiting',
      error: 'refused',
      detail: 'Your plan is full.',
    });
    zanoo.state.refuse = null;
    await deliverDue(new Date(Date.now() + 60_000));
    const marks = zanoo.state.calls
      .filter((c) => c.name === 'send_template')
      .map((c) => c.args['idempotency_key']);
    expect(marks).toHaveLength(2);
    expect(new Set(marks).size).toBe(1);
    expect(marks[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('renews its keys once, however many messages are waiting', async () => {
    const s = await setup();
    const hook = await connect(s);
    zanoo.end();
    for (let i = 0; i < 5; i++) await send(s.workspace.id);
    await deliverDue();
    expect(zanoo.state.renewals).toBe(1);
    expect(await db.webhookDelivery.count({ where: { status: 'sent' } })).toBe(5);

    zanoo.end(true);
    expect(await testWebhook(s.owner.id, hook.id)).toMatchObject({ error: 'signed_out' });
    await expect(zanooOptions(s.owner.id, hook.id)).rejects.toMatchObject({
      key: 'zanoo.signedOut',
    });
    const { url, cookie } = await startZanoo(s.owner.id, s.workspace.id, hook.id);
    await finishZanoo(s.owner.id, cookie, query(zanoo.agree(url)));
    expect(await db.webhook.count()).toBe(1);
    expect(zanoo.state.revoked).toEqual([]);
    expect(await testWebhook(s.owner.id, hook.id)).toMatchObject({ ok: true });
  });

  it('offers only templates it can fill, and ends the connection when removed', async () => {
    const s = await setup();
    const hook = await connect(s);
    const { numbers, templates } = await zanooOptions(s.owner.id, hook.id);
    expect(numbers).toEqual([{ id: '100000000001', number: '+1 650 555 0100' }]);
    expect(templates.map((t) => t.name)).toEqual(['new_lead']);
    const other = await makeUser('Other');
    await expect(zanooOptions(other.id, hook.id)).rejects.toThrow(WorkspaceError);
    await removeWebhook(s.owner.id, hook.id);
    expect(zanoo.state.revoked).toEqual([expect.stringMatching(/^refresh-/)]);
  });

  it('needs an https address or a client ID', async () => {
    const env = await import('@/env');
    const before = env.getEnv();
    const s = await setup();
    vi.mocked(env.getEnv).mockReturnValue({ ...before, APP_URL: 'http://localhost:3000' });
    await expect(startZanoo(s.owner.id, s.workspace.id, null)).rejects.toThrow(RuleError);
    vi.mocked(env.getEnv).mockReturnValue({
      ...before,
      APP_URL: 'http://localhost:3000',
      ZANOO_CLIENT_ID: 'mine',
    });
    const { url } = await startZanoo(s.owner.id, s.workspace.id, null);
    expect(query(url).get('client_id')).toBe('mine');
    vi.mocked(env.getEnv).mockReturnValue(before);
  });
});

it('leaves out what Zanoo would refuse a lead for', () => {
  const message = (response: (typeof lead)['response']) => ({
    type: 'form.submitted',
    timestamp: '2027-01-02T10:00:00.000Z',
    data: { ...lead, response },
  });
  const odd = zanooLead(
    message({
      name: '',
      email: "o'x@example.com",
      answers: [{ label: 'Phone', type: 'phone', value: '06 1234' }],
    }),
  )!;
  expect(odd).toMatchObject({ name: "o'x@example.com" });
  expect(odd).not.toHaveProperty('email');
  expect(odd).not.toHaveProperty('phone');
  expect(odd['note']).toContain("Email: o'x@example.com");
  expect(odd['note']).toContain('Phone: 06 1234');
  expect(
    zanooLead(message({ name: null as unknown as string, email: '', answers: [] })),
  ).toBeNull();
});
