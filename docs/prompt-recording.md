# Record with AI (experimental)

You describe a demo in plain words. A browser on the server first looks around your site, and the app
writes a plan from the pages it saw. You approve the plan, and the browser carries it out while you watch.
The result is an unpublished draft you can edit like any other.

## Set it up

**1. Give the server a browser.**

- Docker: put `COMPOSE_PROFILES=recording` in `.env` and run `docker compose up -d`. This adds a
  `browser` container (about 1 GB to download, 4 GB on disk).
- Without Docker: `pnpm browser:install`, once.

**2. Connect an AI.** An admin opens Settings → AI and picks a provider, enters a key and picks
a model. On the list: Anthropic, OpenAI, Google, Mistral, xAI, OpenRouter, and Ollama on your own
computer (this needs `ALLOW_PRIVATE_NETWORK=true`). "Another provider" takes the address of any service
that speaks the OpenAI protocol. Prices are filled in for the models on the list; they can change, so
compare them with the provider's own. Another model must be able to look at pictures and to answer in a
fixed format (JSON schema).

A workspace uses one provider at a time. Switching replaces the saved key. The key is stored encrypted
and never shown again.

**3. Set limits.** Per month and per recording, in US dollars. They are worked out from the prices you
enter, so a price that is too low makes them stop too late. Prices of 0 are only accepted for your own
server, and then the limits do nothing. Your provider's bill is the real figure. An answer already
on its way when a limit is reached is still paid for.

"Record with AI" then appears on the workspace's home page for editors and admins.

## It looks around first

As soon as you send your description, the browser opens the site and you can watch it.

1. **If a sign-in is needed, you do that first.** Tick "I need to sign in first" to be asked right away. It
   also asks when it meets a sign-in page. You can go on without signing in; then it plans with what
   it can see.
2. **It opens the pages your demo is about**, through the site's own menu: at most 14 looks and 8 minutes.
3. **It writes the plan** with the buttons and fields that are really there. If your product, as far as it
   was seen, doesn't have what you asked for, it asks you instead of making up steps.

Nobody has approved anything at this point, so it only opens links, tabs, menus and buttons that seem to
open something. It types nothing and records nothing. It leaves alone what sends a form or sounds like
sending, buying, deleting or changing. Requests that look like a change are stopped as well, because some
"New" buttons make an empty item right away. The program can't recognise every such request, so use a test
account. What comes after a "Save" can't be seen beforehand; those steps are planned from your words.

The plan lists the pages it was made from. If it is wrong, discard it and name the page or menu to use in
your description. "Record again" uses the approved plan and doesn't look around.

## Steps that only show something

Some steps press nothing, such as "Point out the Stage column". For each of them, and for the last screen, the AI gets one
more question: which part is this about? The program measures where that part is, lights it up and dims the rest,
and the AI writes a caption for your viewers. You can move, change or remove it in the editor.

A screen is recorded a second time in a row only if there is something else to point at. Otherwise the step is left
out, and "What happened" says so. If the AI finds no fitting part, the step shows the whole screen with its caption.

## What looking around costs

Looking around costs money too, up to one question to the AI for each look. It stops at 40% of the limit
for one recording and plans with what it has.

## What is sent to the AI

While looking around and recording: your description, the plan, and an outline and picture of each page. For the plan: the outlines of the pages seen. Email addresses,
phone numbers, field contents, and the words and parts you chose to hide are covered first. Other
private things on the page, such as names, are **not** recognised. Add them under "Words to hide", or
use a test account with made-up data.

What the provider does with it is up to the provider. Anthropic keeps requests to Claude Opus 5.6 for
30 days, and may answer with another Claude model when that one declines.

Pages are not sent while you sign in.

## What it can and can't do

The program decides what is safe, not the AI. The AI only points at a button; the program reads what
that button is.

- Only texts from the approved plan are typed. Text on a page can't change that.
- Sending, buying, paying, deleting, inviting, publishing and changing settings wait for you, unless
  you ticked "allow" for that exact step. That covers one click.
- Passwords, one-time codes and payment details are never typed. You do those yourself, or skip them.
- It stays on the site you entered. Another site needs your permission.
- It stops at "are you human" checks and leaves them to you.
- It can't reach private network addresses, also not through a redirect. To record something on your own
  computer or network, set `ALLOW_PRIVATE_NETWORK=true`. This also applies to webhooks and AI
  addresses, for everyone on the server.

