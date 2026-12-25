/**
 * Requests to addresses that people type in (webhooks, sites to record) must
 * not reach this server's own network: databases, cloud metadata, routers.
 *
 * The check happens on the IP address actually connected to. Checking the
 * name first and connecting later would let the name point somewhere else in
 * between.
 */
import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';

export type BlockReason = 'bad_address' | 'not_https' | 'private_address' | 'not_found';

export class BlockedAddress extends Error {
  constructor(public readonly reason: BlockReason) {
    super(reason);
    this.name = 'BlockedAddress';
  }
}

/** True for addresses on the public internet only. Anything unknown counts as private. */
export function isPublicAddress(address: string): boolean {
  try {
    // `process` turns ::ffff:10.0.0.1 into 10.0.0.1, so it can't slip through as IPv6.
    return ipaddr.process(address.replace(/^\[|\]$/g, '').split('%')[0]!).range() === 'unicast';
  } catch {
    return false;
  }
}

/** Checks everything about an address that can be known without looking it up. */
export function checkUrl(input: string, allowPrivate: boolean): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new BlockedAddress('bad_address');
  }
  if (url.username || url.password || !url.hostname) throw new BlockedAddress('bad_address');
  if (url.protocol !== 'https:' && !(allowPrivate && url.protocol === 'http:'))
    throw new BlockedAddress(url.protocol === 'http:' ? 'not_https' : 'bad_address');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!allowPrivate) {
    if (isIP(host) && !isPublicAddress(host)) throw new BlockedAddress('private_address');
    if (/(^|\.)(localhost|local|internal|home\.arpa)\.?$/i.test(host))
      throw new BlockedAddress('private_address');
  }
  return url;
}

export type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

const systemResolver: Resolver = (hostname) =>
  new Promise((resolve, reject) =>
    dnsLookup(hostname, { all: true, verbatim: true }, (error, found) =>
      error ? reject(new BlockedAddress('not_found')) : resolve(found),
    ),
  );

/** The addresses behind a name, or an error if any of them is private. */
export async function resolvePublic(
  hostname: string,
  allowPrivate: boolean,
  resolver: Resolver = systemResolver,
) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolver(host);
  if (!found.length) throw new BlockedAddress('not_found');
  if (!allowPrivate && !found.every((f) => isPublicAddress(f.address)))
    throw new BlockedAddress('private_address');
  return found;
}

/**
 * Sends a request and returns the status and the start of the answer. Redirects
 * are not followed, since they could lead back inside; where one points is returned.
 */
export async function guardedRequest(
  input: string,
  options: {
    body: string;
    headers: Record<string, string>;
    allowPrivate: boolean;
    timeoutMs?: number;
    method?: 'POST' | 'GET';
    resolver?: Resolver;
    /** How much of the answer to read. */
    maxLength?: number;
  },
): Promise<{
  status: number;
  text: string;
  location: string | null;
  headers: IncomingHttpHeaders;
}> {
  const max = options.maxLength ?? 500;
  const url = checkUrl(input, options.allowPrivate);
  const addresses = await resolvePublic(url.hostname, options.allowPrivate, options.resolver);
  // Connects to the addresses just checked, whatever the name says by now.
  const pinned: LookupFunction = (_host, lookupOptions, done) => {
    if (lookupOptions.all) done(null, addresses);
    else done(null, addresses[0]!.address, addresses[0]!.family);
  };
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = send(
      url,
      {
        method: options.method ?? 'POST',
        lookup: pinned,
        agent: false,
        headers: { ...options.headers, 'Content-Length': Buffer.byteLength(options.body) },
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      },
      (response) => {
        let text = '';
        const done = () => {
          response.destroy();
          resolve({
            status: response.statusCode ?? 0,
            text: text.slice(0, max),
            location: response.headers.location ?? null,
            headers: response.headers,
          });
        };
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          text += chunk;
          if (text.length > max) done();
        });
        response.on('end', done);
        response.on('error', reject);
      },
    );
    request.on('error', reject);
    request.end(options.body);
  });
}
