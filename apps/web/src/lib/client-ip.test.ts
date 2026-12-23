import { createRequire } from 'node:module';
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
