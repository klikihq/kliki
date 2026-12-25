import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkUrl, guardedRequest, isPublicAddress } from './index';

describe('isPublicAddress', () => {
  it('knows private, local and special addresses in every spelling', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254', // cloud metadata
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1%eth0',
      'fd00::1',
      '::ffff:127.0.0.1',
      '::ffff:a9fe:a9fe',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
      'not an address',
    ])
      expect(isPublicAddress(address), address).toBe(false);
    for (const address of ['93.184.216.34', '1.1.1.1', '2606:4700::1111'])
      expect(isPublicAddress(address), address).toBe(true);
  });
});

describe('checkUrl', () => {
  it('refuses addresses that are private however they are written', () => {
    for (const url of [
      'https://127.0.0.1/',
      'https://2130706433/', // 127.0.0.1 as one number
      'https://0x7f.1/',
      'https://[::1]/',
      'https://[::ffff:10.0.0.1]/',
      'https://localhost/',
      'https://printer.local/',
      'https://metadata.google.internal/',
    ])
      expect(() => checkUrl(url, false), url).toThrow('private_address');
    expect(() => checkUrl('http://example.com/', false)).toThrow('not_https');
    expect(() => checkUrl('file:///etc/passwd', true)).toThrow('bad_address');
    expect(() => checkUrl('https://user:pass@example.com/', false)).toThrow('bad_address');
    expect(checkUrl('https://example.com/hook', false).hostname).toBe('example.com');
  });
});

describe('guardedRequest', () => {
  let server: Server;
  let port: number;
  const hits: string[] = [];
  beforeAll(async () => {
    server = createServer((request, response) => {
      hits.push(request.url ?? '');
      if (request.url === '/redirect')
        response.writeHead(302, { Location: `http://127.0.0.1:${port}/inside` }).end();
      else response.end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());
  const post = (url: string, more: object) =>
    guardedRequest(url, { body: '{}', headers: {}, allowPrivate: false, ...more });

  it('refuses a public name that points at a private address', async () => {
    const resolver = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ];
    await expect(post(`https://example.com:${port}/`, { resolver })).rejects.toThrow(
      'private_address',
    );
    expect(hits).toEqual([]);
  });

  it('connects only to the address it checked, and does not follow redirects', async () => {
    let calls = 0;
    const resolver = async () => {
      calls += 1;
      return [{ address: '127.0.0.1', family: 4 }];
    };
    const open = { allowPrivate: true, resolver };
    expect(await post(`http://hook.example:${port}/hook`, open)).toMatchObject({
      status: 200,
      text: 'ok',
      location: null,
    });
    expect(calls).toBe(1);
    expect((await post(`http://hook.example:${port}/redirect`, open)).status).toBe(302);
    expect(hits).toEqual(['/hook', '/redirect']);
  });
});
