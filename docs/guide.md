# Making a demo

A demo is a series of steps. Each shows a screenshot, or a [saved web page](web-pages.md), with a caption and, if you like, a
hotspot that shows the viewer where to click. Viewers click through it in their browser.

## 1. Start a demo

On your workspace's page, choose **New demo**, and then how to start: with screenshots, a video, a recording, or a
file. You need to be an editor, admin or owner.

To bring in a demo someone exported, choose **Import file** there and pick the `.html` file. It becomes a
new draft in your workspace and takes your workspace's theme.

**The quickest way is to record.** With the [browser recorder](extension.md), or the [desktop
recorder](desktop.md) for other programs, you click through your
product and get a draft with a picture, hotspot and caption for each click. The rest of this page
works the same for recorded demos.

## 2. Add screenshots

Drop images onto the editor, paste one from the clipboard, or choose **+ → Add screenshots** above the step list. PNG,
JPEG and WebP are accepted, up to 20 MB each. Each image becomes a step.

Reorder steps by dragging them in the list on the left, or select one and press **Alt + ↑/↓**.

## 3. Captions and hotspots

Select a step, then:

- type a **caption** on the right: what the viewer should do or notice;
- **click** the screenshot where the viewer should click, or **drag** to draw the hotspot. Drag the
  hotspot or its corners to adjust it. With the hotspot selected, arrow keys move it and
  Shift + arrow keys resize it;
- pick the hotspot **style** and where the caption sits, or keep the workspace default.

A step without a hotspot shows a **Next** button instead. You can change that button's text.

To show something without asking for a click, choose **Add spotlight**, or the style **Spotlight**. That part stays
bright, the rest is dimmed, and viewers go on with **Next**.

## Change words in a screenshot

Double-click a text in the picture, or choose **Edit text** under it and click one of the marked texts. Type the
new words and press **Enter**. The old ones are covered with the background, and the new ones get a similar size, colour
and font. Change those on the right if they look off.

- **A text isn't marked?** Draw a box around it.
- **The same words in other steps?** Choose **Do the same in other steps**. You see every place that was found and
  untick what should stay. Nothing changes before you agree.
- This works for uploads, desktop recordings and every demo you already have. It needs no AI key: your browser
  reads the picture, and nothing is sent to another service. The first time, it loads about 7 MB from your own server.

It reads English letters best. Texts over photos, on patterns or at an angle leave visible traces.

**Viewers only get the changed picture.** Undo and earlier versions keep the old one for your team, so use the next
section for anything secret.

## 4. Hide private details

Under **Hide sensitive information**, choose **Mark areas** and drag over names, emails or anything
else private. Then choose **Blur** or **Cover with a box**.

This changes the stored image for good. The original is deleted and can't be brought back by undo,
by restoring a version, or by anyone else. Every step, version and published demo that uses the
screenshot shows the changed image.

## Saved web pages

If you ticked **Save the web pages themselves** in the [browser recorder](extension.md), or used [Record with
AI](prompt-recording.md), steps show the page itself instead of a picture of it. Click something on it, or find it by its text on the right. Then you can:

- change its **text** (double-click it to type right there), field hints and descriptions, or **replace a picture**;
- **hide** it;
- **point** the hotspot at it, or **spotlight** it. Both follow, even when a changed text moves it;
- **make it a link** to a step, the end, another demo or a web address.

**Do the same in other steps** looks for the same element in the other steps and shows what it found before it changes,
hides or replaces anything there. **⋯ → Find and replace** changes a name or number in every step at once, also in captions.

**Let viewers explore:** switch off **Point out where to click**. Viewers then scroll the page and find their way
by the links you set. Steps with and without guidance can be mixed.

**The whole page was saved, also the parts that aren't in view.** Look through it with **Find on this page**.
Published demos and downloaded files never contain what you changed or hid. People who can edit the demo can still
bring it back, until you choose **Remove the originals for good**.

A step's recorded picture still shows the old words, so it is left out when you publish a changed page. Link previews
and lists of demos then use the next step that has one. In the editor, the step list keeps showing it.

How close the copies are, and what they can't show, is in [web-pages.md](web-pages.md). If one doesn't look right,
**Use the picture instead**. **Go back to the web page** undoes that at any time, with your changes, links and hotspot
as they were.

## 5. The end screen

Select **End screen** at the bottom of the step list to write a closing message and, optionally, a
button that links to your site (links must start with `https://`). Here you can also turn on
**autoplay**, which moves to the next step after a few seconds.

