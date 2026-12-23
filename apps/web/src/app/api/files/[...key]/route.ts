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
    file.contentType && /^image\/(png|jpeg|webp)$/.test(file.contentType)
      ? file.contentType
      : 'application/octet-stream';
  const maxAge = Math.max(0, Number(expires) - Math.floor(Date.now() / 1000));
  return new Response(Readable.toWeb(file.body) as ReadableStream, {
    headers: {
      'Content-Type': type,
      'Content-Length': String(file.size),
      'Cache-Control': `private, max-age=${maxAge}, immutable`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
