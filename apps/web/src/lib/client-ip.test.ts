import { createRequire } from 'node:module';
import { network } from './request';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { clientIp } = require('../../client-ip.cjs') as {
  clientIp: (
    req: {
      headers: Record<string, string | string[] | undefined>;
      socket?: { remoteAddress?: string };
    },
    trustProxy: boolean,
  ) => string;
};

const req = (xff: string | undefined, remoteAddress = '203.0.113.9') => ({
  headers: { 'x-forwarded-for': xff },
  socket: { remoteAddress },
});

describe('clientIp', () => {
  it('ignores a made-up X-Forwarded-For unless a proxy is trusted', () => {
    expect(clientIp(req('10.0.0.1'), false)).toBe('203.0.113.9');
    expect(clientIp(req('10.0.0.1, 10.0.0.2'), false)).toBe('203.0.113.9');
  });

  it('reads the entry the trusted proxy added, not the one the visitor sent', () => {
    expect(clientIp(req('10.0.0.1, 198.51.100.4', '127.0.0.1'), true)).toBe('198.51.100.4');
  });

  it('falls back to the connection when the proxy sent nothing', () => {
    expect(clientIp(req(undefined, '127.0.0.1'), true)).toBe('127.0.0.1');
  });

  it('turns IPv4-mapped IPv6 addresses into plain IPv4', () => {
    expect(clientIp(req(undefined, '::ffff:192.0.2.7'), false)).toBe('192.0.2.7');
    expect(clientIp(req(undefined, '2001:db8::1'), false)).toBe('2001:db8::1');
  });
});

describe('network', () => {
  it('counts one IPv6 connection as one visitor, however it writes its address', () => {
    const one = network('2001:db8:0:12::1');
    expect(one).toBe('2001:db8:0:12::/64');
    for (const same of [
      '2001:0db8:0000:0012:ffff:1:2:3',
      '2001:DB8:0:12:a::',
      '2001:db8:0:12::9%eth0',
    ])
      expect(network(same)).toBe(one);
    expect(network('2001:db8:0:13::1')).not.toBe(one);
    expect(network('::1')).toBe('0:0:0:0::/64');
    expect(network('192.0.2.7')).toBe('192.0.2.7');
    expect(network('unknown')).toBe('unknown');
  });
});