## Saving and undo

Changes save by themselves; the top bar shows whether they are saved. If you lose your connection,
keep working: changes are sent when you're back. Don't close the tab while it says
"Unsaved changes".

**⌘Z / Ctrl+Z** undoes and **⇧⌘Z / Ctrl+Y** redoes. Press **?** to see every shortcut.

## Ask questions with a form

Any step, and the end screen, can have a form: select it, then **Add a form**. Questions can be text,
email, phone, a choice or a consent tick box. Tick **Viewers must send it to go on** to hold people at
that step. Answers appear under **Leads**.

## Use people's own details

Write `{{first_name}}` (or any name you like) in a caption, button or end message. The value comes
from a tracked link, or from an answer when a question's **Use the answer as** has the same name. Give
each one a fallback under **Variables** on the **Step** tab; it is shown to everyone else.

## Let viewers choose their way

On the **Flow** tab of every step, choose where the next button and the hotspot lead: the step
below, any other step, the end screen, another published demo or a web address. **Add a choice** asks the
viewer something instead: up to six buttons, each leading somewhere else. Going in circles is fine.

**More → Map** draws every way through the demo. Under it are things to check: steps nobody can reach, places
where viewers can never get to the end, and buttons that lead nowhere. Publishing stops for buttons that lead
nowhere; the rest is only advice.

## Chapters

**+ → Add chapter**, above the step list, adds a title screen with a text and, if you like, a picture or a clip. Viewers get
a chapter list to jump to each one, except past a form that must be sent.

## Video and clips

**+ → Add video**, above the step list, records your screen, a window or a tab, with your camera in a corner and your
microphone if you like. Or choose an MP4, WebM or MOV file. Up to 5 minutes either way.

Play it and choose **Cut here** wherever something new begins. Each part becomes a step: a **clip that plays**, only a
**picture of its last moment**, or nothing. **Clip**, under a step's **Sound** tab, adds one to a step or chapter that is
already there, or takes it out and leaves the picture.

For viewers a clip starts by itself, without sound. When it ends, its last moment stays, with the hotspot on it. They
can pause it, play it again or go on at any time. If their computer is set to less motion, it waits for them to press
play. Write down what is said: publishing needs it. If the step has a voiceover, that is heard instead.

- **Clips can't be blurred.** Watch the video once before you use it, and leave out what is private.
- **Your browser does the work**, so it takes a while on a slow computer. It has to be a current one. Tested in Chrome;
  Firefox and Safari should work but haven't been tried.
- Recording needs an `https://` address (or localhost). Phones can't record their screen this way: record with the
  phone itself and upload the file.

**Demos of phone apps:** on the end screen's settings, **Frame → Phone** puts a neutral phone around upright pictures
and clips.

## Voiceover

On a step's **Sound** tab, record yourself or choose a sound file, up to 2 minutes per step. Write down what is said:
publishing needs it, so that nobody who can't hear is left out. Sound never plays until the viewer turns it on.
Recording needs a microphone and, like in any browser, an `https://` address (or localhost).

**Speak the text** reads the words aloud instead, in ready-made voices or your own, for every step and language at once.
An admin sets it up under **Settings → Speech**. See [Voices](voices.md).

## Translations

**More → Translations** shows every text beside its translation. When you change the original, the translation
is marked **Outdated** until you change it or choose **Still correct**. Texts without a translation stay in
the original language. Viewers get the language of their browser and can switch; add `?lang=de` to a link to
choose for them. Recordings stay in the original language, with their words translated; [spoken text](voices.md)
can be made in each language. A few small labels of
the player, such as "Full screen", are in English only.

## Write with AI

An admin sets up AI once under **Settings → AI**. Then **More → Write with AI** can:

- write captions from the pictures (blurred places are blurred before a picture is sent)
- correct, shorten or change the tone of your texts
- translate into a language you added
- suggest a title, a summary and chapters
- do what you describe, such as "call it 'workspace' everywhere"

Nothing changes by itself. You see each suggestion beside the old text, untick what you don't want, and can undo it.
AI makes mistakes: read what it wrote, above all in languages you don't speak. The dialog says who gets the texts and
pictures, and what was spent this month.

## Check the demo

**More → Check the demo** lists things worth another look: missing or long captions, steps that lead nowhere, and
email addresses, phone and card numbers in your texts. It runs on your server and sends nothing anywhere. **It can't
read text inside pictures**: look for names and addresses there yourself.

## Edit together

