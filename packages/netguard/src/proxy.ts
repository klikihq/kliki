/**
 * A web proxy for the recording browser. Everything the browser loads goes
 * through here: pages, redirects, pictures, scripts and web sockets. Each
 * connection is checked, and made to the very address that was checked, so a
 * page can't lead the browser into this server's own network.
 */
import { randomBytes } from 'node:crypto';
import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import ipaddr from 'ipaddr.js';
import { BlockedAddress, checkUrl, resolvePublic, type Resolver } from './index';

export type ProxyPass = { username: string; password: string; close: () => void };
export type GuardProxy = {
  port: number;
  /** Lets one browser session in. Nobody can use the proxy without a pass. */
  open: (rules: {
    allowPrivate: boolean;
    onBlocked?: (host: string, reason: string) => void;
  }) => ProxyPass;
  close: () => Promise<void>;
};

type Rules = Parameters<GuardProxy['open']>[0];

/** Where cloud servers keep their own passwords. Refused even when private addresses are allowed. */
function isMetadata(address: string): boolean {
  const ip = ipaddr.process(address);
  return ip.range() === 'linkLocal' || ip.toString() === 'fd00:ec2::254';
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export async function startGuardProxy(
  options: { host?: string; port?: number; resolver?: Resolver } = {},
): Promise<GuardProxy> {
  const passes = new Map<string, Rules>();
  const sockets = new Map<string, Set<Socket>>();

  const passOf = (request: IncomingMessage) => {
    const header = request.headers['proxy-authorization'] ?? '';
    const password = header.startsWith('Basic ')
      ? Buffer.from(header.slice(6), 'base64').toString('utf8').split(':')[1]
      : undefined;
    const rules = password ? passes.get(password) : undefined;
    return password && rules ? { password, rules } : null;
  };

  const find = async (url: URL, rules: Rules) => {
    try {
      const checked = checkUrl(url.href, rules.allowPrivate);
      const found = await resolvePublic(checked.hostname, rules.allowPrivate, options.resolver);
      if (found.some((f) => isMetadata(f.address))) throw new BlockedAddress('private_address');
      return found[0]!;
    } catch (error) {
      if (error instanceof BlockedAddress) rules.onBlocked?.(url.hostname, error.reason);
      throw error;
    }
  };

  const keep = (password: string, socket: Socket) => {
    const mine = sockets.get(password);
    if (!mine) return socket.destroy();
    if (mine.has(socket)) return socket; // The same connection, used again.
    mine.add(socket);
    socket.once('close', () => mine.delete(socket));
    return socket;
  };

  const server: Server = createServer((request, response) => {
    const pass = passOf(request);
    if (!pass) {
      response.writeHead(407, { 'proxy-authenticate': 'Basic realm="recorder"' }).end();
      return;
    }
    keep(pass.password, request.socket);
    void (async () => {
      const url = new URL(request.url ?? '');
      if (url.protocol !== 'http:') throw new BlockedAddress('bad_address');
      const target = await find(url, pass.rules);
      const headers = Object.fromEntries(
        Object.entries(request.headers).filter(([name]) => !HOP_BY_HOP.has(name)),
      );
      const upstream = httpRequest(
        {
          host: target.address,
          family: target.family,
          port: url.port || 80,
          method: request.method,
          path: url.pathname + url.search,
          headers,
          agent: false,
        },
        (answer) => {
          const back = Object.fromEntries(
            Object.entries(answer.headers).filter(([name]) => !HOP_BY_HOP.has(name)),
          );
          response.writeHead(answer.statusCode ?? 502, back);
          answer.pipe(response);
          answer.on('error', () => response.destroy());
        },
      );
      upstream.on('error', () => {
        if (response.headersSent) response.destroy();
        else response.writeHead(502).end();
      });
      response.on('close', () => upstream.destroy());
      request.pipe(upstream);
    })().catch(() => {
      if (response.headersSent) response.destroy();
      else response.writeHead(403).end();
    });
  });

  server.on('connect', (request: IncomingMessage, client: Socket, head: Buffer) => {
    client.on('error', () => client.destroy());
    const pass = passOf(request);
    if (!pass) {
      client.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="recorder"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
      );
      return;
    }
    keep(pass.password, client);
    void (async () => {
      const url = new URL(`https://${request.url}`);
      const target = await find(url, pass.rules);
      if (client.destroyed) return;
      const upstream = connect({
        host: target.address,
        family: target.family,
        port: Number(url.port || 443),
      });
      upstream.setTimeout(15_000, () => upstream.destroy());
      upstream.once('connect', () => {
        upstream.setTimeout(0);
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => client.destroy());
      client.on('close', () => upstream.destroy());
    })().catch(() => client.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'));
  });
  server.on('clientError', (_error, socket) => socket.destroy());

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', resolve);
  });

  return {
    port: (server.address() as AddressInfo).port,
    open(rules) {
      const password = randomBytes(24).toString('base64url');
      passes.set(password, rules);
      sockets.set(password, new Set());
      return {
        username: 'recorder',
        password,
        close() {
          passes.delete(password);
          for (const socket of sockets.get(password) ?? []) socket.destroy();
          sockets.delete(password);
        },
      };
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
