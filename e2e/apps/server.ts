import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { board } from './board';
import { calm } from './calm';
import { desk } from './desk';
import { masks } from './masks';
import type { Handler } from './page';
import { card, shop } from './shop';

/**
 * Small invented web apps for recorder tests, each built a different way:
 * desk  - pages rendered by the server, with a sign-in and form posts;
 * board - a single-page app with shadow DOM, menus and a dialog;
 * calm  - for watching the screen itself while it is recorded;
 * shop  - scrolling, a new tab, a hover menu and a card form from another site.
 *
 * Every state shows a coloured square top right (see `mark` in page.ts), so a test can
 * tell from a picture alone which state it shows.
 */

async function readForm(request: IncomingMessage) {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return new URLSearchParams(text);
}

const apps: Record<string, Handler> = { desk, board, shop, card, masks, calm };

/** Starts every app on its own port, so each is its own site to the browser. */
export async function startApps() {
  const hosts: Record<string, string> = {};
  const servers: Server[] = [];
  for (const [name, handler] of Object.entries(apps)) {
    const server = createServer((request, response) => {
      void readForm(request).then((form) => {
        const url = new URL(request.url ?? '/', 'http://x');
        const result = handler({ path: url.pathname, query: url.searchParams, form }, hosts);
        if (result.redirect) response.writeHead(303, { Location: result.redirect }).end();
        else
          response
            .writeHead(200, {
              'Content-Type': `${result.type ?? 'text/html'}; charset=utf-8`,
              'Cache-Control': 'no-store',
            })
            .end(result.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    // Different names, so they are different sites and not only different ports.
    hosts[name] = `http://${name}.localhost:${(server.address() as AddressInfo).port}`;
  }
  return { hosts, stop: () => servers.forEach((s) => s.close()) };
}
