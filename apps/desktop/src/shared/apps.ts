import type { OpenWindow } from './geometry';

/** Left out of every recording unless someone takes them off the list. */
export const privateApps = [
  '1Password',
  'Bitwarden',
  'Dashlane',
  'Discord',
  'Enpass',
  'KeePass',
  'KeePassXC',
  'Keychain Access',
  'LastPass',
  'Mail',
  'Messages',
  'Messenger',
  'Microsoft Outlook',
  'Microsoft Teams',
  'NordPass',
  'Outlook',
  'Passwords',
  'Proton Pass',
  'Signal',
  'Skype',
  'Slack',
  'Telegram',
  'Thunderbird',
  'WhatsApp',
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/\.exe$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whether `name` is on the list, also with a version or edition behind it. */
export function isExcluded(name: string, list: readonly string[]): boolean {
  const found = plain(name);
  if (!found) return false;
  return list.some((entry) => {
    const wanted = plain(entry);
    return !!wanted && (found === wanted || found.startsWith(`${wanted} `));
  });
}

/** Store apps on Windows all run inside this one, and only the title says which it is. */
const hosts = ['Application Frame Host', 'ApplicationFrameHost'];

export const windowExcluded = (w: Pick<OpenWindow, 'app' | 'title'>, list: readonly string[]) =>
  isExcluded(hosts.includes(w.app) ? w.title : w.app, list);
