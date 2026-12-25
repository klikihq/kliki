import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '@kliki/db';
import { guardedRequest } from '@kliki/netguard';
import { getEnv } from '@/env';
import { seal, unseal } from './secrets';

/**
 * Talks to Zanoo (WhatsApp inbox and leads) for someone who signed in there.
 * Signing in is OAuth 2.1 with PKCE. What it gives works for Zanoo's MCP
 * address, so that is how leads and messages get there.
 */
const ISSUER = 'https://api.zanoo.in/oauth';
const MCP = 'https://mcp.zanoo.in/mcp';
const MCP_VERSION = '2025-06-18';
/** Reading numbers and templates, adding leads, and sending one person a template. */
export const ZANOO_SCOPES = ['zanoo.read', 'leads.write', 'inbox.reply'];

/** `signed_out`: only signing in again helps. `refused`: Zanoo said no, and why. */
export class ZanooError extends Error {
  constructor(
    public readonly code: 'signed_out' | 'refused' | 'status',
    public readonly detail: string | null = null,
    public readonly httpStatus: number | null = null,
  ) {
    super(`Zanoo: ${code}${detail ? ` (${detail})` : ''}`);
    this.name = 'ZanooError';
  }
}

export type ZanooKeys = { access: string; refresh: string | null; expiresAt: number };

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------

const here = (path: string) => `${getEnv().APP_URL}/api/connect/zanoo/${path}`;
export const zanooCallback = () => here('callback');

/** Zanoo reads who is asking at this address, so it must be able to reach it. */
export function zanooClientId(): string | null {
  const { APP_URL, ZANOO_CLIENT_ID } = getEnv();
  return ZANOO_CLIENT_ID ?? (APP_URL.startsWith('https://') ? here('client') : null);
}

/** What this server says about itself. Anyone may read it. */
export const zanooClient = () => ({
  client_id: here('client'),
  client_name: 'Kliki',
  client_uri: getEnv().APP_URL,
  redirect_uris: [zanooCallback()],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  scope: ZANOO_SCOPES.join(' '),
});

