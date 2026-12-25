import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

/**
 * Stands in for Zanoo in tests: signing in at /oauth/..., and its tools at /mcp.
 * As strict as the real one where it matters: codes and renewal keys work once,
 * and the tools need a key and a session.
 */
export async function startZanooStandIn(port = 0) {
  const state = {
    /** Every tool used, with what it was given. */
    calls: [],
    revoked: [],
    renewals: 0,
    /** What the person allowed. Null: all that was asked for. */
    scope: null,
    /** The next uses of this tool are refused with this text. */
    refuse: null,
    templates: [
      { name: 'new_lead', language: 'en', bodyPreview: 'New message from {{1}} about {{2}}.' },
      { name: 'three_gaps', language: 'en', bodyPreview: '{{1}} {{2}} {{3}}' },
    ],
  };
  const codes = new Map();
  let access = new Set();
  let refresh = new Set();
  const sessions = new Set();

  function keys() {
    const pair = { a: `access-${randomUUID()}`, r: `refresh-${randomUUID()}` };
    access.add(pair.a);
    refresh.add(pair.r);
    return {
      access_token: pair.a,
      refresh_token: pair.r,
      token_type: 'Bearer',
      expires_in: 3600,
      ...(state.scope ? { scope: state.scope } : {}),
    };
  }
  /** What the person's browser does on Zanoo's page after they agree. Returns where it goes. */
  function agree(address, answer = {}) {
    const q = new URL(address).searchParams;
    const code = randomUUID();
    codes.set(code, {
      challenge: q.get('code_challenge'),
      client: q.get('client_id'),
      redirect: q.get('redirect_uri'),
    });
    const back = new URL(q.get('redirect_uri'));
    back.search = new URLSearchParams({
      ...(answer.error ? { error: answer.error } : { code }),
      state: q.get('state'),
      iss: 'https://api.zanoo.in/oauth',
    }).toString();
    return back.href;
  }

  function token(form) {
    if (form.get('grant_type') === 'authorization_code') {
      const known = codes.get(form.get('code'));
      codes.delete(form.get('code'));
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      if (
        !known ||
        known.challenge !== challenge ||
        known.client !== form.get('client_id') ||
        known.redirect !== form.get('redirect_uri') ||
        form.get('resource') !== 'https://mcp.zanoo.in/mcp'
      )
        return null;
      return keys();
    }
    if (!refresh.delete(form.get('refresh_token'))) return null;
    state.renewals += 1;
    access = new Set();
    return keys();
  }

  function tool(name, args) {
    state.calls.push({ name, args });
    if (state.refuse?.name === name)
      return { isError: true, content: [{ type: 'text', text: state.refuse.text }] };
    const answers = {
      get_workspace_overview: {
        whatsapp: [{ phoneNumberId: '100000000001', number: '+1 650 555 0100', name: 'Acme' }],
      },
      list_templates: { templates: state.templates },
      create_lead: { lead: { id: 'x' } },
      send_template: { sent: true },
    };
    // As text only, which is what a tool may do.
    return { content: [{ type: 'text', text: JSON.stringify(answers[name]) }] };
  }

  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (c) => (body += c));
    request.on('end', () => {
      const send = (status, value, headers = {}) =>
        response
          .writeHead(status, { 'Content-Type': 'application/json', ...headers })
          .end(value === undefined ? '' : JSON.stringify(value));
      if (request.url === '/oauth/token') {
        const given = token(new URLSearchParams(body));
        return given ? send(200, given) : send(400, { error: 'invalid_grant' });
      }
      if (request.url === '/oauth/revoke') {
        const old = new URLSearchParams(body).get('token');
        state.revoked.push(old);
        refresh.delete(old);
        return send(200);
      }
      if (request.url !== '/mcp') return send(404);
      if (!access.has((request.headers.authorization ?? '').replace('Bearer ', '')))
        return send(401, { error: 'invalid_token' });
      const message = JSON.parse(body);
      if (message.method === 'initialize') {
        const id = randomUUID();
        sessions.add(id);
        const result = { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: {} };
        return send(200, { jsonrpc: '2.0', id: message.id, result }, { 'Mcp-Session-Id': id });
      }
      if (!sessions.has(request.headers['mcp-session-id'])) return send(400);
      if (message.id === undefined) return send(202);
      const result = tool(message.params.name, message.params.arguments);
      const data = JSON.stringify({ jsonrpc: '2.0', id: message.id, result });
      response
        .writeHead(200, { 'Content-Type': 'text/event-stream' })
        .end(`: hello\n\nevent: message\ndata: ${data}\n\n`);
    });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return {
    state,
    agree,
    origin: `http://127.0.0.1:${server.address().port}`,
    /** The keys given so far stop working; with `all`, renewing them does too. */
    end(all = false) {
      access = new Set();
      if (all) refresh = new Set();
    },
    close: () => server.close(),
  };
}
