import { Server, type Connection, type Document } from '@hocuspocus/server';
import { Y } from '@kliki/doc';
import { MAX_UPDATE_BYTES, openLivePass } from '@kliki/doc/server';
import { LIVE_PATH, presenceColors, type LiveMessage, type Presence } from '@kliki/schema';
import pg from 'pg';
import { accessTo, readState, storeDoc, type Access } from './store';

/**
 * Passes changes and presence between people who have the same demo open.
 *
 * It isn't where work is saved: every editor saves through the web app, which
 * checks each change. If this server is down, editing goes on without it.
 * Role changes, sign-outs, comments, blurred pictures and saved changes reach
 * it through PostgreSQL's NOTIFY (see the live_editing migration).
 */

export const LIMITS = {
  /** People and tabs on one demo. */
  perDemo: 50,
  /** Open demos and tabs of one person. */
  perUser: 20,
  message: MAX_UPDATE_BYTES + 64 * 1024,
};
/** Sessions also end by themselves, which no trigger tells us. */
const CHECK_EVERY = 60_000;
const CHANNEL = 'live_editing';

type Context = {
  user: string;
  session: string;
  demo: string;
  access: Access;
  /** The one presence entry this connection may change. */
  client?: number;
};
type Note = {
  t: 'session' | 'member' | 'comments' | 'doc' | 'image' | 'published' | 'gone';
  demo?: string;
  user?: string;
  session?: string;
  workspace?: string;
  asset?: string;
};

export type LiveOptions = {
  databaseUrl: string;
  secret: string;
  /** Pages of this address may connect, no others. */
  appUrl: string;
  port?: number;
  checkEvery?: number;
};

const colorOf = (user: string) => {
  let n = 0;
  for (const c of user) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return presenceColors[n % presenceColors.length]!;
};
const percent = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;

/** Only what we know of, with the name and role from the database rather than what was sent. */
function cleanPresence(state: Record<string, unknown>, context: Context): Presence {
  const { cursor, step } = state as Partial<Presence>;
  const x = percent(cursor?.x);
  const y = percent(cursor?.y);
  return {
    user: {
      id: context.user,
      name: context.access.name,
      color: colorOf(context.user),
      viewer: context.access.role === 'viewer',
    },
    step: typeof step === 'string' ? step.slice(0, 64) : null,
    cursor: x === null || y === null ? null : { x, y },
  };
}