Open the same demo as your colleagues: everyone sees the others' changes at once. At the top right is who else is
there. Their initials also stand on the step they are on, and their mouse pointer shows on the picture.

- **Click someone's initials to follow them** from step to step. Choosing a step yourself ends it.
- **Undo takes back your own changes only**, never someone else's.
- **If someone deletes the step you are on**, a notice offers to bring it back.
- **Without a connection** you can go on working. Keep the tab open: your changes are saved and put together with
  the others' when you are back.
- **Viewers** can open a demo and watch, but not change it.

## Comments

On each step's **Notes** tab, people who can edit the demo can leave comments and resolve them.
Viewers never see them, and they aren't in downloads.

## 6. Preview and publish

**Preview** shows the demo exactly as viewers will see it. Only members of your workspace can open
the preview.

**Publish** creates a link. Until you publish, nobody outside your workspace can see the demo. Each
time you publish, a fixed copy is kept; later edits don't change what viewers see until you choose
**Publish changes**.

In **Share → Link** you can:

- keep it **only for people with the link** (the default) or make it **public**, so search engines
  may list it;
- set a **password** viewers must enter;
- choose a date when the link **expires**;
- limit it to certain **email addresses**. Viewers get a code by email to prove an address is theirs.
  This needs email to be set up on the server.

**Share → Tracked links** makes links for one person or place. Each can carry its own values for
your variables, and Results shows who came by it. The link's name is never visible to viewers.

**Unpublish** stops the link and every embed. Your draft and versions are kept.

## Versions

**Versions** lists every published copy. **Restore into editor** puts an old version back into your
draft (undo brings back what you had). **Make live** shows an old version at the link without
changing your draft.

## 7. Put it on your website

**Share → Embed** gives you code for any website, React, WordPress, Shopify or Webflow, in three
forms: in the page, a pop-up from your own button, or a floating button.

By default any website can show your demos. To allow only your own sites, an admin adds them in
**Settings → Embedding**.

## 8. Download it

**Share → Download** makes a file of your latest saved draft. Choose a format:

- **Web page (HTML):** one file that plays offline in any browser, without this server, and can be imported again. The
  file format is described in [demo-format.md](demo-format.md).
