/** Stands in for a server: approves at once, and keeps what is uploaded. */
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConnectRequest, RecordedStep } from '@kliki/schema';

const body = async (request: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
};

export async function startServer() {
  const steps = new Map<string, { details: RecordedStep; png: Buffer }>();
  const seen: string[] = [];
  let challenge = '';
  const state = { down: false, finished: 0 };
  const workspace = '00000000-0000-4000-8000-000000000001';
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url!, 'http://localhost');
      seen.push(`${request.method} ${url.pathname}`);
      const data = await body(request);
      const json = (value: unknown, status = 200) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(value));
      };
      if (url.pathname === '/connect/recorder') {
        const asked = ConnectRequest.parse(Object.fromEntries(url.searchParams));
        challenge = asked.challenge;
        response.writeHead(303, {
          Location: `${asked.redirect}?code=${'c'.repeat(43)}&state=${asked.state}`,
        });
        return response.end();
      }
      if (state.down) return json({ error: 'failed' }, 503);
      const path = url.pathname.replace('/api/recorder', '');
      if (path === '/token') {
        const { verifier } = JSON.parse(data.toString()) as { verifier: string };
        const right = createHash('sha256').update(verifier).digest('base64url') === challenge;
        return right ? json({ token: 'secret-token' }) : json({ error: 'bad_code' }, 400);
      }
      if (request.headers.authorization !== 'Bearer secret-token')
        return json({ error: 'unauthorized' }, 401);
      if (path === '/me')
        return json({ name: 'Ada', workspaces: [{ id: workspace, name: 'Acme Product' }] });
      if (path === '/recordings') return json({ received: [...steps.keys()] });
      if (path.endsWith('/steps')) {
        const length = data.readUInt32BE(0);
        const details = RecordedStep.parse(JSON.parse(data.subarray(4, 4 + length).toString()));
        steps.set(details.id, { details, png: data.subarray(4 + length) });
        return response.writeHead(204).end();
      }
      if (path.endsWith('/finish')) {
        state.finished += 1;
        return json({ url: `${address}/w/1/demos/1` });
      }
      response.writeHead(204).end();
    })().catch((error: unknown) => {
      console.error(error);
      response.writeHead(400).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = `http://localhost:${(server.address() as AddressInfo).port}`;
  return {
    address,
    state,
    seen,
    steps: () => [...steps.values()].sort((a, b) => a.details.index - b.details.index),
    stop: () => server.close(),
  };
}