export async function startLive(options: LiveOptions) {
  const pool = new pg.Pool({ connectionString: options.databaseUrl, max: 5 });
  pool.on('error', (error) => console.error('Live editing: database:', error.message));
  const origin = new URL(options.appUrl).origin;

  const server = new Server<Context>({
    quiet: true,
    stopOnSignals: false,
    address: '127.0.0.1',
    port: options.port ?? 0,
    // Editors save by themselves; this only catches what they couldn't.
    debounce: 3000,
    maxDebounce: 10_000,
    timeout: 30_000,
    authenticationTimeout: 10_000,
    maxUnauthenticatedQueueSize: LIMITS.message,
    maxUnauthenticatedQueueMessages: 100,
    maxPendingDocuments: 1,
    websocketOptions: { maxPayload: LIMITS.message },

    async onUpgrade({ request, socket }) {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      if (pathname === LIVE_PATH && request.headers.origin === origin) return;
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      // Nothing to report: this only stops the default handling.
      return Promise.reject();
    },

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const pass = openLivePass(options.secret, token);
      if (!pass || pass.demo !== documentName) throw new Error('No valid pass');
      const access = await accessTo(pool, pass);
      if (!access) throw new Error('No access');
      const all = connections();
      if (
        all.filter((c) => c.context.demo === pass.demo).length >= LIMITS.perDemo ||
        all.filter((c) => c.context.user === pass.user).length >= LIMITS.perUser
      )
        throw new Error('Too many connections');
      connectionConfig.readOnly = access.role === 'viewer';
      return { user: pass.user, session: pass.session, demo: pass.demo, access };
    },

    // The role may have changed between the check above and the connection being ready.
    connected: ({ connection }) => check(connection),

    async onLoadDocument({ documentName, document }) {
      const state = await readState(pool, documentName);
      if (state.byteLength) Y.applyUpdate(document, state);
    },

    async beforeHandleAwareness({ states, removedClients, context }) {
      if (!context) return;
      for (const [client, state] of states) {
        context.client ??= client;
        if (client === context.client) states.set(client, cleanPresence(state, context));
        else states.delete(client);
      }
      for (const client of removedClients)
        if (client !== context.client) removedClients.delete(client);
    },

    async onStoreDocument({ documentName, document }) {
      const result = await storeDoc(pool, documentName, document);
      if (result === 'refused')
        console.error(`Live editing: changes to demo ${documentName} don't fit the demo format.`);
    },
  });

  const documents = () => [...server.hocuspocus.documents.values()] as Document[];
  const connections = () => documents().flatMap((d) => d.getConnections() as Connection<Context>[]);
  const tell = (to: { sendStateless(text: string): void }, message: LiveMessage) =>
    to.sendStateless(JSON.stringify(message));

  function out(connection: Connection<Context>, why: 'access' | 'gone') {
    // First of all: nothing they send from here on counts.
    connection.readOnly = true;
    tell(connection, { t: 'out', why });
    connection.close({ code: 4403, reason: why });
  }

  /** Looks up again what someone may do, and holds them to it. */
  async function check(connection: Connection<Context>) {
    const { context } = connection;
    const access = await accessTo(pool, context);
    if (!access) return out(connection, 'access');
    const changed = access.role !== context.access.role;
    context.access = access;
    connection.readOnly = access.role === 'viewer';
    if (changed) tell(connection, { t: 'role', role: access.role });
  }

  const checkAll = (which: (context: Context) => boolean = () => true) =>
    Promise.all(
      connections()
        .filter((c) => which(c.context))
        .map((c) =>
          check(c).catch((error: Error) => {
            // Can't tell: better no live editing than editing without permission.
            console.error('Live editing: check failed:', error.message);
            c.readOnly = true;
          }),
        ),
    );

  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  /** Takes over what was saved through the web app by someone who isn't connected. */
  function refresh(demoId: string) {
    if (waiting.has(demoId) || !server.hocuspocus.documents.has(demoId)) return;
    waiting.set(
      demoId,
      setTimeout(() => {
        waiting.delete(demoId);
        void readState(pool, demoId)
          .then((state) => {
            const document = server.hocuspocus.documents.get(demoId);
            if (document && state.byteLength)
              Y.applyUpdate(document, state, { source: 'local', skipStoreHooks: true });
          })
          .catch((error: Error) => console.error('Live editing: refresh failed:', error.message));
      }, 150),
    );
  }

  function onNote(note: Note) {
    const open = (note.demo && server.hocuspocus.documents.get(note.demo)) || null;
    switch (note.t) {
      case 'session':
        return void checkAll((c) => c.session === note.session);
      case 'member':
        return void checkAll((c) => c.user === note.user);
      case 'doc':
        return note.demo ? refresh(note.demo) : undefined;
      case 'comments':
      case 'published':
        for (const c of (open?.getConnections() ?? []) as Connection<Context>[])
          tell(c, { t: note.t });
        return;
      case 'image':
        for (const c of connections())
          if (c.context.access.workspaceId === note.workspace && note.asset)
            tell(c, { t: 'image', id: note.asset });
        return;
      case 'gone':
        for (const c of (open?.getConnections() ?? []) as Connection<Context>[]) out(c, 'gone');
    }
  }

  let listener: pg.Client | null = null;
  let stopped = false;
  async function listen(first: boolean): Promise<void> {
    const client = new pg.Client({ connectionString: options.databaseUrl, keepAlive: true });
    const again = () => {
      if (stopped || listener !== client) return;
      listener = null;
      setTimeout(() => void listen(false).catch(() => {}), 1000);
    };
    listener = client;
    client.on('error', (error) => console.error('Live editing: database:', error.message));
    client.on('end', again);
    client.on('notification', ({ channel, payload }) => {
      if (channel === CHANNEL && payload) onNote(JSON.parse(payload) as Note);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (error) {
      if (first) throw error;
      return again();
    }
    if (!first) {
      // Catch up on what was said while nobody listened.
      await checkAll();
      for (const document of documents()) refresh(document.name);
    }
  }

  await listen(true);
  const timer = setInterval(() => void checkAll(), options.checkEvery ?? CHECK_EVERY);
  await server.listen();

  return {
    port: server.address.port,
    async stop() {
      stopped = true;
      clearInterval(timer);
      for (const t of waiting.values()) clearTimeout(t);
      await server.destroy();
      await listener?.end().catch(() => {});
      await pool.end();
    },
  };
}
