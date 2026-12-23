/** What can be told from a browser's own description of itself. */

const BOT =
  /(?<!cu)bot\b|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|pingdom|uptime|monitor|scan|^(curl|wget|python|java|go-http|okhttp|axios|node|undici|ruby|php)\b/i;

/** Known crawlers, link previews and scripts. A bot that pretends to be a browser gets through. */
export function isBot(userAgent: string | null): boolean {
  return !userAgent || BOT.test(userAgent);
}

export const devices = ['computer', 'phone', 'tablet'] as const;
export type Device = (typeof devices)[number];

export function deviceOf(userAgent: string | null, touch: boolean): Device {
  const ua = userAgent ?? '';
  // iPads call themselves Macs; Macs have no touch screen.
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Macintosh/.test(ua) && touch)) return 'tablet';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'phone' : 'tablet';
  return /iPhone|iPod|Mobile|Windows Phone/i.test(ua) ? 'phone' : 'computer';
}

/** Only the host name of the page that led here. Nothing for our own pages. */
export function referringSite(referer: string | null, ownOrigin: string): string | null {
  if (!referer) return null;
  try {
    const url = new URL(referer);
    if (url.origin === ownOrigin || !/^https?:$/.test(url.protocol)) return null;
    return url.hostname.replace(/^www\./, '').slice(0, 253) || null;
  } catch {
    return null;
  }
}
