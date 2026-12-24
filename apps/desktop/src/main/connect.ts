/** Connects to an account through the person's own browser. */
import { ApiError, connectTo } from '@kliki/capture/send';
import { shell } from 'electron';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { productName, t } from '../shared/text';

const LIMIT = 5 * 60_000;
const systems: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

const page = () =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>${t('desktop.connectedTitle')}</title>` +
  '<style>body{font:16px/1.5 system-ui,sans-serif;margin:20vh auto;max-width:30rem;padding:0 1rem;color:#17161c}</style>' +
  `<h1>${t('desktop.connectedTitle')}</h1><p>${t('desktop.connectedBody')}</p></html>`;

export async function connectInBrowser(server: string, signal: AbortSignal): Promise<string> {
  // Listens on this computer only, for one answer.
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const redirect = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/connected`;
  try {
    return await connectTo(server, {
      name: `${productName} on ${systems[process.platform] ?? process.platform}`.slice(0, 60),
      redirect,
      open: (url) =>
        new Promise((resolve, reject) => {
          const stop = (code: string) => reject(new ApiError(code, 0));
          const timer = setTimeout(() => stop('timeout'), LIMIT);
          signal.addEventListener('abort', () => stop('stopped'), { once: true });
          listener.on('request', (request, response) => {
            const address = new URL(request.url ?? '/', redirect);
            const right = address.pathname === '/connected' && address.searchParams.has('code');
            response.writeHead(right ? 200 : 404, {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
              'Cache-Control': 'no-store',
              'Referrer-Policy': 'no-referrer',
              Connection: 'close',
            });
            response.end(right ? page() : '');
            if (!right) return;
            clearTimeout(timer);
            resolve(address.href);
          });
          shell.openExternal(url).catch(() => stop('no_browser'));
        }),
    });
  } finally {
    listener.close();
  }
}
