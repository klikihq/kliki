import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { db } from '@kliki/db';
import { beforeEach, describe, expect, it } from 'vitest';
import { DELETE, GET, PATCH, POST } from '@/app/api/v1/[...path]/route';
import { GET as getOpenApi } from '@/app/api/v1/openapi.json/route';
import { POST as postMcp } from '@/app/api/mcp/route';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createApiKey, listApiKeys, revokeApiKey } from './api-keys';
import { operations } from './api-operations';
import { apiScopes, type ApiScope } from './api-scopes';
import { getDraft } from './demos';
import { changeRole, createWorkspace, removeMember } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

const handlers = { GET, POST, PATCH, DELETE };

async function setup(scopes: ApiScope[] = [...apiScopes]) {
  const owner = await makeUser('Owner');
  const editor = await makeUser('Editor');
  const { id: workspaceId } = await createWorkspace(owner.id, 'Team');
  const member = await db.member.create({
    data: { workspaceId, userId: editor.id, role: 'editor' },
  });
  const key = await createApiKey(editor.id, workspaceId, { name: 'Build', scopes, days: '30' });
  return { owner, editor, workspaceId, member, key };
}

async function call(
  key: string | null,
  method: keyof typeof handlers,
  path: string,
  body?: unknown,
  type = 'application/json',
) {
  const url = new URL(`http://localhost:3000/api/v1${path}`);
  const response = await handlers[method](
    new Request(url, {
      method,
      headers: {
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': type }),
      },
      ...(body === undefined
        ? {}
        : { body: body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ path: url.pathname.slice('/api/v1/'.length).split('/') }) },
  );
  return {
    status: response.status,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: (await response.json()) as any,
    headers: response.headers,
  };
}

const output = (name: string) => operations.find((o) => o.name === name)!.output;

describe('the REST API', () => {
  it('makes a demo from pictures, changes it, publishes it and deletes it', async () => {
    const { editor, key } = await setup();
    const image = await call(key, 'POST', '/images', await makePng(), 'image/png');
    expect(image.status).toBe(200);
    output('add_image').parse(image.body);

    const made = await call(key, 'POST', '/demos', {
      title: 'Orders',
      steps: [
        { kind: 'chapter', heading: 'Start' },
        {
          imageId: image.body.imageId,
          caption: 'Press Orders',
          hotspot: { x: 10, y: 20, w: 5, h: 5 },
        },
      ],
      endButton: { text: 'Try it', url: 'https://example.com' },
    });
    expect(made.body).toMatchObject({ title: 'Orders', status: 'draft', publicUrl: null });
    output('create_demo').strict().parse(made.body);
    const id = made.body.id as string;
    const [chapter, step] = made.body.steps.map((s: { id: string }) => s.id);

    const changed = await call(key, 'PATCH', `/demos/${id}`, {
      title: 'Your orders',
      steps: [{ id: step, caption: 'Open Orders', hotspot: null }],
    });
    expect(changed.body.steps[1]).toMatchObject({ caption: 'Open Orders', hotspot: null });
    expect(changed.body.endButton.text).toBe('Try it');
    await call(key, 'POST', `/demos/${id}/steps/${step}/move`, { after: null });
    const more = await call(key, 'POST', `/demos/${id}/steps`, {
      after: step,
      steps: [{ imageId: image.body.imageId, caption: 'Write to eva@northwind.com' }],
    });
    expect(
      more.body.steps.map((s: { caption: string; heading: string }) => s.heading || s.caption),
    ).toEqual(['Open Orders', 'Write to eva@northwind.com', 'Start']);
    const check = await call(key, 'GET', `/demos/${id}/check`);
    expect(check.body.findings).toContainEqual({
      code: 'email',
      place: more.body.steps[1].id,
      detail: 'eva@northwind.com',
    });
    expect((await call(key, 'DELETE', `/demos/${id}/steps/${chapter}`)).body.stepCount).toBe(2);
    // The same draft that the editor shows.
    expect((await getDraft(editor.id, id)).content.title).toBe('Your orders');

    const live = await call(key, 'POST', `/demos/${id}/publish`);
    expect(live.body).toMatchObject({ version: 1, publicUrl: expect.stringContaining('/d/') });
    const list = await call(key, 'GET', '/demos?search=orders&limit=1');
    expect(list.body).toMatchObject({ demos: [{ id, status: 'published' }], nextCursor: null });
    output('list_demos').strict().parse(list.body);
    const results = await call(key, 'GET', `/demos/${id}/results`);
    expect(results.body).toMatchObject({ views: 0, completionRate: null });
    output('get_results').strict().parse(results.body);
    output('list_leads')
      .strict()
      .parse((await call(key, 'GET', '/leads')).body);
    expect((await call(key, 'DELETE', `/demos/${id}/publish`)).body).toEqual({ done: true });
    expect((await call(key, 'DELETE', `/demos/${id}`)).body).toEqual({ done: true });
    expect((await call(key, 'GET', `/demos/${id}`)).status).toBe(404);

    // Each change names the key in the log.
    const log = await db.auditLog.findMany({ where: { targetId: id } });
    expect(new Set(log.map((l) => l.action))).toEqual(
      new Set(['demo.import', 'demo.edit', 'demo.publish', 'demo.unpublish', 'demo.trash']),
    );
    expect(log.every((l) => (l.metadata as { apiKeyName?: string }).apiKeyName === 'Build')).toBe(
      true,
    );
  });

  it('pages through long lists', async () => {
    const { key } = await setup();
    for (const title of ['One', 'Two', 'Three']) await call(key, 'POST', '/demos', { title });
    const first = await call(key, 'GET', '/demos?limit=2');
    const second = await call(key, 'GET', `/demos?limit=2&cursor=${first.body.nextCursor}`);
    expect(
      [...first.body.demos, ...second.body.demos].map((d: { title: string }) => d.title),
    ).toEqual(['Three', 'Two', 'One']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('refuses without a good key, the right permission or a sensible request', async () => {
    const { key, editor, workspaceId } = await setup(['demos:read', 'demos:write']);
    expect((await call(null, 'GET', '/demos')).status).toBe(401);
    expect((await call(`kliki_${'x'.repeat(43)}`, 'GET', '/demos')).status).toBe(401);
    const { body: demo } = await call(key, 'POST', '/demos', { title: 'A' });
    const publish = await call(key, 'POST', `/demos/${demo.id}/publish`);
    expect(publish).toMatchObject({ status: 403, body: { error: { code: 'missing_scope' } } });
    expect((await call(key, 'GET', '/leads')).status).toBe(403);
    expect((await call(key, 'GET', '/nothing')).status).toBe(404);
    expect((await call(key, 'PATCH', '/demos')).status).toBe(405);
    const bad = await call(key, 'POST', '/demos', { title: '', steps: [{}] });
    expect(bad.status).toBe(422);
    expect(bad.body.error.message).toMatch(/title.*steps\.0/s);
    expect((await call(key, 'PATCH', `/demos/${demo.id}`, { steps: [{ id: 'no' }] })).status).toBe(
      404,
    );
    const link = { title: 'B', endButton: { text: 'x', url: 'javascript:alert(1)' } };
    expect((await call(key, 'POST', '/demos', link)).status).toBe(422);
    // A picture that is none.
    const file = await call(
      key,
      'POST',
      '/images',
      new TextEncoder().encode('<svg/>'),
      'image/png',
    );
    expect(file.status).toBe(422);
    // An expired key.
    await db.apiKey.updateMany({ where: { workspaceId }, data: { expiresAt: new Date(0) } });
    expect((await call(key, 'GET', '/demos')).status).toBe(401);
    expect((await listApiKeys(editor.id, workspaceId))[0]!.expired).toBe(true);
  });

  it('never goes beyond the person or the workspace', async () => {
    const { owner, editor, workspaceId, member, key } = await setup();
    // The person is in another workspace too; the key isn't.
    const other = await createWorkspace(editor.id, 'Other');
    const otherKey = await createApiKey(editor.id, other.id, {
      name: 'O',
      scopes: ['demos:write'],
      days: 'never',
    });
    const { body: hidden } = await call(otherKey, 'POST', '/demos', { title: 'Hidden' });
    expect((await call(key, 'GET', `/demos/${hidden.id}`)).status).toBe(404);
    expect((await call(key, 'DELETE', `/demos/${hidden.id}`)).status).toBe(404);
    expect((await call(key, 'GET', '/demos')).body.demos).toEqual([]);

    const { body: demo } = await call(key, 'POST', '/demos', { title: 'A' });
    await changeRole(owner.id, workspaceId, member.id, 'viewer');
    expect((await call(key, 'GET', `/demos/${demo.id}`)).status).toBe(200);
    expect((await call(key, 'PATCH', `/demos/${demo.id}`, { title: 'B' })).status).toBe(403);
    expect((await call(key, 'GET', '/leads')).status).toBe(403);
    await removeMember(owner.id, workspaceId, member.id);
    expect((await call(key, 'GET', '/demos')).status).toBe(401);
    // Coming back doesn't bring the key back.
    await db.member.create({ data: { workspaceId, userId: editor.id, role: 'editor' } });
    expect((await call(key, 'GET', '/demos')).status).toBe(401);
  });

  it("lets people end their own keys, and admins everyone's", async () => {
    const { owner, editor, workspaceId, key } = await setup();
    const ownerKey = await createApiKey(owner.id, workspaceId, {
      name: 'Mine',
      scopes: ['demos:read'],
      days: '30',
    });
    expect(await listApiKeys(editor.id, workspaceId)).toHaveLength(1);
    const all = await listApiKeys(owner.id, workspaceId);
    expect(all).toHaveLength(2);
    expect(JSON.stringify(all)).not.toContain(key);
    const id = (name: string) => all.find((k) => k.name === name)!.id;
    await expect(revokeApiKey(editor.id, id('Mine'))).rejects.toThrow('not_found');
    await revokeApiKey(owner.id, id('Build'));
    expect((await call(key, 'GET', '/demos')).status).toBe(401);
    expect((await call(ownerKey, 'GET', '/demos')).status).toBe(200);
  });

  it('slows down a key that asks too often', async () => {
    const { key } = await setup();
    await call(key, 'GET', '/demos');
    await db.rateLimit.updateMany({ data: { count: 1000 } });
    const slow = await call(key, 'GET', '/demos');
    expect(slow.status).toBe(429);
    expect(slow.headers.get('retry-after')).toBe('60');
  });

  it('describes itself', async () => {
    const spec = (await getOpenApi().json()) as {
      openapi: string;
      paths: Record<
        string,
        Record<string, { operationId: string; parameters: { name: string }[] }>
      >;
    };
    expect(spec.openapi).toBe('3.1.0');
    const ids = Object.values(spec.paths).flatMap((p) =>
      Object.values(p).map((o) => o.operationId),
    );
    expect(ids.sort()).toEqual(operations.map((o) => o.name).sort());
    expect(spec.paths['/demos/{demoId}/results']!['get']!.parameters.map((p) => p.name)).toEqual([
      'demoId',
      'from',
      'to',
    ]);
  });
});

describe('the MCP server', () => {
  async function connect(key: string) {
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost:3000/api/mcp'), {
        requestInit: { headers: { Authorization: `Bearer ${key}` } },
        fetch: (url, init) => {
          const request = new Request(url, init);
          return request.method === 'POST'
            ? postMcp(request)
            : Promise.resolve(new Response(null, { status: 405 }));
        },
      }),
    );
    return client;
  }
  const textOf = (result: unknown) =>
    (result as { content: { text: string }[]; isError?: boolean }).content[0]!.text;

  it('offers what the key allows, and works with the official client', async () => {
    const { key } = await setup(['demos:read', 'demos:write']);
    const client = await connect(key);
    expect(client.getServerVersion()?.name).toBe('kliki');
    const { tools } = await client.listTools();
    expect(tools.map((x) => x.name)).toEqual(
      operations.filter((o) => ['demos:read', 'demos:write'].includes(o.scope)).map((o) => o.name),
    );
    expect(tools.find((x) => x.name === 'delete_step')!.annotations?.destructiveHint).toBe(true);
    const data = Buffer.from(await makePng()).toString('base64');
    const image = JSON.parse(
      textOf(await client.callTool({ name: 'add_image', arguments: { data } })),
    ) as { imageId: string };
    const demo = JSON.parse(
      textOf(
        await client.callTool({
          name: 'create_demo',
          arguments: { title: 'By MCP', steps: [{ imageId: image.imageId, caption: 'Hi' }] },
        }),
      ),
    ) as { id: string };
    const list = textOf(await client.callTool({ name: 'list_demos', arguments: {} }));
    expect(list).toContain('By MCP');
    const wrong = await client.callTool({ name: 'get_demo', arguments: { demoId: 'nope' } });
    expect(wrong.isError).toBe(true);
    expect(textOf(wrong)).toContain('no such');
    expect(await db.auditLog.count({ where: { targetId: demo.id, action: 'demo.import' } })).toBe(
      1,
    );
    await client.close();
  });

  it('counts every call in a request that holds many', async () => {
    const { key } = await setup();
    const many = (n: number) =>
      postMcp(
        new Request('http://localhost:3000/api/mcp', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify(
            Array.from({ length: n }, (_, id) => ({
              jsonrpc: '2.0',
              id,
              method: 'tools/call',
              params: { name: 'list_demos', arguments: {} },
            })),
          ),
        }),
      );
    expect((await (await many(5)).text()).match(/"result"/g)).toHaveLength(5);
    expect((await db.rateLimit.findFirstOrThrow()).count).toBe(5);
    await db.rateLimit.updateMany({ data: { count: 298 } });
    expect(await (await many(5)).text()).toContain('requests a minute');
  });

  it('refuses bad keys and other web pages', async () => {
    const { key } = await setup();
    await expect(connect('kliki_wrong')).rejects.toThrow();
    const response = await postMcp(
      new Request('http://localhost:3000/api/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, Origin: 'https://evil.example' },
        body: '{}',
      }),
    );
    expect(response.status).toBe(403);
  });
});
