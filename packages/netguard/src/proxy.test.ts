import { createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startGuardProxy, type GuardProxy } from './proxy';

let site: Server;
let sitePort: number;
let proxy: GuardProxy;

beforeAll(async () => {
  site = createServer((req, res) =>
    res.end(`${req.headers.host} ${req.url} ${'proxy-authorization' in req.headers}`),
  );
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  sitePort = (site.address() as AddressInfo).port;
  proxy = await startGuardProxy({
    resolver: (name) =>
      Promise.resolve([
        { address: name === 'metadata.example' ? '169.254.169.254' : '127.0.0.1', family: 4 },
      ]),
  });
});
afterAll(async () => {
  await proxy.close();
  site.close();
});

const auth = (pass: { username: string; password: string }) =>
  `Basic ${Buffer.from(`${pass.username}:${pass.password}`).toString('base64')}`;

const get = (url: string, authorization?: string) =>
  new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: proxy.port,
        path: url,
        headers: {
          host: new URL(url).host,
          ...(authorization ? { 'proxy-authorization': authorization } : {}),
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += String(c)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.end();
  });

const tunnel = (target: string, authorization: string) =>
  new Promise<string>((resolve) => {
    const socket = connect(proxy.port, '127.0.0.1', () =>
      socket.write(
        `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${authorization}\r\n\r\n`,
      ),
    );
    socket.once('data', (data) => {
      resolve(String(data).split('\r\n')[0]!);
      socket.destroy();
    });
  });

describe('checking proxy', () => {
  it('needs a pass, and a closed pass stops working', async () => {
    const url = `http://site.example:${sitePort}/a`;
    expect((await get(url)).status).toBe(407);
    const pass = proxy.open({ allowPrivate: true });
    expect(await get(url, auth(pass))).toEqual({
      status: 200,
      text: `site.example:${sitePort} /a false`,
    });
    pass.close();
    expect((await get(url, auth(pass))).status).toBe(407);
  });

  it('refuses names that lead to private addresses', async () => {
    const blocked: string[] = [];
    const pass = proxy.open({
      allowPrivate: false,
      onBlocked: (host, reason) => blocked.push(`${host} ${reason}`),
    });
    expect(await tunnel('site.example:443', auth(pass))).toContain('403');
    expect(await tunnel('127.0.0.1:443', auth(pass))).toContain('403');
    expect(await tunnel('[::1]:443', auth(pass))).toContain('403');
    expect(blocked).toEqual([
      'site.example private_address',
      '127.0.0.1 private_address',
      '[::1] private_address',
    ]);
    pass.close();
  });

  it('never reaches cloud metadata, even with private addresses allowed', async () => {
    const pass = proxy.open({ allowPrivate: true });
    expect((await get('http://metadata.example/latest', auth(pass))).status).toBe(403);
    expect((await get('http://169.254.169.254/latest', auth(pass))).status).toBe(403);
    expect(await tunnel(`site.example:${sitePort}`, auth(pass))).toContain('200');
    pass.close();
  });
});
