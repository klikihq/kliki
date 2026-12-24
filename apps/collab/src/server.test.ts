import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import {
  addSteps,
  captionText,
  deleteSteps,
  docFromUpdate,
  encodeDoc,
  encodeNewDemo,
  moveSteps,
  readDemo,
  readSteps,
  updateText,
  Y,
} from '@kliki/doc';
import { signLivePass } from '@kliki/doc/server';
import { emptyContent, type LiveMessage, type Presence } from '@kliki/schema';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { startLive } from './server';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });
const url = process.env['TEST_DATABASE_URL'] ?? '';
if (!/\/[^/?]+_test(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL must end in _test');

const secret = 'a-secret-for-tests-that-is-long-enough';
const appUrl = 'http://demos.example';
const pool = new pg.Pool({ connectionString: url });
let live: Awaited<ReturnType<typeof startLive>>;
let workspace = '';
let demo = '';

beforeAll(async () => {
  live = await startLive({ databaseUrl: url, secret, appUrl });
});
afterAll(async () => {
  await live.stop();
  await pool.end();
});

beforeEach(async () => {
  workspace = randomUUID();
  demo = randomUUID();
  const state = Buffer.from(encodeNewDemo(emptyContent('Shared')));
  await pool.query(
    `INSERT INTO "Workspace" ("id", "name", "updatedAt") VALUES ($1, 'Test', now())`,
    [workspace],
  );
  await pool.query(
    `INSERT INTO "Demo" ("id", "publicId", "workspaceId", "updatedAt") VALUES ($1, $2, $3, now())`,
    [demo, randomUUID().slice(0, 12), workspace],
  );
  await pool.query(
    `INSERT INTO "CollabDocument" ("id", "demoId", "workspaceId", "state", "updatedAt")
     VALUES ($1, $2, $3, $4, now())`,
    [randomUUID(), demo, workspace, state],
  );
});

const people: { leave(): void }[] = [];
afterEach(async () => {
  for (const p of people.splice(0)) p.leave();
  await pool.query(`DELETE FROM "Workspace" WHERE "id" = $1`, [workspace]);
});

async function member(name: string, role: string) {
  const user = randomUUID();
  const session = randomUUID();
  await pool.query(
    `INSERT INTO "User" ("id", "name", "email", "updatedAt") VALUES ($1, $2, $3, now())`,
    [user, name, `${user}@example.com`],
  );
  await pool.query(
    `INSERT INTO "Session" ("id", "token", "userId", "expiresAt", "updatedAt")
     VALUES ($1, $1, $2, now() + interval '1 hour', now())`,
    [session, user],
  );
  await pool.query(
    `INSERT INTO "Member" ("id", "workspaceId", "userId", "role", "updatedAt")
     VALUES ($1, $2, $3, $4::"Role", now())`,
    [randomUUID(), workspace, user, role],
  );
  return { user, session };
}

class Socket extends WebSocket {
  constructor(address: string) {
    super(address, { origin: appUrl });
  }
}

async function join(
  name: string,
  role: string,
  who?: { user: string; session: string },
  token?: string,
) {
  const { user, session } = who ?? (await member(name, role));
  const doc = new Y.Doc();
  const messages: LiveMessage[] = [];
  let refused = '';
  const socket = new HocuspocusProviderWebsocket({
    url: `ws://127.0.0.1:${live.port}/live`,
    WebSocketPolyfill: Socket,
    delay: 100,
    minDelay: 50,
  });
  // Again after every connection, or the server takes it for old news.
  const show = () => provider.setAwarenessField('step', 'end');
  const provider: HocuspocusProvider = new HocuspocusProvider({
    websocketProvider: socket,
    name: demo,
    document: doc,
    token: () => token ?? signLivePass(secret, { user, session, demo, until: Date.now() + 60_000 }),
    onSynced: show,
    onStateless: ({ payload }) => messages.push(JSON.parse(payload) as LiveMessage),
    onAuthenticationFailed: ({ reason }) => (refused = reason),
  });
  provider.attach();
  const person = {
    doc,
    user,
    session,
    messages,
    provider,
    socket,
    refused: () => refused,
    others: () =>
      ([...provider.awareness!.getStates()] as [number, Presence][]).flatMap(([id, state]) =>
        id === doc.clientID ? [] : [state],
      ),
    captions: () => readSteps(doc).map((s) => s.caption),
    synced: () => vi.waitFor(() => expect(provider.synced).toBe(true), 5000),
    leave: () => {
      provider.destroy();
      socket.destroy();
    },
  };
  people.push(person);
  return person;
}

const stored = async () => {
  const { rows } = await pool.query<{ state: Buffer }>(
    `SELECT "state" FROM "CollabDocument" WHERE "demoId" = $1`,
    [demo],
  );
  return docFromUpdate(new Uint8Array(rows[0]!.state));
};
const soon = (check: () => void | Promise<void>, timeout = 5000) => vi.waitFor(check, { timeout });
const chapter = (caption: string) => ({ kind: 'chapter' as const, assetId: null, caption });

describe('editing together', () => {
  it('three people end up with the same demo after one of them was offline', async () => {
    const [a, b, c] = [
      await join('Ann', 'owner'),
      await join('Ben', 'editor'),
      await join('Cas', 'editor'),
    ];
    await Promise.all([a, b, c].map((p) => p.synced()));
    const ids = addSteps(a.doc, ['one', 'two', 'three', 'four'].map(chapter));
    await soon(() => expect(c.captions()).toHaveLength(4));

    c.socket.disconnect();
    await soon(() => expect(c.provider.synced).toBe(false));
    // All at once: moving, editing the same text, deleting and adding.
    moveSteps(a.doc, [ids[0]!], ids[2]!);
    updateText(captionText(a.doc, ids[1]!)!, 'two from Ann');
    deleteSteps(b.doc, [ids[3]!]);
    addSteps(b.doc, [chapter('new from Ben')], ids[1]!);
    updateText(captionText(c.doc, ids[1]!)!, 'Cas: two');
    moveSteps(c.doc, [ids[0]!], 'end');
    addSteps(c.doc, [chapter('new from Cas')], ids[1]!);
    await soon(() => expect(readDemo(a.doc)).toEqual(readDemo(b.doc)));
    expect(a.captions()).not.toContain('new from Cas');

    await c.socket.connect();
    await soon(() => expect(a.others()).toHaveLength(2));
    await soon(() => {
      expect(readDemo(a.doc)).toEqual(readDemo(c.doc));
      expect(readDemo(b.doc)).toEqual(readDemo(c.doc));
      expect([...a.captions()].sort()).toEqual([
        'Cas: two from Ann',
        'new from Ben',
        'new from Cas',
        'one',
        'three',
      ]);
    });
  });

  it('keeps the changes of someone who disappears, also in the demo list', async () => {
    const a = await join('Ann', 'owner');
    await a.synced();
    addSteps(a.doc, [chapter('kept')]);
    await soon(() => expect(a.provider.hasUnsyncedChanges).toBe(false));
    a.leave();
    await soon(async () => expect(readDemo(await stored()).steps[0]?.caption).toBe('kept'));
    const { rows } = await pool.query(`SELECT "stepCount" FROM "Demo" WHERE "id" = $1`, [demo]);
    expect(rows[0]).toEqual({ stepCount: 1 });
  });

  it('passes on what was saved without it', async () => {
    const a = await join('Ann', 'owner');
    await a.synced();
    const alone = await stored();
    addSteps(alone, [chapter('saved by itself')]);
    await pool.query(`UPDATE "CollabDocument" SET "state" = $2 WHERE "demoId" = $1`, [
      demo,
      Buffer.from(encodeDoc(alone)),
    ]);
    await soon(() => expect(a.captions()).toEqual(['saved by itself']));
  });

  it('never stores pictures of another workspace', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = await join('Ann', 'owner');
    await a.synced();
    addSteps(a.doc, [{ assetId: randomUUID() }]);
    await soon(() => expect(a.provider.hasUnsyncedChanges).toBe(false));
    a.leave();
    await soon(() => expect(error).toHaveBeenCalledWith(expect.stringContaining("don't fit")));
    expect(readDemo(await stored()).steps).toEqual([]);
    error.mockRestore();
  });
});

describe('who may do what', () => {
  it('viewers watch, and the server refuses their changes', async () => {
    const [a, v] = [await join('Ann', 'owner'), await join('Vic', 'viewer')];
    await Promise.all([a.synced(), v.synced()]);
    addSteps(a.doc, [chapter('hello')]);
    await soon(() => expect(v.captions()).toEqual(['hello']));
    addSteps(v.doc, [chapter('not allowed')]);
    addSteps(a.doc, [chapter('later')]);
    await soon(() => expect(v.captions()).toContain('later'));
    expect(a.captions()).toEqual(['hello', 'later']);
    v.leave();
    a.leave();
    await soon(async () =>
      expect(readDemo(await stored()).steps.map((s) => s.caption)).toEqual(['hello', 'later']),
    );
  });

  it('a new role counts at once, on the open connection', async () => {
    const [a, b] = [await join('Ann', 'owner'), await join('Ben', 'editor')];
    await Promise.all([a.synced(), b.synced()]);
    const setRole = (role: string) =>
      pool.query(`UPDATE "Member" SET "role" = $2::"Role" WHERE "userId" = $1`, [b.user, role]);
    await setRole('viewer');
    await soon(() => expect(b.messages).toContainEqual({ t: 'role', role: 'viewer' }));
    addSteps(b.doc, [chapter('too late')]);
    addSteps(a.doc, [chapter('fine')]);
    await soon(() => expect(b.captions()).toContain('fine'));
    expect(a.captions()).toEqual(['fine']);
  });

  it.each([
    ['removed from the workspace', `DELETE FROM "Member" WHERE "userId" = $1`],
    ['signed out', `DELETE FROM "Session" WHERE "userId" = $1`],
  ])('someone %s is cut off', async (_, sql) => {
    const [a, b] = [await join('Ann', 'owner'), await join('Ben', 'editor')];
    await Promise.all([a.synced(), b.synced()]);
    await soon(() => expect(a.others()).toHaveLength(1));
    await pool.query(sql, [b.user]);
    await soon(() => expect(b.messages).toContainEqual({ t: 'out', why: 'access' }));
    await soon(() => expect(a.others()).toHaveLength(0));
    addSteps(b.doc, [chapter('gone')]);
    addSteps(a.doc, [chapter('still here')]);
    await new Promise((r) => setTimeout(r, 300));
    expect(a.captions()).toEqual(['still here']);
    expect(b.captions()).toEqual(['gone']);
  });

  it('refuses strangers, old or changed passes and other sites', async () => {
    const outsider = { user: randomUUID(), session: randomUUID() };
    const x = await join('X', 'editor', outsider);
    await soon(() => expect(x.refused()).not.toBe(''));
    expect(x.provider.synced).toBe(false);

    const good = await member('Ann', 'owner');
    const late = signLivePass(secret, { ...good, demo, until: Date.now() - 1 });
    const other = signLivePass(secret, { ...good, demo: randomUUID(), until: Date.now() + 9999 });
    const forged = signLivePass('x'.repeat(40), { ...good, demo, until: Date.now() + 9999 });
    for (const token of [late, other, forged, '', 'a.b', 'a.b.c']) {
      const y = await join('Ann', 'owner', good, token);
      await soon(() => expect(y.refused()).not.toBe(''));
    }

    for (const origin of ['http://elsewhere.example', undefined]) {
      const socket = new WebSocket(`ws://127.0.0.1:${live.port}/live`, origin ? { origin } : {});
      const error = await new Promise<Error>((done) => socket.once('error', done));
      expect(error.message).toContain('403');
    }
  });

  it('shows names from the database, whatever a page claims', async () => {
    const [a, b] = [await join('Ann', 'owner'), await join('Ben', 'viewer')];
    await b.synced();
    b.provider.awareness!.setLocalState({
      user: { id: a.user, name: 'Boss', color: 'red', viewer: false },
      step: 'x'.repeat(500),
      cursor: { x: 250, y: -4 },
      more: 'x'.repeat(10_000),
    });
    await soon(() => expect(a.others()[0]?.cursor).toEqual({ x: 100, y: 0 }));
    const [seen] = a.others();
    expect(seen?.user).toMatchObject({ id: b.user, name: 'Ben', viewer: true });
    expect(seen?.step).toHaveLength(64);
    expect(Object.keys(seen!).sort()).toEqual(['cursor', 'step', 'user']);
  });
});

it('five people edit a demo of 100 steps without waiting for each other', async () => {
  const all = [];
  for (const name of ['Ann', 'Ben', 'Cas', 'Dan', 'Eva']) all.push(await join(name, 'editor'));
  await Promise.all(all.map((p) => p.synced()));
  const ids = addSteps(
    all[0]!.doc,
    Array.from({ length: 100 }, (_, i) => chapter(`${i}`)),
  );
  for (const p of all) await soon(() => expect(p.captions()).toHaveLength(100));

  const [writer, reader] = [all[0]!, all[4]!];
  const sent = new Map<string, number>();
  const took: number[] = [];
  reader.doc.on('update', () => {
    const now = performance.now();
    const seen = captionText(reader.doc, ids[0]!)!.toString();
    for (const [mark, at] of sent)
      if (seen.includes(mark)) {
        took.push(now - at);
        sent.delete(mark);
      }
  });
  for (let round = 0; round < 60; round++) {
    const mark = `<${round}>`;
    sent.set(mark, performance.now());
    updateText(captionText(writer.doc, ids[0]!)!, mark);
    // The others type and move their mouse all the while.
    for (const [i, p] of all.slice(1).entries()) {
      updateText(captionText(p.doc, ids[1 + ((i * 20 + round) % 99)]!)!, `${p.user} ${round}`);
      p.provider.setAwarenessField('cursor', { x: round, y: i });
    }
    await new Promise((r) => setTimeout(r, 30));
    await soon(() => expect(sent.size).toBe(0));
  }
  took.sort((a, b) => a - b);
  const slowest = took[Math.floor(took.length * 0.95)]!;
  console.log(`95 of 100 changes arrived within ${slowest.toFixed(0)} ms`);
  expect(slowest).toBeLessThan(500);
  for (const p of all) await soon(() => expect(readDemo(p.doc)).toEqual(readDemo(writer.doc)));
});

it('says when comments, pictures or the published version changed, or the demo is gone', async () => {
  const a = await join('Ann', 'owner');
  await a.synced();
  const asset = randomUUID();
  await pool.query(
    `INSERT INTO "Asset" ("id", "workspaceId", "kind", "key", "mime", "width", "height", "bytes", "updatedAt")
     VALUES ($1, $2, 'image', $3, 'image/png', 1, 1, 1, now())`,
    [asset, workspace, `old-${asset}`],
  );
  await pool.query(`UPDATE "Asset" SET "key" = $2 WHERE "id" = $1`, [asset, `new-${asset}`]);
  await pool.query(
    `INSERT INTO "Comment" ("id", "workspaceId", "demoId", "place", "body") VALUES ($1, $2, $3, 'end', 'Hi')`,
    [randomUUID(), workspace, demo],
  );
  await pool.query(`UPDATE "Demo" SET "publishedVersionId" = NULL WHERE "id" = $1`, [demo]);
  await pool.query(`DELETE FROM "Demo" WHERE "id" = $1`, [demo]);
  await soon(() =>
    expect(a.messages).toEqual([
      { t: 'image', id: asset },
      { t: 'comments' },
      { t: 'published' },
      { t: 'out', why: 'gone' },
    ]),
  );
});
