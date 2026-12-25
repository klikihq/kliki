import type { ConnectionKind, WhatsappConfig, ZanooInput } from '@kliki/schema';
import { getT } from './i18n';

/**
 * What each tool wants to be sent, and how it says that it worked. Nothing here
 * talks to the network, so it can be tested without accounts.
 */

/** A message as stored. Everything in `data` may be missing: it is empty for a test. */
export type Message = {
  type: string;
  timestamp: string;
  data: {
    demo?: { title: string; url: string };
    visit?: { link?: { name: string } | null } | null;
    response?: {
      name: string | null;
      email: string | null;
      answers: { label: string; type: string; value: string | boolean }[];
    };
    name?: string | null;
    email?: string;
    questions?: string[];
  };
};
export type ToolRequest = {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body: string;
  timeoutMs?: number;
};
type Tool = Exclude<ConnectionKind, 'webhook' | 'zanoo'>;

export const HUBSPOT = 'https://api.hubapi.com';
const HUBSPOT_CONTACTS = `${HUBSPOT}/crm/objects/2026-09/contacts`;
export const WHATSAPP = 'https://graph.facebook.com';
const WHATSAPP_VERSION = 'v27.0';
/** Slack cuts messages far later, but nobody reads those. */
const SLACK_LENGTH = 3000;

const person = (data: Message['data']) => ({
  name: data.response?.name ?? data.name ?? null,
  email: data.response?.email ?? data.email ?? null,
});
/** By whole characters, so no emoji is cut in half. */
const cut = (text: string, max: number) =>
  text.length > max ? `${[...text].slice(0, max - 1).join('')}…` : text;
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** True if the tool can use this message. HubSpot can't without an email. */
export const wants = (kind: string, data: unknown) =>
  kind !== 'hubspot' || !!person(data as Message['data']).email;

/** Who and where, for the two gaps in a WhatsApp template. It refuses line breaks in them. */
function whoAndWhere({ type, data }: Message): [string, string] {
  const t = getT();
  const { name, email } = person(data);
  const test = type === 'test';
  const who =
    [name, email].filter(Boolean).join(', ') ||
    t(test ? 'connections.message.testPerson' : 'connections.message.someone');
  const where =
    data.demo?.title ||
    t(test ? 'connections.message.testPerson' : 'connections.message.assistant');
  return [cut(oneLine(who), 200), cut(oneLine(where), 200)];
}

/** The alert Zanoo sends. The same message sent twice, after a failed try, goes out once. */
export const zanooAlert = (alert: NonNullable<ZanooInput['alert']>, id: string, m: Message) => ({
  template_name: alert.template,
  language: alert.language,
  to: alert.to,
  phone_number_id: alert.from,
  body_values: whoAndWhere(m),
  idempotency_key: id,
});

/** Zanoo refuses a whole lead for an address it finds odd. */
const PLAIN_EMAIL =
  /^[A-Za-z0-9_+-]+(\.[A-Za-z0-9_+-]+)*@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

/** The lead for Zanoo, or null if nothing says who it is. */
export function zanooLead(message: Message): Record<string, unknown> | null {
  const t = getT();
  const { data } = message;
  const { email, phone, company } = contact(data);
  const { name } = person(data);
  const digits = phone?.replace(/[\s().-]/g, '').replace(/^00/, '+');
  const called = oneLine(name ?? '') || email || phone;
  if (!called) return null;
  const note = [
    t('zanoo.note', { demo: data.demo?.title ?? t('connections.message.assistant') }),
    data.demo?.url,
    data.visit?.link ? t('connections.message.through', { link: data.visit.link.name }) : null,
    email ? `${t('connections.columns.email')}: ${email}` : null,
    ...(data.response?.answers ?? []).map(
      (a) => `${oneLine(a.label)}: ${cut(shown(a.value), 500)}`,
    ),
    ...(data.questions?.length
      ? [t('connections.message.asked'), ...data.questions.map((q) => cut(oneLine(q), 500))]
      : []),
  ].filter(Boolean);
  return {
    name: cut(called, 120),
    channel: 'whatsapp',
    source: 'WEBFORM',
    note: cut(note.join('\n'), 2000),
    ...(email && email.length <= 200 && PLAIN_EMAIL.test(email) ? { email } : {}),
    ...(digits && /^\+[1-9]\d{6,14}$/.test(digits) ? { phone: digits } : {}),
    ...(company ? { company: cut(company, 120) } : {}),
  };
}

/** Slack reads these three as its own marks: links, and calling out a whole channel. */
const slackText = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function slackMessage({ type, data }: Message): string {
  const t = getT();
  const { name, email } = person(data);
  const who =
    name && email ? `${name} (${email})` : (name ?? email ?? t('connections.message.someone'));
  const lines: string[] = [];
  const values = { person: who, demo: data.demo?.title ?? '' };
  if (type === 'demo.viewed') lines.push(t('connections.message.viewed', values));
  else if (type === 'demo.finished') lines.push(t('connections.message.finished', values));
  else if (type === 'form.submitted') lines.push(t('connections.message.form', values));
  else if (type === 'assistant.contact') lines.push(t('connections.message.contact', values));
  else lines.push(t('connections.message.test'));
  for (const a of data.response?.answers ?? [])
    lines.push(`• ${oneLine(a.label)}: ${cut(shown(a.value), 500)}`);
  if (data.questions?.length)
    lines.push(
      t('connections.message.asked'),
      ...data.questions.map((q) => `• ${cut(oneLine(q), 500)}`),
    );
  if (data.visit?.link)
    lines.push(t('connections.message.through', { link: data.visit.link.name }));
  if (data.demo) lines.push(data.demo.url);
  // Cut first: half of an escaped sign would be shown as it is.
  return slackText(cut(lines.join('\n'), SLACK_LENGTH));
}

