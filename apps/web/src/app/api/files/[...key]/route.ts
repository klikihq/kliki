import { pipeline, Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { verifySignedKey } from '@kliki/storage';
import { getEnv } from '@/env';
import { fileSigningSecret, getStorage } from '@/lib/storage';

const TYPES =
  /^(image\/(png|jpeg|webp|gif|avif|bmp|x-icon|svg\+xml)|font\/(woff2?|ttf|otf)|audio\/wav|application\/json)$/;

/**
 * Serves stored files, only through links signed by this server that have not
 * expired. With S3, links go to the bucket, except those to saved web pages and
 * their files: browsers want these from the server the demo comes from.
 */
export async function GET(request: Request, context: RouteContext<'/api/files/[...key]'>) {
  const { key: parts } = await context.params;
  const key = parts.join('/');
  if (getEnv().STORAGE_DRIVER !== 'local' && !/^[^/]+\/page(file)?\//.test(key))
    return new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  const expires = url.searchParams.get('expires');
  if (!verifySignedKey(fileSigningSecret(), key, expires, url.searchParams.get('signature'))) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const file = await getStorage().get(key);
  if (!file)
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const type =
    file.contentType && TYPES.test(file.contentType)
      ? file.contentType
      : 'application/octet-stream';
  const maxAge = Math.max(0, Number(expires) - Math.floor(Date.now() / 1000));
  const headers = {
    'Content-Type': type,
    'Cache-Control': `private, max-age=${maxAge}, immutable`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
    // Saved pages are shown in frames without an origin, and browsers ask for fonts
    // and for pictures used as masks only with this. The link itself is the secret.
    ...(key.split('/')[1] === 'pagefile' ? { 'Access-Control-Allow-Origin': '*' } : {}),
    'X-Content-Type-Options': 'nosniff',
  };
  // Some browsers play sound only from servers that can send a part of a file.
  const range = type.startsWith('audio/')
    ? readRange(request.headers.get('range'), file.size)
    : null;
  if (range) {
    const chunks: Buffer[] = [];
    for await (const chunk of file.body) chunks.push(Buffer.from(chunk as Uint8Array));
    const part = Buffer.concat(chunks).subarray(range.from, range.to + 1);
    return new Response(new Uint8Array(part), {
      status: 206,
      headers: {
        ...headers,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${range.from}-${range.to}/${file.size}`,
        'Content-Length': String(part.byteLength),
      },
    });
  }
  // Saved pages are kept compressed. Next takes away the header that would say so,
  // and compresses what it sends itself.
  if (key.endsWith('.gz')) {
    const page = pipeline(file.body, createGunzip(), () => undefined);
    return new Response(Readable.toWeb(page) as ReadableStream, { headers });
  }
  return new Response(Readable.toWeb(file.body) as ReadableStream, {
    headers: {
      ...headers,
      ...(type.startsWith('audio/') ? { 'Accept-Ranges': 'bytes' } : {}),
      'Content-Length': String(file.size),
    },
  });
}

/** One range such as "bytes=0-1" or "bytes=100-". Anything else gets the whole file. */
function readRange(header: string | null, size: number): { from: number; to: number } | null {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header ?? '');
  if (!match) return null;
  const from = Number(match[1]);
  const to = Math.min(size - 1, match[2] ? Number(match[2]) : size - 1);
  return from <= to ? { from, to } : null;
}
