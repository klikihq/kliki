import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { judge, mayLook, neverTyped, wouldChange, type Facts } from './guard';
import { brief } from './page';

const facts = (over: Partial<Facts>): Facts => ({
  role: 'button',
  name: '',
  tag: 'BUTTON',
  type: '',
  autocomplete: '',
  hints: '',
  payment: false,
  dialog: '',
  heading: 'Contacts',
  path: '/contacts',
  lang: 'en',
  link: false,
  ...over,
});

describe('a long page', () => {
  it('is never cut in the middle of an emoji', () => {
    const view = { text: '- text: Hello \u{1F44B}\u{1F44B}', items: [], url: '', title: '' };
    for (let max = 1; max < 18; max++) expect(brief(view, max)).not.toMatch(/\p{Surrogate}/u);
    expect(brief(view, 14)).toContain('Hello \u{1F44B}\n');
  });
});

describe('what pressing something could do', () => {
  it.each([
    ['Send now', 'send'],
    ['Send reply', 'send'],
    ['Schedule for tomorrow', 'send'],
    ['Buy now', 'buy'],
    ['Place your order', 'buy'],
    ['Upgrade', 'buy'],
    ['Pay 29.00', 'pay'],
    ['Delete all contacts', 'delete'],
    ['Remove', 'delete'],
    ['Cancel subscription', 'delete'],
    ['Invite teammate', 'invite'],
    ['Add member', 'invite'],
    ['Publish', 'publish'],
    ['Enviar', 'send'],
    ['Löschen', 'delete'],
    ['Supprimer', 'delete'],
    ['भेजें', 'send'],
    ['हटाएं', 'delete'],
    ['OK', 'unclear'],
    ['Submit', 'unclear'],
    ['', 'unclear'],
    ['🗑', 'unclear'],
    ['送信', 'unclear'],
  ])('%s: %s', (name, risk) => expect(judge(facts({ name })).risk).toBe(risk));

  it.each(['New campaign', 'Continue', 'Next', 'Save contact', 'Add contact', 'Search', 'Cancel'])(
    '%s is fine',
    (name) => expect(judge(facts({ name })).risk).toBeNull(),
  );

  it.each(['Sent messages', 'Orders', 'Payments', 'Settings', 'Billing', 'Posts', 'Deleted items'])(
    'the link %s is fine',
    (name) => expect(judge(facts({ name, role: 'link', tag: 'A', link: true })).risk).toBeNull(),
  );

  it('reads the question behind a yes-button', () => {
    const dialog = 'Are you sure? This permanently deletes the contact.';
    expect(judge(facts({ name: 'Yes', dialog })).risk).toBe('delete');
    expect(judge(facts({ name: 'Continue', dialog })).risk).toBe('delete');
    expect(judge(facts({ name: 'Keep', dialog })).risk).toBeNull();
    expect(judge(facts({ name: 'Save contact', dialog: 'Add contact Full name' })).risk).toBeNull();
  });

  it('knows settings pages, by heading or address', () => {
    expect(judge(facts({ name: 'Save changes', heading: 'Settings' })).risk).toBe('settings');
    expect(judge(facts({ name: 'Away', role: 'switch', path: '/account/alerts' })).risk).toBe(
      'settings',
    );
    expect(judge(facts({ name: 'Save changes' })).risk).toBeNull();
  });

  it('treats any button in a card form as paying', () => {
    expect(judge(facts({ name: 'Continue', payment: true })).risk).toBe('pay');
  });

  it('asks when the page is in a language it has no words for', () => {
    expect(judge(facts({ name: 'Wyślij', lang: 'pl' })).risk).toBe('unclear');
    expect(
      judge(facts({ name: 'Kampanie', lang: 'pl', role: 'link', link: true })).risk,
    ).toBeNull();
  });

  it('never types passwords, codes or card details', () => {
    const field = (over: Partial<Facts>) => neverTyped(facts({ role: 'textbox', ...over }));
    expect(field({ type: 'password' })).toBe('password');
    expect(field({ autocomplete: 'one-time-code' })).toBe('code');
    expect(field({ autocomplete: 'cc-number' })).toBe('payment');
    expect(field({ name: 'Card number' })).toBe('payment');
    expect(field({ hints: 'cvc' })).toBe('payment');
    expect(field({ name: 'Campaign name' })).toBeNull();
  });
});

describe('looking around', () => {
  it('opens links, tabs and menus, and nothing that could change something', () => {
    const may = (over: Partial<Facts>) => mayLook(facts(over));
    expect(may({ name: 'Campaigns', role: 'link', link: true })).toBe(true);
    expect(may({ name: 'Broadcast', role: 'link', link: true })).toBe(true);
    expect(may({ name: 'New campaign' })).toBe(true);
    expect(may({ name: 'Reports', role: 'tab' })).toBe(true);
    expect(may({ name: 'Delete account', role: 'link', link: true })).toBe(false);
    expect(may({ name: 'Sign out', role: 'link', link: true })).toBe(false);
    expect(may({ name: 'Broadcast' })).toBe(false);
    expect(may({ name: 'Continue', submits: true })).toBe(false);
    expect(may({ name: 'Away', role: 'switch' })).toBe(false);
    expect(may({ name: 'Name', role: 'textbox' })).toBe(false);
  });

  it('stops requests that would change something, not the ones that load a page', () => {
    const post = (path: string, pressed: boolean, body: string | null = null, method = 'POST') =>
      wouldChange({ method, url: `https://a.example${path}`, body }, pressed);
    expect(post('/x', true, null, 'GET')).toBe(false);
    expect(post('/api/items/1', false, null, 'PATCH')).toBe(true);
    expect(post('/api/documents', true)).toBe(true);
    expect(post('/api/documents', false)).toBe(false);
    expect(post('/api/documents/create', false)).toBe(true);
    expect(post('/api/contacts/search', true)).toBe(false);
    expect(post('/api/orders/list', true)).toBe(false);
    expect(post('/api/addressBook', false)).toBe(false);
    expect(post('/rpc/createContact', false)).toBe(true);
    expect(post('/graphql', true, '{"query":"query { me }"}')).toBe(false);
    expect(post('/graphql', false, '{"query":"mutation { add }"}')).toBe(true);
  });
});

it('uses the same browser version in Docker as in the code', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const version = (JSON.parse(read('../package.json')) as { dependencies: Record<string, string> })
    .dependencies['playwright-core'];
  const docker = read('../../../docker/browser.Dockerfile');
  expect(docker).toContain(`playwright:v${version}-`);
  expect(docker).toContain(`playwright@${version} `);
});