function shown(value: string | boolean): string {
  if (typeof value === 'string') return value;
  return getT()(value ? 'connections.message.yes' : 'connections.message.no');
}

/** One row, by the name of its column. */
function row({ type, timestamp, data }: Message): Record<string, string> {
  const t = getT();
  const { name, email } = person(data);
  const names = {
    'demo.viewed': t('webhooks.eventNames.demo.viewed'),
    'demo.finished': t('webhooks.eventNames.demo.finished'),
    'form.submitted': t('webhooks.eventNames.form.submitted'),
    'assistant.contact': t('webhooks.eventNames.assistant.contact'),
  } as Record<string, string>;
  const known: Record<string, string> = {
    [t('connections.columns.time')]: timestamp,
    [t('connections.columns.event')]: names[type] ?? t('webhooks.eventNames.test'),
    [t('connections.columns.demo')]: data.demo?.title ?? '',
    [t('connections.columns.name')]: name ?? '',
    [t('connections.columns.email')]: email ?? '',
    [t('connections.columns.link')]: data.visit?.link?.name ?? '',
    [t('connections.columns.questions')]: (data.questions ?? []).join('\n'),
  };
  const found = new Map(Object.entries(known));
  // A question that is called like one of these columns gets one of its own.
  for (const a of data.response?.answers ?? []) {
    let label = oneLine(a.label) || '?';
    while (found.has(label)) label += ' *';
    found.set(label, shown(a.value));
  }
  return Object.fromEntries(found);
}

const COMPANY = /^(your |the )?(company|organi[sz]ation)( name)?\W*$/i;

function contact(data: Message['data']): Record<string, string> {
  const { name, email } = person(data);
  const [first = '', ...rest] = oneLine(name ?? '').split(' ');
  const answers = data.response?.answers ?? [];
  const text = (value: string | boolean | undefined) => (typeof value === 'string' ? value : '');
  const all = {
    email: email ?? '',
    firstname: first,
    lastname: rest.join(' '),
    phone: text(answers.find((a) => a.type === 'phone')?.value),
    company: text(answers.find((a) => a.type === 'text' && COMPANY.test(a.label.trim()))?.value),
  };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value));
}

export function requestFor(
  kind: Tool,
  hook: { url: string; secret: string; config: unknown },
  id: string,
  message: Message,
): ToolRequest {
  const json = { 'Content-Type': 'application/json', 'User-Agent': 'demo-webhooks/1' };
  const auth = { ...json, Authorization: `Bearer ${hook.secret}` };
  const { data } = message;
  switch (kind) {
    case 'slack':
      return {
        url: hook.secret,
        method: 'POST',
        headers: json,
        body: JSON.stringify({ text: slackMessage(message) }),
      };
    case 'sheets':
      return {
        url: hook.url,
        method: 'POST',
        headers: json,
        body: JSON.stringify({ key: hook.secret, id, row: row(message) }),
        // Google starts the script from nothing after a quiet time.
        timeoutMs: 30_000,
      };
    case 'hubspot':
      // A test must not leave a made-up contact behind, so it only tries the key.
      if (message.type === 'test')
        return { url: `${HUBSPOT_CONTACTS}?limit=1`, method: 'GET', headers: auth, body: '' };
      // Only new people. Anyone can type a customer's email, and must not change what is known.
      return {
        url: HUBSPOT_CONTACTS,
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ properties: contact(data) }),
      };
    case 'whatsapp': {
      const { phoneId, to, template, language } = hook.config as WhatsappConfig;
      return {
        url: `${WHATSAPP}/${WHATSAPP_VERSION}/${phoneId}/messages`,
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'template',
          template: {
            name: template,
            language: { code: language },
            components: [
              {
                type: 'body',
                parameters: whoAndWhere(message).map((text) => ({ type: 'text', text })),
              },
            ],
          },
        }),
      };
    }
  }
}

/** Google answers a script's caller with an address that holds what the script said. */
export function scriptAnswerAt(status: number, location: string | null): string | null {
  if (status < 300 || status > 399 || !location || !URL.canParse(location)) return null;
  const url = new URL(location);
  return url.protocol === 'https:' && url.host === 'script.googleusercontent.com' ? url.href : null;
}

function parsed(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Whether it worked, and what the tool said if not. */
export function outcome(
  kind: Tool,
  status: number,
  text: string,
): { error: 'status' | 'refused' | null; detail: string | null } {
  const good = status >= 200 && status <= 299;
  const answer = parsed(text);
  if (kind === 'sheets') {
    if (good && answer['ok'] === true) return { error: null, detail: null };
    // Anything else is a page of Google's: signing in, or an error in the script.
    const said = typeof answer['error'] === 'string' ? cut(answer['error'], 200) : null;
    return { error: good ? 'refused' : 'status', detail: said };
  }
  // 409: HubSpot already has a contact with this email, which is left as it is.
  if (good || (kind === 'hubspot' && status === 409)) return { error: null, detail: null };
  const inside = answer['error'];
  // Long answers arrive cut off and can't be read as JSON; the start still says what is wrong.
  const said =
    kind === 'slack'
      ? text
      : inside && typeof inside === 'object' && 'message' in inside
        ? String(inside.message)
        : typeof answer['message'] === 'string'
          ? answer['message']
          : (/"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(text)?.[1] ?? '');
  return { error: 'status', detail: cut(oneLine(said), 200) || null };
}
