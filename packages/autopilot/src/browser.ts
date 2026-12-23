/** Opens the browser a recording runs in. */
import { startGuardProxy, type GuardProxy } from '@kliki/netguard/proxy';
import type { Browser } from 'playwright-core';

export class NoBrowser extends Error {
  constructor(public readonly reason: string) {
    super('no_browser');
    this.name = 'NoBrowser';
  }
}

export type BrowserSettings = {
  /** A browser server in another container, such as ws://browser:3000/. Empty: start one here. */
  serverUrl?: string;
  /** Where that browser reaches our proxy. Only used with `serverUrl`. */
  proxyHost?: string;
  proxyPort?: number;
  /** Chrome's own sandbox. Not used with `serverUrl`: the container is the sandbox. */
  sandbox: boolean;
};

const ARGS = [
  // Calls between browsers would go around the proxy and reveal addresses.
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--disable-quic',
  '--disable-background-networking',
];

let proxy: Promise<GuardProxy> | undefined;

/** One proxy per server process, shared by all recordings; each has its own pass. */
export function sharedProxy(settings: BrowserSettings): Promise<GuardProxy> {
  proxy ??= startGuardProxy(
    settings.serverUrl ? { host: '0.0.0.0', port: settings.proxyPort ?? 3128 } : {},
  ).catch((error: unknown) => {
    proxy = undefined;
    throw error;
  });
  return proxy;
}

export async function openBrowser(settings: BrowserSettings): Promise<Browser> {
  try {
    // Loaded only now: it is large, and most servers never record.
    const { chromium } = await import('playwright-core');
    if (settings.serverUrl)
      return await chromium.connect(settings.serverUrl, {
        timeout: 15_000,
        headers: { 'x-playwright-launch-options': JSON.stringify({ args: ARGS }) },
      });
    return await chromium.launch({ chromiumSandbox: settings.sandbox, args: ARGS });
  } catch (error) {
    throw new NoBrowser(error instanceof Error ? error.message.split('\n')[0]! : 'unknown');
  }
}

/** Whether a browser can be started. Used by the settings page. */
export async function tryBrowser(settings: BrowserSettings): Promise<string | null> {
  try {
    await (await openBrowser(settings)).close();
    return null;
  } catch (error) {
    return error instanceof NoBrowser ? error.reason : 'unknown';
  }
}
