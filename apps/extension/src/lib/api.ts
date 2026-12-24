/** Keeps the connection to the server. */
import { ApiError, call, connectTo, serverAddress } from '@kliki/capture/send';

export { ApiError, call, serverAddress };

export type Account = { server: string; token: string };

export async function getAccount(): Promise<Account | null> {
  const { account } = await chrome.storage.local.get<{ account?: Account }>('account');
  return account ?? null;
}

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
  const token = await connectTo(server, {
    name: browserName(),
    redirect: chrome.identity.getRedirectURL(),
    open: (url) => chrome.identity.launchWebAuthFlow({ url, interactive: true }),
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
