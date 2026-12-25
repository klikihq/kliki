# Webhooks and other tools

Kliki can tell other tools when something happens in your demos. Admins add them under **Settings → Webhooks and other
tools**. [Slack](#slack), [Google Sheets](#google-sheets), [HubSpot](#hubspot) and WhatsApp, [with
Zanoo](#whatsapp-with-zanoo) or [directly with Meta](#whatsapp-directly-with-meta), get messages made for them. Any other tool can receive [webhooks](#the-message).

These were built from the tools' own documentation and tested with stand-ins, not yet with real accounts.
Press **Send test** after adding one, and [tell us](https://github.com/klikihq/kliki/issues) if something is off.

| Event               | When                                                       |
| ------------------- | ---------------------------------------------------------- |
| `demo.viewed`       | Someone opens a published demo.                            |
| `demo.finished`     | They reach the end screen, once per visit.                 |
| `form.submitted`    | They send a form.                                          |
| `assistant.contact` | A visitor asks the [assistant](assistant.md) for a person. |
| `test`              | You press **Send test**. `data` is empty.                  |

HubSpot and Zanoo only take the two that say who someone is: `form.submitted` and `assistant.contact`.

Visits that aren't counted in Results (bots, people who ask not to be tracked, signed-in members)
send no `demo.*` events.

## Slack

1. On [api.slack.com/apps](https://api.slack.com/apps), create an app, switch on **Incoming Webhooks**, and add one for the
   channel you want.
2. Copy its address, which starts with `https://hooks.slack.com/services/`, into Kliki. It is stored encrypted, because
   whoever has it can write in your channel.

Addresses of Slack _workflows_ (`/triggers/`) don't work here.

## Google Sheets

Kliki doesn't ask for access to your Google account. A small script in your own sheet receives the messages.

1. In Kliki, choose **Google Sheets** and press **Show the script**. Leave the page open. The script holds a key made for this
   sheet.
2. In your sheet, open **Extensions → Apps Script**, replace what is there with the script, and save.
3. Choose **Deploy → New deployment → Web app**. Run it as yourself, and give access to anyone, even without a Google
   account. Google asks you to allow the script to change your sheets.
4. Copy the address, which ends in `/exec`, into Kliki.

Rows go into a tab called **Demos**. Each question of a form gets a column. You may move columns and add your own, but keep
the names in the first row, and the column **ID**, which keeps a message from being added twice. What visitors type is
never run as a formula.

Company accounts sometimes forbid web apps for anyone. Then this can't work, and a webhook to another tool can.

## HubSpot

1. In HubSpot, under **Development → Keys → Service keys**, make a key that may read and write contacts
   (`crm.objects.contacts.read` and `crm.objects.contacts.write`).
2. Paste it into Kliki.

Whoever gives an email in a form or to the assistant becomes a contact, with first and last name, phone and company if the
form asked for them. The company is the text field labelled "Company", "Company name" or "Organization". If HubSpot already
has a contact with that email, nothing about it changes: anyone can type someone else's address. **Send test** only checks
that the key can read contacts.

## WhatsApp with Zanoo

This is the way we recommend. [Zanoo](https://zanoo.in) is a shared inbox for WhatsApp with a list of leads, so you can answer
people where their lead is. You sign in, and there are no keys to copy.

1. In Zanoo, connect your WhatsApp number first.
2. In Kliki, choose **WhatsApp with Zanoo**, press **Connect with Zanoo** and sign in on Zanoo's page. Choose **Look and
   reply**: with **Look only** Kliki could not add anything.
3. Back in Kliki, press **Send test**. It checks the connection and adds no made-up lead.

From then on, whoever sends a form or leaves their address with the assistant becomes a lead in Zanoo, with name, email,
phone and company, and a note with the demo and all answers. The phone number is filled in if it was typed with its country
code; it is in the note in any case. If Zanoo already has a lead for that person, it updates that lead. Anyone can type
someone else's number, so check before you act on a surprising change.

Under **Leads and WhatsApp alert** you can also have a WhatsApp message sent to one number, such as your own. It needs an
approved template with exactly two variables, such as "New message from {{1}} about {{2}}." Kliki never writes to the
people who fill in your forms; do that from Zanoo.

Kliki asks Zanoo for three rights: to read (for your numbers and templates), to change leads, and to send. The keys are
stored encrypted and renewed by themselves. Remove the connection in Kliki, or in Zanoo under **Settings → Connected
apps**, to end it.

Zanoo must be able to read your server's `https` address, and must let it connect. If it says "This app can't connect", ask
[Zanoo's support](https://zanoo.in/contact) to allow your address. A server without `https` needs `ZANOO_CLIENT_ID` from
them; see [settings](configuration.md).

## WhatsApp directly with Meta

Sends a template message to one number, for example to whoever follows up on leads. You need a WhatsApp Business account
with Meta, and pay Meta's prices for messages.

1. In Meta's WhatsApp Manager, have a template approved with exactly two variables in its text and none elsewhere, such as
   "New message from {{1}} about {{2}}." The first is the person's name and email, the second the demo.
2. Copy the **phone number ID** of the number that sends, and a permanent access token of a system user that may send
   messages.
3. Enter both, the template's name and language code, and the number to send to.

The log shows that Meta accepted a message. Whether it reached the phone, only Meta knows.

## The message

A webhook is a `POST` with a JSON body:

```json
{
  "type": "form.submitted",
  "timestamp": "2026-12-23T10:00:00.000Z",
  "data": {
    "demo": { "id": "…", "title": "Product tour", "url": "https://demos.example.com/d/abc" },
    "response": {
      "id": "…",
      "sentAt": "2026-12-23T10:00:00.000Z",
      "place": "end",
      "name": "Maya",
      "email": "maya@example.com",
      "answers": [{ "label": "Work email", "type": "email", "value": "maya@example.com" }]
    },
    "visit": { "id": "…", "link": { "id": "…", "name": "Maya at Acme" } }
  }
}
```

`assistant.contact` carries `name` (may be `null`), `email` and `questions`, a list of what they asked.

`demo.viewed` and `demo.finished` carry `data.demo` and `data.visit` with `startedAt`, `device`,
`referrer`, `embedded` and `link`. `visit` is `null` for a form sent by someone who didn't want their
visit stored.

Answers are what a stranger typed. Treat them as text: escape them before showing them on a page.

## Checking the signature

Messages follow [Standard Webhooks](https://www.standardwebhooks.com), so its libraries work as they
are with the signing secret (`whsec_…`). By hand:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function isGenuine(secret, headers, rawBody) {
  const id = headers['webhook-id'];
  const time = headers['webhook-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false; // old: maybe replayed
  const key = Buffer.from(secret.replace('whsec_', ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${time}.${rawBody}`).digest();
  return headers['webhook-signature'].split(' ').some((part) => {
    const given = Buffer.from(part.replace('v1,', ''), 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

Use the body exactly as received, before parsing it.

## Retries

Any 2xx answer within 10 seconds counts as delivered. Otherwise it is tried again after 30 seconds,
2 minutes, 10 minutes, 1 hour, 6 hours and 24 hours, then given up. A message can arrive twice; use
`webhook-id` to notice. The last ten messages of each are shown in Settings, with what Slack,
Google, HubSpot, Zanoo or Meta said if they refused one. Messages are
deleted after 30 days.

## Private networks

Addresses must be `https` and public. The check happens on the address actually connected to, and
redirects aren't followed. To reach a tool inside your own network, set `ALLOW_PRIVATE_NETWORK=true`
on the server. Every admin of every workspace can then reach your internal services with a webhook,
so do this only on a server whose users you trust.