- **Product video (MP4):** see [Make a product video](#make-a-product-video).
- **Plain video (MP4)** and **GIF:** all steps in their order, each long enough to read. **Speed** makes them stay shorter or
  longer. A GIF is small and silent.
- **Document (PDF):** a page for each step, as pictures. The words in it can't be selected.
- **Course package (SCORM 1.2 or 2004):** for learning systems (LMS). It reports "completed" when somebody reaches the
  end, and continues where they stopped. Tested with a stand-in for a learning system, not yet with a real one.

Your browser makes the videos, GIFs and documents: keep the window open until it is done. They show every step once, so
branches appear one after the other, and what viewers would fill in shows its fallback. Saved web pages are drawn anew
for them. Most look right; those built from web components may not, so have a look before you send one.

In the HTML file and course packages, forms are left out and visits aren't counted. Buttons that lead to another demo go
to the end screen, because the file can't reach this server. Recordings make a file bigger, by about 4 MB per minute.

## Make a product video

**More → Make a video** opens the video studio. A video is there at once: every step of the demo, as moving windows with
large words. Press **Play** to see it, change what you like, and choose **Make video**.

- **Scenes** lists what is shown, in order. Open one to change its words, its screen and how it is shown: the whole
  window, a close-up with a click, one part that comes forward, a page that builds itself (saved web pages only), or
  **cards that step out** of the screen one by one. **Choose on the screen** says which place or which cards: click a
  part, or draw a box. A scene stays as long as it takes to read or say; **Seconds** changes that. Put `*stars*` around
  words to color them.
- **Typing and sending** goes to a text box, types letter by letter, clicks the button after it, and opens what comes
  next. The studio finds these moments itself. Recorders leave out what you typed on saved web pages, to keep it
  private: write in **What is typed** what the video should show. In pictures, the text that can be seen is typed.
- **Add a scene** has more than screens: before and after, a computer and a phone together, features, a customer's
  words with a photo, and logos. Show only customers who agree.
- **Look:** four styles (Cinematic, Minimal, Bold, Playful); wide, upright or square; dark, light or your color; the
  pace; subtitles. The colors, the font and the logo come from **Settings → Look**. **Templates** keep the style, the
  order of the scenes and the music for other demos of the workspace.
- **Sound:** three pieces of music and the sounds of clicks and movements are made by the app and free to use anywhere.
  You can choose your own music file instead. It stays in your browser, so choose it again next time. Write what a voice
  should say in the scenes, then let your speech provider speak it here. When a voice says the names of cards, each one
  comes as it is named. **You in the corner** shows a small film of you talking, from a file or your camera. It stays in
  your browser too.
- **Show the timeline**, below the preview, shows how long every scene lasts and when each voice starts. Drag them, or
  use the arrow keys.
- **People** puts a name, a company and their logo into the video. Write `{{name}}` or `{{company}}` in any words. For
  many people, paste a list, one person per line, and choose logo files named after the companies. You get one ZIP file
  with a video for each. Voices say the same for everybody.

### Let AI direct

With an AI provider set up in **Settings → AI**:

- **New storyboard → Video with AI** picks the best moments and writes the words, for about 15 to 60 seconds. Say what
  the video should be like: for whom, which story, which style, what to show first. You get three openings to choose from.
- **Tell AI what to change** changes the whole video, or, inside a scene, only that one: "Bring out Revenue and Leads,
  not Pipeline". The rest stays as it is, and **Undo** brings the old version back. If something isn't on any screen, it
  says so.
- **Fill with sample data**, in a scene with a saved web page, invents names, numbers and rows for an empty screen. You
  see it before it is used. Only this video shows it; the demo stays as it was recorded.
- In another language, **Translate mine** brings your storyboard over.

The texts of the demo and pictures of up to 8 steps are sent to your AI provider, and it counts towards your AI budget.
Numbers that are neither in the demo nor in what you wrote are left out, and customers' words are never changed, but read
everything before you publish it.

### Make the files

**Make video** first checks for things that often go wrong, such as words that are gone too soon, an empty screen, a text box in
which nothing is typed, or an email address that can be seen. **Fix** repairs what can be repaired. It offers:

- a video with sound, a silent loop for a website, or a picture;
- everything for social media: wide, upright and square, a picture for each, a text to post, and subtitles;
- one video for each language, and the subtitles as an SRT file;
- a **page with the video**: anyone with its link can watch it. It has a button to the demo, if that is published, and
  counts how often it was opened, played and watched to the end, without storing anything about the people. The video is
  kept on your server until you delete the page. It can be up to 5 minutes and 64 MB.

Your browser makes the videos, so keep the window open. It needs a browser that can draw with WebGL 2, and a computer
with a graphics card is much faster. The storyboard is saved with the demo, one for each language. When you record a step
again, the video shows its new screen, and the studio tells you which scenes to look at before you make the video again.
Your words stay as they are.

## Keep many demos in order

The `⋯` on a demo's card opens its menu.

- **Folder and tags.** A demo can be in one folder and have up to 20 tags. Deleting a folder keeps its demos.
- **Search** looks at titles, tags and folders.
- **Archive** puts a demo out of the way. It stays published, and everything goes on working.
- **Move to trash** takes a demo offline at once: its link, embeds and share pictures stop working, and it is left out
  of pages and the assistant. For 30 days you can restore it, with its results. Then it is deleted for good.
  Addresses of single pictures that a viewer's browser already has stop working within 6 hours.

## 9. See the results

**Results**, on each demo, shows views, visitors, how many finished, where people stop, and single
visits step by step. Your own visits don't count while you're signed in. What each number means and
what is stored is in [analytics.md](analytics.md).

**Leads** lists every form answer. Both can be downloaded as CSV. To send answers to another tool as
they come in, an admin adds a [webhook](webhooks.md) in Settings.

## Show several demos together

**Pages**, in the menu, has two kinds:

- A **showcase** lists demos in sections. Its link is a page of its own. The code below it puts the same list,
  with search, into your own app as a **demo hub**; the sites allowed in Settings → Embedding apply to it too.
- A **routing page** asks one to three questions, one after the other. Rules decide which demos an answer shows. Every rule that
  fits counts, from top to bottom. If none fits, visitors see the demos you chose for that.

A page is off until you switch it on. After that, saved changes show at once. Only published demos appear, with
the title and picture of their live version. Views of the page itself aren't counted; views of the demos are.

## The look of your demos

Admins choose the colour, font, corner roundness, default hotspot style and logo in
**Settings → Demo appearance**. They apply to every demo in the workspace, including ones already published.

## On phones

Published demos and embeds work on phones and tablets: viewers tap the hotspot or the Next button.
The editor is made for a computer.
