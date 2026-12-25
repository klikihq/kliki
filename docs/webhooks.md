# Webhooks

A webhook sends a message to another tool when something happens in your demos. Admins add them under
**Settings → Webhooks**.

| Event               | When                                                       |
| ------------------- | ---------------------------------------------------------- |
| `demo.viewed`       | Someone opens a published demo.                            |
| `demo.finished`     | They reach the end screen, once per visit.                 |
| `form.submitted`    | They send a form.                                          |
| `assistant.contact` | A visitor asks the [assistant](assistant.md) for a person. |
| `test`              | You press **Send test**. `data` is empty.                  |

Visits that aren't counted in Results (bots, people who ask not to be tracked, signed-in members)
send no `demo.*` events.

## The message

A `POST` with a JSON body:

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
`webhook-id` to notice. The last ten messages of each webhook are shown in Settings. Messages are
deleted after 30 days.

## Private networks

Addresses must be `https` and public. The check happens on the address actually connected to, and
redirects aren't followed. To reach a tool inside your own network, set `ALLOW_PRIVATE_NETWORK=true`
on the server. Every admin of every workspace can then reach your internal services with a webhook,
so do this only on a server whose users you trust.