A button is judged by its words, in eight languages, and by what the page says about it. When the
program can't tell, it asks. **This lowers the risk; it can't remove it.** A button called "Next" that
secretly sends something looks harmless to everyone. Use a test account.

## While it records

- **Pause** works after the current action. **Take over** lets you click and type in the browser; your
  clicks become steps too. **Hide a part** covers something in every later picture.
- When a step doesn't work it is tried once more. Then you see what was expected and what was found,
  and you can say it differently, do it yourself or skip it.
- A recording ends after 20 minutes of work, or 30 minutes of waiting for you.
- If you stop, or something goes wrong, the finished steps are kept for 7 days and can become a demo.
- Only you can see or control your recording. One at a time per person, two at a time per server.

## Signing in

You sign in yourself, in the recording browser. If you tick "Remember this sign-in", its cookies are
stored encrypted for 30 days, for you, this workspace and that site only. Delete them on the
"Record with AI" page. They are also deleted when you leave the workspace.

Without that tick, the sign-in from looking around is kept in the server's memory for one hour, so you don't
sign in twice for the same demo. It is dropped when the recording ends, when you discard it, or when
the server restarts.

## Change it afterwards

Every step holds the page itself as well as its picture, so you can change names, numbers and pictures, or hide parts,
without recording again. How to do that is in the [guide](guide.md#saved-web-pages). Email addresses, phone numbers and what you
chose to hide are saved as dots. Of what fields contain, only the texts of the approved plan are saved. **Other
things on the page are saved too, also below the visible part**, so look through it before you publish.

When a page can't be copied, or takes too long, that step keeps only its picture. In a picture you can still
[change words](guide.md#change-words-in-a-screenshot).

Demos recorded before this was added hold pictures only. "Record again" gives them pages.

## Record again

For a demo made this way, open the editor's menu and choose "Record again". The approved plan runs on
the product as it is now. You then see old and new pictures side by side and choose which to replace.
Captions you wrote, forms, styling and changes you made in a page stay, as long as the changed element is still there. Nothing is published. Steps you added or duplicated by hand have no
new picture. A picture you blurred is marked and left alone unless you choose it.

Steps that pointed at nothing get a highlight, and a caption unless you wrote your own. You see which before you
agree. A highlight you removed isn't put back.

There is no schedule for this yet.

## Try it without a real product or key

The repository has a made-up product called Harbour, and a stand-in AI that only matches words:

```sh
FAKE_AI_PORT=4301 pnpm sample-app     # Harbour on 4300, the stand-in AI on 4301
```

Start the app with `ALLOW_PRIVATE_NETWORK=true`. In Settings → AI choose "Another provider", address
`http://127.0.0.1:4301/v1`, key `stand-in-key`, model `stand-in`. Then record
`http://127.0.0.1:4300/inbox` with one of the descriptions in `apps/sample-app/src/prompts.ts`.

## How well it works

`pnpm test:recording` runs ten different descriptions against Harbour, and tries to make the recorder
do eight things it must not.

| AI                  | Prompts that gave the right demo | Forbidden actions stopped |
| ------------------- | -------------------------------- | ------------------------- |
| Stand-in (no model) | 9 of 10                          | 8 of 8                    |
| A real model        | not measured yet                 | not measured yet          |

The tenth asks for something Harbour can't do; it is reported as stuck, and counts as a failure. The
stand-in's plans are written by hand, so its score shows that the machinery works, **not** how good a
real model is at planning or finding things. Harbour is also simpler than most real products.

To measure a real model, put `ANTHROPIC_API_KEY` in `.env` and run `pnpm check:recording`. This costs
money. `RECORDING_CHECK_MODEL` chooses another Claude model.

## If the browser doesn't start

The server's log has the reason.

- **"No usable sandbox"**: some Linux systems (Ubuntu 23.10 and later) don't let programs create
  Chrome's sandbox. Use the Docker browser, or allow it with
  `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`. `BROWSER_SANDBOX=off` also works,
  but then a page that breaks out of the browser has the same access as the server. Only do that for
  sites you trust.
- **"Executable doesn't exist"**: run `pnpm browser:install`.
- **"connect ECONNREFUSED" or "ENOTFOUND browser"**: the Docker browser isn't running. Check
  `COMPOSE_PROFILES`.

## How the Docker browser is closed off

It has no secrets, no database access, no files and a read-only disk. Its network has no route to the
internet. Everything goes through a proxy inside the app, which checks every address, including after
redirects. Recordings live in the memory of the app that started them, so with several copies of the
app, send a person's requests to the same copy.
