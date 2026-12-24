import { Readable } from 'node:stream';
import { verifySignedKey } from '@kliki/storage';
import { getEnv } from '@/env';
import { fileSigningSecret, getStorage } from '@/lib/storage';

/**
 * Serves stored files for the local storage driver, only through links signed
 * by this server that have not expired. (With S3, links go to the bucket.)
 */
export async function GET(request: Request, context: RouteContext<'/api/files/[...key]'>) {
  if (getEnv().STORAGE_DRIVER !== 'local') return new Response('Not found', { status: 404 });
  const { key: parts } = await context.params;
  const key = parts.join('/');
  const url = new URL(request.url);
  const expires = url.searchParams.get('expires');
  if (!verifySignedKey(fileSigningSecret(), key, expires, url.searchParams.get('signature'))) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const file = await getStorage().get(key);
  if (!file)
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const type =
    file.contentType && /^(image\/(png|jpeg|webp)|audio\/wav)$/.test(file.contentType)
      ? file.contentType
      : 'application/octet-stream';
  const maxAge = Math.max(0, Number(expires) - Math.floor(Date.now() / 1000));
  const headers = {
    'Content-Type': type,
    'Cache-Control': `private, max-age=${maxAge}, immutable`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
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
