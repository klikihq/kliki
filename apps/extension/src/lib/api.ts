/** Talks to the server the recorder is connected to. */

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code);
  }
}

export async function call<T>(
  server: string,
  token: string | null,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${server}/api/recorder${path}`, {
    ...init,
    credentials: 'omit',
    redirect: 'error',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? 'failed', response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** The server address as typed, tidied; null if it isn't one we may send a token to. */
export function serverAddress(input: string): string | null {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password) return null;
  return url.origin;
}

export type Account = { server: string; token: string };

export async function getAccount(): Promise<Account | null> {
  const { account } = await chrome.storage.local.get<{ account?: Account }>('account');
  return account ?? null;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

const random = (size: number) => base64url(crypto.getRandomValues(new Uint8Array(size)));

function browserName(): string {
  const agent = navigator.userAgent;
  const browser = agent.includes('Edg/') ? 'Edge' : 'Chrome';
  const system = /Mac/.test(agent)
    ? 'macOS'
    : /Windows/.test(agent)
      ? 'Windows'
      : /CrOS/.test(agent)
        ? 'ChromeOS'
        : 'Linux';
  return `${browser} on ${system}`;
}

/** Opens the server's approval page and stores the token it leads to. */
export async function connect(server: string): Promise<void> {
  const verifier = random(32);
  const state = random(24);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL('/connect/recorder', server);
  url.search = new URLSearchParams({
    redirect: chrome.identity.getRedirectURL(),
    challenge: base64url(new Uint8Array(digest)),
    state,
    name: browserName(),
  }).toString();
  const back = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true });
  const params = new URL(back ?? 'about:blank').searchParams;
  const code = params.get('code');
  if (!code || params.get('state') !== state) throw new ApiError('bad_code', 400);
  const { token } = await call<{ token: string }>(server, null, '/token', {
    method: 'POST',
    body: JSON.stringify({ code, verifier }),
  });
  await chrome.storage.local.set({ account: { server, token } satisfies Account });
}

export async function disconnect(): Promise<void> {
  const account = await getAccount();
  await chrome.storage.local.remove('account');
  // The token is gone from here either way; this also ends it on the server.
  if (account)
    await call(account.server, account.token, '/session', { method: 'DELETE' }).catch(() => {});
}
