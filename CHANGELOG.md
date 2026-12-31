# Changelog

Versions follow [Semantic Versioning](https://semver.org). Until 1.0, a new middle number can bring changes
you have to act on; they are marked **Action needed**.

## 0.8.1 (2026-12-31)

### Fixed

- **Record with AI** could stop when the text of a long page was cut in the middle of an emoji, because some AI providers
  refuse such a text.
- When the AI stops a recording, Kliki now says why: the key, the credit, the model, a refused question or a provider
  that can't be reached. Before, it always said to check the key and credit. The provider's own words are in the
  server's log.
- A short loss of the connection to the AI provider no longer ends a recording at once.

## 0.8.0 (2026-12-29)

### Added

- **Typing and sending** in the video studio: the camera goes to the text box, the text appears letter by letter and line
  by line, the mouse clicks the button, and the answer opens. The studio finds these moments in your recordings, and you
  can write other text for the video. The check before you make a video says where a typed step was left out.

### Changed

- **Softer changes between screens:** the next screen grows out of the button that was clicked, instead of a block of
  color. Text boxes no longer open into a screen, menus open more gently, and the camera moves without jerks. Videos you
  make again look different; your storyboards stay as they are.

## 0.7.0 (2026-12-28)

### Added

Much more in the **video studio**:

- **Cards step out of a screen** one by one, in time with the voice. Choose which ones, or any other place, by clicking
  on the screen.
- **Tell AI what you want**: a whole video, a change, or a change of one scene. It offers three openings, uses only what
  is in your demo, and says what it can't find.
- **Four styles**, and new scenes: before and after, computer and phone, features, customer quotes and logos. A button
  grows into the next screen, lists filter themselves, menus open and charts grow.
- **Sample data for empty screens**, invented by AI and approved by you. Only the video shows it.
- **Templates** for the style, order and music of your videos.
- **Subtitles** in the video and as a file, a **timeline**, and **you in the corner** from a film or your camera.
- **Check before you make it**, with a button that fixes what it can.
- **Everything for social media** in one ZIP file, and **all languages** at once.
- **A page with your video**: a link to share, a button to the demo, and counts of views.
- After a step was recorded again, the studio says **which scenes changed**.

The update adds two tables to the database.

## 0.6.2 (2026-12-28)

### Added

- **Go back to the web page.** After **Use the picture instead**, a step keeps its web page with all changes, links and
  the hotspot, and **Go back to the web page** brings it back at any time. Viewers never get a page that was put away.
  Pages that were put away before this version can't be brought back.

### Fixed

- **Recorded web pages could lose their borders, rounded buttons and spacing.** It happened when a site's style sheet
  loads a font from an address with a semicolon in it, as many Google Fonts addresses have: the rules right after it
  were lost. Demos you already recorded are repaired too. The browser recorder no longer saves pages like that: update
  it as well.

## 0.6.1 (2026-12-27)

### Fixed

- **Saved web pages that were scrolled were empty in videos, GIFs and documents,** both in the video studio and in the
  plain downloads. Demos you already recorded are right after the update; there is nothing to record again.
- Headers and other parts that stay in place while a page scrolls are where they belong in videos, GIFs and documents.

## 0.6.0 (2026-12-27)

### Added

- **Video studio:** product videos made from a demo, instead of a recording of it. Tilted windows, close-ups with a
  cursor, parts of a page that come forward, large words, your colors and your logo. Every demo has one at once, made
  without AI. Open it with **More → Make a video**, or under **Share → Download**.
- **Short video with AI:** AI picks the best moments of a demo and writes the words and what a voice says. You see the
  storyboard first and can change every scene. Numbers that aren't in the demo are left out.
- On saved web pages, a page can put itself together, numbers count up, and typed words appear letter by letter.
- **Music and sounds,** made by the app itself, so they are free to use anywhere. Scenes change on the beat, and the
  music gets quieter while a voice speaks. Or choose your own music file.
- **Upright and square videos,** a silent loop for a website, and a picture for the preview.
- **Videos for people:** put a name, a company and their logo into the video, for one person or for up to 50 at once.

### Changed

- **Video (MP4)** in the downloads is now called **Plain video (MP4)**.

## 0.5.2 (2026-12-27)

### Added

- **Speed** for videos and GIFs: quick, normal or slow.

### Changed

- Videos and GIFs go on sooner. Steps stay as long as it takes to read them, no longer at least the seconds set for
  playing the demo by itself.

### Fixed

- **Hotspots and spotlights couldn't be seen on saved web pages** in the preview, published demos and downloaded web
  pages: the page covered them. Demos that are published already are right after the update.
- **Parts of saved web pages were missing in videos, GIFs and documents** when the page moves them in as it opens.
- Hotspots could be a little beside their element when the page moved it in.
- Making a document took long while its tab was in the background.

## 0.5.1 (2026-12-27)

This is the first published version with the spotlight. 0.5.0 was tagged, but not published.

### Added

- **Spotlight:** a new hotspot style that shows a part of the screen and dims the rest. There is nothing to click; viewers go on
  with Next. Add it to any step in the editor. Also in videos, GIFs and documents.
- **"Record with AI" points at what a step is about.** Steps that only show something, and the last screen, get a spotlight
  and a caption written for viewers. This is one more question to the AI for each such step.
- **"Record again" repairs older demos:** steps that pointed at nothing get a highlight and a caption. Captions you
  wrote stay.

### Changed

- "Record with AI" no longer records the same screen twice in a row with nothing new to see.
- Downloaded demo files have format version 7. Earlier versions of Kliki can't import them.

### Fixed

- Changing words in a screenshot could take many seconds when the browser wasn't drawing the page.

## 0.4.0 (2026-12-25)

**Action needed when upgrading from source:** run `pnpm install` and `pnpm db:deploy`. The Docker image does this by itself.

### Added

- **Change words in a screenshot.** Double-click a text, type the new one, done. Works for uploads, desktop recordings
  and existing demos. Your browser reads the picture; no AI key is needed and nothing leaves your server.
- **"Record with AI" saves the web pages too**, not only pictures of them. Change names, numbers and pictures
  or hide parts without recording again. Demos recorded earlier get this with "Record again".
- **Double-click a text on a saved web page** to change it right there.
- **Do the same in other steps:** finds the same text or element in the rest of the demo, and shows what it found before
  changing anything.

### Fixed

- "Record with AI" could put the hotspot in the wrong place when the page was still moving as the picture was taken.
- Steps that only show something, and the last picture of a recording, had no caption.

## 0.3.1 (2026-12-25)

**Action needed when upgrading from source:** run `pnpm db:deploy`. The Docker image does this by itself. Load the browser
recorder again to get its fixes.

- **Record with AI looks around your site before it plans.** It asks you to sign in first if that is needed, opens the
  pages your demo is about, and writes the plan with the buttons and fields that are really there. It changes nothing
  while it looks. If your product doesn't have what you asked for, it says so instead of making up steps.
- **The browser recorder no longer flickers** when you click. Its control stays away until you rest the mouse in the bottom
  left corner, and embedded pages are covered in the picture instead of on your screen.
- **The browser recorder no longer hides ordinary text** such as dates, amounts, order numbers, or words that happen to
  contain something you typed.
- **ElevenLabs voices:** voices you added from their library or designed yourself work now. ElevenLabs ends its older "Default voices" on
  31 December 2026. When a key is refused, the message says why.
- **Coolify:** the self-hosting guide has a complete setup file, with "Record with AI".
- **The image tag `latest`** follows the newest published release, for servers that should update with each deploy. The
  installer still uses fixed versions.

## 0.3.0 (2026-12-25)

**Action needed when upgrading from source:** run `pnpm db:deploy`. The Docker image does this by itself.
**Behind nginx**, pass WebSocket connections on, or changes from others only appear after a reload; the
self-hosting guide has the lines.

It also contains everything listed under 0.2.1 below, a security update. Coming from 0.1.0 or 0.2.0, update straight
to this version.

- **A new look everywhere.** A side menu, settings sorted by topic, and an editor with tabs for a step's text, flow, sound
  and notes. Everything works on a phone screen, down to 320 pixels wide. The recorders match. Load the browser recorder
  again to get it.
- **Demos and pages for viewers look new too.** Progress runs along the top, and a link's page shows your logo, the demo's
  title and the last screen's button. Below it stands "Made with Kliki"; embeds never show that. Routing pages ask one
  question after the other.
- **In the editor:** replace a step's picture and keep its hotspot and caption, and zoom.
- **Folders, tags, search, an archive and a trash** for demos. What you delete can be restored for 30 days. Deleting through
  the API also moves to the trash now.
- **Slack, Google Sheets, HubSpot and WhatsApp** get messages about leads in their own form, besides webhooks.
  For WhatsApp we recommend Zanoo: you sign in there, and people who send a form become leads. Meta directly works too.
  `docs/webhooks.md` says how to connect each. Not yet tested with real accounts.
- **Voiceover from text.** Speaks one step or the whole demo, in every language it has, with captions that follow the
  voice. You choose the speed and how names are said. Needs your own ElevenLabs key or speech server.
- **Your own voice.** Read random sentences aloud, and demos can speak with your voice. Off until an admin allows it.
  Only you decide who may use it, and you can take it back at any time. Viewers always see that AI made a voice.
  `docs/voices.md` says what is checked, and what that can't prove.
- **Write with AI.** It suggests captions from the pictures, corrects, shortens, changes the tone, translates, suggests
  a title and chapters, or does what you ask in your own words. You see every change beside the old text and choose.
- **Check the demo** finds missing and long captions, steps without a way on, and addresses, phone and card numbers in
  your texts. It runs on your server, without AI.
- **An assistant for your visitors** answers questions from the demos and facts you choose, and from nothing else. When
  it doesn't know, it says so and offers a person. `docs/assistant.md` says what is checked and what can still go wrong.
- **An API, and an MCP server** so AI assistants such as Claude can make and change demos. Keys do only what you tick,
  and never more than you may do yourself. See `docs/api.md`.
- A new webhook event, `assistant.contact`.
- **Save the web pages themselves.** Tick it in the browser recorder, and steps hold the page instead of only a
  picture. Change texts and pictures, hide things, find and replace across the whole demo, and make anything a
  link. Viewers can be guided, or explore freely. Published demos never contain what you changed or hid. Load the
  recorder again to get it. `docs/web-pages.md` says how close the copies are on 15 well-known sites.
- **Clips.** Record the screen, a window or a tab, your camera and microphone right in the editor, or upload a video of
  up to 5 minutes. Cut it at any moment: each part becomes a clip or a picture. Chapters can have a clip too. Your
  browser prepares the video; the server only checks and keeps it, and drops everything but picture and sound.
- **Download as a video, GIF, PDF or course package** (SCORM 1.2 and 2004), besides the HTML file.
- **A phone frame** around upright pictures, for demos of apps.
- **Security:** limits on wrong demo passwords and questions to the assistant now count a whole IPv6 network as one
  visitor, and wrong passwords for one demo are also limited in total. A crafted sign-in link could lead to another site
  after signing in. It can't any more.
- **Accessibility:** everything from the first picture to the published demo works with the keyboard alone, and every main
  screen passes an automatic check for WCAG 2.2 AA. Both are tested with every change.
- **Fixed:** the desktop recorder on Linux and macOS could take a picture from after the click when the computer was busy.
- **Fixed:** someone who lost the right to edit while a change wasn't saved yet kept sending it to the server without
  a pause, and their page didn't switch to watching.
- **Fixed:** the webhook settings showed technical names instead of words.
- The demo file format is now version 6. Older files can still be imported.
- **A desktop recorder for macOS and Windows** (Linux with X11: experimental). It records any program: a whole
  screen, an area or one window, on any monitor, with film if you like. You blur and delete before anything leaves
  your computer. Its installers aren't signed yet, so systems warn about them. See `docs/desktop.md`.
- **Edit a demo together, live.** Changes, steps and mouse pointers of the others appear at once. Click
  someone to follow them. Undo takes back only your own changes. Whoever loses the connection goes on working,
  and everything is put together afterwards.
- If someone deletes the step you are on, you can bring it back.
- Comments and blurred pictures appear for the others without a reload.
- **Viewers can watch** a demo being made instead of only its preview. The server refuses their changes.
- A new role, a removal from the workspace or a sign-out counts at once, also in an editor that is open.

## 0.2.1 (2026-12-24)

A security update. Nothing to do besides updating, also the recorder in Chrome.

- Security: a page opened by "Record with AI" could freeze the server with a very long text. It can't any more.
- The recorder in Chrome waits until its own control and card forms are hidden before it takes a picture. On a
  slow page or computer they could still be in it.
- Choosing slowly from a list was recorded as two steps.
- The installer tries again when a download breaks off.
- Release files and images carry a signed proof of where they were built. `SECURITY.md` says how to check it.

## 0.2.0 (2026-12-24)

**Action needed when upgrading from source:** run `pnpm db:deploy`. The Docker image does this by itself.

- **Install and update with one command**, from ready-made images, with backup and restore commands that also
  cover `.env`. Installations from a copy of the source code work as before; the self-hosting guide says how to
  move over.
- **Branches.** The next button, the hotspot or up to six choices can lead to any step, the end, another demo
  or a web address. A map shows every way through and points out steps nobody reaches and dead ends.
- **Chapters.** Title screens with a text and a picture. Viewers can jump between them.
- **Voiceover.** Record or choose a file for each step, with the words written out. Sound never starts by
  itself.
- **Translations.** Several languages per demo, edited side by side, marked when the original changes. Viewers
  get their own language and can switch.
- **Comments** on steps, for people who can edit the demo. They can be resolved.
- **Pages.** A showcase lists demos in sections, and also works as a searchable demo hub inside your own app. A
  routing page asks one to three questions and shows the demos that fit.
- Results show which choices people made.
- "Record with AI": the live view no longer gets stuck on an old picture after several quick changes.
- The demo file format is now version 3. Older files can still be imported.

## 0.1.0 (2026-12-24)

The first release.

- Demos from screenshots: hotspots, captions, blur that changes the stored picture, end screen, themes,
  versions, undo.
- Browser recorder for Chrome and Edge. It never records what you type.
- "Record with AI" (experimental): describe a demo, approve the plan and watch a browser record it. Choose
  from several AI providers or your own server, with monthly limits. Hidden until an AI is connected.
- Publishing as a link, an embed or one offline HTML file, with password, end date and approved emails.
- Results, tracked links, forms and leads, signed webhooks, and a question to viewers before anything is
  stored.
- Workspaces with roles and invites.
- Docker Compose setup, backup and restore commands, and images for amd64 and arm64.

Known limits: one person at a time per demo, no real AI provider measured on the ten test descriptions, and
real S3, email and Google sign-in were tested with stand-ins only.