/** The address to send the browser to, and the two values to compare and use afterwards. */
export function zanooSignIn(clientId: string) {
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL(`${ISSUER}/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: zanooCallback(),
    scope: ZANOO_SCOPES.join(' '),
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: MCP,
  }).toString();
  return { url: url.href, state, verifier };
}

export const isZanoo = (issuer: string | null) => issuer === ISSUER;

function json(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function oauth(path: 'token' | 'revoke', values: Record<string, string>) {
  const { ZANOO_CLIENT_SECRET, ALLOW_PRIVATE_NETWORK } = getEnv();
  const answer = await guardedRequest(`${ISSUER}/${path}`, {
    allowPrivate: ALLOW_PRIVATE_NETWORK,
    maxLength: 50_000,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      ...values,
      client_id: zanooClientId() ?? '',
      ...(ZANOO_CLIENT_SECRET ? { client_secret: ZANOO_CLIENT_SECRET } : {}),
    }).toString(),
  });
  const body = json(answer.text);
  if (answer.status >= 200 && answer.status <= 299) return body;
  // Never the whole answer: only the name of the error is sure to hold no key.
  const name = typeof body['error'] === 'string' ? body['error'].slice(0, 100) : null;
  throw new ZanooError(name === 'invalid_grant' ? 'signed_out' : 'status', name, answer.status);
}

function keysFrom(body: Record<string, unknown>, before?: ZanooKeys): ZanooKeys {
  const { access_token: access, refresh_token: refresh, expires_in: seconds } = body;
  if (typeof access !== 'string' || !access) throw new ZanooError('status', 'no access_token');
  return {
    access,
    refresh: typeof refresh === 'string' && refresh ? refresh : (before?.refresh ?? null),
    expiresAt: Date.now() + (typeof seconds === 'number' ? seconds : 300) * 1000,
  };
}

/** Swaps the code from the callback for keys. */
export async function zanooKeys(code: string, verifier: string) {
  const body = await oauth('token', {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: zanooCallback(),
    resource: MCP,
  });
  // Left out if all that was asked for was given.
  const scopes = typeof body['scope'] === 'string' ? body['scope'].split(' ') : ZANOO_SCOPES;
  return { keys: keysFrom(body), enough: ZANOO_SCOPES.every((s) => scopes.includes(s)) };
}

/** Tells Zanoo that the keys are no longer needed. Not being able to doesn't matter much. */
export async function revokeZanoo(keys: ZanooKeys): Promise<void> {
  try {
    await oauth('revoke', { token: keys.refresh ?? keys.access });
  } catch (error) {
    console.warn('Zanoo could not be told to end a connection.', String(error));
  }
}

export const sealKeys = (keys: ZanooKeys) => seal('webhook-secret', JSON.stringify(keys));
export const unsealKeys = (secret: string) =>
  JSON.parse(unseal('webhook-secret', secret)) as ZanooKeys;

/**
 * The key to use now. A renewal makes the old keys useless, so only one server
 * at a time may do it, and the others wait for what it got.
 */
async function currentKey(webhookId: string, refused?: string): Promise<string> {
  return db.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ secret: string }[]>`
        SELECT secret FROM "Webhook" WHERE id = ${webhookId} FOR UPDATE`;
      if (!row) throw new ZanooError('signed_out');
      const keys = unsealKeys(row.secret);
      if (keys.expiresAt > Date.now() + 60_000 && keys.access !== refused) return keys.access;
      if (!keys.refresh) throw new ZanooError('signed_out');
      const next = keysFrom(
        await oauth('token', {
          grant_type: 'refresh_token',
          refresh_token: keys.refresh,
          resource: MCP,
        }),
        keys,
      );
      await tx.webhook.update({ where: { id: webhookId }, data: { secret: sealKeys(next) } });
      return next.access;
    },
    { timeout: 20_000, maxWait: 20_000 },
  );
}

// ---------------------------------------------------------------------------
// Using it
// ---------------------------------------------------------------------------

/** The answer to one request, which may come as plain JSON or as a stream of events. */
function reply(text: string, id: number): Record<string, unknown> {
  const plain = json(text);
  if (plain['id'] === id) return plain;
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    const message = json(data);
    if (message['id'] === id) return message;
  }
  return {};
}

async function mcp(key: string, tool: string, args: Record<string, unknown>) {
  const post = async (message: Record<string, unknown>, session?: string) => {
    const answer = await guardedRequest(MCP, {
      allowPrivate: getEnv().ALLOW_PRIVATE_NETWORK,
      maxLength: 500_000,
      timeoutMs: 20_000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${key}`,
        'User-Agent': 'demo-webhooks/1',
        'MCP-Protocol-Version': MCP_VERSION,
        ...(session ? { 'Mcp-Session-Id': session } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...message }),
    });
    if (answer.status === 401) throw new ZanooError('signed_out', null, 401);
    if (answer.status < 200 || answer.status > 299)
      throw new ZanooError('status', null, answer.status);
    return answer;
  };
  const hello = await post({
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: MCP_VERSION,
      capabilities: {},
      clientInfo: { name: 'Kliki', version: '1' },
    },
  });
  const given = hello.headers['mcp-session-id'];
  const session = typeof given === 'string' ? given : undefined;
  await post({ method: 'notifications/initialized' }, session);
  const answer = await post(
    { id: 2, method: 'tools/call', params: { name: tool, arguments: args } },
    session,
  );
  const { result, error } = reply(answer.text, 2) as {
    result?: { isError?: boolean; structuredContent?: unknown; content?: { text?: string }[] };
    error?: { message?: string };
  };
  const text = (result?.content ?? []).map((c) => c.text ?? '').join('\n');
  if (!result || result.isError)
    throw new ZanooError(
      'refused',
      (error?.message ?? text).replace(/\s+/g, ' ').trim().slice(0, 200) || null,
      answer.status,
    );
  return result.structuredContent && typeof result.structuredContent === 'object'
    ? (result.structuredContent as Record<string, unknown>)
    : json(text);
}

/** Uses one of Zanoo's tools as whoever connected it. */
export async function callZanoo(
  webhookId: string,
  tool: string,
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const key = await currentKey(webhookId);
  try {
    return await mcp(key, tool, args);
  } catch (error) {
    // A key can end before its time. One renewal shows whether the connection has, too.
    if (!(error instanceof ZanooError) || error.code !== 'signed_out') throw error;
    return mcp(await currentKey(webhookId, key), tool, args);
  }
}
