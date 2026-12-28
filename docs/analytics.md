# Results and privacy

## What is counted

- A **view** is one opening of a published demo in which the player ran.
- A **visitor** is one browser. The player keeps a random number in it; the server stores only a hash,
  different in each workspace. Someone with two devices, or who clears their browser, counts twice.
- **Finished** is the share of views that reached the end screen.
- **Average time** is the time the demo was on screen. It stops after a minute without any action.
- **What people chose** counts each use of a choice. Someone who goes back can choose more than once.
- **Reached** and **Ended here** are per view. Someone who goes back ends on the step they were on last.

Not counted: views of showcases, hubs and routing pages themselves; previews; members of the workspace while signed in; known bots; automated browsers;
people whose browser sends Do Not Track or Global Privacy Control; and people who say no when asked.
On another website, browsers usually hide your sign-in from the embedded demo, so your own views of an
embed do count.

Numbers are worked out from the stored visits each time you open the page. A page left open for more
than a day stops reporting.

## Pages with a video

The page of a [product video](guide.md#make-a-product-video) counts how often it was opened, played and watched to the end.
Only these three numbers are kept, and nothing about the people.

## What is stored

For each visit: the time, the demo and version, steps seen, choices, clicks, time on screen, kind of device,
the host name of the referring site, and the tracked link. Never an IP address. Form answers are
stored with the question as it was asked.

The [assistant](assistant.md) stores each question with its answer, and a name and email address only if the visitor
leaves them to hear from a person.

Rate limits count requests per IP address. They keep a keyed hash of it, deleted after a day. Sign-in
for workspace members is separate and does record the address of each session.

## Privacy settings

Under **Settings → Viewer privacy**, admins choose:

- **Ask first**: viewers see a question, and nothing is stored in their browser or sent before a yes.
- **How long to keep** visits (a year unless changed) and form answers (kept until changed).

Whether you must ask depends on where you and your viewers are. This page isn't legal advice.

**Delete this person's data**, on a visit or a lead, removes every visit from the same browsers, every
answer with the same email address and the webhook messages about them. It can't reach data already
sent to other tools, or your own database backups.
